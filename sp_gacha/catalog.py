# -*- coding: utf-8 -*-
"""外置可热更图鉴与卡池目录：单一真相源、运行时覆盖与校验。"""
from __future__ import annotations

import copy
import json
import math
import re
from pathlib import Path
from typing import Any

from .security import is_plain

CATALOG_SCHEMA = "silverpalace.catalog.v1"
CATALOG_VERSION = 1

DEFAULT_SIGNATURE_PAIRS: list[dict[str, str]] = [
    {"charId": "1501", "motiveId": "12053001"},  # 灰姑娘 ↔ 石中流火之谜
    {"charId": "1504", "motiveId": "12055001"},  # 红蔷薇 ↔ 血洗礼之谜
]

# 外置图鉴可热更的立绘/原画构图坐标微调槽位及数值安全边界
ART_ADJUST_SLOTS: frozenset[str] = frozenset(
    (
        "calendar_char",
        "calendar_motive",
        "pool_char",
        "pool_motive",
        "hero_normal",
        "hero_portrait",
        "hero_motive",
        "avatar_char",
        "avatar_motive",
    )
)
_ART_ADJUST_BOUNDS: dict[str, tuple[float, float]] = {
    "px": (-100.0, 200.0),
    "py": (-100.0, 200.0),
    "ox": (-100.0, 200.0),
    "oy": (-100.0, 200.0),
    "tx": (-100.0, 100.0),
    "ty": (-100.0, 100.0),
    "scale": (0.3, 4.0),
}
_ART_ID_RE = re.compile(r"^(?:\*|[A-Za-z0-9_-]{1,32})$")

