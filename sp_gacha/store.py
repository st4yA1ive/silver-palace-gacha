# -*- coding: utf-8 -*-
"""SQLite 多账号档案存储：WAL 并发保护、显式事务、同秒多重集合并、窗口截断与 SQL 级分页。"""
from __future__ import annotations

import calendar
import sqlite3
from collections import Counter, defaultdict
from collections.abc import Iterable, Iterator, Mapping
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import RLock
from typing import Any

from .constants import (
    LAUNCH,
    LEGACY_CHAR_KEY_MIGRATION,
    LEVELS,
    POOLS,
    normalize_name,
    normalize_type,
)
from .security import parse_int

Row = dict[str, Any]
_CN_TZ = timezone(timedelta(hours=8))

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS accounts(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL,
    region TEXT NOT NULL,
    note TEXT NOT NULL,
    last_sync TEXT,
    UNIQUE(uid, region)
);
CREATE TABLE IF NOT EXISTS pulls(
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts ON DELETE CASCADE,
    pool_id TEXT NOT NULL,
    pulled_at TEXT NOT NULL,
    item_type TEXT NOT NULL,
    item_name TEXT NOT NULL,
    item_key TEXT NOT NULL,
    raw_name TEXT NOT NULL,
    rarity INTEGER NOT NULL,
    is_up INTEGER NOT NULL,
    level INTEGER NOT NULL,
    seen_order INTEGER NOT NULL,
    occ INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS timeline ON pulls(account_id, pulled_at, seen_order);
CREATE TABLE IF NOT EXISTS boundaries(
    account_id INTEGER NOT NULL REFERENCES accounts ON DELETE CASCADE,
    pool_id TEXT NOT NULL,
    first_date TEXT NOT NULL,
    lower_bound INTEGER NOT NULL,
    PRIMARY KEY(account_id, pool_id)
);
"""


def now() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def flag(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    if text in ("1", "true"):
        return True
    if text in ("0", "false"):
        return False
    raise ValueError("非法布尔值")


def _normalize_timestamp(value: Any) -> str:
    if not isinstance(value, str) or len(value) < 16:
        raise ValueError("时间无效")
    dt = datetime.fromisoformat(value)
    if dt.tzinfo:
        dt = dt.astimezone(_CN_TZ).replace(tzinfo=None)
    if dt.microsecond:
        raise ValueError("时间精度应为秒")
    return dt.isoformat(" ")


def window_start(as_of: str) -> str:
    dt = datetime.fromisoformat(as_of)
    year = dt.year - (dt.month <= 6)
    month = (dt.month + 5) % 12 + 1
    day = min(dt.day, calendar.monthrange(year, month)[1])
    return dt.replace(year=year, month=month, day=day, tzinfo=None).isoformat(
        " ", timespec="seconds"
    )


def parse_record(raw: Mapping[str, Any]) -> Row:
    if not isinstance(raw, Mapping):
        raise ValueError("记录应为对象")
    pid = str(raw.get("pool_id", ""))
    name = raw.get("raw_name") or raw.get("item_name")
    if pid not in POOLS or not isinstance(name, str) or not name.strip():
        raise ValueError("卡池或名称无效")
    level, stars, up = (raw.get(k) for k in ("level", "rarity", "is_up"))
    if level in (None, ""):
        level = LEVELS.index((int(str(stars)), flag(up) if up not in (None, "") else False))
    if str(level) not in ("0", "1", "2", "3", "4"):
        raise ValueError("level 无效")
    level_int = int(level)
    rarity, is_up = LEVELS[level_int]
    if (
        (stars not in (None, "") and str(stars) != str(rarity))
        or (up not in (None, "") and flag(up) != is_up)
        or (is_up and not POOLS[pid].off)
    ):
        raise ValueError("星级、UP 与卡池冲突")
    raw_type = raw.get("item_type") or raw.get("item_type_name") or (
        "动机" if rarity == 3 or pid in ("1002", "3001") else "角色"
    )
    if not isinstance(raw_type, str):
        raise ValueError("类型无效")
    cn, key = normalize_name(name)
    order_raw = raw.get("seen_order")
    order = None if order_raw in (None, "") else int(str(order_raw))
    if order is not None and abs(order) > 2**53:
        raise ValueError("同秒位置无效")
    occ_raw = raw.get("occ")
    occ: int | None = None
    if occ_raw not in (None, ""):
        occ = int(str(occ_raw))
        if not 1 <= occ <= 2**53:
            raise ValueError("重复序号无效")
    return {
        "pool_id": pid,
        "pulled_at": _normalize_timestamp(raw.get("pulled_at") or raw.get("date")),
        "item_type": normalize_type(raw_type),
        "item_name": cn,
        "item_key": key,
        "raw_name": name,
        "rarity": rarity,
        "is_up": is_up,
        "level": level_int,
        "seen_order": order,
        "occ": occ,
    }


def _group_by_second(rows: Iterable[Row]) -> dict[tuple[str, str], list[Row]]:
    groups: dict[tuple[str, str], list[Row]] = defaultdict(list)
    for row in rows:
        groups[(row["pool_id"], row["pulled_at"])].append(row)
    return groups


def _multiset_key(row: Mapping[str, Any]) -> tuple[str, str, int]:
    return (row["item_key"], row["item_type"], int(row["level"]))


class Store:
    """线程安全的本地 SQLite 抽卡归档存储。"""

    def __init__(self, path: str | Path = ":memory:") -> None:
        self.path = str(path)
        self.lock = RLock()
        self.db = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        is_memory = self.path == ":memory:" or self.path.startswith("file::memory:")
        pragmas = [
            "PRAGMA foreign_keys=ON;",
            "PRAGMA busy_timeout=5000;",
            "PRAGMA temp_store=MEMORY;",
        ]
        if not is_memory:
            pragmas.append("PRAGMA journal_mode=WAL;")
        self.db.executescript("\n".join(pragmas) + "\n" + _SCHEMA_SQL)
        self._migrate_legacy_keys()
        self.upgrade_unknown_keys()
        self._ensure_unique_occ_index()

    def _migrate_legacy_keys(self) -> None:
        """幂等迁移早期拼音角色 item_key 为游戏客户端原生 4 位角色 ID。"""
        with self.transaction():
            for legacy_key, native_id in LEGACY_CHAR_KEY_MIGRATION.items():
                self.db.execute(
                    "UPDATE pulls SET item_key=? WHERE item_type='角色' AND item_key=?",
                    (native_id, legacy_key),
                )

    def upgrade_unknown_keys(self) -> int:
        """目录热更后，将历史暂存的 name:xxx 未知条目自动升级为最新官方原生 ID（零重号）。"""
        upgraded = 0
        with self.transaction():
            rows = self.db.execute(
                "SELECT id, account_id, pool_id, pulled_at, item_type, item_name, raw_name, level, occ "
                "FROM pulls WHERE item_key LIKE 'name:%'"
            ).fetchall()
            for r in rows:
                cn, new_key = normalize_name(str(r["raw_name"] or r["item_name"] or ""))
                if new_key.startswith("name:"):
                    continue
                target_occ = int(r["occ"])
                while self.db.execute(
                    "SELECT 1 FROM pulls WHERE account_id=? AND pool_id=? AND pulled_at=? "
                    "AND item_type=? AND item_key=? AND level=? AND occ=? AND id<>?",
                    (
                        r["account_id"],
                        r["pool_id"],
                        r["pulled_at"],
                        r["item_type"],
                        new_key,
                        r["level"],
                        target_occ,
                        r["id"],
                    ),
                ).fetchone():
                    target_occ += 1
                self.db.execute(
                    "UPDATE pulls SET item_name=?, item_key=?, occ=? WHERE id=?",
                    (cn, new_key, target_occ, r["id"]),
                )
                upgraded += 1
        return upgraded

    def _ensure_unique_occ_index(self) -> None:
        """建立 pulls 唯一索引；若历史脏库存在同秒重号，先安全顺延 occ 再建索引，绝不阻塞启动。"""
        ddl = (
            "CREATE UNIQUE INDEX IF NOT EXISTS pulls_unique_occ "
            "ON pulls(account_id, pool_id, pulled_at, item_type, item_key, level, occ)"
        )
        try:
            self.db.execute(ddl)
        except sqlite3.IntegrityError:
            with self.transaction():
                groups = self.db.execute(
                    """SELECT account_id, pool_id, pulled_at, item_type, item_key, level
                       FROM pulls
                       GROUP BY account_id, pool_id, pulled_at, item_type, item_key, level, occ
                       HAVING COUNT(*) > 1"""
                ).fetchall()
                for g in groups:
                    rows = self.db.execute(
                        """SELECT id, occ FROM pulls
                           WHERE account_id=? AND pool_id=? AND pulled_at=?
                             AND item_type=? AND item_key=? AND level=?
                           ORDER BY seen_order ASC, id ASC""",
                        tuple(g),
                    ).fetchall()
                    used: set[int] = set()
                    next_occ = max((int(r["occ"]) for r in rows), default=0) + 1
                    for r in rows:
                        cur_occ = int(r["occ"])
                        if cur_occ not in used:
                            used.add(cur_occ)
                            continue
                        while next_occ in used:
                            next_occ += 1
                        self.db.execute("UPDATE pulls SET occ=? WHERE id=?", (next_occ, r["id"]))
                        used.add(next_occ)
                        next_occ += 1
            self.db.execute(ddl)

    @contextmanager
    def transaction(self) -> Iterator[None]:
        """可重入显式写事务（BEGIN IMMEDIATE），避免并发写锁升级冲突并保证原子回滚。"""
        with self.lock:
            if self.db.in_transaction:
                yield
                return
            self.db.execute("BEGIN IMMEDIATE")
            try:
                yield
                self.db.commit()
            except BaseException:
                self.db.rollback()
                raise

    def close(self) -> None:
        with self.lock:
            self.db.close()

    def accounts(self) -> list[Row]:
        with self.lock:
            return [dict(r) for r in self.db.execute("SELECT * FROM accounts ORDER BY id")]

    def account(self, aid: int) -> Row:
        with self.lock:
            row = self.db.execute("SELECT * FROM accounts WHERE id=?", (aid,)).fetchone()
            if not row:
                raise KeyError("账号不存在")
            return dict(row)

    def save_account(self, fields: Mapping[str, Any], aid: int | None = None) -> Row:
        with self.transaction():
            info: Row = self.account(aid) if aid is not None else {"region": "cn", "note": ""}
            if not fields or set(fields.keys()) - {"uid", "region", "note"}:
                raise ValueError("账号字段无效")
            info.update(fields)
            if not all(isinstance(info.get(k), str) for k in ("uid", "region", "note")):
                raise ValueError("账号字段应为字符串")
            args = (info["uid"].strip(), info["region"].strip(), info["note"])
            if not all(args[:2]):
                raise ValueError("缺少账号或区服")
            if aid is None:
                cur = self.db.execute(
                    "INSERT INTO accounts(uid, region, note) VALUES(?, ?, ?)", args
                )
                aid = int(cur.lastrowid)
            else:
                self.db.execute(
                    "UPDATE accounts SET uid=?, region=?, note=? WHERE id=?", (*args, aid)
                )
            return self.account(aid)

    def delete_account(self, aid: int) -> None:
        with self.transaction():
            if not self.db.execute("DELETE FROM accounts WHERE id=?", (aid,)).rowcount:
                raise KeyError("账号不存在")

    def snapshot(self, aid: int) -> tuple[Row, list[Row], dict[str, bool]]:
        with self.lock:
            account = self.account(aid)
            rows = [
                dict(r)
                for r in self.db.execute(
                    "SELECT * FROM pulls WHERE account_id=? ORDER BY pulled_at, seen_order DESC, id",
                    (aid,),
                )
            ]
            for row in rows:
                row["is_up"] = bool(row["is_up"])
            bounds = {
                r[0]: bool(r[1])
                for r in self.db.execute(
                    "SELECT pool_id, lower_bound FROM boundaries WHERE account_id=?", (aid,)
                )
            }
            return account, rows, bounds

    def query_pulls(self, aid: int, query: Mapping[str, Any]) -> Row:
        """SQL 级筛选、计数与分页（最新在前，与 snapshot 逆序一致）。"""
        page = parse_int(query.get("page", 1), low=1)
        page_size = parse_int(query.get("page_size", 50), low=1, high=500)
        clauses = ["account_id=?"]
        args: list[Any] = [aid]
        if "pool" in query:
            pool_val = str(query["pool"])
            if pool_val not in POOLS:
                raise ValueError("未知池")
            clauses.append("pool_id=?")
            args.append(pool_val)
        for key, lo, hi in (("level", 0, 4), ("rarity", 3, 5)):
            if key in query:
                clauses.append(f"{key}=?")
                args.append(parse_int(query[key], low=lo, high=hi))
        if "is_up" in query:
            clauses.append("is_up=?")
            args.append(int(flag(query["is_up"])))
        where_sql = " WHERE " + " AND ".join(clauses)
        offset = (page - 1) * page_size
        with self.lock:
            self.account(aid)
            total = int(
                self.db.execute("SELECT COUNT(*) FROM pulls" + where_sql, args).fetchone()[0]
            )
            sql = (
                "SELECT * FROM pulls"
                + where_sql
                + " ORDER BY pulled_at DESC, seen_order ASC, id DESC LIMIT ? OFFSET ?"
            )
            items = [
                dict(r) | {"is_up": bool(r["is_up"])}
                for r in self.db.execute(sql, (*args, page_size, offset))
            ]
        return {"total": total, "page": page, "page_size": page_size, "items": items}

    def merge(
        self,
        aid: int,
        records: Iterable[Mapping[str, Any]],
        *,
        preview: bool = False,
        uid: str | None = None,
        region: str | None = None,
        bounds: Mapping[str, Any] | None = None,
        as_of: str | None = None,
    ) -> Row:
        if type(preview) is not bool:
            raise ValueError("preview 必须是布尔值")
        incoming = _group_by_second(parse_record(r) for r in records)
        cutoff = window_start(as_of or now())
        result: Row = {"added": 0, "duplicates": 0, "conflicts": 0, "preview": preview}
        ctx = self.lock if preview else self.transaction()
        with ctx:
            account, rows, previous = self.snapshot(aid)
            if uid and str(uid) != account["uid"]:
                raise ValueError("UID 不匹配")
            if region and str(region).strip() != account["region"]:
                raise ValueError("区服不匹配")
            existing = _group_by_second(rows)
            first: dict[str, str] = {}
            for (pid, date), batch in incoming.items():
                first[pid] = min(first.get(pid, date), date)
                self._merge_second(aid, existing[(pid, date)], batch, result)
            for pid, date in first.items():
                old_first = next((r["pulled_at"] for r in rows if r["pool_id"] == pid), None)
                truncated = flag((bounds or {}).get(pid, cutoff > LAUNCH and date >= cutoff))
                if old_first and old_first < date:
                    continue
                if old_first == date:
                    truncated = previous.get(pid, False) and truncated
                previous[pid] = truncated
                if not preview:
                    self.db.execute(
                        "INSERT OR REPLACE INTO boundaries(account_id, pool_id, first_date, lower_bound) "
                        "VALUES(?, ?, ?, ?)",
                        (aid, pid, date, int(truncated)),
                    )
            if incoming and not preview:
                self.db.execute("UPDATE accounts SET last_sync=? WHERE id=?", (now(), aid))
            return dict(result, lower_bound=previous)

    def _merge_second(self, aid: int, old: list[Row], batch: list[Row], result: Row) -> None:
        positions = [r["seen_order"] for r in batch]
        explicit = None not in positions
        if explicit:
            if len(set(positions)) != len(batch):
                raise ValueError("同秒位置重复")
            batch.sort(key=lambda r: -int(r["seen_order"]))
        counts: Counter[tuple[str, str, int]] = Counter()
        pending = {(_multiset_key(r), r["occ"]): r for r in old}
        for row in reversed(batch):
            key = _multiset_key(row)
            counts[key] += 1
            row["occ"] = row["occ"] or counts[key]
        keys = [(_multiset_key(r), r["occ"]) for r in batch]
        if len(set(keys)) != len(keys):
            raise ValueError("重复序号冲突")
        matches = [pending.get(k) for k in keys]
        added = matches.count(None)
        complete = len(batch) - added == len(old)
        result["added"] += added
        result["duplicates"] += len(batch) - added
        result["conflicts"] += int(not complete)
        if result["preview"] or not added:
            return
        floor = min((int(r["seen_order"]) for r in old), default=0) - 1
        for index, (row, match) in enumerate(zip(batch, matches)):
            pos = int(row["seen_order"]) if explicit else len(batch) - index - 1
            if match is not None:
                if complete and pos != match["seen_order"]:
                    self.db.execute(
                        "UPDATE pulls SET seen_order=? WHERE id=?", (pos, match["id"])
                    )
                continue
            row["seen_order"] = pos if complete else floor - index
            self.db.execute(
                """INSERT INTO pulls(
                    account_id, pool_id, pulled_at, item_type, item_name, item_key,
                    raw_name, rarity, is_up, level, seen_order, occ
                ) VALUES(
                    :aid, :pool_id, :pulled_at, :item_type, :item_name, :item_key,
                    :raw_name, :rarity, :is_up, :level, :seen_order, :occ
                )""",
                dict(row, aid=aid, is_up=int(bool(row["is_up"]))),
            )
