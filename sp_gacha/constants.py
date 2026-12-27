# -*- coding: utf-8 -*-
"""《白银之城》卡池规则、档期与多语言条目目录（支持外部 catalog.json 热重载）。"""
from __future__ import annotations

import copy
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .catalog import (
    DEFAULT_ART_ADJUST,
    DEFAULT_SIGNATURE_PAIRS,
    export_public_catalog,
    load_catalog_file,
    validate_catalog,
)

CATALOG_UPDATED_AT = "2026-12-27T04:20:00Z"
LEVELS: tuple[tuple[int, bool], ...] = (
    (3, False),
    (4, False),
    (4, True),
    (5, False),
    (5, True),
)


@dataclass(frozen=True)
class Pool:
    name: str
    hard: int
    base: float
    peak: float
    ramp: float = 1.0
    off: float = 0.0
    limit: int | None = None
    pick: int | None = None


# 限时池软保底斜率参数来自社区实测拟合，首演 50 抽保底为固定概率模型。
POOLS: dict[str, Pool] = {
    "2001": Pool("限时剧目", 100, 0.004, 0.300, 1.88, 0.004),
    "3001": Pool("限时独白", 80, 0.004, 0.144, 1.15, 0.004),
    "1001": Pool("固定剧目", 80, 0.008, 0.358, pick=200),
    "1002": Pool("固定独白", 80, 0.008, 0.358),
    "4001": Pool("首演剧目", 50, 0.008, 0.008, limit=50),
}

PERIODS: dict[str, dict[str, tuple[str, str | None]]] = {
    "2026-12-14 00:00:00": {
        "2001": ("蝼蚁的复仇", "灰姑娘"),
        "3001": ("她心、炉芯", "石中流火之谜"),
    },
    "2027-01-04 12:00:00": {
        "2001": ("血色圣像枝头的玫瑰", "红蔷薇"),
        "3001": ("蔷薇战争", "血洗礼之谜"),
    },
    "2027-01-25 06:00:00": {
        "2001": ("暮色晨星", "绊生"),
        "3001": ("无愿无回", None),
    },
    "2027-02-18 06:00:00": {},
}
LAUNCH: str = next(iter(PERIODS))

# 角色 4 位编号映射
_ROLES = """
1501 灰姑娘 Cinderella
1502 库拉蒂 Gratia
1503 雷可司 Rex
1504 红蔷薇 Red Rose
1505 馨西亚二世 Cynthia II
1507 摩戈 Morgane
1508 绊生 Bunsen
1509 汀思黎 Tinsley
1001 雾宁 Munin
1002 海基 Hugin
1003 法索 Firtho
1004 阿芙 Alf
1005 格林 Grimm
1006 劳伦 Lorin
1007 尔阁 Argos
1008 边沁 Bentham
1009 咯噔队长 Captain Kaboom
1010 蓝舌 Skink
1011 考狄莱 Cordelia
1013 梭闪 Susan
1014 菲斯 Feys
1016 古科 Gucia
"""

# 客户端原生动机 8 位 ID
_MOTIVES = """
12031001 硬币 Coin
12031002 尖啸 Bellowing
12031003 功勋 Unsung Merit
12032001 醇厚 Richness
12032002 螯肢 Pincers
12032003 重金 Sealed Fortune
12033001 异类 Aberrant
12033002 狂速 Furious Speed
12033003 断尾 Tailbreak
12034001 守护 Protection
12034002 婉歌 Soft Songs
12034003 秘教 Shadowed Cult
12035001 铅弹 Bullet
12035002 刃风 Blade Wind
12035003 炮声 Cannon Fire
12036001 糊涂 Fatuity
12036002 馥郁 Rich Fragrance
12036003 宝匣 Treasure Casket
12041001 求知欲 Curiosity
12041002 洞若观火 Lucidity
12041005 白银失窃 Stolen Silver
12041008 堇花凋零 Withering Violets
12041009 围猎者 Hunted Hunter
12041010 雏鸟破壳 Hatching Fledgling
12042001 心跳率 Heart Rate
12042002 形式主义 Formalism
12042003 野家族 Wild Ones
12042004 死体苏生 Resurrection
12042005 无声雨 Silent Rain
12042006 生死相依 Entwined Fates
12042008 昔日身影 Remembered Figure
12042009 死者降灵 Conjuring
12043001 办公室 Office
12043002 机械造物 Mechanical Creations
12043003 不朽皮囊 Undying Flesh
12043004 劳作群蜂 Toiling Bees
12043005 异鳞漂泊 Scaled Sojourner
12043007 地下棺椁 Buried Coffin
12044001 繁盛辉光 Prosperity
12044002 青春期 Adolescence
12044003 旧日圣人 Bygone Saint
12044005 塔间振翅 Wingbeats Among Towers
12044006 新生庆典 Rite of Awakening
12044008 焚尽灰姑娘 Burned to Cinders
12045001 象牙塔 Ivory Tower
12045002 小大人 Would-Be Adult
12045003 细针脚 Fine Stitches
12045004 空铠甲 Empty Armour
12045005 思维宫殿 Mind Palace
12045006 始圣母 Primordial Mother
12045007 永恒号 Evermore
12046001 假真心 Duplicity
12046002 闪光灯 Flashbulb
12046003 庆典冷饮 Festival Drinks
12046004 小聪明 Clever Tricks
12046005 无魂者 Soulless
12046008 狩猎眼 Hunting Eye
12051001 镜中你我 Doppelganger
12051002 秩序与罚 Ordinance
12051003 小飞侠 Peter Pan
12052001 骑士精神 Chivalry
12052002 灰姑娘 Cinderella
12053001 石中流火 Burning Stone
12053002 小红帽 Little Red Riding Hood
12053003 隐秘齿轮 Unrecognised Gear
12054001 小美人鱼 Little Mermaid
12055001 血洗礼 Bloodbath
12055002 爱与死 Love and Death
12055003 白雪公主 Snow White
12056001 午间梦 Daydream
12056002 睡美人 Sleeping Beauty
"""

