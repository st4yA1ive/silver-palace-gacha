# -*- coding: utf-8 -*-
"""官方破幕记录统一 HTTP 客户端（吸收 Astra cursor_paginator 的严格状态码/类型校验与连接池退避策略）。"""
from __future__ import annotations

import random
import re
import time
from collections.abc import Callable
from math import isfinite
from types import TracebackType
from typing import Any, Self

from urllib.parse import parse_qs, urlsplit

import requests

from .constants import POOLS

GACHA_LIST_PATH = "/server/index.php/gacha/get_list"
_ACCESS_TOKEN_RE = re.compile(r'GACHA_ACCESS_TOKEN\s*=\s*["\']([^"\']*)["\']')
_LIST_URL_RE = re.compile(r'GACHA_LIST_URL\s*=\s*["\']([^"\']*)["\']')
_VALID_LEVELS = frozenset(("0", "1", "2", "3", "4"))
_REDIRECT_ERROR_MESSAGES: dict[str, str] = {
    "invalid_ticket": "链接已失效（ticket 已被消费或过期），请在游戏内重新打开破幕记录后再试",
    "invalid_sign": "破幕记录链接签名校验失败（链接可能被截断或修改），请重新复制完整链接",
    "gacha_login_expired": "官方登录态已过期，请重新启动游戏登录后再试",
    "invalid_time": "请求时间戳校验失败，请检查本机系统时间是否准确",
}

ProgressCallback = Callable[[dict[str, Any]], None]


class GachaApiError(RuntimeError):
    """官方抽卡记录接口请求、令牌提取或分页校验失败（消息不含任何敏感令牌或链接）。"""


def emit_progress(
    progress_cb: ProgressCallback | None,
    *,
    percent: int,
    stage: str,
    detail: str,
    pool_id: str = "",
    pool_name: str = "",
    pool_index: int = 0,
    pool_total: int = 0,
    page: int = 0,
    fetched: int = 0,
) -> None:
    """向回调发送严格限定的 9 个非敏感进度字段。"""
    if progress_cb is None:
        return
    progress_cb(
        {
            "percent": max(0, min(100, int(percent))),
            "stage": str(stage),
            "detail": str(detail),
            "pool_id": str(pool_id),
            "pool_name": str(pool_name),
            "pool_index": max(0, int(pool_index)),
            "pool_total": max(0, int(pool_total)),
            "page": max(0, int(page)),
            "fetched": max(0, int(fetched)),
        }
    )


DEFAULT_PAGE_DELAY_SEC = 0.45
DEFAULT_BATCH_DELAY_MIN = 0.5


def jitter_delay(base: float, *, low: float = 1.0, high: float = 1.4) -> float:
    """为正数延迟叠加正向随机抖动（不低于 base），避免机械等距心跳；非正数原样返回 0。"""
    if not isfinite(base) or base <= 0:
        return 0.0
    return base * random.uniform(low, high)


def resolve_batch_delay(sleep_sec: float, batch_delay_sec: float | None = None) -> float:
    """显式批次间隔优先；未指定时，按分页间隔和批次下限计算。"""
    if not isfinite(sleep_sec) or sleep_sec < 0:
        raise ValueError("分页等待参数无效")
    if batch_delay_sec is not None:
        delay = float(batch_delay_sec)
        if not isfinite(delay) or delay < 0:
            raise ValueError("批次等待参数无效")
        return delay
    return max(float(sleep_sec), DEFAULT_BATCH_DELAY_MIN) if sleep_sec else 0.0


def pool_label(pool_id: str, fallback: str = "待识别卡池") -> str:
    return POOLS[pool_id].name if pool_id in POOLS else (pool_id or fallback)


def extract_access_token(html_body: str) -> str:
    match = _ACCESS_TOKEN_RE.search(html_body or "")
    return match.group(1) if match and match.group(1) else ""


