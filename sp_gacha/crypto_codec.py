# -*- coding: utf-8 -*-
"""通用密码学封包编解码器（吸收 Astra crypto_envelope 的零异常链明文脱敏与严格 JSON 守卫）。"""
from __future__ import annotations

import json
from base64 import b64decode, b64encode
from hashlib import sha256
from secrets import token_bytes
from typing import Any, NoReturn

from cryptography.exceptions import InvalidTag, UnsupportedAlgorithm
from cryptography.hazmat.primitives import padding, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


class CryptoCodecError(ValueError):
    """加密封包格式错误、密钥无效或认证失败。"""


# 在 except 块外重新抛出，防止 JSON/Unicode 异常对象通过 __cause__/__context__ 残留明文。
_CODEC_ERRORS = (
    ValueError,
    TypeError,
    OverflowError,
    RecursionError,
    InvalidTag,
    UnsupportedAlgorithm,
)


def _reject_constant(_: str) -> NoReturn:
    raise ValueError("Invalid JSON constant")


def _b64decode_clean(text: str) -> bytes:
    """剔除标准 MIME 折行/首尾空白后再做严格 Base64 校验，既防换行误杀又拦非法字符。"""
    compact = "".join(text.split())
    if not compact:
        raise ValueError("Empty base64")
    return b64decode(compact, validate=True)


def decrypt_aes192_cbc_sha256_hex(master_key: bytes, b64_ciphertext: str) -> bytes:
    """以 SHA256(master_key).hexdigest() 前 24B 为 AES-192 密钥、次 16B 为 IV 执行 CBC/PKCS7 解密。"""
    if isinstance(master_key, (bytes, bytearray)) and master_key and isinstance(b64_ciphertext, str) and b64_ciphertext:
        try:
            digest = sha256(master_key).hexdigest().encode("ascii")
            ciphertext = _b64decode_clean(b64_ciphertext)
            decryptor = Cipher(algorithms.AES(digest[:24]), modes.CBC(digest[24:40])).decryptor()
            padded = decryptor.update(ciphertext) + decryptor.finalize()
            unpadder = padding.PKCS7(128).unpadder()
            return unpadder.update(padded) + unpadder.finalize()
        except _CODEC_ERRORS:
            pass
    raise CryptoCodecError("AES-192-CBC 解密失败")


class EcdhAesGcmChannel:
    """临时 NIST P-256 ECDH + SHA-256 + AES-256-GCM 双向 JSON 封包信道（不保留私钥）。"""

    def __init__(self, peer_spki_b64: str) -> None:
        ok = False
        try:
            peer = serialization.load_der_public_key(_b64decode_clean(peer_spki_b64))
            if isinstance(peer, ec.EllipticCurvePublicKey) and isinstance(peer.curve, ec.SECP256R1):
                client = ec.generate_private_key(ec.SECP256R1())
                public_der = client.public_key().public_bytes(
                    serialization.Encoding.DER,
                    serialization.PublicFormat.SubjectPublicKeyInfo,
                )
                self._client_spki_b64 = b64encode(public_der).decode("ascii")
                shared = client.exchange(ec.ECDH(), peer)
                self._cipher = AESGCM(sha256(shared).digest())
                ok = True
        except _CODEC_ERRORS:
            pass
        if not ok:
            raise CryptoCodecError("对端 P-256 公钥无效或 ECDH 协商失败")

    @property
    def client_spki_b64(self) -> str:
        return self._client_spki_b64

    def __repr__(self) -> str:
        return "EcdhAesGcmChannel(curve='SECP256R1', key=<redacted>)"

    def encrypt_json(self, payload: dict[str, Any]) -> str:
        try:
            if not isinstance(payload, dict):
                raise TypeError("Expected a JSON object")
            raw = json.dumps(
                payload, separators=(",", ":"), ensure_ascii=False, allow_nan=False
            ).encode("utf-8")
            nonce = token_bytes(12)
            return b64encode(nonce + self._cipher.encrypt(nonce, raw, None)).decode("ascii")
        except _CODEC_ERRORS:
            pass
        raise CryptoCodecError("AES-GCM 封包加密失败")

    def decrypt_json(self, b64_envelope: str) -> dict[str, Any]:
        try:
            envelope = _b64decode_clean(b64_envelope)
            if len(envelope) < 28:
                raise ValueError("Incomplete envelope")
            raw = self._cipher.decrypt(envelope[:12], envelope[12:], None)
            payload = json.loads(raw.decode("utf-8"), parse_constant=_reject_constant)
            if isinstance(payload, dict):
                return payload
        except _CODEC_ERRORS:
            pass
        raise CryptoCodecError("AES-GCM 封包解密失败")
