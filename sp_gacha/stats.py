# -*- coding: utf-8 -*-
"""五池保底统计、档期分组与稀疏状态动态规划欧非引擎。"""
from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping
from functools import lru_cache
from math import fsum, prod
from typing import Any

from .constants import PERIODS, POOLS

Row = dict[str, Any]


def hit_rate(pool_id: str, n: int) -> float:
    p = POOLS[str(pool_id)]
    if n >= p.hard:
        return 1.0
    if n <= 65:
        return p.base
    return p.base + (p.peak - p.base) * ((n - 65) / (p.hard - 66)) ** p.ramp


def next_ten(
    pool_id: str,
    pity: int,
    *,
    total: int | None = None,
    debut_hit: bool = False,
    include_off: bool = True,
) -> float:
    p = POOLS[str(pool_id)]
    count = 10
    if p.limit:
        count = min(10, max(0, p.limit - (pity if total is None else total)))
        if debut_hit:
            return 1.0 - (1.0 - p.base) ** count
    off = p.off if include_off else 0.0
    return 1.0 - prod(
        max(0.0, 1.0 - hit_rate(pool_id, pity + i) - off) for i in range(1, count + 1)
    )


@lru_cache(maxsize=128)
def _spread(pid: str, total: int, cap: int) -> tuple[float, ...]:
    p = POOLS[pid]
    if total < 0 or cap < 0 or (p.limit and total > p.limit):
        raise ValueError("抽数超出范围")
    rates = [hit_rate(pid, i + 1) for i in range(p.hard)]
    if p.limit:
        rates.append(p.base)
    reset = p.hard if p.limit else 0
    max_state = len(rates) - 1
    # 稀疏字典仅跟踪可达垫抽状态，首演额外末态表示已耗尽唯一保底。
    states: dict[int, list[float]] = {0: [1.0]}
    for step in range(total):
        width = min(step + 1, cap) + 1
        after: dict[int, list[float]] = defaultdict(lambda: [0.0] * width)
        for pity_idx, row in states.items():
            hit = rates[pity_idx]
            off = min(p.off, 1.0 - hit)
            miss = 1.0 - hit - off
            advance = after[min(pity_idx + 1, max_state)]
            target = after[reset]
            for gold_cnt, prob in enumerate(row):
                if not prob:
                    continue
                advance[gold_cnt] += prob * miss
                if gold_cnt < cap:
                    target[gold_cnt + 1] += prob * hit
                    if off:
                        advance[gold_cnt + 1] += prob * off
        states = after
    return tuple(map(fsum, zip(*states.values())))


def spread_of(
    pool_id: str | Mapping[str, int],
    total: int | None = None,
    max_gold: int | None = None,
) -> list[float]:
    """池号、抽数，或 {池号: 抽数}；指定上限时仅返回左尾，不重归一化。"""
    if not isinstance(pool_id, Mapping):
        if type(total) is not int:
            raise ValueError("无效抽数")
        cap = total if max_gold is None else min(total, max_gold)
        return list(_spread(str(pool_id), total, cap))
    result = [1.0]
    for pid, count in pool_id.items():
        part = spread_of(pid, count, max_gold)
        size = len(result) + len(part) - 1
        out = [0.0] * (size if max_gold is None else min(size, max_gold + 1))
        for i, a in enumerate(result):
            for j, b in enumerate(part[: len(out) - i]):
                out[i + j] += a * b
        result = out
    return result


def compare_luck(pools: Mapping[str, int], total_gold: int) -> dict[str, float]:
    if not 0 <= total_gold <= sum(pools.values()):
        raise ValueError("出金数超出范围")
    dist = spread_of(pools, max_gold=total_gold)
    less = min(1.0, fsum(dist[:total_gold]))
    same = dist[total_gold]
    return {
        "less": less,
        "same": same,
        "more": max(0.0, 1.0 - less - same),
        "surpass_pct": less * 100.0,
        "percentile": (less + same / 2.0) * 100.0,
    }


