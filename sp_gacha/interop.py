# -*- coding: utf-8 -*-
"""多格式离线互导：native v1 JSON、silverpalace-toolkit v1.0/v1.1、archive JSON、通用扁平 JSON 与 CSV。"""
from __future__ import annotations

import csv
import io
import json
from collections.abc import Iterable
from typing import Any

from . import __version__
from .constants import POOLS
from .security import json_bytes
from .store import Row, Store, flag, now

FIELDS: tuple[str, ...] = (
    "pool_id",
    "pulled_at",
    "item_type",
    "item_name",
    "raw_name",
    "level",
    "rarity",
    "is_up",
    "seen_order",
    "occ",
)
DANGEROUS: tuple[str, ...] = ("=", "+", "-", "@", "\t", "\r", "\n", "'")


def _escape_csv(value: Any) -> str:
    text = str(value)
    return "'" + text if text.startswith(DANGEROUS) else text


def _restore_csv(text: str) -> str:
    if text.startswith("'") and text[1:].startswith(DANGEROUS):
        return text[1:]
    return text


def _decode_csv(text: str) -> Row:
    reader = csv.DictReader(io.StringIO(text, newline=""), strict=True)
    if not {"pool_id", "item_name"} <= set(reader.fieldnames or []):
        raise ValueError("CSV 表头无效")
    rows: list[Row] = []
    bounds: dict[str, bool] = {}
    uids: set[str] = set()
    for raw in reader:
        if None in raw or None in raw.values():
            raise ValueError("CSV 列数无效")
        row = {k: _restore_csv(v) for k, v in raw.items()}
        if row.get("uid"):
            uids.add(row["uid"])
        if row.get("lower_bound"):
            bounds[row["pool_id"]] = flag(row["lower_bound"])
        rows.append(row)
    if len(uids) > 1:
        raise ValueError("不能混合账号")
    return {"records": rows, "bounds": bounds, "uid": next(iter(uids), None)}


def _decode_pool_entries(entries: Iterable[tuple[str, Any]]) -> list[Row]:
    rows: list[Row] = []
    seen: set[str] = set()
    for pid, pool in entries:
        if pid not in POOLS or pid in seen or not isinstance(pool, dict) or not isinstance(pool.get("records"), list):
            raise ValueError("卡池格式无效")
        seen.add(pid)
        occurrences: set[tuple[Any, ...]] = set()
        for raw in reversed(pool["records"]):
            if not isinstance(raw, dict):
                raise ValueError("记录应为对象")
            row: Row = {
                "pool_id": pid,
                "date": raw.get("date", raw.get("d")),
                "item_name": raw.get("item_name", raw.get("n")),
                "item_type": raw.get("item_type_name", raw.get("t")),
                "level": raw.get("level", raw.get("l")),
            }
            if "occ" in raw:
                occ = int(str(raw["occ"]))
                if occ < 1:
                    raise ValueError("occ 无效")
                key = (*row.values(), occ)
                if key in occurrences:
                    continue
                occurrences.add(key)
                row["occ"] = occ
            rows.append(row)
    return rows


def decode(data: str | bytes | Row, format: str = "auto") -> tuple[str, Row]:
    if not isinstance(format, str):
        raise ValueError("格式无效")
    if isinstance(data, bytes):
        data = data.decode("utf-8-sig")
    if isinstance(data, str):
        text = data.lstrip("\ufeff")
        if format == "csv" or (format == "auto" and not text.lstrip().startswith(("{", "["))):
            return "csv", _decode_csv(text)
        data = json.loads(text)
    if not isinstance(data, dict):
        raise ValueError("需要 JSON 对象")
    options: Row = {"as_of": data.get("exported_at")}
    if data.get("format") == "native":
        if data.get("version") != 1:
            raise ValueError("未知 native 版本")
        kind = "native"
        acc = data.get("account") if isinstance(data.get("account"), dict) else {}
        region = str(acc.get("region") or "").strip() or None
        options.update(uid=acc.get("uid"), region=region, bounds=data.get("lower_bound", {}))
        rows = data.get("records")
    elif data.get("game") == "silver-palace":
        if data.get("schema_version") not in ("1.0", "1.1"):
            raise ValueError("未知 toolkit 版本")
        kind = "toolkit_v" + str(data["schema_version"])
        pools = [data] if kind == "toolkit_v1.0" else data.get("pools")
        if not isinstance(pools, list):
            raise ValueError("需要卡池数组")
        region = str(data.get("region") or "").strip() or None
        options.update(uid=data.get("uid"), region=region)
        rows = _decode_pool_entries((str(p.get("pool_id")), p) for p in pools if isinstance(p, dict))
        if len(pools) != len([p for p in pools if isinstance(p, dict)]):
            raise ValueError("需要卡池对象数组")
    elif isinstance(data.get("pools"), dict):
        kind = "archive"
        region = str(data.get("region") or "").strip() or None
        options.update(uid=data.get("role_id"), region=region)
        rows = _decode_pool_entries(data["pools"].items())
    elif isinstance(data.get("records"), list):
        kind = "flat_json"
        acc = data.get("account") if isinstance(data.get("account"), dict) else {}
        region = str(acc.get("region") or data.get("region") or "").strip() or None
        options.update(
            uid=acc.get("uid") or acc.get("role_id") or data.get("uid") or data.get("role_id"),
            region=region,
        )
        rows = data.get("records")
    else:
        raise ValueError("未知格式")
    allowed = {"auto", kind, kind.split("_")[0]}
    if not isinstance(rows, list) or format not in allowed:
        raise ValueError("格式不匹配")
    return kind, dict(options, records=rows)


