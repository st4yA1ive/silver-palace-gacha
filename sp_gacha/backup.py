# -*- coding: utf-8 -*-
"""本机自动备份管理：原子落盘、按账号轮转与安全只读下载（绝不自动导入）。"""
from __future__ import annotations

import json
import os
import re
import tempfile
import threading
from datetime import datetime
from pathlib import Path
from typing import Any

from .interop import export_data
from .security import ensure_plain_dir, is_plain, safe_file_under, sanitize_segment
from .store import Row, Store

FILENAME_RE = re.compile(r"[\w-][\w.-]*\.json", re.ASCII)
_AUTO_RE = re.compile(r"^auto_(.+)_(\d{8}_\d{6})_([A-Za-z0-9_-]+?)(?:_(\d+))?\.json$")
_BEFORE_DELETE_RE = re.compile(r"^before_delete_(.+)_(\d{8}_\d{6})(?:_(\d+))?\.json$")
_MANUAL_RE = re.compile(r"^manual_(.+)_(\d{8}_\d{6})(?:_(\d+))?\.json$")
_MAX_INSPECT_BYTES = 32 * 1024 * 1024


def _detect_db_backup_dir(store: Store | None) -> Path | None:
    if store is None or not hasattr(store, "db"):
        return None
    lock = getattr(store, "lock", None)
    try:
        if lock is not None:
            with lock:
                rows = store.db.execute("PRAGMA database_list").fetchall()
        else:
            rows = store.db.execute("PRAGMA database_list").fetchall()
    except Exception:
        return None
    for row in rows:
        try:
            name = row["name"]
            db_file = row["file"]
        except (TypeError, KeyError, IndexError):
            name = row[1] if len(row) > 1 else ""
            db_file = row[2] if len(row) > 2 else ""
        if name == "main":
            text = str(db_file or "").strip()
            if not text or text == ":memory:" or text.startswith("file::memory:"):
                return None
            return Path(text).parent / "backups"
    return None


def _safe_backup_path(root: Path | None, filename: str) -> Path | None:
    if (
        root is None
        or not isinstance(filename, str)
        or not filename
        or ".." in filename
        or not FILENAME_RE.fullmatch(filename)
    ):
        return None
    try:
        return safe_file_under(root, filename)
    except FileNotFoundError:
        return None


def _parse_filename(filename: str) -> tuple[str, str, str, str, int]:
    match = _AUTO_RE.fullmatch(filename)
    if match:
        return "auto", match.group(1), match.group(2), match.group(3), int(match.group(4) or 0)
    match = _BEFORE_DELETE_RE.fullmatch(filename)
    if match:
        return "before_delete", match.group(1), match.group(2), "before_delete", int(match.group(3) or 0)
    match = _MANUAL_RE.fullmatch(filename)
    if match:
        return "manual", match.group(1), match.group(2), "manual", int(match.group(3) or 0)
    return "other", "", "", "unknown", 0


def _inspect_file(path: Path) -> Row:
    info = path.lstat()
    size = info.st_size
    mtime_ns = info.st_mtime_ns
    kind, region_uid, ts_str, reason, seq = _parse_filename(path.name)

    uid = ""
    region = ""
    created_at = ""
    records = 0
    if size <= _MAX_INSPECT_BYTES:
        try:
            payload = json.loads(path.read_text(encoding="utf-8-sig"))
            if isinstance(payload, dict):
                acc = payload.get("account")
                if isinstance(acc, dict):
                    if isinstance(acc.get("uid"), str):
                        uid = acc["uid"]
                    if isinstance(acc.get("region"), str):
                        region = acc["region"]
                exp = payload.get("exported_at")
                if isinstance(exp, str) and exp.strip():
                    created_at = exp.strip()
                recs = payload.get("records")
                if isinstance(recs, list):
                    records = len(recs)
        except (OSError, UnicodeDecodeError, json.JSONDecodeError):
            pass

    if (not uid or not region) and region_uid:
        if "_" in region_uid:
            fb_region, fb_uid = region_uid.split("_", 1)
            region = region or fb_region
            uid = uid or fb_uid
        else:
            uid = uid or region_uid

    if not created_at:
        created_at = datetime.fromtimestamp(info.st_mtime).astimezone().isoformat(timespec="seconds")

    if not ts_str:
        try:
            ts_str = datetime.fromisoformat(created_at).strftime("%Y%m%d_%H%M%S")
        except ValueError:
            ts_str = datetime.fromtimestamp(info.st_mtime).strftime("%Y%m%d_%H%M%S")

    return {
        "kind": kind,
        "sort_key": (ts_str, mtime_ns, seq, path.name),
        "meta": {
            "filename": path.name,
            "uid": uid,
            "region": region,
            "reason": reason,
            "created_at": created_at,
            "size": size,
            "records": records,
        },
    }


