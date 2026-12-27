# -*- coding: utf-8 -*-
"""通用 Protobuf-Varint 长度前缀键值容器解析器（吸收 Astra kv_binary 的严格逻辑边界与位宽守卫）。"""
from __future__ import annotations

from pathlib import Path
from struct import unpack_from

_DEFAULT_MAX_KEY_BYTES = 300


class MmkvFormatError(ValueError):
    """无符号 varint 截断、越界或超出允许位宽。"""


def _read_bounded(data: bytes, pos: int, end: int, max_bits: int = 64) -> tuple[int, int]:
    """在 [pos, end) 逻辑边界内读取无符号 base-128 varint，严防末字节位宽溢出。"""
    if pos < 0 or max_bits <= 0:
        raise MmkvFormatError("无效偏移或位宽限制")
    value = 0
    shift = 0
    while pos < end:
        byte = data[pos]
        pos += 1
        value |= (byte & 0x7F) << shift
        if byte < 0x80 and value.bit_length() <= max_bits:
            return value, pos
        shift += 7
        if shift >= max_bits:
            raise MmkvFormatError("varint 超出允许位宽")
    raise MmkvFormatError("varint 数据截断")


def read_varint(data: bytes, offset: int = 0, *, max_bits: int = 64) -> tuple[int, int]:
    """读取无符号 varint 并返回 (值, 下一偏移)。"""
    return _read_bounded(data, offset, len(data), max_bits)


def resolve_payload_end(data: bytes, meta: bytes | None = None) -> int:
    """结合副文件 v4+ 元信息头与主容器前 4 字节解析有效载荷逻辑结束偏移。"""
    if len(data) < 8:
        return 0
    size = unpack_from("<I", data)[0]
    if meta is not None and len(meta) >= 36 and unpack_from("<I", meta, 4)[0] >= 4:
        primary, secondary = unpack_from("<II", meta, 28)
        size = primary if 0 < primary <= len(data) - 4 else secondary
    return min(len(data), 4 + size) if size else len(data)


def parse_kv_bytes(
    data: bytes,
    meta: bytes | None = None,
    *,
    max_key_bytes: int = _DEFAULT_MAX_KEY_BYTES,
) -> dict[str, bytes]:
    """解析追加写键值容器字节流；同名键以后写项为准，并在损坏尾部处安全停机。"""
    if len(data) < 8:
        return {}
    end = resolve_payload_end(data, meta)
    items: dict[str, bytes] = {}
    try:
        _, pos = _read_bounded(data, 4, end)
        while pos < end:
            key_len, pos = _read_bounded(data, pos, end)
            if not 0 < key_len <= max_key_bytes or pos + key_len > end:
                break
            key = data[pos : pos + key_len].decode("utf-8", "replace")
            val_len, pos = _read_bounded(data, pos + key_len, end)
            if pos + val_len > end:
                break
            items[key] = data[pos : pos + val_len]
            pos += val_len
    except MmkvFormatError:
        pass  # 异常中断的追加写可能停在任意 varint 中间，已完整解析的前序键值仍保留。
    return items


def read_kv_files(data_path: str | Path, meta_path: str | Path | None = None) -> dict[str, bytes]:
    """从磁盘读取主容器与可选副文件并解析为原始字节字典。"""
    raw_data = Path(data_path).read_bytes()
    raw_meta = Path(meta_path).read_bytes() if meta_path is not None else None
    return parse_kv_bytes(raw_data, raw_meta)


def decode_kv_str(raw: bytes | None) -> str:
    """解码 varint 长度前缀 UTF-8 字符串值，无效时返回空串。"""
    if not raw:
        return ""
    try:
        length, pos = read_varint(raw)
    except MmkvFormatError:
        return ""
    if length <= 0 or pos + length > len(raw):
        return ""
    return raw[pos : pos + length].decode("utf-8", "replace")