def extract_list_path(html_body: str, expected_host: str = "") -> str:
    """从官方页面提取 GACHA_LIST_URL；仅接受同源路径，异常时安全回退默认路径。"""
    match = _LIST_URL_RE.search(html_body or "")
    if not match or not match.group(1):
        return GACHA_LIST_PATH
    raw = match.group(1).strip()
    if raw.startswith("/"):
        return raw.split("?", 1)[0] or GACHA_LIST_PATH
    parsed = urlsplit(raw)
    if (
        parsed.scheme.lower() == "https"
        and parsed.hostname
        and (not expected_host or parsed.hostname.lower() == expected_host.lower())
        and parsed.path.startswith("/")
    ):
        return parsed.path
    return GACHA_LIST_PATH


def _redirect_error_message(resp: Any) -> str | None:
    headers = getattr(resp, "headers", None) or {}
    candidates = [str(headers.get("location") or headers.get("Location") or ""), str(getattr(resp, "url", "") or "")]
    for target in candidates:
        if not target or "result=" not in target:
            continue
        code = (parse_qs(urlsplit(target).query).get("result") or [""])[0].strip().lower()
        if code and code != "success":
            return _REDIRECT_ERROR_MESSAGES.get(code)
    return None


def _is_busy_payload(body: Any) -> bool:
    if not isinstance(body, dict):
        return False
    code = body.get("code")
    if type(code) is int and code in (-7429, 429):
        return True
    desc = str(body.get("desc") or body.get("message") or "").strip().lower()
    return desc == "network_busy"


def _retry_after_seconds(resp: Any) -> float | None:
    headers = getattr(resp, "headers", None)
    if not headers or not hasattr(headers, "get"):
        return None
    raw = headers.get("Retry-After") or headers.get("retry-after")
    if raw is None:
        return None
    try:
        val = float(str(raw).strip())
    except (TypeError, ValueError):
        return None
    if not isfinite(val) or val <= 0:
        return None
    return min(15.0, max(0.5, val))


def _parse_page_response(resp: Any) -> tuple[list[dict[str, Any]], str]:
    try:
        body = resp.json()
    except (AttributeError, TypeError, ValueError, RecursionError, requests.RequestException):
        body = None
    # 严防 Python 中 False == 0 绕过 code == 0 判定
    if not isinstance(body, dict) or type(body.get("code")) is not int or body["code"] != 0:
        raise GachaApiError("破幕记录读取失败，令牌可能已过期")
    data = body.get("data")
    if not isinstance(data, dict):
        raise GachaApiError("记录分页格式异常")
    items = data.get("log_data")
    if not isinstance(items, list) or not all(isinstance(item, dict) for item in items):
        raise GachaApiError("记录分页格式异常")
    cursor = data.get("next_cursor")
    return items, "" if cursor in (None, "", 0) else str(cursor)