# 内置基准构图修正（配合日历 258px/230px 紧凑画幅与陡坡左缘羽化，同时作用于网页端日历与分享日历海报；
# 可随时由外部/热更 catalog.json 的 art_adjust 按槽位与 ID 覆盖，空对象 {} 表示还原默认）
DEFAULT_ART_ADJUST: dict[str, dict[str, dict[str, float | int]]] = {
    "calendar_char": {
        "1501": {"py": 36, "ox": 14, "oy": 36, "tx": 4, "scale": 1.56},  # 灰姑娘
        "1504": {"py": 45, "ox": 14, "oy": 45, "tx": 5, "scale": 1.60},  # 红蔷薇
        "1502": {"py": 43, "ox": 14, "oy": 43, "tx": 4, "scale": 1.52},  # 库拉蒂
        "1505": {"py": 41, "ox": 14, "oy": 41, "tx": 4, "scale": 1.50},  # 馨西亚二世
        "1507": {"py": 37, "ox": 14, "oy": 37, "tx": 5, "scale": 1.52},  # 摩戈
        "1509": {"py": 44, "ox": 14, "oy": 44, "tx": 4, "scale": 1.54},  # 汀思黎
    },
    "calendar_motive": {
        "12052001": {"py": 32},  # 骑士精神之谜（保留人物面部完整）
        "12055001": {"py": 38},  # 血洗礼之谜（保留正反面人物头部完整）
    },
    "avatar_motive": {
        "12031001": {"px": 51.22, "ox": 51.22, "oy": 15.98, "scale": 2.14},  # 硬币之谜
        "12031002": {"px": 50.41, "ox": 50.41, "oy": 11.29, "scale": 2.14},  # 尖啸之谜
        "12031003": {"px": 49.59, "ox": 49.59, "oy": 13.64, "scale": 2.14},  # 功勋之谜
        "12032001": {"px": 49.57, "ox": 49.57, "oy": 0.0, "scale": 1.855},  # 醇厚之谜
        "12032002": {"px": 58.56, "ox": 58.56, "oy": 6.6, "scale": 2.14},  # 螯肢之谜
        "12032003": {"px": 53.75},  # 重金之谜
        "12033001": {"px": 62.85, "ox": 62.85, "oy": 36.56, "scale": 2.53},  # 异类之谜
        "12033002": {"px": 51.28, "ox": 51.28, "oy": 0.0, "scale": 1.855},  # 狂速之谜
        "12033003": {"px": 63.35, "ox": 63.35, "oy": 0.0, "scale": 1.031},  # 断尾之谜
        "12034001": {"px": 47.27, "ox": 47.27, "oy": 22.09, "scale": 2.53},  # 守护之谜
        "12034002": {"px": 51.17, "ox": 51.17, "oy": 13.82, "scale": 2.53},  # 婉歌之谜
        "12034003": {"px": 47.34, "ox": 47.34, "oy": 0.0, "scale": 1.21},  # 秘教之谜
        "12035001": {"px": 52.99, "ox": 52.99, "oy": 10.68, "scale": 1.855},  # 铅弹之谜
        "12035002": {"px": 51.35, "ox": 51.35, "oy": 0.0, "scale": 1.637},  # 刃风之谜
        "12035003": {"px": 55.86, "ox": 55.86, "oy": 0.0, "scale": 1.21},  # 炮声之谜
        "12036001": {"px": 50.43, "ox": 50.43, "oy": 7.97, "scale": 1.855},  # 糊涂之谜
        "12036002": {"px": 46.15, "ox": 46.15, "oy": 0.0, "scale": 1.855},  # 馥郁之谜
        "12036003": {"px": 44.48, "ox": 44.48, "oy": 0.0, "scale": 1.325},  # 宝匣之谜
        "12041001": {"px": 27.7, "ox": 27.7, "oy": 0.0, "scale": 1.465},  # 求知欲之谜
        "12041002": {"px": 72.58, "ox": 72.58, "oy": 0.0, "scale": 1.325},  # 洞若观火之谜
        "12041005": {"px": 65.45, "ox": 65.45, "oy": 0.0, "scale": 1.21},  # 白银失窃之谜
        "12041008": {"px": 19.93, "ox": 19.93, "oy": 100.0, "scale": 1.113},  # 堇花凋零之谜
        "12041009": {"px": 44.89, "ox": 44.89, "oy": 0.0, "scale": 1.113},  # 围猎者之谜
        "12041010": {"px": 60.12, "ox": 60.12, "oy": 0.0, "scale": 1.21},  # 雏鸟破壳之谜
        "12042001": {"px": 65.75, "ox": 65.75, "oy": 0.0, "scale": 1.637},  # 心跳率之谜
        "12042002": {"px": 55.22, "ox": 55.22, "oy": 0.0, "scale": 1.465},  # 形式主义之谜
        "12042003": {"px": 55.0},  # 野家族之谜
        "12042004": {"px": 0.0},  # 死体苏生之谜
        "12042005": {"px": 32.45, "ox": 32.45, "oy": 0.0, "scale": 1.637},  # 无声雨之谜
        "12042006": {"px": 53.51, "ox": 53.51, "oy": 0.0, "scale": 1.325},  # 生死相依之谜
        "12042008": {"px": 50.0},  # 昔日身影之谜
        "12042009": {"px": 77.5},  # 死者降灵之谜
        "12043001": {"px": 73.85, "ox": 73.85, "oy": 0.0, "scale": 1.637},  # 办公室之谜
        "12043002": {"px": 51.25},  # 机械造物之谜
        "12043003": {"px": 24.68, "ox": 24.68, "oy": 9.69, "scale": 2.53},  # 不朽皮囊之谜
        "12043004": {"px": 66.65, "ox": 66.65, "oy": 0.0, "scale": 1.637},  # 劳作群蜂之谜
        "12043005": {"px": 13.75},  # 异鳞漂泊之谜
        "12043007": {"px": 43.75},  # 地下棺椁之谜
        "12044001": {"px": 71.82, "ox": 71.82, "oy": 0.0, "scale": 1.855},  # 繁盛辉光之谜
        "12044002": {"px": 61.25},  # 青春期之谜
        "12044003": {"px": 24.4, "ox": 24.4, "oy": 0.0, "scale": 1.325},  # 旧日圣人之谜
        "12044005": {"px": 50.0},  # 塔间振翅之谜
        "12044006": {"px": 53.75},  # 新生庆典之谜
        "12044008": {"px": 49.43, "ox": 49.43, "oy": 31.54, "scale": 1.113},  # 焚尽灰姑娘之谜
        "12045001": {"px": 62.55, "ox": 62.55, "oy": 0.0, "scale": 1.325},  # 象牙塔之谜
        "12045002": {"px": 64.38, "ox": 64.38, "oy": 0.0, "scale": 1.21},  # 小大人之谜
        "12045003": {"px": 78.75},  # 细针脚之谜
        "12045004": {"px": 64.27, "ox": 64.27, "oy": 18.33, "scale": 2.14},  # 空铠甲之谜
        "12045005": {"px": 79.89, "ox": 79.89, "oy": 20.44, "scale": 1.465},  # 思维宫殿之谜
        "12045007": {"px": 85.0},  # 永恒号之谜
        "12046001": {"px": 62.55, "ox": 62.55, "oy": 0.0, "scale": 1.325},  # 假真心之谜
        "12046002": {"px": 2.32, "ox": 2.32, "oy": 0.0, "scale": 1.325},  # 闪光灯之谜
        "12046003": {"px": 35.0},  # 庆典冷饮之谜
        "12046004": {"px": 68.45, "ox": 68.45, "oy": 0.0, "scale": 1.637},  # 小聪明之谜
        "12046005": {"px": 9.06, "ox": 9.06, "oy": 67.67, "scale": 1.637},  # 无魂者之谜
        "12046008": {"px": 55.0},  # 狩猎眼之谜
        "12051001": {"px": 43.75},  # 镜中你我之谜
        "12051002": {"px": 46.49, "ox": 46.49, "oy": 1.42, "scale": 2.53},  # 秩序与罚之谜
        "12051003": {"px": 50.0},  # 小飞侠之谜
        "12052001": {"px": 51.22, "ox": 51.22, "oy": 4.25, "scale": 2.14},  # 骑士精神之谜
        "12052002": {"px": 45.0},  # 灰姑娘之谜
        "12053001": {"px": 86.45, "ox": 86.45, "oy": 0.0, "scale": 1.637},  # 石中流火之谜
        "12053002": {"px": 46.49, "ox": 46.49, "oy": 42.36, "scale": 1.325},  # 小红帽之谜
        "12053003": {"px": 21.06, "ox": 21.06, "oy": 0.0, "scale": 1.113},  # 隐秘齿轮之谜
        "12054001": {"px": 51.21, "ox": 51.21, "oy": 0.0, "scale": 1.031},  # 小美人鱼之谜
        "12055001": {"px": 78.94, "ox": 78.94, "oy": 4.68, "scale": 1.465},  # 血洗礼之谜
        "12055002": {"px": 61.01, "ox": 61.01, "oy": 0.0, "scale": 2.14},  # 爱与死之谜
        "12055003": {"px": 35.0},  # 白雪公主之谜
        "12056001": {"px": 27.1, "ox": 27.1, "oy": 17.57, "scale": 1.21},  # 午间梦之谜
        "12056002": {"px": 21.39, "ox": 21.39, "oy": 100.0, "scale": 1.325},  # 睡美人之谜
    },
}

