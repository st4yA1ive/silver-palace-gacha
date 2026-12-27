# -*- coding: utf-8 -*-
"""同步应用服务层：统一同步/异步编排、并发串行保护、零写预览与非敏感异步任务表。"""
from __future__ import annotations

import inspect
import sqlite3
import threading
import time
import uuid
from collections import OrderedDict
from collections.abc import Callable
from copy import deepcopy
from typing import Any

from . import he_sdk
from .backup import BackupManager
from .constants import POOLS
from .gacha_client import ProgressCallback
from .security import parse_int
from .store import Row, Store

_PROGRESS_KEYS: tuple[str, ...] = (
    "percent",
    "stage",
    "detail",
    "pool_id",
    "pool_name",
    "pool_index",
    "pool_total",
    "page",
    "fetched",
)


def _supports_kwarg(fn: Callable[..., Any], name: str) -> bool:
    try:
        params = inspect.signature(fn).parameters
    except (TypeError, ValueError):
        return False
    if name in params:
        return params[name].kind in (
            inspect.Parameter.POSITIONAL_OR_KEYWORD,
            inspect.Parameter.KEYWORD_ONLY,
        )
    return any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values())


def try_backup(
    backups: BackupManager | None,
    store: Store,
    account_id: int,
    *,
    kind: str = "auto",
    reason: str = "sync",
) -> Row | None:
    if backups is None or not backups.enabled:
        return None
    try:
        return backups.create_backup(store, account_id, kind=kind, reason=reason)
    except Exception:
        return {"error": "自动备份失败"}


class SyncJobManager:
    """线程安全内存态异步同步任务表（仅存非敏感进度与结果，保留最近 20 个并超时清理）。"""

    def __init__(self, *, max_jobs: int = 20, ttl_seconds: float = 1800.0) -> None:
        self._lock = threading.Lock()
        self._jobs: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._max_jobs = max(1, int(max_jobs))
        self._ttl = float(ttl_seconds)

    def _prune_locked(self, now_mono: float) -> None:
        expired = [
            jid
            for jid, entry in self._jobs.items()
            if entry["job"]["status"] in ("done", "error")
            and (now_mono - entry["updated_mono"]) > self._ttl
        ]
        for jid in expired:
            self._jobs.pop(jid, None)
        while len(self._jobs) > self._max_jobs:
            victim = next(
                (jid for jid, entry in self._jobs.items() if entry["job"]["status"] in ("done", "error")),
                next(iter(self._jobs)),
            )
            self._jobs.pop(victim, None)

    def create(self, kind: str) -> str:
        job_id = uuid.uuid4().hex
        now_mono = time.monotonic()
        now_wall = round(time.time(), 3)
        job: Row = {
            "job_id": job_id,
            "kind": str(kind),
            "status": "running",
            "percent": 0,
            "stage": "准备同步",
            "detail": "正在启动同步任务",
            "pool_id": "",
            "pool_name": "",
            "pool_index": 0,
            "pool_total": 0,
            "page": 0,
            "fetched": 0,
            "result": None,
            "error": None,
            "created_at": now_wall,
            "updated_at": now_wall,
        }
        with self._lock:
            self._jobs[job_id] = {"job": job, "updated_mono": now_mono}
            self._prune_locked(now_mono)
        return job_id

    def update(self, job_id: str, progress: Row) -> None:
        if not isinstance(progress, dict):
            return
        now_mono = time.monotonic()
        now_wall = round(time.time(), 3)
        with self._lock:
            entry = self._jobs.get(job_id)
            if entry is None or entry["job"]["status"] != "running":
                return
            job = entry["job"]
            for key in _PROGRESS_KEYS:
                if key not in progress:
                    continue
                val = progress[key]
                if key == "percent":
                    job[key] = max(int(job[key]), max(0, min(100, int(val))))
                elif key in ("pool_index", "pool_total", "page", "fetched"):
                    job[key] = max(0, int(val))
                else:
                    job[key] = str(val)
            job["updated_at"] = now_wall
            entry["updated_mono"] = now_mono

    def finish(self, job_id: str, result: Row, detail: str | None = None) -> None:
        now_mono = time.monotonic()
        now_wall = round(time.time(), 3)
        with self._lock:
            entry = self._jobs.get(job_id)
            if entry is None:
                return
            job = entry["job"]
            job["status"] = "done"
            job["percent"] = 100
            job["stage"] = "同步完成"
            if detail is not None:
                job["detail"] = str(detail)
            job["result"] = result
            job["error"] = None
            job["updated_at"] = now_wall
            entry["updated_mono"] = now_mono

    def fail(self, job_id: str, message: str) -> None:
        now_mono = time.monotonic()
        now_wall = round(time.time(), 3)
        with self._lock:
            entry = self._jobs.get(job_id)
            if entry is None:
                return
            job = entry["job"]
            job["status"] = "error"
            job["stage"] = "同步失败"
            job["detail"] = str(message)
            job["error"] = str(message)
            job["result"] = None
            job["updated_at"] = now_wall
            entry["updated_mono"] = now_mono

    def get(self, job_id: str) -> Row | None:
        now_mono = time.monotonic()
        with self._lock:
            self._prune_locked(now_mono)
            entry = self._jobs.get(job_id)
            if entry is None:
                return None
            return deepcopy(entry["job"])


