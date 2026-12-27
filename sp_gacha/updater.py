# -*- coding: utf-8 -*-
"""SPG1 加密增量图鉴与素材热更新模块（参考 EHS1：gzip + AES-256-GCM + SHA-256 内容寻址）。

安全与边界：
  1. 严格按需手动触发，绝不在启动时偷偷联网；
  2. 仅允许更新白名单纯数据（catalog.json）与 4 类白名单图片（.webp/.png/.jpg/.jpeg），
     严禁落地任何代码、脚本或可执行文件；
  3. 远端拉取使用独立 requests.Session（不携带 HeSDK 令牌）、禁止重定向（allow_redirects=False）、
     强制 HTTPS（单测可显式允许 127.0.0.1）、先校验 SHA-256 再解 SPG1 AEAD 认证标签；
  4. 所有落盘通过同目录临时文件 + flush + fsync + os.replace 原子替换，绝不触碰 data/gacha.db。
"""
from __future__ import annotations

import base64
import gzip
import hashlib
import io
import json
import os
import re
import tempfile
import zipfile
from collections.abc import Callable
from pathlib import Path
from secrets import token_bytes
from typing import Any
from urllib.parse import urlsplit

import requests
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

import copy
from .catalog import validate_catalog
from .constants import ART_ADJUST, PROTOCOL_OVERRIDES, apply_catalog_override, get_public_catalog
from .security import ensure_plain_dir, is_plain, json_bytes, valid_path_segment
from .stats import _spread
from .store import Store

SPG1_MAGIC = b"SPG1"
_SPG1_KDF_SALT = b"silverpalace.spg1.salt.v1"

MANIFEST_SCHEMA = "silverpalace.gacha-pack.v1"
MANIFEST_VERSION = 1
DEFAULT_ORIGINS: tuple[str, ...] = ()

SHA256_RE = re.compile(r"^[a-f0-9]{64}$")
IMAGE_EXTS = frozenset((".avif", ".webp", ".png", ".jpg", ".jpeg"))
ALLOWED_ASSET_PREFIXES = (
    ("character_portrait",),
    ("character_transparent",),
    ("character_bust",),
    ("motive_artwork",),
    ("motive_artwork", "full_artwork_2560x1280"),
)

MAX_IMPORT_HTTP_BODY_BYTES = 16 * 1024 * 1024
# Base64 编码后体积约膨胀 4/3，扣减 JSON 包装开销后为离线单包导入的真实上限
MAX_OFFLINE_PACK_BYTES = 11 * 1024 * 1024
MAX_MANIFEST_BYTES = 2 * 1024 * 1024
MAX_SHARD_BYTES = 12 * 1024 * 1024
MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024
MAX_ZIP_FILES = 128
MAX_ZIP_TOTAL_BYTES = 32 * 1024 * 1024

_CRYPTO_ERRORS = (ValueError, TypeError, OverflowError, InvalidTag, gzip.BadGzipFile, OSError)


class UpdateError(RuntimeError):
    """更新清单校验失败、网络异常、口令错误或包内容不合法。"""


# --------------------------------------------------------------------------- SPG1 加密容器


def derive_pack_key(passphrase: str = "") -> bytes:
    """派生 32 字节 AES-256 密钥：支持普通口令（scrypt）、sha256:<种子> 与 64 位十六进制密钥。"""
    cleaned = (passphrase or "").strip()
    if not cleaned:
        raise UpdateError("请先在「高级设置」中填写解密口令")
    if cleaned.startswith("sha256:"):
        seed = cleaned[7:]
        if not seed:
            raise UpdateError("sha256: 后不能为空")
        return hashlib.sha256(seed.encode("utf-8")).digest()
    if SHA256_RE.fullmatch(cleaned.lower()):
        return bytes.fromhex(cleaned)
    return hashlib.scrypt(
        cleaned.encode("utf-8"),
        salt=_SPG1_KDF_SALT,
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )


