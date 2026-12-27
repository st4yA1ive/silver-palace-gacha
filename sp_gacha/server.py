# -*- coding: utf-8 -*-
"""本机 HTTP 安全网关与声明式路由（仅 127.0.0.1 回环，严格同源与 CSP 边界）。"""
from __future__ import annotations

import csv
import json
import os
import re
import sqlite3
import sys
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, unquote, urlsplit

from . import __version__, he_sdk, pac_capture
from .backup import BackupManager
from .constants import get_public_catalog, load_external_catalog
from .interop import export_data, import_data
from .security import (
    SECURITY_HEADERS,
    has_raw_path_attack,
    is_plain,
    is_safe_under,
    json_bytes,
    parse_int,
)
from .stats import compute_all
from .store import Row, Store
from .sync_service import SyncJobManager, SyncService, try_backup
from .updater import MAX_IMPORT_HTTP_BODY_BYTES, UpdateError, UpdateManager

ROOT = Path(__file__).resolve().parent.parent
BUNDLE_ROOT = Path(getattr(sys, "_MEIPASS", ROOT)) if getattr(sys, "frozen", False) else ROOT
APP_ROOT = Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else ROOT

IMAGE = re.compile(r"[\w-]+\.(?:png|webp|avif|jpe?g)", re.I)
CATEGORY = re.compile(r"[\w-]+")
STATIC = re.compile(r"[\w-]+\.(?:html|css|js|png|webp|avif|jpe?g|ico|woff2|svg)")
MIME: dict[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".png": "image/png",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml",
}
MAX_BODY = MAX_IMPORT_HTTP_BODY_BYTES
_ACCOUNT_ROUTE_RE = re.compile(r"/api/accounts/([0-9]+)(?:/(stats|pulls))?")
_SYNC_ROUTE_RE = re.compile(r"/api/sync/(hesdk|url)(/start)?")


def resolve_default_assets() -> Path:
    """按优先级自动定位本地立绘/素材目录（跳过符号链接与重解析点）。"""
    env_dir = os.environ.get("SILVER_PALACE_ASSETS", "").strip()
    if env_dir:
        cand = Path(env_dir)
        if is_plain(cand) and cand.is_dir():
            return cand
    for cand in (APP_ROOT / "assets_cg", BUNDLE_ROOT / "assets_cg"):
        if is_plain(cand) and cand.is_dir():
            return cand
    dev_fallback = ROOT.parent / "extracted" / "cg"
    if is_plain(dev_fallback) and dev_fallback.is_dir():
        return dev_fallback
    return APP_ROOT / "assets_cg"


ASSETS = resolve_default_assets()


def asset_index(root: Path) -> Row:
    result: Row = {"available": False, "categories": {}}
    if not is_safe_under(root) or not root.is_dir():
        return result
    result["available"] = True
    for folder in sorted(root.iterdir()):
        if not (CATEGORY.fullmatch(folder.name) and is_safe_under(root, folder.name) and folder.is_dir()):
            continue
        files: list[str] = []
        for entry in sorted(folder.iterdir()):
            if IMAGE.fullmatch(entry.name) and is_safe_under(root, folder.name, entry.name) and entry.is_file():
                files.append(entry.name)
            elif CATEGORY.fullmatch(entry.name) and is_safe_under(root, folder.name, entry.name) and entry.is_dir():
                for sub in sorted(entry.iterdir()):
                    if (
                        IMAGE.fullmatch(sub.name)
                        and is_safe_under(root, folder.name, entry.name, sub.name)
                        and sub.is_file()
                    ):
                        files.append(f"{entry.name}/{sub.name}")
        result["categories"][folder.name] = files
    return result


class LocalServer(ThreadingHTTPServer):
    store: Store
    assets: Path
    web_root: Path | None
    pac_manager: Any
    hesdk_sync: Callable[..., Row]
    url_fetcher: Callable[..., Row]
    sync_jobs: SyncJobManager
    backups: BackupManager
    sync_service: SyncService
    updater: UpdateManager