class SyncService:
    """统一编排 HeSDK / URL 的同步与异步拉取、并发互斥、零写预览、入库与自动备份。"""

    def __init__(self, store: Store, backups: BackupManager) -> None:
        self._store = store
        self._backups = backups
        self._sync_lock = threading.Lock()

    def _find_account(self, uid: str, region: str) -> Row | None:
        for acc in self._store.accounts():
            if acc["uid"] == uid and acc["region"] == region:
                return acc
        return None

    def _save_records(
        self,
        account_id: int | None,
        uid: Any,
        region: Any,
        records: list[Row],
        *,
        preview: bool,
    ) -> tuple[Row, Row, Row | None]:
        uid_str = str(uid or "").strip()
        region_str = str(region or "cn").strip() or "cn"

        if account_id is not None:
            account = self._store.account(account_id)
            merged = self._store.merge(account["id"], records, preview=preview)
            backup = (
                try_backup(self._backups, self._store, account["id"], kind="auto", reason="sync")
                if not preview and merged.get("added", 0) > 0
                else None
            )
            return account, merged, backup

        if not uid_str:
            raise ValueError("缺少 account_id，且同步结果未提供角色 UID")

        existing = self._find_account(uid_str, region_str)
        if existing is None and preview:
            # 预览新账号时在临时内存库中试算，绝不向正式库写入孤儿账号。
            scratch = Store(":memory:")
            try:
                temp_acc = scratch.save_account({"uid": uid_str, "region": region_str, "note": ""})
                merged = scratch.merge(temp_acc["id"], records, preview=True)
                return dict(temp_acc, id=None), merged, None
            finally:
                scratch.close()

        with self._store.transaction():
            account = self._find_account(uid_str, region_str)
            if account is None:
                try:
                    account = self._store.save_account({"uid": uid_str, "region": region_str, "note": ""})
                except sqlite3.IntegrityError:
                    account = self._find_account(uid_str, region_str)
                    if account is None:
                        raise
            merged = self._store.merge(account["id"], records, preview=preview)
        backup = (
            try_backup(self._backups, self._store, account["id"], kind="auto", reason="sync")
            if not preview and merged.get("added", 0) > 0
            else None
        )
        return account, merged, backup

    def prepare_hesdk(
        self,
        body: Row,
        sync_fn: Callable[..., Row],
        *,
        verify_account: bool = False,
    ) -> Callable[[ProgressCallback | None], Row]:
        he_sdk.require_consent(body.get("consent", False))
        preview = body.get("preview", False)
        if type(preview) is not bool:
            raise ValueError("preview 必须是布尔值")
        game_root = body.get("game_root")
        if game_root is not None and not isinstance(game_root, str):
            raise ValueError("game_root 应为字符串")
        region = body.get("region")
        if region is not None and not isinstance(region, str):
            raise ValueError("region 应为字符串")
        account_id = body.get("account_id")
        if account_id is not None:
            account_id = parse_int(account_id, low=1)
            if verify_account:
                self._store.account(account_id)

        def _execute(progress_cb: ProgressCallback | None = None) -> Row:
            with self._sync_lock:
                kwargs: dict[str, Any] = {"consent": True, "game_root": game_root}
                if region is not None and _supports_kwarg(sync_fn, "region"):
                    kwargs["region"] = region
                if progress_cb is not None and _supports_kwarg(sync_fn, "progress_cb"):
                    kwargs["progress_cb"] = progress_cb
                res = sync_fn(**kwargs)
                if progress_cb is not None:
                    progress_cb(
                        {
                            "percent": 95,
                            "stage": "写入本地档案",
                            "detail": "正在去重合并并写入本地数据库",
                        }
                    )
                session_info = res.get("session") or {}
                pools_dict = res.get("pools") or {}
                errors = list(res.get("errors") or [])
                if not pools_dict and errors:
                    raise he_sdk.SessionError("全部卡池同步失败：" + "；".join(errors[:2]))
                records = [row for pool_rows in pools_dict.values() for row in pool_rows]
                account, merged, backup = self._save_records(
                    account_id,
                    session_info.get("role_id"),
                    session_info.get("region", "cn"),
                    records,
                    preview=preview,
                )
                return {
                    "account": account,
                    "session": session_info,
                    "merge": merged,
                    "errors": errors,
                    "partial": bool(errors),
                    "backup": backup,
                }

        return _execute

    def prepare_url(
        self,
        body: Row,
        fetch_fn: Callable[..., Row],
        *,
        verify_account: bool = False,
    ) -> Callable[[ProgressCallback | None], Row]:
        preview = body.get("preview", False)
        if type(preview) is not bool:
            raise ValueError("preview 必须是布尔值")
        raw = (
            body.get("urls")
            if body.get("urls") is not None
            else (body.get("url") if body.get("url") is not None else body.get("text"))
        )
        if not raw or not isinstance(raw, (str, list)):
            raise ValueError("请提供 url、urls 或 text")
        if isinstance(raw, list) and not all(isinstance(x, str) for x in raw):
            raise ValueError("urls 项应为字符串")
        pool_override = body.get("pool_id")
        if pool_override is not None:
            pool_override = str(pool_override)
            if pool_override not in POOLS:
                raise ValueError("未知卡池")
        account_id = body.get("account_id")
        if account_id is not None:
            account_id = parse_int(account_id, low=1)
            if verify_account:
                self._store.account(account_id)

        def _execute(progress_cb: ProgressCallback | None = None) -> Row:
            with self._sync_lock:
                kwargs: dict[str, Any] = {"pool_id_override": pool_override}
                if progress_cb is not None and _supports_kwarg(fetch_fn, "progress_cb"):
                    kwargs["progress_cb"] = progress_cb
                res = fetch_fn(raw, **kwargs)
                if progress_cb is not None:
                    progress_cb(
                        {
                            "percent": 95,
                            "stage": "写入本地档案",
                            "detail": "正在去重合并并写入本地数据库",
                        }
                    )
                meta = res.get("meta") or {}
                errors = list(res.get("errors") or [])
                succeeded_urls = res.get("succeeded_urls")
                if succeeded_urls == 0 and errors:
                    raise RuntimeError("全部链接拉取失败：" + "；".join(errors[:2]))
                account, merged, backup = self._save_records(
                    account_id,
                    meta.get("role_id"),
                    meta.get("region", "cn"),
                    res.get("records") or [],
                    preview=preview,
                )
                return {
                    "account": account,
                    "url_count": res.get("url_count", 0),
                    "meta": meta,
                    "merge": merged,
                    "errors": errors,
                    "partial": bool(errors),
                    "backup": backup,
                }

        return _execute

    def run_async(
        self,
        jobs: SyncJobManager,
        kind: str,
        operation: Callable[[ProgressCallback | None], Row],
    ) -> str:
        job_id = jobs.create(kind)

        def _worker() -> None:
            try:
                result = operation(lambda evt: jobs.update(job_id, evt))
                merged = result["merge"]
                errors = result.get("errors") or []
                prefix = f"部分同步完成（{len(errors)} 项失败）" if errors else "同步完成"
                jobs.finish(
                    job_id,
                    result,
                    detail=f"{prefix}：新增 {merged['added']} 条，重复 {merged['duplicates']} 条",
                )
            except Exception as exc:
                jobs.fail(job_id, str(exc) or "同步失败")

        threading.Thread(target=_worker, name=f"sync-{kind}-{job_id[:8]}", daemon=True).start()
        return job_id
