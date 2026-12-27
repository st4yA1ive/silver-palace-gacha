# -*- coding: utf-8 -*-
"""路线 A（净室实现）：本地 HeSDK 会话只读同步（显式授权 + 内存驻留不落盘）。

架构分层：
  - mmkv.py:           独立二进制 KV 容器解码
  - crypto_codec.py:   AES-192-CBC 与 ECDH P-256 / AES-256-GCM 封包编解码
  - gacha_client.py:   统一连接池复用、幂等分页重试与非敏感进度汇报
  - he_sdk.py(本模块): Windows DPAPI 解密、游戏安装目录自动发现、Passport 换票与 5 池编排
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import time
import urllib.parse
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

import requests

from .constants import POOLS, PROTOCOL_OVERRIDES
from .crypto_codec import CryptoCodecError, EcdhAesGcmChannel, decrypt_aes192_cbc_sha256_hex
from .gacha_client import (
    DEFAULT_PAGE_DELAY_SEC,
    GACHA_LIST_PATH,
    GachaApiError,
    GachaHttpClient,
    ProgressCallback,
    emit_progress,
    pool_label,
)
from .mmkv import decode_kv_str, read_kv_files

SDK_BASE_URL = "https://loginapi.leyuansu.com/v3/"
SDK_DC_APPID = "silver_pccn_prod"
GLOBAL_SDK_BASE_URL = "https://login.elementagames.com/v3/"
GLOBAL_SDK_DC_APPID = "silver_pcen_prod"
SDK_SERVER_PUB = (
    "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEkd8yy112w3su3dipez5r14KmsZ1U7Yz4lWB6KOwQgbSg5i2"
    "/c6c1qwPaVvNngZq5TNw6itYAlIn7U5MrLcT5GQ=="
)
GACHA_HOST = "pd-release-cn-gacha.happyelement.com.cn"
GLOBAL_GACHA_HOST_TEMPLATE = "pd-release-{region}-gacha.silverpalacegame.com"
GACHA_SECRET = "x8flJNZFMnUbEoJtueR2cyr0ytNEfs7h"
GACHA_REGION = "cn"
GACHA_LANG = "c_zh"
GACHA_TIME_OFFSET = "28800"
POOL_ORDER: tuple[str, ...] = ("2001", "1001", "3001", "1002", "4001")
GLOBAL_REGIONS: tuple[str, ...] = ("asia", "na", "eu", "hmt", "us", "jp", "kr", "tw", "sea")
KNOWN_GLOBAL_WORLD_REGIONS: dict[str, str] = {
    "976": "asia",
}
_NOTIFY_REGION_RE = re.compile(r"official_([a-z0-9]+)$", re.IGNORECASE)
_GLOBAL_GATESVR_RE = re.compile(
    r"pd-release-([a-z0-9]+)-gatesvr\d*\.silverpalacegame\.com", re.IGNORECASE
)
_GLOBAL_REDIRECT_RE = re.compile(
    rb"pd-release-([a-z0-9]+)-gacha\.silverpalacegame\.com/gacha/redirect\?([^\x00-\x1f\s\"'<>]{1,1024})",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class RegionEndpoint:
    sdk_base_url: str
    sdk_dc_appid: str
    gacha_host: str
    region: str
    lang: str
    time_offset: str
    is_global: bool = False


def _local_time_offset_str() -> str:
    try:
        offset = datetime.now().astimezone().utcoffset()
        if offset is not None:
            return str(int(offset.total_seconds()))
    except Exception:
        pass
    return GACHA_TIME_OFFSET


def _global_endpoint(cluster: str) -> RegionEndpoint:
    norm = (cluster or "asia").strip().lower()
    if norm == "global" or norm not in GLOBAL_REGIONS:
        norm = "asia"
    return RegionEndpoint(
        sdk_base_url=GLOBAL_SDK_BASE_URL,
        sdk_dc_appid=GLOBAL_SDK_DC_APPID,
        gacha_host=GLOBAL_GACHA_HOST_TEMPLATE.format(region=norm),
        region=norm,
        lang=GACHA_LANG,
        time_offset=_local_time_offset_str(),
        is_global=True,
    )


REGION_ENDPOINTS: dict[str, RegionEndpoint] = {
    "cn": RegionEndpoint(
        sdk_base_url=SDK_BASE_URL,
        sdk_dc_appid=SDK_DC_APPID,
        gacha_host=GACHA_HOST,
        region=GACHA_REGION,
        lang=GACHA_LANG,
        time_offset=GACHA_TIME_OFFSET,
        is_global=False,
    ),
    "global": _global_endpoint("asia"),
    "asia": _global_endpoint("asia"),
    "na": _global_endpoint("na"),
    "eu": _global_endpoint("eu"),
    "hmt": _global_endpoint("hmt"),
}


def resolve_endpoint(region: str, *, is_global: bool = False) -> RegionEndpoint:
    norm = (region or "").strip().lower()
    if not is_global and (not norm or norm == "cn"):
        return REGION_ENDPOINTS["cn"]
    if norm in REGION_ENDPOINTS and REGION_ENDPOINTS[norm].is_global:
        return REGION_ENDPOINTS[norm]
    return _global_endpoint(norm or "asia")


class ConsentRequiredError(ValueError):
    """未获得用户显式 consent=True 授权时抛出。"""


class SessionError(RuntimeError):
    """本地会话缺失、解密失败、已过期或上游接口异常。"""


def require_consent(consent: Any) -> None:
    if consent is not True:
        raise ConsentRequiredError("需要明确授权 consent=true 才能读取本地 HeSDK 登录态")


@dataclass
class LocalSession:
    server_id: str
    role_id: str
    user_id: str
    channel_name: str
    channel_token: str
    hei_token: str
    game_version: str
    hotfix_version: str
    nickname: str = ""
    region: str = "cn"
    udid: str = ""
    is_global: bool = False

    def __repr__(self) -> str:
        return (
            f"LocalSession(server_id={self.server_id!r}, role_id={self.role_id!r}, "
            f"region={self.region!r}, is_global={self.is_global!r}, "
            f"game_version={self.game_version!r}, tokens=<redacted>)"
        )

    def public_info(self) -> dict[str, Any]:
        endpoint = resolve_endpoint(self.region, is_global=self.is_global)
        return {
            "role_id": self.role_id,
            "server_id": self.server_id,
            "region": self.region,
            "is_global": self.is_global,
            "gacha_host": endpoint.gacha_host,
            "game_version": self.game_version,
            "hotfix_version": self.hotfix_version,
        }


# --------------------------------------------------------------------------- Windows 平台原语


def _dpapi_unprotect(data: bytes) -> bytes:
    if os.name != "nt":
        raise SessionError("当前系统非 Windows，无法调用 DPAPI 解密 .kv_mk.bin")
    import ctypes
    from ctypes import wintypes

    class _DataBlob(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_uint8))]

    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    raw_buf = ctypes.create_string_buffer(data, len(data))
    blob_in = _DataBlob(len(data), ctypes.cast(raw_buf, ctypes.POINTER(ctypes.c_uint8)))
    blob_out = _DataBlob()
    if not crypt32.CryptUnprotectData(
        ctypes.byref(blob_in), None, None, None, None, 0, ctypes.byref(blob_out)
    ):
        raise OSError(f"CryptUnprotectData failed (WinError {ctypes.get_last_error()})")
    try:
        return ctypes.string_at(blob_out.pbData, blob_out.cbData)
    finally:
        kernel32.LocalFree(blob_out.pbData)


_SKIP_DIR_NAMES = frozenset(
    {"$recycle.bin", "system volume information", "recovery", "perflogs", "config.msi", "msocache"}
)


def _list_windows_drives() -> list[str]:
    if os.name != "nt":
        return ["/"]
    return [f"{chr(code)}:\\" for code in range(ord("A"), ord("Z") + 1) if os.path.isdir(f"{chr(code)}:\\")]


def browse_directories(raw_path: str | None = None) -> dict[str, Any]:
    """返回自动发现的客户端目录、可用盘符以及指定目录的直属子文件夹（仅列目录，不读文件内容）。"""
    drives = _list_windows_drives()
    detected: list[dict[str, Any]] = []
    for root_str in find_game_roots():
        data_dir, is_global_hint = _resolve_hesdk_dir(root_str)
        detected.append(
            {
                "path": root_str,
                "label": "国际服" if is_global_hint else "国服",
                "has_hesdk": data_dir is not None,
            }
        )

    cleaned = str(raw_path or "").strip()
    target: Path | None = None
    if cleaned:
        try:
            cand = Path(os.path.expandvars(cleaned)).expanduser().resolve()
            if cand.is_file():
                cand = cand.parent
            if cand.is_dir():
                target = cand
        except OSError:
            target = None
    if target is None and detected:
        target = Path(detected[0]["path"])
    if target is None and drives:
        target = Path(drives[0])

    current = str(target) if target is not None else ""
    parent = ""
    dirs: list[dict[str, Any]] = []
    if target is not None:
        if target.parent != target:
            parent = str(target.parent)
        try:
            entries = sorted(
                (
                    e
                    for e in os.scandir(target)
                    if e.name.casefold() not in _SKIP_DIR_NAMES
                    and not e.name.startswith(".")
                    and not e.is_symlink()
                    and e.is_dir(follow_symlinks=False)
                ),
                key=lambda e: e.name.casefold(),
            )
            for entry in entries[:300]:
                child_path = Path(entry.path)
                dirs.append(
                    {
                        "name": entry.name,
                        "path": str(child_path),
                        "is_game_root": _is_game_root(child_path),
                    }
                )
        except OSError:
            pass

    return {
        "detected": detected,
        "drives": drives,
        "current": current,
        "parent": parent,
        "dirs": dirs,
        "inspection": inspect_game_dir(current) if current else inspect_game_dir(""),
    }


def inspect_game_dir(raw_path: str) -> dict[str, Any]:
    """规范化用户选定的客户端目录，并返回是否检测到 HeSDK 登录数据。"""
    cleaned = str(raw_path or "").strip()
    if not cleaned:
        return {"cancelled": True, "path": "", "raw_path": "", "normalized": False, "has_hesdk": False, "hint": ""}
    normalized = _normalize_game_root(cleaned)
    chosen = normalized or cleaned
    data_dir, is_global_hint = _resolve_hesdk_dir(chosen)
    has_hesdk = data_dir is not None
    if has_hesdk:
        label = "国际服" if is_global_hint else "国服"
        hint = f"已定位{label}客户端目录，检测到 HeSDK 登录数据"
    elif normalized:
        hint = "已定位客户端目录，但尚未检测到登录缓存（请先启动游戏登录一次）"
    else:
        hint = "已填入所选目录，暂未检测到 SilverPalace / HeSDK 目录，请确认路径"
    return {
        "cancelled": False,
        "path": chosen,
        "raw_path": cleaned,
        "normalized": bool(normalized),
        "has_hesdk": has_hesdk,
        "hint": hint,
    }


def _query_reg_str(hive: int, subkey: str, value_name: str) -> str | None:
    if os.name != "nt":
        return None
    try:
        import winreg

        with winreg.OpenKey(hive, subkey) as key:
            val, _ = winreg.QueryValueEx(key, value_name)
            return str(val).strip() or None
    except OSError:
        return None


def get_device_udid(
    region: str = "cn",
    *,
    is_global: bool | None = None,
    fallback_install_key: str = "",
) -> str | None:
    """从官方启动器注册表项读取 DeviceUDID（支持国服/国际服/Epic，并可回退 installKey）。"""
    global_mode = is_global if is_global is not None else (str(region or "cn").strip().lower() != "cn")
    if os.name == "nt":
        import winreg

        cn_names = (
            r"Software\Happyelements\SilverPalaceLauncherCN",
            r"Software\WOW6432Node\Happyelements\SilverPalaceLauncherCN",
            r"Software\Happyelements\SilverPalaceLauncher",
        )
        global_names = (
            r"Software\Happyelements\SilverPalaceLauncherGlobal",
            r"Software\WOW6432Node\Happyelements\SilverPalaceLauncherGlobal",
            r"Software\Happyelements\Epic GamesSilverPalaceLauncherEpic",
            r"Software\WOW6432Node\Happyelements\Epic GamesSilverPalaceLauncherEpic",
            r"Software\Happyelements\SilverPalaceLauncherEpic",
        )
        names = global_names if global_mode else cn_names
        locations = tuple(
            (hive, subkey)
            for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER)
            for subkey in names
        )
        for hive, subkey in locations:
            found = _query_reg_str(hive, subkey, "DeviceUDID")
            if found:
                return found
        for hive, subkey in locations:
            found = _query_reg_str(hive, subkey, "installKey")
            if found:
                cleaned = found.replace("-", "").strip()
                if cleaned:
                    return cleaned
    cleaned_fallback = str(fallback_install_key or "").replace("-", "").strip()
    return cleaned_fallback or None


# --------------------------------------------------------------------------- 游戏目录与本地保险库


def _is_game_root(path: Path) -> bool:
    saved = path / "Saved"
    if not saved.is_dir():
        return False
    if (path / "Content" / "Paks").is_dir():
        return True
    return (saved / "HeSDK" / "Data").is_dir() or (saved / "HeSDKGlobal" / "Data").is_dir()


def _normalize_game_root(raw_path: str) -> str | None:
    if not isinstance(raw_path, str) or not raw_path.strip():
        return None
    cleaned = raw_path.strip().strip("\"'")
    if "," in cleaned:
        cleaned = cleaned.split(",", 1)[0].strip().strip("\"'")
    try:
        path = Path(os.path.expandvars(cleaned)).expanduser().resolve()
    except OSError:
        return None
    if path.is_file():
        path = path.parent
    candidates: list[Path] = []
    cur = path
    for _ in range(5):
        candidates.extend(
            (
                cur,
                cur / "SilverPalace",
                cur / "Silver Palace" / "SilverPalace",
                cur / "Silver Palace Epic" / "SilverPalace",
            )
        )
        parent = cur.parent
        if parent == cur:
            break
        cur = parent
    if path.name.lower() == "paks":
        candidates.append(path.parent.parent)
    for cand in candidates:
        if _is_game_root(cand):
            return str(cand)
    return None


def _discover_all_from_launcher_binding() -> list[str]:
    appdata = os.environ.get("APPDATA")
    if not appdata:
        return []
    base = Path(appdata)
    found_roots: list[str] = []
    for launcher_dir in (
        "SilverPalaceLauncherCN",
        "SilverPalaceLauncherGlobal",
        "SilverPalaceLauncherEpic",
        "Epic GamesSilverPalaceLauncherEpic",
        "SilverPalaceLauncher",
    ):
        binding = base / launcher_dir / "game_install_binding.conf.dat"
        if not binding.is_file():
            continue
        try:
            text = binding.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        for match in re.finditer(r'"([^"]*(?:SilverPalace|Silver\s*Palace)[^"]*)"', text, re.IGNORECASE):
            found = _normalize_game_root(match.group(1).replace("\\\\", "\\").replace("\\", "/"))
            if found and found not in found_roots:
                found_roots.append(found)
    return found_roots


def _discover_from_launcher_binding() -> str | None:
    roots = _discover_all_from_launcher_binding()
    return roots[0] if roots else None


def _discover_all_from_uninstall_registry() -> list[str]:
    if os.name != "nt":
        return []
    try:
        import winreg
    except ImportError:
        return []
    roots = (
        (winreg.HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
    )
    found_roots: list[str] = []
    for hive, sub in roots:
        try:
            parent = winreg.OpenKey(hive, sub)
        except OSError:
            continue
        with parent:
            count = winreg.QueryInfoKey(parent)[0]
            for idx in range(count):
                try:
                    name = winreg.EnumKey(parent, idx)
                    with winreg.OpenKey(parent, name) as entry:
                        disp, _ = winreg.QueryValueEx(entry, "DisplayName")
                        low_disp = str(disp).casefold()
                        if (
                            "白银之城" not in low_disp
                            and "白銀之城" not in low_disp
                            and "silver palace" not in low_disp
                        ):
                            continue
                        for value_name in ("InstallLocation", "InstallPath", "DisplayIcon"):
                            try:
                                loc, _ = winreg.QueryValueEx(entry, value_name)
                            except OSError:
                                continue
                            found = _normalize_game_root(str(loc))
                            if found and found not in found_roots:
                                found_roots.append(found)
                except OSError:
                    continue
    return found_roots


def _discover_from_uninstall_registry() -> str | None:
    roots = _discover_all_from_uninstall_registry()
    return roots[0] if roots else None


def _hesdk_mtime(root_str: str) -> float:
    data_dir, _ = _resolve_hesdk_dir(root_str)
    if data_dir is None:
        return 0.0
    try:
        return (data_dir / "HeSDK").stat().st_mtime
    except OSError:
        return 0.0


def find_game_roots() -> list[str]:
    """发现本机全部《白银之城》客户端目录（国服/国际服/Epic），优先环境变量，其余按最近登录排序。"""
    seen: set[str] = set()
    pinned: list[str] = []
    discovered: list[str] = []

    def add(raw: str | None, *, to_pinned: bool = False) -> None:
        if not raw:
            return
        norm = _normalize_game_root(raw)
        if not norm:
            return
        key = os.path.normcase(norm)
        if key in seen:
            return
        seen.add(key)
        (pinned if to_pinned else discovered).append(norm)

    env_path = os.environ.get("SILVER_PALACE_GAME", "").strip()
    if env_path:
        add(env_path, to_pinned=True)

    for root in _discover_all_from_launcher_binding():
        add(root)
    for root in _discover_all_from_uninstall_registry():
        add(root)
    for drive in ("C:", "D:", "E:", "F:"):
        for rel in (
            r"Games\SilverPalaceLauncherCN\Silver Palace\SilverPalace",
            r"Program Files\SilverPalaceLauncherCN\Silver Palace\SilverPalace",
            r"SilverPalaceLauncherCN\Silver Palace\SilverPalace",
            r"Games\SilverPalaceLauncherGlobal\Silver Palace\SilverPalace",
            r"Program Files\SilverPalaceLauncherGlobal\Silver Palace\SilverPalace",
            r"SilverPalaceLauncherGlobal\Silver Palace\SilverPalace",
            r"Program Files\Epic Games\SilverPalaceLauncherEpic\epic\Game\Silver Palace Epic\SilverPalace",
            r"Games\SilverPalaceLauncherEpic\epic\Game\Silver Palace Epic\SilverPalace",
        ):
            cand = Path(f"{drive}\\{rel}")
            if _is_game_root(cand):
                add(str(cand))

    discovered.sort(key=_hesdk_mtime, reverse=True)
    return pinned + discovered


def find_game_root() -> str | None:
    """按优先级自动发现本地《白银之城》客户端目录（支持国服与国际服双端共存，优先最近登录）。"""
    roots = find_game_roots()
    return roots[0] if roots else None


def _resolve_hesdk_dir(game_root: str | None) -> tuple[Path | None, bool]:
    if not game_root:
        return None, False
    base = Path(game_root)
    if (base / "HeSDK").is_file() and (base / "HeSDK.crc").is_file():
        is_global_hint = "hesdkglobal" in str(base).casefold() or "global" in str(base).casefold()
        return base, is_global_hint
    candidates: list[tuple[float, Path, bool]] = []
    for rel, is_global_hint in (("Saved/HeSDK/Data", False), ("Saved/HeSDKGlobal/Data", True)):
        cand = base / rel
        if (cand / "HeSDK").is_file() and (cand / "HeSDK.crc").is_file():
            try:
                mtime = (cand / "HeSDK").stat().st_mtime
            except OSError:
                mtime = 0.0
            candidates.append((mtime, cand, is_global_hint))
    if not candidates:
        return None, False
    candidates.sort(key=lambda item: item[0], reverse=True)
    _, best_dir, best_hint = candidates[0]
    return best_dir, best_hint


def _detect_is_global(data_dir: Path, is_global_hint: bool, kv: dict[str, bytes]) -> bool:
    if is_global_hint or data_dir.parent.name.casefold() == "hesdkglobal":
        return True
    bundle_id = decode_kv_str(kv.get("HeSDKMetaInfo.LastBundleId"))
    if "elementagames" in bundle_id.casefold():
        return True
    notify_id = decode_kv_str(kv.get("HeSDKUserInfo.HeSDKGameNotifyId"))
    if notify_id and "_cn" not in notify_id.casefold():
        return True
    saved_dir = data_dir.parent.parent
    for probe in (
        saved_dir / "Env" / "LaunchEnv.ini",
        saved_dir.parent / "SDKGamedata" / "Version" / "game.conf.dat",
    ):
        try:
            if probe.is_file() and "glb_release" in probe.read_text(encoding="utf-8", errors="ignore").casefold():
                return True
        except OSError:
            continue
    return False


def _region_from_netsilver_logs(saved_dir: Path) -> str:
    logs_dir = saved_dir / "Logs"
    if not logs_dir.is_dir():
        return ""
    try:
        candidates = sorted(
            logs_dir.glob("netsilver_*.log"),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
    except OSError:
        return ""
    for log_path in candidates[:5]:
        try:
            text = log_path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        matches = _GLOBAL_GATESVR_RE.findall(text)
        for region in reversed(matches):
            norm = region.lower()
            if norm in GLOBAL_REGIONS:
                return norm
    return ""


def _region_from_webcache_history(saved_dir: Path, server_id: str = "") -> str:
    try:
        histories = sorted(
            saved_dir.glob("webcache_*/Default/History"),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
    except OSError:
        return ""
    fallback = ""
    target_world = str(server_id or "").strip().encode("ascii", errors="ignore")
    for history_path in histories[:3]:
        try:
            raw = history_path.read_bytes()
        except OSError:
            continue
        for match in _GLOBAL_REDIRECT_RE.finditer(raw):
            region = match.group(1).decode("ascii", errors="ignore").lower()
            if region not in GLOBAL_REGIONS:
                continue
            query_bytes = match.group(2)
            world_match = re.search(rb"(?:^|&)world_id=([0-9A-Za-z_-]+)(?:&|$)", query_bytes)
            if target_world and world_match:
                if world_match.group(1) == target_world:
                    return region
            else:
                fallback = region
    return fallback


def detect_global_region(
    data_dir: Path,
    *,
    server_id: str = "",
    notify_id: str = "",
    explicit_region: str | None = None,
) -> str:
    """按优先级识别国际服大区（显式指定 -> 环境变量 -> NotifyId -> 网络日志 -> 浏览器缓存 -> 已知区服 -> 默认 asia）。"""
    for raw in (explicit_region, os.environ.get("SILVER_PALACE_GACHA_REGION")):
        norm = str(raw or "").strip().lower()
        if norm in GLOBAL_REGIONS:
            return norm
    if notify_id:
        match = _NOTIFY_REGION_RE.search(notify_id.strip())
        if match:
            norm = match.group(1).lower()
            if norm in GLOBAL_REGIONS:
                return norm
    saved_dir = data_dir.parent.parent
    from_logs = _region_from_netsilver_logs(saved_dir)
    if from_logs:
        return from_logs
    from_cache = _region_from_webcache_history(saved_dir, server_id=server_id)
    if from_cache:
        return from_cache
    mapped = KNOWN_GLOBAL_WORLD_REGIONS.get(str(server_id or "").strip())
    if mapped in GLOBAL_REGIONS:
        return mapped
    return "asia"


def read_he_kv(data_dir: str | Path) -> dict[str, bytes]:
    """读取 HeSDK 与 HeSDK.crc 并返回原始键值映射。"""
    folder = Path(data_dir)
    return read_kv_files(folder / "HeSDK", folder / "HeSDK.crc")


def _decrypt_account_payload(
    data_dir: Path,
    encoded_val: bytes,
    *,
    dpapi_unprotect: Callable[[bytes], bytes],
) -> dict[str, Any]:
    mk_file = data_dir / ".kv_mk.bin"
    if not mk_file.is_file():
        raise SessionError("找不到 .kv_mk.bin，请先启动游戏并登录一次")
    try:
        master_key = dpapi_unprotect(mk_file.read_bytes())
        b64_ct = decode_kv_str(encoded_val)
        plaintext = decrypt_aes192_cbc_sha256_hex(master_key, b64_ct)
        parsed = json.loads(plaintext.decode("utf-8"))
        if not isinstance(parsed, dict):
            raise SessionError("本地登录态数据结构异常")
        return parsed
    except SessionError:
        raise
    except (CryptoCodecError, OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise SessionError("读取本地登录态失败（可能登录数据损坏、非当前 Windows 用户或已过期）") from exc


def load_session(
    *,
    consent: bool = False,
    game_root: str | None = None,
    region: str | None = None,
    dpapi_unprotect: Callable[[bytes], bytes] = _dpapi_unprotect,
    udid_provider: Callable[[], str | None] = get_device_udid,
) -> LocalSession:
    """显式授权后，在内存中解密并构造当前用户的本地 HeSDK 会话对象（支持国服与国际服）。"""
    require_consent(consent)
    resolved_root = _normalize_game_root(game_root) if game_root else find_game_root()
    if game_root and not resolved_root:
        resolved_root = game_root
    data_dir, is_global_hint = _resolve_hesdk_dir(resolved_root)
    if data_dir is None:
        raise SessionError("找不到游戏登录数据（Saved/HeSDK/Data 或 Saved/HeSDKGlobal/Data）。请先启动《白银之城》并登录。")
    kv = read_he_kv(data_dir)
    onekey = kv.get("HeSDKAccount.HeSDKUserInfo_onekey")
    if onekey is None:
        raise SessionError("本地没有 HeSDK 登录会话，请先启动游戏并登录一次。")
    account = _decrypt_account_payload(data_dir, onekey, dpapi_unprotect=dpapi_unprotect)
    channel_token = str(account.get("ChannelToken") or "")
    hei_token = str(account.get("HeiToken") or "")
    if not channel_token or not hei_token:
        raise SessionError("本地登录会话缺少令牌，请重新启动游戏登录。")

    is_global = _detect_is_global(data_dir, is_global_hint, kv)
    install_key = decode_kv_str(kv.get("HeSDKDC.InstallKey"))
    if udid_provider is get_device_udid:
        udid = get_device_udid(is_global=is_global, fallback_install_key=install_key) or ""
    else:
        udid = udid_provider() or install_key.replace("-", "").strip()
    if not udid:
        launcher_hint = "SilverPalaceLauncherGlobal" if is_global else "SilverPalaceLauncherCN"
        raise SessionError(f"读不到启动器的 DeviceUDID（注册表 {launcher_hint}）")

    server_id = decode_kv_str(kv.get("HeSDKUserInfo.HeSDKGameServerId")) or str(
        account.get("ServerId") or ""
    )
    role_id = decode_kv_str(kv.get("HeSDKUserInfo.HeSDKGameRoleId"))
    user_id = decode_kv_str(kv.get("HeSDKUserInfo.HeSDKGameUserId")) or str(
        account.get("SdkUid") or ""
    )
    if not server_id or not role_id or not user_id:
        raise SessionError("本地登录数据里缺少角色或区服信息，请进入游戏后再试。")

    notify_id = decode_kv_str(kv.get("HeSDKUserInfo.HeSDKGameNotifyId"))
    resolved_region = (
        detect_global_region(
            data_dir,
            server_id=server_id,
            notify_id=notify_id,
            explicit_region=region,
        )
        if is_global
        else "cn"
    )
    default_channel = "google" if is_global else "mobile"
    return LocalSession(
        server_id=server_id,
        role_id=role_id,
        user_id=user_id,
        channel_name=str(account.get("ChannelName") or default_channel),
        channel_token=channel_token,
        hei_token=hei_token,
        game_version=decode_kv_str(kv.get("HeSDKMetaInfo.LastVersion")) or "1.0.0.0",
        hotfix_version=decode_kv_str(kv.get("HeSDKMetaInfo.LastGameHotfixVersion")) or "",
        nickname=str(account.get("Nickname") or ""),
        region=resolved_region,
        udid=udid,
        is_global=is_global,
    )


# --------------------------------------------------------------------------- 官方换票与五池拉取


def _request_one_time_ticket(
    session: LocalSession,
    *,
    http_post: Callable[..., Any],
    endpoint: RegionEndpoint,
) -> str:
    try:
        server_pub = PROTOCOL_OVERRIDES.get("sdk_server_pub") or SDK_SERVER_PUB
        channel = EcdhAesGcmChannel(server_pub)
        encrypted_body = channel.encrypt_json(
            {
                "channelToken": session.channel_token,
                "heiToken": session.hei_token,
                "udid": session.udid,
                "channelName": session.channel_name or ("google" if endpoint.is_global else "email"),
            }
        )
    except CryptoCodecError as exc:
        raise SessionError("构造 HeSDK 加密请求失败") from exc

    if endpoint.is_global:
        base_url = PROTOCOL_OVERRIDES.get("global_sdk_base_url") or endpoint.sdk_base_url
        dc_appid = PROTOCOL_OVERRIDES.get("global_sdk_dc_appid") or endpoint.sdk_dc_appid
    else:
        base_url = PROTOCOL_OVERRIDES.get("sdk_base_url") or endpoint.sdk_base_url
        dc_appid = PROTOCOL_OVERRIDES.get("sdk_dc_appid") or endpoint.sdk_dc_appid
    if not base_url.endswith("/"):
        base_url += "/"
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Lys-Service": "app",
        "Lys-Client-Pub": channel.client_spki_b64,
        "lys-request-base64encoded": "true",
        "sdk-udid": session.udid,
        "sdk-appid": "silver",
        "sdk-channelname": session.channel_name or ("google" if endpoint.is_global else "mobile"),
        "sdk-gameversion": session.game_version,
        "sdk-platform": "windows",
        "Lys-TraceId": uuid.uuid4().hex,
        "Lys-DcAppId": dc_appid,
        "Lys-SessionId": uuid.uuid4().hex.upper(),
        "Lys-PageSource": "login",
    }
    try:
        resp = http_post(
            base_url + "api/v3/passport/authorize",
            headers=headers,
            data=encrypted_body,
            timeout=20,
        )
    except requests.RequestException as exc:
        raise SessionError("无法连接 HeSDK 登录服务，请检查网络") from exc
    try:
        envelope = resp.json()
    except Exception as exc:
        raise SessionError(f"HeSDK 返回异常（HTTP {getattr(resp, 'status_code', '?')}）") from exc
    if not isinstance(envelope, dict) or envelope.get("code") != 0:
        raise SessionError("登录态验证失败，请重新启动游戏登录后再试")
    try:
        decrypted = channel.decrypt_json(str(envelope.get("data") or ""))
    except CryptoCodecError as exc:
        raise SessionError("无法解密 HeSDK 登录响应") from exc
    ticket = str(decrypted.get("ticket") or "")
    if not ticket:
        raise SessionError("HeSDK 未返回 ticket，请重新登录游戏后再试。")
    return ticket


def build_gacha_redirect_url(
    session: LocalSession,
    ticket: str,
    pool_id: str,
    ts: int | None = None,
) -> str:
    endpoint = resolve_endpoint(session.region, is_global=session.is_global)
    stamp = int(time.time()) if ts is None else int(ts)
    params = (
        ("inapp", "1"),
        ("lang", endpoint.lang),
        ("packtype", "release"),
        ("pool_id", str(pool_id)),
        ("region", endpoint.region),
        ("role_id", session.role_id),
        ("ticket", ticket),
        ("timeoffset", endpoint.time_offset),
        ("timestamp", str(stamp)),
        ("udid", session.udid),
        ("user_id", session.user_id),
        ("world_id", session.server_id),
    )
    query = "&".join(f"{k}={urllib.parse.quote(str(v), safe='')}" for k, v in params)
    secret = PROTOCOL_OVERRIDES.get("gacha_secret") or GACHA_SECRET
    host = (
        (PROTOCOL_OVERRIDES.get("global_gacha_host") or endpoint.gacha_host)
        if endpoint.is_global
        else (PROTOCOL_OVERRIDES.get("gacha_host") or endpoint.gacha_host)
    )
    sign = hashlib.md5((query + secret).encode("utf-8")).hexdigest()
    return f"https://{host}/gacha/redirect?{query}&sign={sign}"


def fetch_pool(
    session: LocalSession,
    pool_id: str,
    *,
    http_post: Callable[..., Any] | None = None,
    http_get: Callable[..., Any] | None = None,
    sleep_sec: float = DEFAULT_PAGE_DELAY_SEC,
    progress_cb: ProgressCallback | None = None,
    client: GachaHttpClient | None = None,
) -> list[dict[str, Any]]:
    """拉取单个卡池全量记录（按官方返回顺序，最新在前，含 seen_order）。"""
    pid = str(pool_id)
    pname = pool_label(pid, pid)
    endpoint = resolve_endpoint(session.region, is_global=session.is_global)
    emit_progress(
        progress_cb,
        percent=10,
        stage="换取卡池凭证",
        detail=f"{pname}：正在申请访问凭证",
        pool_id=pid,
        pool_name=pname,
        pool_index=1,
        pool_total=1,
        page=0,
        fetched=0,
    )
    post_fn = http_post if http_post is not None else requests.post
    ticket = _request_one_time_ticket(session, http_post=post_fn, endpoint=endpoint)
    redirect_url = build_gacha_redirect_url(session, ticket, pid)

    def _run_with_client(active_client: GachaHttpClient) -> list[dict[str, Any]]:
        try:
            access_token, list_path = active_client.exchange_redirect_info(redirect_url)
            active_host = (
                (PROTOCOL_OVERRIDES.get("global_gacha_host") or endpoint.gacha_host)
                if endpoint.is_global
                else (PROTOCOL_OVERRIDES.get("gacha_host") or endpoint.gacha_host)
            )
            _, rows = active_client.fetch_paginated_records(
                host=active_host,
                access_token=access_token,
                resolve_pool_id=lambda _name: pid,
                initial_pool_id=pid,
                list_path=list_path,
                sleep_sec=sleep_sec,
                progress_cb=progress_cb,
            )
            return rows
        except GachaApiError as exc:
            raise SessionError(str(exc)) from exc

    if client is not None:
        return _run_with_client(client)
    with GachaHttpClient(http_get=http_get) as local_client:
        return _run_with_client(local_client)


def sync(
    *,
    consent: bool = False,
    game_root: str | None = None,
    region: str | None = None,
    pools: tuple[str, ...] = POOL_ORDER,
    dpapi_unprotect: Callable[[bytes], bytes] = _dpapi_unprotect,
    udid_provider: Callable[[], str | None] = get_device_udid,
    http_post: Callable[..., Any] | None = None,
    http_get: Callable[..., Any] | None = None,
    sleep_sec: float = DEFAULT_PAGE_DELAY_SEC,
    pool_delay_sec: float | None = None,
    progress_cb: ProgressCallback | None = None,
) -> dict[str, Any]:
    """显式授权后复用连接池同步全部 5 池（含 4001）。返回值绝不含任何令牌或密钥。"""
    require_consent(consent)
    valid_pools = [str(p) for p in pools if str(p) in POOLS]
    total_pools = len(valid_pools)
    emit_progress(
        progress_cb,
        percent=5,
        stage="读取本地会话",
        detail="正在读取并解密本地 HeSDK 登录态",
        pool_total=total_pools,
    )
    session = load_session(
        consent=True,
        game_root=game_root,
        region=region,
        dpapi_unprotect=dpapi_unprotect,
        udid_provider=udid_provider,
    )
    emit_progress(
        progress_cb,
        percent=10,
        stage="读取本地会话",
        detail=f"已读取本地登录态，准备同步 {total_pools} 个卡池",
        pool_total=total_pools,
    )

    out_pools: dict[str, list[dict[str, Any]]] = {}
    errors: list[str] = []
    total_fetched = 0
    if not total_pools:
        emit_progress(
            progress_cb,
            percent=90,
            stage="拉取卡池记录",
            detail="无有效卡池",
            pool_total=0,
            fetched=0,
        )

    post_session = requests.Session() if http_post is None else None
    post_fn = http_post if http_post is not None else post_session.post  # type: ignore[union-attr]
    try:
        with GachaHttpClient(http_get=http_get) as client:
            for idx, pid in enumerate(valid_pools, 1):
                if idx > 1:
                    client.sleep_between_batches(sleep_sec, batch_delay_sec=pool_delay_sec)
                pname = POOLS[pid].name
                start_pct = 10 + int((idx - 1) * 80 / total_pools)
                end_pct = 10 + int(idx * 80 / total_pools)

                def _pool_progress(evt: dict[str, Any]) -> None:
                    mapped = start_pct + int(round((end_pct - start_pct) * (evt["percent"] / 100.0)))
                    cum_fetched = total_fetched + int(evt["fetched"])
                    page_no = int(evt["page"])
                    if evt["stage"] == "等待限流冷却":
                        detail = f"{pname}（{idx}/{total_pools}）：{evt['detail']}"
                    elif page_no > 0:
                        detail = f"{pname}（{idx}/{total_pools}）：第 {page_no} 页，累计 {cum_fetched} 条"
                    else:
                        detail = f"{pname}（{idx}/{total_pools}）：正在换取访问凭证"
                    emit_progress(
                        progress_cb,
                        percent=mapped,
                        stage=evt["stage"],
                        detail=detail,
                        pool_id=pid,
                        pool_name=pname,
                        pool_index=idx,
                        pool_total=total_pools,
                        page=page_no,
                        fetched=cum_fetched,
                    )

                try:
                    rows = fetch_pool(
                        session,
                        pid,
                        http_post=post_fn,
                        http_get=http_get,
                        sleep_sec=sleep_sec,
                        progress_cb=_pool_progress if progress_cb is not None else None,
                        client=client,
                    )
                    out_pools[pid] = rows
                    total_fetched += len(rows)
                except SessionError as exc:
                    errors.append(f"{pname}: {exc}")
                    emit_progress(
                        progress_cb,
                        percent=end_pct,
                        stage="卡池同步失败",
                        detail=f"{pname}（{idx}/{total_pools}）：{exc}",
                        pool_id=pid,
                        pool_name=pname,
                        pool_index=idx,
                        pool_total=total_pools,
                        page=0,
                        fetched=total_fetched,
                    )
                    low = str(exc).lower()
                    if "登录态" in str(exc) or "ticket" in low or "invalid_ticket" in low:
                        break
    finally:
        if post_session is not None:
            post_session.close()

    return {
        "session": session.public_info(),
        "pools": out_pools,
        "errors": errors,
    }
