# -*- coding: utf-8 -*-
"""统一安全原语：HTTP 安全头、路径与重解析点防御、JSON 序列化与参数边界检查。"""
from __future__ import annotations

import json
import re
import stat
from pathlib import Path
from typing import Any

SECURITY_HEADERS: dict[str, str] = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'",
}

_SAFE_SEGMENT_RE = re.compile(r"[\w-][\w. -]*", re.ASCII)
_SANITIZE_UNSAFE_RE = re.compile(r"[^\w-]", re.ASCII)
_ENCODED_TRAVERSAL_RE = re.compile(r"%(?:2f|5c|00|2e|3a)", re.I)


def json_bytes(payload: Any, *, indent: int | None = None) -> bytes:
    """严格 UTF-8 JSON 编码（禁止 NaN/Infinity 输出）。"""
    if indent is None:
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    else:
        text = json.dumps(payload, ensure_ascii=False, indent=indent, allow_nan=False)
    return text.encode("utf-8")


def parse_int(value: Any, low: int = 1, high: int = 2**63 - 1) -> int:
    """严格整数边界解析（拒绝布尔值、浮点、非 ASCII 数字或越界值）。"""
    if type(value) is bool:
        raise ValueError("参数类型无效")
    if isinstance(value, int):
        num = value
    elif isinstance(value, str):
        stripped = value.strip()
        if not stripped or not re.fullmatch(r"-?[0-9]+", stripped):
            raise ValueError("参数越界")
        num = int(stripped)
    else:
        raise ValueError("参数类型无效")
    if not low <= num <= high:
        raise ValueError("参数越界")
    return num


def sanitize_segment(value: Any, default: str = "unknown", *, max_len: int = 64) -> str:
    """将任意文本清洗为可用于文件名的安全 ASCII 段。"""
    cleaned = _SANITIZE_UNSAFE_RE.sub("_", str(value or "").strip())[:max_len]
    return cleaned or default


def is_plain(path: Path) -> bool:
    """检查路径是否存在且既非符号链接也非 Windows 重解析点。"""
    try:
        info = path.lstat()
    except (OSError, ValueError):
        return False
    return not (
        stat.S_ISLNK(info.st_mode)
        or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    )


def valid_path_segment(name: str) -> bool:
    """校验单段路径名：拒绝空串、..、尾随空格/点、控制字符及 Windows 保留设备名。"""
    if not isinstance(name, str) or not name:
        return False
    if ".." in name or name.endswith((" ", ".")) or not _SAFE_SEGMENT_RE.fullmatch(name):
        return False
    return not Path(name).is_reserved()


def has_raw_path_attack(raw_path: str) -> bool:
    """解码前拦截编码斜杠、反斜杠、空字节、点段与冒号（ADS）。"""
    return not raw_path.startswith("/") or bool(_ENCODED_TRAVERSAL_RE.search(raw_path))


def ensure_plain_dir(
    path: Path,
    *,
    create: bool = False,
    boundary: Path | None = None,
) -> Path:
    """核验目标目录（及边界 boundary 之下的子目录）非符号链接/重解析点；不检查外部用户祖先目录（如 OneDrive/联接盘）。"""
    if ".." in path.parts:
        raise OSError("非法目录路径")
    if boundary is not None:
        abs_boundary = boundary.absolute()
        abs_target = path.absolute()
        if not abs_target.is_relative_to(abs_boundary):
            raise OSError("目录越界")
        current = abs_boundary
        for part in abs_target.relative_to(abs_boundary).parts:
            current = current / part
            if create and not current.exists():
                try:
                    current.mkdir()
                except FileExistsError:
                    pass
            if not is_plain(current) or not current.is_dir():
                raise OSError("目录不是普通目录")
        return path

    try:
        path.lstat()
        exists_raw = True
    except FileNotFoundError:
        exists_raw = False
    if not exists_raw:
        if not create:
            raise OSError("目录不存在")
        path.mkdir(parents=True, exist_ok=True)
    if not is_plain(path) or not path.is_dir():
        raise OSError("目录不是普通目录")
    return path


def is_safe_under(root: Path, *parts: str) -> bool:
    """逐段校验 root 及其下路径分量均为普通文件系统节点且 resolve 后严格位于 root 内。"""
    if not is_plain(root):
        return False
    current = root
    for part in parts:
        if not part or ".." in part or "/" in part or "\\" in part or "\0" in part or ":" in part:
            return False
        if Path(part).is_reserved():
            return False
        current = current / part
        if not is_plain(current):
            return False
    try:
        resolved_root = root.resolve(strict=True)
        resolved_target = current.resolve(strict=True)
    except OSError:
        return False
    return resolved_target.is_relative_to(resolved_root)


def safe_file_under(root: Path, *parts: str) -> Path:
    """严格返回位于 root 内的普通文件 Path，任何越界/重解析点/保留名均抛 FileNotFoundError。"""
    if not parts or not all(valid_path_segment(p) for p in parts):
        raise FileNotFoundError("非法文件名")
    try:
        ensure_plain_dir(root)
    except OSError as exc:
        raise FileNotFoundError("目录不可用") from exc
    if not is_safe_under(root, *parts):
        raise FileNotFoundError("文件不可用")
    target = root.joinpath(*parts)
    if not target.is_file():
        raise FileNotFoundError("文件不存在")
    return target