class GachaHttpClient:
    """复用 requests.Session 连接池的官方破幕记录只读客户端。"""

    def __init__(
        self,
        *,
        http_get: Callable[..., Any] | None = None,
        timeout: float = 30.0,
        max_retries: int = 5,
        retry_base_delay: float = 0.5,
        rate_limit_base_delay: float | None = None,
    ) -> None:
        if type(max_retries) is not int or max_retries < 1:
            raise ValueError("max_retries 必须为正整数")
        if not isfinite(timeout) or timeout <= 0 or not isfinite(retry_base_delay) or retry_base_delay < 0:
            raise ValueError("超时或退避参数无效")
        if rate_limit_base_delay is not None and (not isfinite(rate_limit_base_delay) or rate_limit_base_delay < 0):
            raise ValueError("限流退避参数无效")
        self._injected_get = http_get
        self._session: requests.Session | None = None
        self._timeout = float(timeout)
        self._max_retries = max_retries
        self._retry_base_delay = float(retry_base_delay)
        if rate_limit_base_delay is not None:
            self._rate_limit_base_delay = float(rate_limit_base_delay)
        elif self._retry_base_delay == 0.0:
            self._rate_limit_base_delay = 0.0
        else:
            self._rate_limit_base_delay = max(1.5, self._retry_base_delay * 3.0)
        self._adaptive_sleep = 0.0

    def __enter__(self) -> Self:
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        self.close()

    def close(self) -> None:
        if self._session is not None:
            self._session.close()
            self._session = None

    def sleep_between_batches(
        self,
        sleep_sec: float,
        batch_delay_sec: float | None = None,
    ) -> None:
        """在连续卡池或链接之间执行统一正向抖动等待（若连接池曾触发限流，同步套用自适应降速）。"""
        base = resolve_batch_delay(sleep_sec, batch_delay_sec)
        if base <= 0:
            return
        waited = jitter_delay(max(base, self._adaptive_sleep))
        if waited > 0:
            time.sleep(waited)

    def _transport(self) -> Callable[..., Any]:
        if self._injected_get is not None:
            return self._injected_get
        if self._session is None:
            self._session = requests.Session()
        return self._session.get

    def _request_page(
        self,
        url: str,
        *,
        params: dict[str, str],
        headers: dict[str, str],
        on_rate_limit: Callable[[int, float], None] | None = None,
    ) -> Any:
        get = self._transport()
        delay = self._retry_base_delay
        for attempt in range(self._max_retries):
            try:
                resp = get(url, params=params, headers=headers, timeout=self._timeout)
            except (requests.ConnectionError, requests.Timeout, TimeoutError):
                pass
            except (requests.RequestException, ValueError, TypeError):
                break
            else:
                status = getattr(resp, "status_code", None)
                if type(status) is not int:
                    raise GachaApiError("破幕记录接口状态码异常")
                is_rate_limited = status == 429
                if 200 <= status < 300:
                    try:
                        peek = resp.json()
                    except Exception:
                        peek = None
                    if not _is_busy_payload(peek):
                        return resp
                    is_rate_limited = True
                elif not is_rate_limited and not 500 <= status < 600:
                    raise GachaApiError(f"破幕记录接口返回异常（HTTP {status}）")

                if is_rate_limited:
                    if self._rate_limit_base_delay > 0:
                        self._adaptive_sleep = max(self._adaptive_sleep, 0.65)
                    if attempt + 1 >= self._max_retries:
                        raise GachaApiError("官方破幕记录接口触发限流，请稍后再试")
                    wait = 0.0
                    if self._rate_limit_base_delay > 0:
                        retry_after = _retry_after_seconds(resp)
                        raw_wait = (
                            retry_after
                            if retry_after is not None
                            else min(15.0, self._rate_limit_base_delay * (attempt + 1))
                        )
                        wait = min(18.0, jitter_delay(raw_wait, low=1.0, high=1.25))
                    if on_rate_limit is not None:
                        on_rate_limit(attempt + 1, wait)
                    if wait > 0:
                        time.sleep(wait)
                    continue
            if attempt + 1 < self._max_retries and delay > 0:
                time.sleep(delay)
                delay *= 2
        raise GachaApiError("拉取破幕记录失败或超时，请检查网络")

    def exchange_redirect_info(
        self,
        redirect_url: str,
        *,
        allow_redirects: bool | None = None,
        empty_token_message: str = "获取破幕记录令牌失败，请在游戏内打开一次『破幕记录』后再试",
    ) -> tuple[str, str]:
        kwargs: dict[str, Any] = {"timeout": self._timeout}
        if allow_redirects is not None:
            kwargs["allow_redirects"] = allow_redirects
        resp = None
        try:
            resp = self._transport()(redirect_url, **kwargs)
        except requests.RequestException:
            pass
        if resp is None:
            raise GachaApiError("无法连接破幕记录服务（gacha redirect）")
        headers = getattr(resp, "headers", None) or {}
        if str(headers.get("content-type", "")).startswith("application/json"):
            raise GachaApiError("破幕记录服务返回错误，请重新登录后再试")
        html_body = getattr(resp, "text", "") or ""
        token = extract_access_token(html_body)
        if not token:
            err_msg = _redirect_error_message(resp)
            raise GachaApiError(err_msg or empty_token_message)
        expected_host = (urlsplit(redirect_url).hostname or "").lower()
        list_path = extract_list_path(html_body, expected_host=expected_host)
        return token, list_path

    def exchange_redirect_token(
        self,
        redirect_url: str,
        *,
        allow_redirects: bool | None = None,
        empty_token_message: str = "获取破幕记录令牌失败，请在游戏内打开一次『破幕记录』后再试",
    ) -> str:
        token, _ = self.exchange_redirect_info(
            redirect_url,
            allow_redirects=allow_redirects,
            empty_token_message=empty_token_message,
        )
        return token

    def fetch_paginated_records(
        self,
        *,
        host: str,
        access_token: str,
        resolve_pool_id: Callable[[str], str],
        initial_pool_id: str = "",
        list_path: str = GACHA_LIST_PATH,
        referer: str | None = None,
        sleep_sec: float = DEFAULT_PAGE_DELAY_SEC,
        max_pages: int = 1000,
        progress_cb: ProgressCallback | None = None,
    ) -> tuple[str, list[dict[str, Any]]]:
        """游标分页拉取单池全量记录，返回 (识别后的 pool_id, 记录列表)。"""
        if type(max_pages) is not int or max_pages < 1 or not isfinite(sleep_sec) or sleep_sec < 0:
            raise GachaApiError("分页参数无效")
        safe_path = list_path if isinstance(list_path, str) and list_path.startswith("/") else GACHA_LIST_PATH
        list_url = f"https://{host}{safe_path}"
        headers = {"Authorization": f"Bearer {access_token}"}
        if referer:
            headers["Referer"] = referer

        detected_pool = initial_pool_id
        rows: list[dict[str, Any]] = []
        seen_cursors: set[str] = set()
        cursor = ""

        for page in range(1, max_pages + 1):
            params = {
                "page": str(page),
                "cursor": cursor,
                "t": str(time.time_ns() // 1_000_000),
            }

            def _notify_rate_limit(retry_no: int, wait_s: float) -> None:
                pname_now = pool_label(detected_pool)
                pct_now = 20 + 75 * max(0, page - 1) // (max(0, page - 1) + 3)
                emit_progress(
                    progress_cb,
                    percent=pct_now,
                    stage="等待限流冷却",
                    detail=f"{pname_now}：第 {page} 页触发官方限流，{wait_s:.1f}s 后第 {retry_no} 次重试",
                    pool_id=detected_pool,
                    pool_name=pname_now,
                    pool_index=1,
                    pool_total=1,
                    page=page,
                    fetched=len(rows),
                )

            resp = self._request_page(
                list_url,
                params=params,
                headers=headers,
                on_rate_limit=_notify_rate_limit if progress_cb is not None else None,
            )
            got, next_cursor = _parse_page_response(resp)
            done = not next_cursor
            if not got and (page > 1 or not done):
                raise GachaApiError("分页意外中断")
            if next_cursor in seen_cursors:
                raise GachaApiError("分页游标重复")
            if not done and page >= max_pages:
                raise GachaApiError("破幕记录页数异常")

            for item in got:
                if str(item.get("level")) not in _VALID_LEVELS:
                    raise GachaApiError("官方记录星级异常")
                pool_type_name = str(item.get("pool_type_name") or "")
                pid = resolve_pool_id(pool_type_name)
                detected_pool = pid
                rows.append(
                    {
                        "pool_id": pid,
                        "pool_type_name": pool_type_name,
                        "item_name": str(item.get("item_name") or ""),
                        "item_type_name": str(item.get("item_type_name") or ""),
                        "date": str(item.get("date") or ""),
                        "level": int(item.get("level") or 0),
                        "seen_order": len(rows),
                    }
                )
            pname = pool_label(detected_pool)
            percent = 100 if done else 20 + 75 * page // (page + 3)
            emit_progress(
                progress_cb,
                percent=percent,
                stage="拉取卡池记录",
                detail=f"{pname}：第 {page} 页，已获取 {len(rows)} 条",
                pool_id=detected_pool,
                pool_name=pname,
                pool_index=1,
                pool_total=1,
                page=page,
                fetched=len(rows),
            )
            if done:
                return detected_pool, rows
            seen_cursors.add(next_cursor)
            cursor = next_cursor
            if sleep_sec > 0:
                time.sleep(jitter_delay(max(sleep_sec, self._adaptive_sleep)))
        raise GachaApiError("破幕记录页数异常")