_ALLOWED_PROTOCOL_KEYS = frozenset(
    ("gacha_secret", "sdk_server_pub", "gacha_host", "sdk_base_url", "sdk_dc_appid")
)


def _clean_art_adjust(raw_adjust: Any) -> dict[str, dict[str, dict[str, float | int]]]:
    """校验并清洗 catalog.art_adjust；未知槽位与非坐标备注键向后兼容忽略，已知槽位严格做数值范围校验。"""
    if raw_adjust is None:
        return {}
    if not isinstance(raw_adjust, dict):
        raise ValueError("catalog.art_adjust 无效")
    out: dict[str, dict[str, dict[str, float | int]]] = {}
    for slot, mapping in raw_adjust.items():
        slot_name = str(slot).strip()
        if slot_name not in ART_ADJUST_SLOTS:
            continue
        if not isinstance(mapping, dict):
            raise ValueError(f"catalog.art_adjust.{slot_name} 必须为对象")
        clean_slot: dict[str, dict[str, float | int]] = {}
        for asset_id, entry in mapping.items():
            aid = str(asset_id).strip()
            if not _ART_ID_RE.fullmatch(aid):
                raise ValueError(f"catalog.art_adjust.{slot_name} 含非法 ID: {asset_id!r}")
            if not isinstance(entry, dict):
                raise ValueError(f"catalog.art_adjust.{slot_name}.{aid} 必须为对象")
            clean_entry: dict[str, float | int] = {}
            for key, bounds in _ART_ADJUST_BOUNDS.items():
                if key not in entry or entry[key] is None:
                    continue
                val = entry[key]
                if isinstance(val, bool) or not isinstance(val, (int, float)):
                    raise ValueError(f"catalog.art_adjust.{slot_name}.{aid}.{key} 必须为数字")
                fval = float(val)
                if not math.isfinite(fval) or not (bounds[0] <= fval <= bounds[1]):
                    raise ValueError(f"catalog.art_adjust.{slot_name}.{aid}.{key} 数值越界")
                clean_entry[key] = int(val) if isinstance(val, int) else round(fval, 4)
            clean_slot[aid] = clean_entry
        if clean_slot:
            out[slot_name] = clean_slot
    return out


