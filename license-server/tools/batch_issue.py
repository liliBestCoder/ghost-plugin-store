"""Shared offline license signing and verification routines."""
import base64
import datetime
import json
import os
import re
import sys

sys.dont_write_bytecode = True

# Official Ghost Proxifier production root PUBLIC key (raw X||Y, 64 bytes -> 88 base64 chars).
# Safe to embed: this is the public verification key compiled into Ghost Proxifier clients.
OFFICIAL_ROOT_PUBKEY_B64 = (
    "+jc4yKv3TV7hKxkBsgSjrflI2Wei8ePylSHnURxRVvhyIZEJM08lAnpoQdV+nFbcdpw6Uqm851I3/VOyyCdU/Q=="
)

CAPS = ("pro", "plugins", "udpRelay", "manager", "qos", "aiAnalysis")
MAX_BLOCK_BYTES = 16 * 1024
LICENSE_ID_RE = re.compile(r"^[A-Za-z0-9-]{1,64}$")
PLUGIN_ID_RE = re.compile(r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$")
ISO_UTC_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")

KNOWN_PLUGINS = {
    "pat-all-in-one": ("com.ghostproxifier.pat-all-in-one", "PAT"),
    "com.ghostproxifier.pat-all-in-one": ("com.ghostproxifier.pat-all-in-one", "PAT"),
    "snagbox": ("com.ghostproxifier.snagbox", "SNAG"),
    "com.ghostproxifier.snagbox": ("com.ghostproxifier.snagbox", "SNAG"),
}

TIER_SPEC = {
    "month": {"base_days": 30, "short": "M"},
    "quarter": {"base_days": 90, "short": "Q"},
    "year": {"base_days": 365, "short": "Y"},
}


def b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64url_decode(text: str) -> bytes:
    raw = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    if b64url_encode(raw) != text:
        raise ValueError("non-canonical base64url")
    return raw


def format_iso(sec: int) -> str:
    return datetime.datetime.fromtimestamp(sec, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(text: str) -> int:
    if not isinstance(text, str) or not ISO_UTC_RE.match(text):
        raise ValueError(f"invalid UTC ISO timestamp: {text!r} (expected YYYY-MM-DDTHH:MM:SSZ)")
    dt = datetime.datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=datetime.timezone.utc)
    return int(dt.timestamp())


def git_work_tree_of(path: str):
    p = os.path.abspath(path)
    while True:
        if os.path.exists(os.path.join(p, ".git")):
            return p
        parent = os.path.dirname(p)
        if parent == p:
            return None
        p = parent


def _import_crypto():
    try:
        from cryptography.exceptions import InvalidSignature
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import ec
        from cryptography.hazmat.primitives.asymmetric.utils import (
            decode_dss_signature,
            encode_dss_signature,
        )
    except ImportError:
        sys.stderr.write("error: Python `cryptography` is required. Install it with: pip install cryptography\n")
        sys.exit(2)
    return {
        "InvalidSignature": InvalidSignature,
        "hashes": hashes,
        "serialization": serialization,
        "ec": ec,
        "decode": decode_dss_signature,
        "encode": encode_dss_signature,
    }


def load_private_key(path: str):
    c = _import_crypto()
    try:
        with open(path, "rb") as f:
            pem = f.read()
        key = c["serialization"].load_pem_private_key(pem, password=None)
    except (OSError, ValueError, TypeError):
        raise ValueError(f"cannot load unencrypted P-256 PEM private key from {path}")
    if not isinstance(key, c["ec"].EllipticCurvePrivateKey) or key.curve.name != "secp256r1":
        raise ValueError(f"{path} is not a secp256r1 (P-256) EC private key")
    return key


def public_xy_bytes(key) -> bytes:
    nums = key.public_key().public_numbers()
    return nums.x.to_bytes(32, "big") + nums.y.to_bytes(32, "big")


def sign_raw_p1363(key, payload: bytes) -> bytes:
    c = _import_crypto()
    r, s = c["decode"](key.sign(payload, c["ec"].ECDSA(c["hashes"].SHA256())))
    return r.to_bytes(32, "big") + s.to_bytes(32, "big")


def verify_raw_p1363(pub_xy: bytes, payload: bytes, sig: bytes) -> bool:
    c = _import_crypto()
    try:
        pub = c["ec"].EllipticCurvePublicNumbers(
            int.from_bytes(pub_xy[:32], "big"),
            int.from_bytes(pub_xy[32:], "big"),
            c["ec"].SECP256R1(),
        ).public_key()
        der = c["encode"](int.from_bytes(sig[:32], "big"), int.from_bytes(sig[32:], "big"))
        pub.verify(der, payload, c["ec"].ECDSA(c["hashes"].SHA256()))
        return True
    except (ValueError, c["InvalidSignature"]):
        return False


def build_and_sign_license(key, pub_xy: bytes, license_id: str, plugin_id: str, caps_set, issued_sec: int, expires_sec: int) -> str:
    if not LICENSE_ID_RE.match(license_id):
        raise ValueError(f"invalid licenseId: {license_id!r}")
    if not PLUGIN_ID_RE.match(plugin_id) or len(plugin_id) > 64:
        raise ValueError(f"invalid pluginId: {plugin_id!r}")

    doc = {
        "v": 1,
        "licenseId": license_id,
        "machineId": "*",
        "caps": {cap: (cap in caps_set) for cap in CAPS},
        "plugins": [plugin_id],
        "issuedAt": format_iso(issued_sec),
        "expiresAt": format_iso(expires_sec),
    }
    payload = json.dumps(doc, separators=(",", ":"), sort_keys=True).encode("utf-8")
    sig = sign_raw_p1363(key, payload)
    if not verify_raw_p1363(pub_xy, payload, sig):
        raise RuntimeError(f"self-verification failed for {license_id}")

    block = f"{b64url_encode(payload)}.{b64url_encode(sig)}"
    if len(block.encode("utf-8")) > MAX_BLOCK_BYTES:
        raise ValueError(f"license block too large ({len(block)} bytes)")
    return block