def import_data(
    store: Store,
    aid: int | None,
    data: str | bytes | Row,
    *,
    format: str = "auto",
    preview: bool = False,
) -> Row:
    kind, options = decode(data, format)
    if aid is not None:
        return dict(format=kind, **store.merge(aid, preview=preview, **options))

    uid_str = str(options.get("uid") or "").strip() or "local"
    region_str = str(options.get("region") or "cn").strip() or "cn"
    existing = next(
        (acc for acc in store.accounts() if acc["uid"] == uid_str and acc["region"] == region_str),
        None,
    )
    if existing is not None:
        merged = store.merge(existing["id"], preview=preview, **options)
        return dict(format=kind, account=existing, **merged)

    if preview:
        scratch = Store(":memory:")
        try:
            temp_acc = scratch.save_account({"uid": uid_str, "region": region_str, "note": "导入档案"})
            merged = scratch.merge(temp_acc["id"], preview=True, **options)
            return dict(format=kind, account=dict(temp_acc, id=None), **merged)
        finally:
            scratch.close()

    with store.transaction():
        account = next(
            (acc for acc in store.accounts() if acc["uid"] == uid_str and acc["region"] == region_str),
            None,
        )
        if account is None:
            account = store.save_account({"uid": uid_str, "region": region_str, "note": "导入档案"})
        merged = store.merge(account["id"], preview=False, **options)
    return dict(format=kind, account=account, **merged)


def _build_toolkit_v11(account: Row, rows: list[Row], stamp: str) -> Row:
    pools: list[Row] = []
    for pid, p in POOLS.items():
        records = [
            {
                "date": r["pulled_at"],
                "pool_type_name": p.name,
                "item_type_name": r["item_type"],
                "item_name": r["item_name"],
                "level": r["level"],
                "occ": r["occ"],
            }
            for r in reversed(rows)
            if r["pool_id"] == pid
        ]
        if records:
            pools.append(
                {
                    "pool_id": int(pid),
                    "lang": "c_zhcn",
                    "fetched_at": account["last_sync"] or stamp,
                    "total": len(records),
                    "records": records,
                }
            )
    return {
        "schema_version": "1.1",
        "game": "silver-palace",
        "uid": account["uid"],
        "source": {"app": "sp-gacha", "app_version": __version__, "platform": "windows"},
        "date_timezone": "server",
        "exported_at": stamp,
        "pools": pools,
    }


def export_data(store: Store, aid: int, format: str = "native") -> bytes:
    account, rows, bounds = store.snapshot(aid)
    stamp = now()
    if format == "csv":
        out = io.StringIO(newline="")
        writer = csv.writer(out)
        writer.writerow(("uid", *FIELDS, "lower_bound"))
        for row in rows:
            writer.writerow(
                [
                    _escape_csv(account["uid"]),
                    *(_escape_csv(row[k]) for k in FIELDS),
                    int(bounds.get(row["pool_id"], False)),
                ]
            )
        return out.getvalue().encode("utf-8-sig")
    if format == "native":
        payload: Row = {
            "format": "native",
            "version": 1,
            "exported_at": stamp,
            "account": account,
            "lower_bound": bounds,
            "records": [{k: r[k] for k in FIELDS} for r in rows],
        }
    elif format == "toolkit_v1.1":
        payload = _build_toolkit_v11(account, rows, stamp)
    else:
        raise ValueError("不支持的导出格式")
    return json_bytes(payload, indent=2)