def encode_spg1(raw: bytes, *, key: bytes | None = None, compress: bool = True) -> bytes:
    """将字节载荷封装为 SPG1（4B magic + 1B flags + 12B nonce + AES-256-GCM 密文与标签）。"""
    if key is None or len(key) != 32:
        raise UpdateError("缺少有效的 32 字节加密密钥")
    active_key = key
    flags = bytes([1 if compress else 0])
    payload = gzip.compress(raw, compresslevel=6, mtime=0) if compress else raw
    nonce = token_bytes(12)
    aad = SPG1_MAGIC + flags
    ct = AESGCM(active_key).encrypt(nonce, payload, aad)
    return aad + nonce + ct


def decode_spg1(blob: bytes, *, key: bytes | None = None) -> bytes:
    """认证解密 SPG1 容器，防 gzip 炸弹，且在 except 外重抛以防异常链残留明文。"""
    if key is None or len(key) != 32:
        raise UpdateError("缺少有效的 32 字节解密密钥")
    active_key = key
    if isinstance(blob, (bytes, bytearray)) and len(blob) >= 33 and blob[:4] == SPG1_MAGIC:
        flags = blob[4]
        if flags in (0, 1):
            aad = bytes(blob[:5])
            nonce = bytes(blob[5:17])
            ciphertext = bytes(blob[17:])
            try:
                plain = AESGCM(active_key).decrypt(nonce, ciphertext, aad)
                if flags == 0:
                    if len(plain) > MAX_DECOMPRESSED_BYTES:
                        raise ValueError("载荷超限")
                    return plain
                with gzip.GzipFile(fileobj=io.BytesIO(plain), mode="rb") as gz:
                    out = gz.read(MAX_DECOMPRESSED_BYTES + 1)
                if len(out) > MAX_DECOMPRESSED_BYTES:
                    raise ValueError("解压超限")
                return out
            except _CRYPTO_ERRORS:
                pass
    raise UpdateError("更新包解密失败（口令不匹配或文件已损坏）")


# --------------------------------------------------------------------------- 路径与清单白名单校验


def normalize_asset_relpath(relpath: str) -> tuple[str, ...]:
    """校验资源相对路径仅落入 4 类白名单目录与允许图片后缀，返回安全路径分量元组。"""
    if not isinstance(relpath, str) or not relpath or "\\" in relpath or relpath.startswith("/"):
        raise UpdateError(f"非法素材路径: {relpath!r}")
    parts = tuple(relpath.split("/"))
    if len(parts) not in (2, 3):
        raise UpdateError(f"非法素材目录层级: {relpath!r}")
    if parts[:-1] not in ALLOWED_ASSET_PREFIXES:
        raise UpdateError(f"素材分类不在白名单内: {relpath!r}")
    if not all(valid_path_segment(p) for p in parts):
        raise UpdateError(f"素材路径含非法字符: {relpath!r}")
    if Path(parts[-1]).suffix.lower() not in IMAGE_EXTS:
        raise UpdateError(f"素材扩展名不在白名单内: {relpath!r}")
    return parts


def validate_origin_url(url: str, *, allow_loopback_http: bool = False) -> str:
    """校验远端更新源 URL（仅放行 HTTPS，测试时可显式放行 127.0.0.1 HTTP）。"""
    if not isinstance(url, str):
        raise UpdateError("更新源地址无效")
    cleaned = url.strip()
    if not cleaned or any(ch.isspace() for ch in cleaned):
        raise UpdateError("更新源地址无效")
    parsed = urlsplit(cleaned)
    scheme = parsed.scheme.lower()
    host = (parsed.hostname or "").lower()
    if parsed.query or parsed.fragment or not host:
        raise UpdateError("更新源地址不能包含查询参数或片段")
    if scheme == "https":
        return cleaned.rstrip("/") + "/"
    if allow_loopback_http and scheme == "http" and host == "127.0.0.1":
        return cleaned.rstrip("/") + "/"
    raise UpdateError("更新源仅支持 https:// 地址")