class Handler(BaseHTTPRequestHandler):
    server: LocalServer

    def log_message(self, *args: Any) -> None:
        # 请求路径可能含用户数据，禁止回显至终端。
        pass

    def send_error(self, code: int, message: str | None = None, explain: str | None = None) -> None:
        self._error(code, "请求无效")

    def _send(
        self,
        status: int,
        payload: Any,
        mime: str = "application/json; charset=utf-8",
        filename: str | None = None,
    ) -> None:
        data = payload if isinstance(payload, bytes) else json_bytes(payload)
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        for header_name, header_val in SECURITY_HEADERS.items():
            self.send_header(header_name, header_val)
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _error(self, status: int, message: str) -> None:
        self._send(status, {"error": {"status": status, "message": message}})

    def _check_origin(self) -> bool:
        expected_host = f"127.0.0.1:{self.server.server_port}"
        hosts = self.headers.get_all("Host", [])
        origins = self.headers.get_all("Origin", [])
        return hosts == [expected_host] and origins in ([], [f"http://{expected_host}"])

    def _read_body(self) -> Row:
        if "Transfer-Encoding" in self.headers or len(self.headers.get_all("Content-Length", [])) > 1:
            raise ValueError("不支持分块或重复 Content-Length")
        size = parse_int(self.headers.get("Content-Length", 0), low=0)
        if size > MAX_BODY:
            raise OverflowError("请求体过大")
        if not size:
            return {}
        if self.headers.get_content_type() != "application/json":
            raise PermissionError("需要 application/json")
        body = json.loads(self.rfile.read(size).decode("utf-8-sig"))
        if not isinstance(body, dict):
            raise ValueError("请求体应为对象")
        return body

    def _handle(self) -> None:
        try:
            if not self._check_origin():
                return self._error(403, "仅允许本机同源请求")
            target = urlsplit(self.path)
            if has_raw_path_attack(target.path):
                return self._error(404, "未找到资源")
            try:
                body = self._read_body()
            except OverflowError:
                return self._error(413, "请求体过大")
            except PermissionError:
                return self._error(415, "需要 application/json")
            decoded_path = unquote(target.path, errors="strict")
            if any(ch in decoded_path for ch in ("\\", ":", "\0", "%")) or ".." in decoded_path.split("/"):
                return self._error(404, "未找到资源")
            query = dict(parse_qsl(target.query, keep_blank_values=True, max_num_fields=32))
            self._route(decoded_path, query, body)
        except he_sdk.ConsentRequiredError:
            self._error(400, "需要明确授权 consent=true")
        except (he_sdk.SessionError, pac_capture.CaptureError, UpdateError) as exc:
            self._error(400, str(exc))
        except NotImplementedError:
            self._error(501, "当前环境不支持此操作")
        except (ValueError, TypeError, AttributeError, OverflowError, csv.Error, RecursionError):
            self._error(400, "请求参数、账号 UID 或记录格式无效")
        except (KeyError, FileNotFoundError, PermissionError):
            self._error(404, "未找到资源")
        except sqlite3.IntegrityError:
            self._error(409, "账号已存在")
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (OSError, sqlite3.Error):
            self._error(500, "本机读写失败")

    do_GET = do_POST = do_PATCH = do_DELETE = do_HEAD = _handle

    def _route(self, path: str, query: dict[str, str], body: Row) -> None:
        db = self.server.store
        method = self.command

        if method in ("GET", "HEAD"):
            if path == "/api/health":
                return self._send(
                    200,
                    {
                        "ok": True,
                        "version": __version__,
                        "mode": "full",
                        "routes": {"hesdk": True, "pac": True, "url": True},
                    },
                )
            if path == "/api/catalog":
                return self._send(200, get_public_catalog())
            if path == "/api/updates/config":
                return self._send(200, self.server.updater.public_config())
            if path == "/api/accounts":
                return self._send(200, {"accounts": db.accounts()})
            if path == "/api/backups":
                aid = parse_int(query["account_id"]) if query.get("account_id") else None
                return self._send(200, self.server.backups.list_backups(account_id=aid, store=db))
            if path.startswith("/api/backups/"):
                filename = path.removeprefix("/api/backups/")
                data = self.server.backups.read_backup(filename)
                return self._send(200, data, "application/json; charset=utf-8", filename)
            if path == "/api/pac/status":
                return self._send(200, self.server.pac_manager.status())
            if path.startswith("/api/sync/jobs/"):
                job_id = path.removeprefix("/api/sync/jobs/")
                if not job_id or "/" in job_id:
                    return self._error(404, "未找到同步任务")
                job = self.server.sync_jobs.get(job_id)
                if job is None:
                    return self._error(404, "未找到同步任务")
                return self._send(200, job)
            if path == "/api/export":
                fmt = query.get("format", "native")
                data = export_data(db, parse_int(query.get("account_id")), fmt)
                ext = "csv" if fmt == "csv" else "json"
                mime = "text/csv" if ext == "csv" else "application/json"
                return self._send(200, data, f"{mime}; charset=utf-8", f"gacha.{ext}")
            if path.startswith("/api/local-assets/"):
                return self._assets(path.removeprefix("/api/local-assets/"))
            if not path.startswith("/api/"):
                return self._static(path)

        if method == "POST":
            if path == "/api/accounts":
                return self._send(201, db.save_account(body))
            if path == "/api/backups/now":
                aid = parse_int(body.get("account_id"))
                db.account(aid)
                if not self.server.backups.enabled:
                    raise NotImplementedError("当前环境未启用本机备份")
                meta = self.server.backups.create_backup(db, aid, kind="manual", reason="manual")
                return self._send(201, meta)
            if path == "/api/import":
                raw_aid = body.get("account_id")
                aid = None if raw_aid is None else parse_int(raw_aid)
                result = import_data(
                    db,
                    aid,
                    body.get("data"),
                    format=body.get("format", "auto"),
                    preview=body.get("preview", False),
                )
                target_aid = aid if aid is not None else (result.get("account") or {}).get("id")
                backup = (
                    try_backup(self.server.backups, db, target_aid, kind="auto", reason="import")
                    if target_aid is not None and not result.get("preview") and result.get("added", 0) > 0
                    else None
                )
                result["backup"] = backup
                return self._send(200, result)
            sync_match = _SYNC_ROUTE_RE.fullmatch(path)
            if sync_match:
                kind, is_async = sync_match[1], bool(sync_match[2])
                if kind == "hesdk":
                    op = self.server.sync_service.prepare_hesdk(
                        body, self.server.hesdk_sync, verify_account=is_async
                    )
                else:
                    op = self.server.sync_service.prepare_url(
                        body, self.server.url_fetcher, verify_account=is_async
                    )
                if is_async:
                    job_id = self.server.sync_service.run_async(self.server.sync_jobs, kind, op)
                    return self._send(202, {"job_id": job_id})
                return self._send(200, op(None))
            if path == "/api/pac/start":
                return self._send(200, self.server.pac_manager.start())
            if path == "/api/pac/stop":
                return self._send(200, self.server.pac_manager.stop())
            if path == "/api/system/browse-dirs":
                raw_path = body.get("path")
                if raw_path is not None and not isinstance(raw_path, str):
                    raise ValueError("path 应为字符串")
                return self._send(200, self.server.dir_browser(raw_path))
            if path == "/api/updates/config":
                return self._send(
                    200,
                    self.server.updater.save_config(
                        origins=body.get("origins"),
                        passphrase=body.get("passphrase"),
                    ),
                )
            if path == "/api/updates/check":
                return self._send(
                    200,
                    self.server.updater.check_remote(origins=body.get("origins")),
                )
            if path == "/api/updates/apply":
                res = self.server.updater.apply_remote(
                    origins=body.get("origins"),
                    passphrase=body.get("passphrase"),
                )
                if res.get("assets_updated") and is_plain(self.server.updater.assets_dir) and self.server.updater.assets_dir.is_dir():
                    self.server.assets = self.server.updater.assets_dir
                return self._send(200, res)
            if path == "/api/updates/import":
                res = self.server.updater.apply_local_base64(
                    body.get("data_b64"),
                    passphrase=body.get("passphrase"),
                )
                if res.get("assets_updated") and is_plain(self.server.updater.assets_dir) and self.server.updater.assets_dir.is_dir():
                    self.server.assets = self.server.updater.assets_dir
                return self._send(200, res)

        acc_match = _ACCOUNT_ROUTE_RE.fullmatch(path)
        if acc_match:
            return self._route_account(parse_int(acc_match[1]), acc_match[2], query, body)
        self._error(404, "接口不存在")

    def _route_account(
        self, aid: int, section: str | None, query: dict[str, str], body: Row
    ) -> None:
        db = self.server.store
        method = self.command
        if method in ("GET", "HEAD"):
            if section == "pulls":
                return self._send(200, db.query_pulls(aid, query))
            account, rows, bounds = db.snapshot(aid)
            if section == "stats":
                return self._send(200, compute_all(rows, bounds))
            return self._send(200, account)
        if not section and method == "PATCH":
            return self._send(200, db.save_account(body, aid))
        if not section and method == "DELETE":
            _, rows, _ = db.snapshot(aid)
            backup = (
                try_backup(self.server.backups, db, aid, kind="before_delete", reason="before_delete")
                if len(rows) >= 1
                else None
            )
            db.delete_account(aid)
            return self._send(200, {"deleted": aid, "backup": backup})
        self._error(404, "接口不存在")

    def _assets(self, path: str) -> None:
        root = self.server.assets
        if not is_plain(root.parent):
            if path == "index":
                return self._send(200, {"available": False, "categories": {}})
            raise FileNotFoundError
        if path == "index":
            return self._send(200, asset_index(root))
        parts = path.split("/")
        if (
            len(parts) not in (2, 3)
            or not all(CATEGORY.fullmatch(p) for p in parts[:-1])
            or not IMAGE.fullmatch(parts[-1])
        ):
            raise FileNotFoundError
        self._file(root, parts)

    def _static(self, path: str) -> None:
        parts = (path[1:] or "index.html").split("/")
        if not all(CATEGORY.fullmatch(s) for s in parts[:-1]) or not STATIC.fullmatch(parts[-1]):
            raise FileNotFoundError
        web_root = getattr(self.server, "web_root", None) or (BUNDLE_ROOT / "web")
        self._file(web_root, parts)

    def _file(self, root: Path, parts: list[str]) -> None:
        target = root.joinpath(*parts)
        if not is_safe_under(root, *parts) or not target.is_file():
            raise FileNotFoundError
        self._send(200, target.read_bytes(), MIME[target.suffix.lower()])