# 仅用于历史 SQLite 存档从早期拼音 key 自动无损迁移到原生 4 位角色 ID
LEGACY_CHAR_KEY_MIGRATION: dict[str, str] = {
    "cinderella": "1501",
    "kuladi": "1502",
    "leikesi": "1503",
    "hongqiangwei": "1504",
    "xinxia": "1505",
    "moge": "1507",
    "bansheng": "1508",
    "tingsili": "1509",
    "detective": "1001",
    "wuning": "1001",
    "haiji": "1002",
    "fasuo": "1003",
    "afu": "1004",
    "gelin": "1005",
    "laolun": "1006",
    "erge": "1007",
    "bianqin": "1008",
    "gedeng": "1009",
    "lanshe": "1010",
    "kaodilai": "1011",
    "suoshan": "1013",
    "feisi": "1014",
    "guke": "1016",
}

_TRAD = str.maketrans(
    "亞俠倫偵盡勳勛勞嘯蘇甦圍塗夢宮寶幣庫彈恆愛慶慾斷槨機殼無燈爾獵異砲祕禮竊紅細絆維罰義聖聰聲腳與舊萊薔藍號觀謎護輝輪辦邊針鉛銀鎧鏡長閃間閣隊隱雛靈類風飛飲騎體魚鱗鳥齒動霧寧",
    "亚侠伦侦尽勋勋劳啸苏苏围涂梦宫宝币库弹恒爱庆欲断椁机壳无灯尔猎异炮秘礼窃红细绊维罚义圣聪声脚与旧莱蔷蓝号观谜护辉轮办边针铅银铠镜长闪间阁队隐雏灵类风飞饮骑体鱼鳞鸟齿动雾宁",
)


def _default_role_entries() -> list[dict[str, Any]]:
    extra_aliases = {
        "1501": ["厄什栗", "Ashley"],
        "1505": ["馨西亚"],
        "1001": ["侦探", "Detective"],
    }
    rows: list[dict[str, Any]] = []
    for line in _ROLES.splitlines():
        if not line.strip():
            continue
        key, cn, *en = line.split(" ", 2)
        rows.append(
            {
                "id": key,
                "cn": cn,
                "en": en[0] if en else "",
                "aliases": list(extra_aliases.get(key, [])),
            }
        )
    return rows


def _default_motive_entries() -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for line in _MOTIVES.splitlines():
        if not line.strip():
            continue
        key, cn_base, *en = line.split(" ", 2)
        rows.append(
            {
                "id": key,
                "cn": cn_base + "之谜",
                "en": f"The {en[0]} Mystery" if en else "",
                "aliases": [],
            }
        )
    return rows


ROLES_CATALOG: list[dict[str, Any]] = _default_role_entries()
MOTIVES_CATALOG: list[dict[str, Any]] = _default_motive_entries()
SIGNATURE_PAIRS: list[dict[str, str]] = list(DEFAULT_SIGNATURE_PAIRS)
ART_ADJUST: dict[str, dict[str, dict[str, float | int]]] = copy.deepcopy(DEFAULT_ART_ADJUST)
PROTOCOL_OVERRIDES: dict[str, str] = {}
CATALOG_META: dict[str, str] = {"updated_at": CATALOG_UPDATED_AT}