def validate_manifest(doc: Any) -> dict[str, Any]:
    """严格校验远端 manifest.json 的 schema、内容寻址文件名与 SHA-256。"""
    if (
        not isinstance(doc, dict)
        or doc.get("version") != MANIFEST_VERSION
        or doc.get("schema") != MANIFEST_SCHEMA
    ):
        raise UpdateError("远端更新清单格式无效")
    updated_at = str(doc.get("updatedAt") or "").strip()

    catalog_entry = doc.get("catalog")
    clean_catalog: dict[str, Any] | None = None
    if catalog_entry is not None:
        if not isinstance(catalog_entry, dict):
            raise UpdateError("清单 catalog 条目无效")
        digest = str(catalog_entry.get("sha256") or "").strip().lower()
        plain_digest = str(catalog_entry.get("plain_sha256") or "").strip().lower()
        filename = str(catalog_entry.get("file") or "").strip()
        size = int(catalog_entry.get("bytes") or 0)
        if not SHA256_RE.fullmatch(digest) or filename != f"catalog.{digest}.bin" or size < 0 or size > MAX_SHARD_BYTES:
            raise UpdateError("清单 catalog 分片校验信息无效")
        if plain_digest and not SHA256_RE.fullmatch(plain_digest):
            raise UpdateError("清单 catalog 明文哈希无效")
        clean_catalog = {"file": filename, "sha256": digest, "plain_sha256": plain_digest, "bytes": size}

    assets_raw = doc.get("assets") or {}
    if not isinstance(assets_raw, dict):
        raise UpdateError("清单 assets 条目无效")
    clean_assets: dict[str, dict[str, Any]] = {}
    for relpath, entry in assets_raw.items():
        norm_key = "/".join(normalize_asset_relpath(str(relpath)))
        if not isinstance(entry, dict):
            raise UpdateError(f"素材清单条目无效: {norm_key}")
        digest = str(entry.get("sha256") or "").strip().lower()
        plain_digest = str(entry.get("plain_sha256") or "").strip().lower()
        filename = str(entry.get("file") or "").strip()
        size = int(entry.get("bytes") or 0)
        if not SHA256_RE.fullmatch(digest) or filename != f"assets/{digest}.bin" or size < 0 or size > MAX_SHARD_BYTES:
            raise UpdateError(f"素材分片校验信息无效: {norm_key}")
        if plain_digest and not SHA256_RE.fullmatch(plain_digest):
            raise UpdateError(f"素材明文哈希无效: {norm_key}")
        clean_assets[norm_key] = {
            "file": filename,
            "sha256": digest,
            "plain_sha256": plain_digest,
            "bytes": size,
        }

    return {
        "version": MANIFEST_VERSION,
        "schema": MANIFEST_SCHEMA,
        "updatedAt": updated_at,
        "catalog": clean_catalog,
        "assets": clean_assets,
    }


def _atomic_write_bytes(target: Path, data: bytes, *, boundary: Path | None = None) -> None:
    ensure_plain_dir(target.parent, create=True, boundary=boundary)
    if target.exists() and not is_plain(target):
        raise UpdateError("目标路径存在符号链接或重解析点")
    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=target.parent,
            prefix=".upd_",
            suffix=".part",
            delete=False,
        ) as tmp:
            tmp_path = Path(tmp.name)
            tmp.write(data)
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