def validate_catalog(doc: Any) -> dict[str, Any]:
    """严格校验外部或远端下发的 catalog.json 结构，返回清洗后的副本。"""
    if not isinstance(doc, dict):
        raise ValueError("catalog 必须为 JSON 对象")
    if doc.get("schema") != CATALOG_SCHEMA or doc.get("version") != CATALOG_VERSION:
        raise ValueError("catalog 版本或 schema 不支持")

    updated_at = str(doc.get("updated_at") or "").strip()

    pools_in = doc.get("pools")
    pools_out: dict[str, dict[str, Any]] = {}
    if pools_in is not None:
        if not isinstance(pools_in, dict):
            raise ValueError("catalog.pools 无效")
        for pid, cfg in pools_in.items():
            pid_str = str(pid).strip()
            if not pid_str.isdigit() or not isinstance(cfg, dict):
                raise ValueError(f"卡池配置无效: {pid!r}")
            name = str(cfg.get("name") or "").strip()
            hard = int(cfg["hard"])
            base = float(cfg["base"])
            peak = float(cfg["peak"])
            ramp = float(cfg.get("ramp", 1.0))
            off = float(cfg.get("off", 0.0))
            limit = None if cfg.get("limit") is None else int(cfg["limit"])
            pick = None if cfg.get("pick") is None else int(cfg["pick"])
            if not name or hard < 1 or not (0.0 <= base <= 1.0) or not (0.0 <= peak <= 1.0):
                raise ValueError(f"卡池参数越界: {pid_str}")
            pools_out[pid_str] = {
                "name": name,
                "hard": hard,
                "base": base,
                "peak": peak,
                "ramp": ramp,
                "off": off,
                "limit": limit,
                "pick": pick,
            }

    periods_in = doc.get("periods")
    periods_out: list[dict[str, Any]] = []
    if periods_in is not None:
        if not isinstance(periods_in, list):
            raise ValueError("catalog.periods 无效")
        for item in periods_in:
            if not isinstance(item, dict) or not str(item.get("from") or "").strip():
                raise ValueError("档期条目无效")
            clean_entry: dict[str, Any] = {
                "from": str(item["from"]).strip(),
                "label": str(item.get("label") or "").strip(),
                "banners": {},
            }
            raw_banners = item.get("banners") if isinstance(item.get("banners"), dict) else {}
            for k, v in raw_banners.items():
                if isinstance(v, (list, tuple)) and len(v) == 2:
                    clean_entry["banners"][str(k)] = [
                        str(v[0]),
                        None if v[1] is None else str(v[1]),
                    ]
            periods_out.append(clean_entry)

    def _clean_items(raw_list: Any, label: str) -> list[dict[str, Any]]:
        if raw_list is None:
            return []
        if not isinstance(raw_list, list):
            raise ValueError(f"catalog.{label} 无效")
        out: list[dict[str, Any]] = []
        for entry in raw_list:
            if not isinstance(entry, dict):
                raise ValueError(f"catalog.{label} 条目无效")
            cid = str(entry.get("id") or "").strip()
            cn = str(entry.get("cn") or "").strip()
            en = str(entry.get("en") or "").strip()
            aliases = [str(a).strip() for a in (entry.get("aliases") or []) if str(a).strip()]
            if not cid or not cn:
                raise ValueError(f"catalog.{label} 缺少 id 或 cn")
            out.append({"id": cid, "cn": cn, "en": en, "aliases": aliases})
        return out

    roles_out = _clean_items(doc.get("roles"), "roles")
    motives_out = _clean_items(doc.get("motives"), "motives")

    pairs_in = doc.get("signature_pairs")
    pairs_out: list[dict[str, str]] = []
    if pairs_in is not None:
        if not isinstance(pairs_in, list):
            raise ValueError("catalog.signature_pairs 无效")
        for pair in pairs_in:
            if not isinstance(pair, dict):
                raise ValueError("专武配对条目无效")
            cid = str(pair.get("charId") or "").strip()
            mid = str(pair.get("motiveId") or "").strip()
            if cid and mid:
                pairs_out.append({"charId": cid, "motiveId": mid})

    art_adjust_out = _clean_art_adjust(doc.get("art_adjust"))

    proto_in = doc.get("protocol")
    proto_out: dict[str, str] = {}
    if proto_in is not None:
        if not isinstance(proto_in, dict):
            raise ValueError("catalog.protocol 无效")
        for k, v in proto_in.items():
            if k in _ALLOWED_PROTOCOL_KEYS and isinstance(v, str) and v.strip():
                proto_out[k] = v.strip()

    return {
        "schema": CATALOG_SCHEMA,
        "version": CATALOG_VERSION,
        "updated_at": updated_at,
        "pools": pools_out,
        "periods": periods_out,
        "roles": roles_out,
        "motives": motives_out,
        "signature_pairs": pairs_out,
        "art_adjust": art_adjust_out,
        "protocol": proto_out,
    }