def make_server(
    store: Store,
    host: str = "127.0.0.1",
    port: int = 8765,
    *,
    assets: str | Path | None = None,
    web_root: str | Path | None = None,
    pac_manager: Any = None,
    hesdk_sync: Callable[..., Row] | None = None,
    url_fetcher: Callable[..., Row] | None = None,
    sync_jobs: SyncJobManager | None = None,
    backup_dir: str | Path | bool | None = None,
    updater: UpdateManager | None = None,
    dir_browser: Callable[[str | None], Row] | None = None,
) -> LocalServer:
    if host != "127.0.0.1":
        raise ValueError("只允许监听 127.0.0.1")
    server = LocalServer((host, port), Handler)
    server.store = store
    server.assets = Path(assets) if assets is not None else resolve_default_assets()
    server.web_root = Path(web_root) if web_root is not None else None
    server.pac_manager = pac_manager or pac_capture.manager
    server.hesdk_sync = hesdk_sync or he_sdk.sync
    server.url_fetcher = url_fetcher or pac_capture.fetch_from_urls
    server.dir_browser = dir_browser or he_sdk.browse_directories
    server.sync_jobs = sync_jobs or SyncJobManager()
    server.backups = BackupManager(store, backup_dir=backup_dir)
    server.sync_service = SyncService(store, server.backups)
    # 远端/离线更新默认一律缓存到程序目录内 APP_ROOT/assets_cg，绝不写入开发期外部 ../extracted/cg
    updater_assets = Path(assets) if assets is not None else (APP_ROOT / "assets_cg")
    server.updater = updater or UpdateManager(
        app_root=APP_ROOT,
        assets_dir=updater_assets,
        store=store,
    )
    return server