class BackupManager:
    """管理本机原生 JSON 自动备份、安全快照、轮转与只读下载。"""

    def __init__(
        self,
        store: Store | None = None,
        *,
        backup_dir: str | Path | bool | None = None,
        keep_per_account: int = 10,
        keep_before_delete: int = 5,
    ) -> None:
        self._lock = threading.Lock()
        self._seq_by_base: dict[str, int] = {}
        self._store = store
        self.keep_per_account = max(1, int(keep_per_account))
        self.keep_before_delete = max(1, int(keep_before_delete))
        if backup_dir is False:
            self.dir: Path | None = None
        elif backup_dir is not None:
            text = str(backup_dir).strip()
            self.dir = Path(text) if text else None
        else:
            self.dir = _detect_db_backup_dir(store)
        self.enabled: bool = self.dir is not None

    def _allocate_filename_locked(self, base: str) -> str:
        pat = re.compile(rf"^{re.escape(base)}(?:_(\d+))?\.json$")
        max_existing: int | None = None
        if self.dir is not None and is_plain(self.dir) and self.dir.is_dir():
            for entry in self.dir.iterdir():
                m = pat.fullmatch(entry.name)
                if not m:
                    continue
                seq = int(m.group(1)) if m.group(1) is not None else 0
                if max_existing is None or seq > max_existing:
                    max_existing = seq
        prev_mem = self._seq_by_base.get(base)
        if max_existing is None and prev_mem is None:
            seq = 0
            filename = f"{base}.json"
        else:
            highest = max(x for x in (max_existing, prev_mem) if x is not None)
            seq = highest + 1
            filename = f"{base}_{seq:02d}.json"
        if len(self._seq_by_base) >= 256 and base not in self._seq_by_base:
            self._seq_by_base.pop(next(iter(self._seq_by_base)))
        self._seq_by_base[base] = seq
        return filename

    def _rotate_locked(self, kind: str, region: str, uid: str) -> None:
        keep = self.keep_per_account if kind == "auto" else (
            self.keep_before_delete if kind == "before_delete" else None
        )
        if keep is None or self.dir is None or not is_plain(self.dir) or not self.dir.is_dir():
            return
        safe_region = sanitize_segment(region, "cn")
        safe_uid = sanitize_segment(uid, "unknown")
        prefix = f"{kind}_{safe_region}_{safe_uid}_"
        matched: list[tuple[Any, Path]] = []
        for entry in self.dir.iterdir():
            if not entry.name.startswith(prefix):
                continue
            target = _safe_backup_path(self.dir, entry.name)
            if target is None:
                continue
            info = _inspect_file(target)
            if info["kind"] != kind:
                continue
            if (info["meta"]["region"], info["meta"]["uid"]) != (region, uid):
                continue
            matched.append((info["sort_key"], target))
        if len(matched) <= keep:
            return
        matched.sort(key=lambda item: item[0], reverse=True)
        for _, old_path in matched[keep:]:
            try:
                if is_plain(old_path) and old_path.is_file():
                    old_path.unlink()
            except OSError:
                pass

    def create_backup(
        self,
        store: Store,
        account_id: int,
        *,
        kind: str = "auto",
        reason: str = "sync",
    ) -> Row | None:
        if not self.enabled or self.dir is None:
            return None
        if kind not in ("auto", "before_delete", "manual"):
            raise ValueError("不支持的备份类型")

        raw_bytes = export_data(store, account_id, "native")
        payload = json.loads(raw_bytes.decode("utf-8"))
        account = payload.get("account") or {}
        uid = str(account.get("uid") or "")
        region = str(account.get("region") or "cn")
        created_at = str(payload.get("exported_at") or "")
        records_count = len(payload.get("records") or [])

        try:
            stamp = datetime.fromisoformat(created_at).strftime("%Y%m%d_%H%M%S")
        except ValueError:
            stamp = datetime.now().strftime("%Y%m%d_%H%M%S")

        safe_region = sanitize_segment(region, "cn")
        safe_uid = sanitize_segment(uid, "unknown")
        if kind == "auto":
            safe_reason = sanitize_segment(reason, "auto")
            base = f"auto_{safe_region}_{safe_uid}_{stamp}_{safe_reason}"
            reason_label = safe_reason
        elif kind == "before_delete":
            base = f"before_delete_{safe_region}_{safe_uid}_{stamp}"
            reason_label = "before_delete"
        else:
            base = f"manual_{safe_region}_{safe_uid}_{stamp}"
            reason_label = "manual"

        with self._lock:
            ensure_plain_dir(self.dir, create=True)
            filename = self._allocate_filename_locked(base)
            target = self.dir / filename
            tmp_path: Path | None = None
            try:
                with tempfile.NamedTemporaryFile(
                    mode="wb",
                    dir=self.dir,
                    prefix=".tmp_",
                    suffix=".part",
                    delete=False,
                ) as tmp:
                    tmp_path = Path(tmp.name)
                    tmp.write(raw_bytes)
                    tmp.flush()
                    os.fsync(tmp.fileno())
                os.replace(tmp_path, target)
                tmp_path = None
            finally:
                if tmp_path is not None:
                    try:
                        tmp_path.unlink()
                    except OSError:
                        pass
            self._rotate_locked(kind, region, uid)

        return {
            "filename": filename,
            "uid": uid,
            "region": region,
            "reason": reason_label,
            "created_at": created_at,
            "size": len(raw_bytes),
            "records": records_count,
        }

    def list_backups(self, account_id: int | None = None, store: Store | None = None) -> Row:
        target_account: Row | None = None
        if account_id is not None:
            active_store = store if store is not None else self._store
            if active_store is None:
                raise ValueError("按账号过滤备份时必须提供 store")
            target_account = active_store.account(account_id)

        items: list[Row] = []
        if self.enabled and self.dir is not None:
            try:
                ensure_plain_dir(self.dir)
                dir_ok = True
            except OSError:
                dir_ok = False
            if dir_ok:
                with self._lock:
                    entries: list[tuple[Any, Row]] = []
                    try:
                        dir_iter = list(self.dir.iterdir())
                    except OSError:
                        dir_iter = []
                    for entry in dir_iter:
                        target = _safe_backup_path(self.dir, entry.name)
                        if target is None:
                            continue
                        info = _inspect_file(target)
                        meta = info["meta"]
                        if target_account is not None and (
                            meta["uid"] != target_account["uid"]
                            or meta["region"] != target_account["region"]
                        ):
                            continue
                        entries.append((info["sort_key"], meta))
                    entries.sort(key=lambda pair: pair[0], reverse=True)
                    items = [meta for _, meta in entries]

        return {
            "enabled": self.enabled,
            "dir": str(self.dir) if self.enabled and self.dir is not None else None,
            "keep_per_account": self.keep_per_account,
            "count": len(items),
            "latest": items[0] if items else None,
            "backups": items,
        }

    def read_backup(self, filename: str) -> bytes:
        if not self.enabled or self.dir is None:
            raise FileNotFoundError("未启用本机备份")
        target = _safe_backup_path(self.dir, filename)
        if target is None:
            raise FileNotFoundError("未找到备份文件")
        return target.read_bytes()