def _catalog_has_effective_diff(remote_doc: dict[str, Any]) -> bool:
    """比较远端 catalog 与本机当前已生效目录是否存在实质差异（忽略密文随机 nonce 与未覆写的内置项）。"""
    clean = validate_catalog(remote_doc)
    cur = get_public_catalog()

    if clean["pools"] and clean["pools"] != cur.get("pools"):
        return True
    if clean["periods"] and clean["periods"] != cur.get("periods"):
        return True

    if clean["roles"]:
        cur_roles = {str(r["id"]): r for r in (cur.get("roles") or [])}
        for r in clean["roles"]:
            if cur_roles.get(str(r["id"])) != r:
                return True

    if clean["motives"]:
        cur_motives = {str(m["id"]): m for m in (cur.get("motives") or [])}
        for m in clean["motives"]:
            if cur_motives.get(str(m["id"])) != m:
                return True

    if clean["signature_pairs"]:
        cur_pairs = {(p["charId"], p["motiveId"]) for p in (cur.get("signature_pairs") or [])}
        for p in clean["signature_pairs"]:
            if (p["charId"], p["motiveId"]) not in cur_pairs:
                return True

    if clean["art_adjust"]:
        sim = copy.deepcopy(ART_ADJUST)
        for slot, mapping in clean["art_adjust"].items():
            bucket = sim.setdefault(slot, {})
            for asset_id, adj in mapping.items():
                if adj:
                    bucket[asset_id] = dict(adj)
                else:
                    bucket.pop(asset_id, None)
            if not bucket:
                sim.pop(slot, None)
        if sim != ART_ADJUST:
            return True

    if clean["protocol"] != PROTOCOL_OVERRIDES:
        return True

    return False


def _local_catalog_plain_sha() -> str:
    cur = validate_catalog(get_public_catalog())
    return hashlib.sha256(json_bytes(cur, indent=2)).hexdigest()


# --------------------------------------------------------------------------- 更新管理器


