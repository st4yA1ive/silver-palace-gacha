# -*- coding: utf-8 -*-
"""路线 B：零证书单域名 PAC 黑洞阻断 + CEF URL 实体修复与直拉（复用统一 GachaHttpClient）。"""
from __future__ import annotations

import html
import os
import re
import threading
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlsplit

from .constants import POOLS
from .gacha_client import (
    DEFAULT_PAGE_DELAY_SEC,
    GACHA_LIST_PATH,
    GachaApiError,
    GachaHttpClient,
    ProgressCallback,
    emit_progress,
    pool_label,
)

REG_PATH = r"Software\Microsoft\Windows\CurrentVersion\Internet Settings"
DEFAULT_PAC_PORT = 18733
PAC_PATH = "/proxy.pac"
ALLOWED_HOST_SUFFIXES: tuple[str, ...] = (".happyelement.com.cn", ".silverpalacegame.com")

_URL_RE = re.compile(
    r"https://[A-Za-z0-9.\-]+/(?:gacha/redirect\?|c_[a-z]+/gacha\?)[^\s\"'<>`]+"
)
_POOL_NAME_MAP: dict[str, str] = {
    "限时剧目": "2001",
    "限時劇目": "2001",
    "limited repertoire": "2001",
    "limited-time repertoire": "2001",
    "期間限定演目": "2001",
    "固定剧目": "1001",
    "固定劇目": "1001",
    "standard repertoire": "1001",
    "常設演目": "1001",
    "限时独白": "3001",
    "限時獨白": "3001",
    "limited monologue": "3001",
    "limited-time monologue": "3001",
    "期間限定モノローグ": "3001",
    "固定独白": "1002",
    "固定獨白": "1002",
    "standard monologue": "1002",
    "常設モノローグ": "1002",
    "首演剧目": "4001",
    "首演劇目": "4001",
    "debut repertoire": "4001",
    "debut performance": "4001",
    "初舞台の演目": "4001",
}
_GLOBAL_HOST_REGION_RE = re.compile(
    r"^pd-release-([a-z0-9]+)-gacha\.silverpalacegame\.com$", re.IGNORECASE
)


class CaptureError(RuntimeError):
    """URL 校验、换票或拉取记录失败。"""


def build_pac_script() -> str:
    """生成同时覆盖国服与国际服的单域名 PAC 脚本。"""
    return (
        "function FindProxyForURL(url, host) {\n"
        '  if (shExpMatch(host, "pd-release-*-gacha.happyelement.com.cn") ||\n'
        '      shExpMatch(host, "pd-release-*-gacha.silverpalacegame.com")) {\n'
        '    return "PROXY 127.0.0.1:9";\n'
        "  }\n"
        '  return "DIRECT";\n'
        "}\n"
    )


# --------------------------------------------------------------------------- Windows 注册表控制


class RegistryBackend:
    """抽象 Windows Internet Settings 注册表读写，便于单测注入 mock。"""

    def is_supported(self) -> bool:
        return os.name == "nt"

    def get_auto_config_url(self) -> str | None:
        if not self.is_supported():
            return None
        import winreg

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, REG_PATH, 0, winreg.KEY_READ) as key:
                value, _ = winreg.QueryValueEx(key, "AutoConfigURL")
                return str(value)
        except OSError:
            return None

    def get_proxy_enable(self) -> int:
        if not self.is_supported():
            return 0
        import winreg

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, REG_PATH, 0, winreg.KEY_READ) as key:
                value, _ = winreg.QueryValueEx(key, "ProxyEnable")
                return int(value)
        except OSError:
            return 0

    def set_auto_config_url(self, url: str | None) -> None:
        if not self.is_supported():
            return
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, REG_PATH, 0, winreg.KEY_SET_VALUE) as key:
            if url is None:
                try:
                    winreg.DeleteValue(key, "AutoConfigURL")
                except FileNotFoundError:
                    pass
            else:
                winreg.SetValueEx(key, "AutoConfigURL", 0, winreg.REG_SZ, url)

    def set_proxy_enable(self, value: int) -> None:
        if not self.is_supported():
            return
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, REG_PATH, 0, winreg.KEY_SET_VALUE) as key:
            winreg.SetValueEx(key, "ProxyEnable", 0, winreg.REG_DWORD, int(value))

    def refresh(self) -> None:
        if not self.is_supported():
            return
        import ctypes

        wininet = ctypes.windll.wininet
        wininet.InternetSetOptionW(None, 39, None, 0)  # INTERNET_OPTION_SETTINGS_CHANGED
        wininet.InternetSetOptionW(None, 37, None, 0)  # INTERNET_OPTION_REFRESH