def compute_pool(pool_id: str, pulls: Iterable[Row], lower_bound: bool = False) -> Row:
    pid = str(pool_id)
    p = POOLS[pid]
    rows = list(pulls)
    total = len(rows)
    uncertain = bool(lower_bound)
    pity = gap = up = off = 0
    invalid = bool(p.limit and total > p.limit)
    events: list[Row] = []
    histogram: Counter[int] = Counter()
    for seq, row in enumerate(rows, 1):
        level = int(row["level"])
        gap += 1
        pity += 1
        gold = level in (3, 4)
        missed = bool(p.off and level == 3)
        if not (p.limit and events) and (pity > p.hard or (pity == p.hard and (not gold or missed))):
            invalid = True
        if not gold:
            continue
        up += int(bool(p.off and level == 4))
        off += int(missed)
        events.append(
            {
                "seq": seq,
                "date": row.get("pulled_at"),
                "item_name": row.get("item_name"),
                "item_key": row.get("item_key"),
                "item_type": row.get("item_type"),
                "is_up": level == 4,
                "is_off": missed,
                "gap": gap,
                "pity": pity,
                "gap_is_lower_bound": lower_bound and not events,
                "is_lower_bound": uncertain,
            }
        )
        if not uncertain:
            histogram[pity] += 1
        gap = 0
        if not missed:
            pity = 0
            uncertain = False
    finished = bool(p.limit and total >= p.limit)
    no_guarantee = bool(p.limit and events)
    predict = not invalid and not uncertain and not (p.limit and lower_bound)
    result: Row = {
        "pool_id": pid,
        "name": p.name,
        "hard_pity": p.hard,
        "total": total,
        "gold": len(events),
        "up": up,
        "off": off,
        "five_stars": events,
        "pity_histogram": dict(sorted(histogram.items())),
        "since_any": gap,
        "current_pity": None if no_guarantee else pity,
        "remaining": None if invalid or no_guarantee or finished else p.hard - pity,
        "lower_bound": lower_bound,
        "is_lower_bound": uncertain,
        "history_error": invalid,
        "limit": p.limit,
        "finished": finished,
        "next_ten": next_ten(pid, pity, total=total, debut_hit=no_guarantee) if predict else None,
        "next_ten_up": next_ten(pid, pity, include_off=False) if predict and p.off else None,
        "luck": compare_luck({pid: total}, len(events)) if total and not (invalid or lower_bound) else None,
    }
    if p.pick:
        result["selector"] = {
            "current": min(total, p.pick),
            "target": p.pick,
            "reached": total >= p.pick,
            "is_lower_bound": lower_bound and total < p.pick,
        }
    return result


def _periods(rows: Iterable[Row]) -> list[Row]:
    groups: dict[tuple[str | None, str], Row] = {}
    starts = list(PERIODS)
    for row in rows:
        pid = str(row["pool_id"])
        if not POOLS[pid].off:
            continue
        start = next((s for s in reversed(starts) if s <= row["pulled_at"]), None)
        title, featured = PERIODS.get(start or "", {}).get(pid, (None, None))
        group = groups.setdefault(
            (start, pid),
            {
                "from": start,
                "pool_id": pid,
                "title": title,
                "featured": featured,
                "total": 0,
                "gold": 0,
                "up": 0,
                "off": 0,
            },
        )
        group["total"] += 1
        group["gold"] += int(row["level"] >= 3)
        group["up"] += int(row["level"] == 4)
        group["off"] += int(row["level"] == 3)
    return list(groups.values())


def compute_all(rows: Iterable[Row], bounds: Mapping[str, bool] | None = None) -> Row:
    all_rows = list(rows)
    grouped: dict[str, list[Row]] = defaultdict(list)
    for r in all_rows:
        grouped[str(r["pool_id"])].append(r)
    pools = {
        pid: compute_pool(pid, grouped[pid], (bounds or {}).get(pid, False))
        for pid in POOLS
    }
    overall: Row = {
        key: sum(p[key] for p in pools.values())
        for key in ("total", "gold", "up", "off")
    }
    totals = {pid: p["total"] for pid, p in pools.items() if p["total"]}
    valid = bool(totals) and all(
        not (p["lower_bound"] or p["history_error"]) for p in pools.values()
    )
    overall["luck"] = compare_luck(totals, overall["gold"]) if valid else None
    return {
        "overall": overall,
        "pools": pools,
        "periods": _periods(all_rows),
    }