def load_catalog_file(path: Path) -> dict[str, Any] | None:
    """安全读取并校验磁盘上的外部 catalog.json（跳过符号链接/重解析点）。"""
    if not is_plain(path) or not path.is_file():
        return None
    raw = json.loads(path.read_text(encoding="utf-8-sig"))
    return validate_catalog(raw)


def export_public_catalog(
    *,
    updated_at: str,
    pools: dict[str, Any],
    periods: dict[str, dict[str, tuple[str, str | None]]],
    roles: list[dict[str, Any]],
    motives: list[dict[str, Any]],
    signature_pairs: list[dict[str, str]],
    art_adjust: dict[str, dict[str, dict[str, float | int]]] | None = None,
    include_protocol: dict[str, str] | None = None,
) -> dict[str, Any]:
    """生成标准 catalog.json 结构（默认不包含任何协议覆盖字段，避免误外传给前端）。"""
    period_rows: list[dict[str, Any]] = []
    for start, mapping in periods.items():
        label = start[5:10].replace("-", "/") if len(start) >= 10 else ""
        period_rows.append(
            {
                "from": start,
                "label": label,
                "banners": {
                    pid: [title, featured] for pid, (title, featured) in mapping.items()
                },
            }
        )
    out: dict[str, Any] = {
        "schema": CATALOG_SCHEMA,
        "version": CATALOG_VERSION,
        "updated_at": updated_at,
        "pools": {
            pid: {
                "name": p.name,
                "hard": p.hard,
                "base": p.base,
                "peak": p.peak,
                "ramp": p.ramp,
                "off": p.off,
                "limit": p.limit,
                "pick": p.pick,
            }
            for pid, p in pools.items()
        },
        "periods": period_rows,
        "roles": copy.deepcopy(roles),
        "motives": copy.deepcopy(motives),
        "signature_pairs": copy.deepcopy(signature_pairs),
        "art_adjust": copy.deepcopy(art_adjust or {}),
    }
    if include_protocol:
        out["protocol"] = dict(include_protocol)
    return out