class _PacHandler(BaseHTTPRequestHandler):
    def log_message(self, *args: Any) -> None:
        pass

    def do_GET(self) -> None:
        script = build_pac_script().encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ns-proxy-autoconfig")
        self.send_header("Content-Length", str(len(script)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(script)


class PacManager:
    """管理本机单域名 PAC HTTP 服务与系统 AutoConfigURL 生命周期。"""

    def __init__(
        self,
        *,
        port: int = DEFAULT_PAC_PORT,
        registry: RegistryBackend | None = None,
    ) -> None:
        self._configured_port = int(port)
        self._registry = registry or RegistryBackend()
        self._lock = threading.Lock()
        self._server: ThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None
        self._old_auto_url: str | None = None
        self._old_proxy_enable: int = 0
        self._active_url: str | None = None

    def _is_own_pac_url(self, value: str | None) -> bool:
        if not value:
            return False
        parsed = urlsplit(value.strip())
        if parsed.scheme != "http" or parsed.hostname != "127.0.0.1" or parsed.path != PAC_PATH:
            return False
        if self._configured_port > 0:
            return parsed.port == self._configured_port
        return bool(parsed.port)

    def cleanup_stale(self) -> bool:
        with self._lock:
            if self._server is not None or not self._registry.is_supported():
                return False
            current = self._registry.get_auto_config_url()
            if self._is_own_pac_url(current):
                self._registry.set_auto_config_url(None)
                self._registry.refresh()
                return True
            return False

    def start(self) -> dict[str, Any]:
        with self._lock:
            if not self._registry.is_supported():
                raise CaptureError("当前系统非 Windows，不支持自动配置系统 PAC")
            if self._server is not None:
                return self._status_locked()
            current = self._registry.get_auto_config_url()
            old_auto = None if self._is_own_pac_url(current) else current
            old_enable = self._registry.get_proxy_enable()
            try:
                server = ThreadingHTTPServer(("127.0.0.1", self._configured_port), _PacHandler)
            except OSError as exc:
                raise CaptureError(f"PAC 本地端口 {self._configured_port} 启动失败：{exc}") from exc
            pac_url = f"http://127.0.0.1:{server.server_port}{PAC_PATH}"
            thread = threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True)
            thread.start()
            try:
                self._registry.set_auto_config_url(pac_url)
                self._registry.refresh()
            except Exception as exc:
                server.shutdown()
                server.server_close()
                thread.join(timeout=2)
                raise CaptureError(f"写入系统 AutoConfigURL 失败：{exc}") from exc
            self._server = server
            self._thread = thread
            self._old_auto_url = old_auto
            self._old_proxy_enable = old_enable
            self._active_url = pac_url
            return self._status_locked()

    def stop(self) -> dict[str, Any]:
        with self._lock:
            server = self._server
            thread = self._thread
            old_auto = self._old_auto_url
            old_enable = self._old_proxy_enable
            self._server = None
            self._thread = None
            self._old_auto_url = None
            self._old_proxy_enable = 0
            self._active_url = None
            if server is not None:
                server.shutdown()
                server.server_close()
            if thread is not None:
                thread.join(timeout=2)
            if server is not None and self._registry.is_supported():
                self._registry.set_auto_config_url(old_auto)
                self._registry.set_proxy_enable(old_enable)
                self._registry.refresh()
            return self._status_locked()

    def _status_locked(self) -> dict[str, Any]:
        current = self._registry.get_auto_config_url() if self._registry.is_supported() else None
        return {
            "available": self._registry.is_supported(),
            "active": self._server is not None,
            "pac_url": self._active_url,
            "system_proxy_checked": self._registry.is_supported(),
            "stale_detected": self._server is None and self._is_own_pac_url(current),
            "domains": [
                "pd-release-*-gacha.happyelement.com.cn",
                "pd-release-*-gacha.silverpalacegame.com",
            ],
        }

    def status(self) -> dict[str, Any]:
        with self._lock:
            return self._status_locked()


manager = PacManager()


def status() -> dict[str, Any]:
    return manager.status()


def start() -> dict[str, Any]:
    return manager.start()


def stop() -> dict[str, Any]:
    return manager.stop()


def cleanup_stale() -> bool:
    return manager.cleanup_stale()


# --------------------------------------------------------------------------- URL 修复与直拉


def repair_escaped_url(text: str) -> str:
    """修复 CEF 错误页中常见 HTML 实体与乱码参数（如 ®ion=、×tamp=、&amp;）。"""
    if not isinstance(text, str) or not text:
        return ""
    repaired = text.strip().strip("\"'`<>")
    repaired = (
        repaired.replace("®ion=", "&region=")
        .replace("×tamp=", "&timestamp=")
        .replace("\u00aeion=", "&region=")
        .replace("\u00d7tamp=", "&timestamp=")
    )
    repaired = html.unescape(repaired)
    return repaired.replace("®ion=", "&region=").replace("×tamp=", "&timestamp=")


def is_official_gacha_url(url: str) -> bool:
    if not isinstance(url, str) or re.search(r"[\x00-\x20\\]", url):
        return False
    parsed = urlsplit(url)
    if parsed.scheme.lower() != "https" or not parsed.hostname or parsed.fragment:
        return False
    host = parsed.hostname.lower()
    if not any(host.endswith(suffix) for suffix in ALLOWED_HOST_SUFFIXES):
        return False
    path = parsed.path.lower()
    return path.endswith("/gacha/redirect") or bool(re.fullmatch(r"/c_[a-z]+/gacha", path))


def extract_redirect_urls(text: str) -> list[str]:
    """从任意粘贴文本中提取并修复全部合法官方抽卡链接（保序去重）。"""
    if not isinstance(text, str) or not text.strip():
        return []
    repaired_text = repair_escaped_url(text)
    urls: list[str] = []
    seen: set[str] = set()
    for match in _URL_RE.finditer(repaired_text):
        candidate = repair_escaped_url(match.group(0)).rstrip(".,;)]}")
        if is_official_gacha_url(candidate) and candidate not in seen:
            seen.add(candidate)
            urls.append(candidate)
    return urls


def parse_url_metadata(url: str) -> dict[str, str]:
    parsed = urlsplit(url)
    qs = parse_qs(parsed.query, keep_blank_values=False)
    host = (parsed.hostname or "").lower()
    region = (qs.get("region") or [""])[0].strip().lower()
    if not region and host:
        if host.endswith(".happyelement.com.cn"):
            region = "cn"
        else:
            host_match = _GLOBAL_HOST_REGION_RE.match(host)
            region = host_match.group(1).lower() if host_match else "global"
    lang = (qs.get("lang") or [""])[0].strip()
    if not lang:
        path_match = re.match(r"^/(c_[a-z]+)/gacha$", parsed.path.lower())
        if path_match:
            lang = path_match.group(1)
        else:
            lang = "c_zh" if region == "cn" else "c_zhtw"
    return {
        "host": host,
        "pool_id": (qs.get("pool_id") or [""])[0].strip(),
        "role_id": (qs.get("role_id") or [""])[0].strip(),
        "world_id": (qs.get("world_id") or [""])[0].strip(),
        "region": region or "cn",
        "lang": lang,
    }


def _infer_pool_id(url_pool_id: str, pool_type_name: str) -> str:
    if url_pool_id in POOLS:
        return url_pool_id
    mapped = _POOL_NAME_MAP.get(pool_type_name.strip().lower()) or _POOL_NAME_MAP.get(
        pool_type_name.strip()
    )
    if mapped:
        return mapped
    raise CaptureError(f"无法识别卡池编号（pool_id={url_pool_id!r}, pool_type_name={pool_type_name!r}）")


def fetch_from_url(
    raw_url: str,
    *,
    pool_id_override: str | None = None,
    http_get: Callable[..., Any] | None = None,
    sleep_sec: float = DEFAULT_PAGE_DELAY_SEC,
    progress_cb: ProgressCallback | None = None,
    client: GachaHttpClient | None = None,
) -> dict[str, Any]:
    """使用单条未消费的 `/gacha/redirect` 链接换取内存 Token 并委托统一分页器拉取记录。"""
    urls = extract_redirect_urls(raw_url)
    if not urls:
        raise CaptureError("未找到合法的官方破幕记录链接（仅支持 happyelement.com.cn / silverpalacegame.com）")
    url = urls[0]
    meta = parse_url_metadata(url)
    base_url = f"https://{meta['host']}"
    detected = [pool_id_override or meta["pool_id"]]
    pname = pool_label(detected[0])
    emit_progress(
        progress_cb,
        percent=10,
        stage="换取卡池凭证",
        detail=f"{pname}：正在验证链接并换取访问凭证",
        pool_id=detected[0],
        pool_name=pname,
        pool_index=1,
        pool_total=1,
        page=0,
        fetched=0,
    )

    def _resolve_pool(pool_type_name: str) -> str:
        pid = _infer_pool_id(detected[0], pool_type_name)
        detected[0] = pid
        return pid

    def _run_with_client(active_client: GachaHttpClient) -> tuple[str, list[dict[str, Any]]]:
        try:
            token, list_path = active_client.exchange_redirect_info(
                url,
                allow_redirects=False,
                empty_token_message="链接已失效（ticket 已被消费或超时），请重新在游戏内获取链接",
            )
            referer_lang = meta.get("lang") or ("c_zh" if meta["region"] == "cn" else "c_zhtw")
            return active_client.fetch_paginated_records(
                host=meta["host"],
                access_token=token,
                resolve_pool_id=_resolve_pool,
                initial_pool_id=detected[0],
                list_path=list_path,
                referer=f"{base_url}/{referer_lang}/gacha",
                sleep_sec=sleep_sec,
                progress_cb=progress_cb,
            )
        except GachaApiError as exc:
            raise CaptureError(str(exc)) from exc

    if client is not None:
        final_pool, rows = _run_with_client(client)
    else:
        with GachaHttpClient(http_get=http_get, timeout=20.0) as local_client:
            final_pool, rows = _run_with_client(local_client)

    return {
        "meta": {
            "host": meta["host"],
            "pool_id": final_pool,
            "role_id": meta["role_id"],
            "world_id": meta["world_id"],
            "region": meta["region"],
        },
        "records": rows,
    }


def fetch_from_urls(
    text_or_urls: str | list[str],
    *,
    pool_id_override: str | None = None,
    http_get: Callable[..., Any] | None = None,
    sleep_sec: float = DEFAULT_PAGE_DELAY_SEC,
    batch_delay_sec: float | None = None,
    progress_cb: ProgressCallback | None = None,
) -> dict[str, Any]:
    """批量解析并复用连接池拉取一条或多条官方链接，返回按池汇总的记录与非敏感元数据。"""
    combined = "\n".join(text_or_urls) if isinstance(text_or_urls, list) else str(text_or_urls or "")
    urls = extract_redirect_urls(combined)
    if not urls:
        raise CaptureError("未解析到任何合法的官方破幕记录链接")
    total_urls = len(urls)
    emit_progress(
        progress_cb,
        percent=10,
        stage="解析链接",
        detail=f"已识别 {total_urls} 条官方链接，准备拉取",
        pool_total=total_urls,
    )
    all_records: list[dict[str, Any]] = []
    metas: list[dict[str, str]] = []
    errors: list[str] = []
    total_fetched = 0

    with GachaHttpClient(http_get=http_get, timeout=20.0) as client:
        for idx, url in enumerate(urls, 1):
            if idx > 1:
                client.sleep_between_batches(sleep_sec, batch_delay_sec=batch_delay_sec)
            start_pct = 10 + int((idx - 1) * 80 / total_urls)
            end_pct = 10 + int(idx * 80 / total_urls)

            def _url_progress(evt: dict[str, Any]) -> None:
                mapped = start_pct + int(round((end_pct - start_pct) * (evt["percent"] / 100.0)))
                cum_fetched = total_fetched + int(evt["fetched"])
                page_no = int(evt["page"])
                pname = evt["pool_name"] or f"链接 #{idx}"
                if evt["stage"] == "等待限流冷却":
                    detail = f"链接 {idx}/{total_urls}（{pname}）：{evt['detail']}"
                elif page_no > 0:
                    detail = f"链接 {idx}/{total_urls}（{pname}）：第 {page_no} 页，累计 {cum_fetched} 条"
                else:
                    detail = f"链接 {idx}/{total_urls}（{pname}）：正在换取访问凭证"
                emit_progress(
                    progress_cb,
                    percent=mapped,
                    stage=evt["stage"],
                    detail=detail,
                    pool_id=evt["pool_id"],
                    pool_name=evt["pool_name"],
                    pool_index=idx,
                    pool_total=total_urls,
                    page=page_no,
                    fetched=cum_fetched,
                )

            try:
                res = fetch_from_url(
                    url,
                    pool_id_override=pool_id_override,
                    http_get=http_get,
                    sleep_sec=sleep_sec,
                    progress_cb=_url_progress if progress_cb is not None else None,
                    client=client,
                )
                metas.append(res["meta"])
                all_records.extend(res["records"])
                total_fetched += len(res["records"])
            except CaptureError as exc:
                errors.append(f"链接 #{idx}: {exc}")
                emit_progress(
                    progress_cb,
                    percent=end_pct,
                    stage="链接拉取失败",
                    detail=f"链接 {idx}/{total_urls}：{exc}",
                    pool_id="",
                    pool_name="",
                    pool_index=idx,
                    pool_total=total_urls,
                    page=0,
                    fetched=total_fetched,
                )
    if not metas and errors:
        raise CaptureError("; ".join(errors))
    return {
        "url_count": len(urls),
        "succeeded_urls": len(metas),
        "meta": metas[0] if metas else {},
        "records": all_records,
        "errors": errors,
    }