def _rebuild_aliases(
    roles: list[dict[str, Any]],
    motives: list[dict[str, Any]],
) -> dict[str, tuple[str, str]]:
    names: dict[str, tuple[str, str]] = {}
    for entry in (*roles, *motives):
        key = str(entry["id"])
        cn = str(entry["cn"])
        candidates = [cn]
        if entry.get("en"):
            candidates.append(str(entry["en"]))
        candidates.extend(str(a) for a in (entry.get("aliases") or []))
        for alias in candidates:
            cleaned = " ".join(alias.translate(_TRAD).split()).casefold()
            if cleaned:
                names[cleaned] = (cn, key)
    return names


ALIASES: dict[str, tuple[str, str]] = _rebuild_aliases(ROLES_CATALOG, MOTIVES_CATALOG)


def get_public_catalog() -> dict[str, Any]:
    """返回供前端与导出工具使用的当前生效目录（不含 protocol 覆盖字段）。"""
    return export_public_catalog(
        updated_at=CATALOG_META["updated_at"],
        pools=POOLS,
        periods=PERIODS,
        roles=ROLES_CATALOG,
        motives=MOTIVES_CATALOG,
        signature_pairs=SIGNATURE_PAIRS,
        art_adjust=ART_ADJUST,
    )


def apply_catalog_override(doc: dict[str, Any]) -> dict[str, Any]:
    """就地热重载目录（保持 POOLS/PERIODS/ALIASES 字典对象身份，确保所有模块即时生效）。"""
    clean = validate_catalog(doc)
    if clean["updated_at"]:
        CATALOG_META["updated_at"] = clean["updated_at"]

    if clean["pools"]:
        for pid, cfg in clean["pools"].items():
            POOLS[pid] = Pool(**cfg)

    if clean["periods"]:
        PERIODS.clear()
        for entry in clean["periods"]:
            PERIODS[entry["from"]] = {
                pid: (pair[0], pair[1]) for pid, pair in entry["banners"].items()
            }

    if clean["roles"]:
        by_id = {r["id"]: r for r in ROLES_CATALOG}
        for r in clean["roles"]:
            by_id[r["id"]] = r
        ROLES_CATALOG[:] = list(by_id.values())

    if clean["motives"]:
        by_id = {m["id"]: m for m in MOTIVES_CATALOG}
        for m in clean["motives"]:
            by_id[m["id"]] = m
        MOTIVES_CATALOG[:] = list(by_id.values())

    if clean["signature_pairs"]:
        seen_pairs: set[tuple[str, str]] = set()
        merged_pairs: list[dict[str, str]] = []
        for p in (*SIGNATURE_PAIRS, *clean["signature_pairs"]):
            k = (p["charId"], p["motiveId"])
            if k not in seen_pairs:
                seen_pairs.add(k)
                merged_pairs.append(dict(p))
        SIGNATURE_PAIRS[:] = merged_pairs

    if clean["art_adjust"]:
        for slot, mapping in clean["art_adjust"].items():
            bucket = ART_ADJUST.setdefault(slot, {})
            for asset_id, adj in mapping.items():
                if adj:
                    bucket[asset_id] = dict(adj)
                else:
                    bucket.pop(asset_id, None)
            if not bucket:
                ART_ADJUST.pop(slot, None)

    PROTOCOL_OVERRIDES.clear()
    PROTOCOL_OVERRIDES.update(clean["protocol"])

    ALIASES.clear()
    ALIASES.update(_rebuild_aliases(ROLES_CATALOG, MOTIVES_CATALOG))
    return get_public_catalog()


def load_external_catalog(path: str | Path) -> dict[str, Any] | None:
    """从指定路径加载外部 catalog.json 并热应用；不存在时返回 None。"""
    loaded = load_catalog_file(Path(path))
    if loaded is None:
        return None
    return apply_catalog_override(loaded)


def normalize_name(raw: str) -> tuple[str, str]:
    name = " ".join(raw.translate(_TRAD).split())
    return ALIASES.get(name.casefold(), (name, "name:" + name.casefold()))


def normalize_type(raw: str) -> str:
    value = raw.strip().translate(_TRAD).casefold()
    if value in ("character", "role", "角色", "キャラクター", "캐릭터"):
        return "角色"
    if value in ("motive", "weapon", "动机", "武器", "モーティヴ", "모티브"):
        return "动机"
    return value