class UpdateManager:
    """管理本机更新源配置、状态记录、远端增量拉取与离线加密包导入。"""

    def __init__(
        self,
        *,
        app_root: Path,
        assets_dir: Path | None = None,
        config_dir: Path | None = None,
        store: Store | None = None,
        allow_loopback_http: bool = False,
    ) -> None:
        self.app_root = Path(app_root)
        self.assets_dir = Path(assets_dir) if assets_dir is not None else (self.app_root / "assets_cg")
        self.config_dir = Path(config_dir) if config_dir is not None else (self.app_root / "data")
        self.catalog_path = self.app_root / "catalog.json"
        self.config_path = self.config_dir / "update_config.json"
        self.state_path = self.config_dir / "update_state.json"
        self.store = store
        self.allow_loopback_http = allow_loopback_http

    # ---- 配置与状态持久化（仅存非敏感地址与哈希，不混入 gacha.db） ----

    def load_config(self) -> dict[str, Any]:
        default = {"origins": list(DEFAULT_ORIGINS), "has_passphrase": False}
        if not is_plain(self.config_path) or not self.config_path.is_file():
            return default
        try:
            raw = json.loads(self.config_path.read_text(encoding="utf-8-sig"))
        except (OSError, json.JSONDecodeError):
            return default
        origins = [str(u).strip() for u in (raw.get("origins") or []) if str(u).strip()]
        passphrase = str(raw.get("passphrase") or "")
        return {
            "origins": origins,
            "has_passphrase": bool(passphrase),
            "_passphrase": passphrase,
        }

    def public_config(self) -> dict[str, Any]:
        cfg = self.load_config()
        st = self._load_state()
        return {
            "origins": cfg["origins"],
            "has_passphrase": cfg["has_passphrase"],
            "catalog_sha256": st.get("catalog_sha256", ""),
            "updated_at": st.get("updated_at", ""),
            "installed_assets": len(st.get("assets") or {}),
            "assets_dir": str(self.assets_dir),
        }

    def save_config(
        self,
        *,
        origins: list[str] | None = None,
        passphrase: str | None = None,
    ) -> dict[str, Any]:
        current = self.load_config()
        new_origins = current["origins"]
        if origins is not None:
            if not isinstance(origins, list):
                raise UpdateError("origins 必须为 URL 数组")
            new_origins = []
            for item in origins:
                if str(item or "").strip():
                    new_origins.append(
                        validate_origin_url(str(item), allow_loopback_http=self.allow_loopback_http)
                    )
        new_pass = current.get("_passphrase", "") if passphrase is None else str(passphrase).strip()
        payload = {"origins": new_origins, "passphrase": new_pass}
        _atomic_write_bytes(self.config_path, json_bytes(payload, indent=2))
        return self.public_config()

    def _load_state(self) -> dict[str, Any]:
        if not is_plain(self.state_path) or not self.state_path.is_file():
            return {"catalog_sha256": "", "updated_at": "", "assets": {}}
        try:
            raw = json.loads(self.state_path.read_text(encoding="utf-8-sig"))
            if isinstance(raw, dict):
                return {
                    "catalog_sha256": str(raw.get("catalog_sha256") or ""),
                    "updated_at": str(raw.get("updated_at") or ""),
                    "assets": dict(raw.get("assets") or {}),
                }
        except (OSError, json.JSONDecodeError):
            pass
        return {"catalog_sha256": "", "updated_at": "", "assets": {}}

    def _save_state(self, state: dict[str, Any]) -> None:
        _atomic_write_bytes(self.state_path, json_bytes(state, indent=2))

    # ---- 远端安全传输（参考 dictionary_updates.py：无重定向、15s 超时、1 次重试、独立 Session） ----

    def _fetch_bytes(
        self,
        session: requests.Session | None,
        origin: str,
        rel_path: str,
        *,
        max_bytes: int,
        http_get: Callable[..., Any] | None = None,
        revalidate: bool = False,
    ) -> bytes:
        url = origin.rstrip("/") + "/" + rel_path.lstrip("/")
        headers = {"User-Agent": "SilverPalaceGacha/1.0", "Accept": "application/octet-stream, application/json"}
        if revalidate:
            headers["Cache-Control"] = "no-cache"
        getter = http_get if http_get is not None else session.get  # type: ignore[union-attr]
        last_err: Exception | None = None
        for attempt in range(2):
            try:
                resp = getter(url, headers=headers, timeout=15, allow_redirects=False)
            except (requests.ConnectionError, requests.Timeout, TimeoutError, OSError) as exc:
                last_err = exc
                if attempt == 0:
                    continue
                raise UpdateError("无法连接更新源，请检查网络或切换备用源") from exc
            except requests.RequestException as exc:
                raise UpdateError("更新源请求失败") from exc
            status = getattr(resp, "status_code", 0)
            if status != 200:
                raise UpdateError(f"更新源返回 HTTP {status}")
            content = getattr(resp, "content", b"")
            if not isinstance(content, (bytes, bytearray)):
                raise UpdateError("更新源返回非字节响应")
            if len(content) > max_bytes:
                raise UpdateError("远端更新文件体积超出安全上限")
            return bytes(content)
        raise UpdateError("更新源请求超时") from last_err

    def _fetch_manifest_with_fallback(
        self,
        origins: list[str],
        *,
        http_get: Callable[..., Any] | None = None,
    ) -> tuple[str, dict[str, Any]]:
        if not origins:
            raise UpdateError("尚未配置远端更新源地址")
        errors: list[str] = []
        sess = requests.Session() if http_get is None else None
        try:
            for raw_origin in origins:
                try:
                    origin = validate_origin_url(raw_origin, allow_loopback_http=self.allow_loopback_http)
                    raw = self._fetch_bytes(
                        sess,
                        origin,
                        "manifest.json",
                        max_bytes=MAX_MANIFEST_BYTES,
                        http_get=http_get,
                        revalidate=True,
                    )
                    manifest = validate_manifest(json.loads(raw.decode("utf-8-sig")))
                    return origin, manifest
                except (UpdateError, ValueError, UnicodeDecodeError, json.JSONDecodeError) as exc:
                    errors.append(f"{raw_origin}: {exc}")
        finally:
            if sess is not None:
                sess.close()
        raise UpdateError("所有更新源均不可用（" + "; ".join(errors[:2]) + "）")

    def _diff_manifest(self, manifest: dict[str, Any]) -> tuple[bool, list[str], int]:
        state = self._load_state()
        local_cat_sha = state.get("catalog_sha256", "")
        cat = manifest.get("catalog")
        catalog_pending = False
        if cat:
            if cat["sha256"] == local_cat_sha and self.catalog_path.is_file():
                catalog_pending = False
            elif (
                cat.get("plain_sha256")
                and not PROTOCOL_OVERRIDES
                and cat["plain_sha256"] == _local_catalog_plain_sha()
            ):
                catalog_pending = False
            else:
                catalog_pending = True
        local_assets = state.get("assets") or {}
        pending_assets: list[str] = []
        pending_bytes = int(cat["bytes"]) if (catalog_pending and cat) else 0
        for relpath, info in (manifest.get("assets") or {}).items():
            target = self.assets_dir.joinpath(*relpath.split("/"))
            if local_assets.get(relpath) == info["sha256"] and target.is_file():
                continue
            plain_sha = info.get("plain_sha256") or ""
            if plain_sha and is_plain(target) and target.is_file():
                try:
                    if hashlib.sha256(target.read_bytes()).hexdigest() == plain_sha:
                        continue
                except OSError:
                    pass
            pending_assets.append(relpath)
            pending_bytes += int(info["bytes"])
        return catalog_pending, pending_assets, pending_bytes

    def check_remote(
        self,
        *,
        origins: list[str] | None = None,
        http_get: Callable[..., Any] | None = None,
    ) -> dict[str, Any]:
        cfg = self.load_config()
        use_origins = origins if origins is not None else cfg["origins"]
        used_origin, manifest = self._fetch_manifest_with_fallback(use_origins, http_get=http_get)
        catalog_pending, pending_assets, pending_bytes = self._diff_manifest(manifest)

        # 兼容无 plain_sha256 或仅密文 nonce 不同的远端 manifest：拉取轻量 catalog 分片核对实质差异
        cat_info = manifest.get("catalog")
        if catalog_pending and cat_info:
            sess = requests.Session() if http_get is None else None
            try:
                raw_bin = self._fetch_bytes(
                    sess, used_origin, cat_info["file"], max_bytes=MAX_SHARD_BYTES, http_get=http_get
                )
                if hashlib.sha256(raw_bin).hexdigest() == cat_info["sha256"]:
                    key = derive_pack_key(cfg.get("_passphrase", ""))
                    plain = decode_spg1(raw_bin, key=key)
                    doc = json.loads(plain.decode("utf-8-sig"))
                    if not _catalog_has_effective_diff(doc):
                        catalog_pending = False
                        pending_bytes = max(0, pending_bytes - int(cat_info["bytes"]))
            except (UpdateError, ValueError, UnicodeDecodeError, json.JSONDecodeError):
                pass
            finally:
                if sess is not None:
                    sess.close()

        manifest_sig_payload = {
            "updatedAt": manifest["updatedAt"],
            "catalog_sha256": (cat_info or {}).get("sha256", ""),
            "assets": {k: v.get("sha256", "") for k, v in sorted((manifest.get("assets") or {}).items())},
        }
        manifest_digest = hashlib.sha256(
            json.dumps(manifest_sig_payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
        ).hexdigest()[:16]

        return {
            "origin": used_origin,
            "updated_at": manifest["updatedAt"],
            "manifest_digest": manifest_digest,
            "has_update": catalog_pending or bool(pending_assets),
            "catalog_pending": catalog_pending,
            "pending_assets": pending_assets,
            "pending_asset_count": len(pending_assets),
            "pending_bytes": pending_bytes,
            "total_remote_assets": len(manifest["assets"]),
        }

    def _apply_catalog_and_migrate(self, catalog_doc: dict[str, Any]) -> tuple[dict[str, Any], int]:
        validated = validate_catalog(catalog_doc)
        # 二次幂等校验并在落盘前完成内存应用，防止无效目录覆盖磁盘上原有的正常 catalog.json
        validated = validate_catalog(validated)
        public_cat = apply_catalog_override(validated)
        _atomic_write_bytes(self.catalog_path, json_bytes(validated, indent=2), boundary=self.app_root)
        _spread.cache_clear()
        upgraded = self.store.upgrade_unknown_keys() if self.store is not None else 0
        return public_cat, upgraded

    def apply_remote(
        self,
        *,
        origins: list[str] | None = None,
        passphrase: str | None = None,
        http_get: Callable[..., Any] | None = None,
    ) -> dict[str, Any]:
        cfg = self.load_config()
        use_origins = origins if origins is not None else cfg["origins"]
        active_pass = cfg.get("_passphrase", "") if passphrase is None else str(passphrase).strip()
        key = derive_pack_key(active_pass)

        used_origin, manifest = self._fetch_manifest_with_fallback(use_origins, http_get=http_get)
        catalog_pending, pending_assets, _ = self._diff_manifest(manifest)
        state = self._load_state()
        catalog_updated = False
        upgraded_rows = 0
        updated_assets: list[str] = []

        sess = requests.Session() if http_get is None else None
        try:
            if catalog_pending and manifest.get("catalog"):
                cat_info = manifest["catalog"]
                raw_bin = self._fetch_bytes(
                    sess, used_origin, cat_info["file"], max_bytes=MAX_SHARD_BYTES, http_get=http_get
                )
                if hashlib.sha256(raw_bin).hexdigest() != cat_info["sha256"]:
                    raise UpdateError("catalog 分片 SHA-256 校验不匹配")
                plain = decode_spg1(raw_bin, key=key)
                try:
                    doc = json.loads(plain.decode("utf-8-sig"))
                except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                    raise UpdateError("catalog 分片 JSON 解析失败") from exc
                if _catalog_has_effective_diff(doc):
                    _, upgraded_rows = self._apply_catalog_and_migrate(doc)
                    state["catalog_sha256"] = cat_info["sha256"]
                    catalog_updated = True

            ensure_plain_dir(self.assets_dir, create=True)
            for relpath in pending_assets:
                info = manifest["assets"][relpath]
                parts = normalize_asset_relpath(relpath)
                raw_bin = self._fetch_bytes(
                    sess, used_origin, info["file"], max_bytes=MAX_SHARD_BYTES, http_get=http_get
                )
                if hashlib.sha256(raw_bin).hexdigest() != info["sha256"]:
                    raise UpdateError(f"素材分片 SHA-256 不匹配: {relpath}")
                img_bytes = decode_spg1(raw_bin, key=key)
                target = self.assets_dir.joinpath(*parts)
                _atomic_write_bytes(target, img_bytes, boundary=self.assets_dir)
                state["assets"][relpath] = info["sha256"]
                updated_assets.append(relpath)
        finally:
            if sess is not None:
                sess.close()

        if catalog_updated or updated_assets:
            state["updated_at"] = manifest["updatedAt"]
            self._save_state(state)

        return {
            "origin": used_origin,
            "updated_at": manifest["updatedAt"],
            "catalog_updated": catalog_updated,
            "assets_updated": len(updated_assets),
            "upgraded_records": upgraded_rows,
        }

    # ---- 离线更新包导入（支持 .sppack 加密包、.zip 增量包、纯 catalog.json） ----

    def apply_local_bytes(self, raw: bytes, *, passphrase: str | None = None) -> dict[str, Any]:
        if not isinstance(raw, (bytes, bytearray)) or not raw:
            raise UpdateError("更新包为空")
        if len(raw) > MAX_OFFLINE_PACK_BYTES:
            raise UpdateError(
                f"离线更新包体积超过上限（最大 {MAX_OFFLINE_PACK_BYTES // (1024 * 1024)} MiB），请拆包或改用在线更新"
            )

        payload = bytes(raw)
        if payload[:4] == SPG1_MAGIC:
            cfg = self.load_config()
            active_pass = cfg.get("_passphrase", "") if passphrase is None else str(passphrase).strip()
            payload = decode_spg1(payload, key=derive_pack_key(active_pass))

        # 情况 1：ZIP 增量包（可同时包含 catalog.json 和白名单 assets_cg/... 图片）
        if payload[:2] == b"PK":
            return self._apply_zip_bytes(payload)

        # 情况 2：纯 catalog.json
        try:
            doc = json.loads(payload.decode("utf-8-sig"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise UpdateError("不支持的更新包格式（仅支持 .sppack / .zip / catalog.json）") from exc
        _, upgraded = self._apply_catalog_and_migrate(doc)
        state = self._load_state()
        state["catalog_sha256"] = hashlib.sha256(payload).hexdigest()
        state["updated_at"] = str(doc.get("updated_at") or "")
        self._save_state(state)
        return {
            "source": "local_catalog",
            "catalog_updated": True,
            "assets_updated": 0,
            "upgraded_records": upgraded,
        }

    def apply_local_base64(self, data_b64: str, *, passphrase: str | None = None) -> dict[str, Any]:
        if not isinstance(data_b64, str) or not data_b64.strip():
            raise UpdateError("缺少更新包数据")
        try:
            raw = base64.b64decode("".join(data_b64.split()), validate=True)
        except Exception as exc:
            raise UpdateError("更新包 Base64 编码无效") from exc
        return self.apply_local_bytes(raw, passphrase=passphrase)

    def _apply_zip_bytes(self, zip_bytes: bytes) -> dict[str, Any]:
        catalog_doc: dict[str, Any] | None = None
        asset_entries: list[tuple[tuple[str, ...], str, bytes]] = []
        total_unpacked = 0

        try:
            zf = zipfile.ZipFile(io.BytesIO(zip_bytes), "r")
        except zipfile.BadZipFile as exc:
            raise UpdateError("ZIP 更新包已损坏") from exc

        with zf:
            infos = [info for info in zf.infolist() if not info.is_dir()]
            if not infos:
                raise UpdateError("ZIP 更新包为空")
            if len(infos) > MAX_ZIP_FILES:
                raise UpdateError("ZIP 文件数超出安全上限")
            for info in infos:
                if info.file_size > MAX_SHARD_BYTES:
                    raise UpdateError(f"ZIP 内单文件超限: {info.filename}")
                total_unpacked += info.file_size
                if total_unpacked > MAX_ZIP_TOTAL_BYTES:
                    raise UpdateError("ZIP 解压总大小超出安全上限")
                # 拒绝 Unix 符号链接条目
                if ((info.external_attr >> 16) & 0o170000) == 0o120000:
                    raise UpdateError("ZIP 更新包禁止包含符号链接")
                name = info.filename.replace("\\", "/").lstrip("./")
                if name == "catalog.json":
                    data = zf.read(info)
                    try:
                        catalog_doc = validate_catalog(json.loads(data.decode("utf-8-sig")))
                    except (ValueError, UnicodeDecodeError, json.JSONDecodeError) as exc:
                        raise UpdateError(f"ZIP 内 catalog.json 无效: {exc}") from exc
                else:
                    rel = name.removeprefix("assets_cg/")
                    parts = normalize_asset_relpath(rel)
                    data = zf.read(info)
                    asset_entries.append((parts, "/".join(parts), data))

        if catalog_doc is None and not asset_entries:
            raise UpdateError("ZIP 更新包未包含任何有效的 catalog.json 或白名单素材")

        state = self._load_state()
        upgraded = 0
        if catalog_doc is not None:
            _, upgraded = self._apply_catalog_and_migrate(catalog_doc)
            state["catalog_sha256"] = hashlib.sha256(json_bytes(catalog_doc, indent=2)).hexdigest()
            state["updated_at"] = str(catalog_doc.get("updated_at") or "")
        if asset_entries:
            ensure_plain_dir(self.assets_dir, create=True)
            for parts, rel_key, data in asset_entries:
                target = self.assets_dir.joinpath(*parts)
                _atomic_write_bytes(target, data, boundary=self.assets_dir)
                state["assets"][rel_key] = hashlib.sha256(data).hexdigest()
        self._save_state(state)
        return {
            "source": "local_pack",
            "catalog_updated": catalog_doc is not None,
            "assets_updated": len(asset_entries),
            "upgraded_records": upgraded,
        }
