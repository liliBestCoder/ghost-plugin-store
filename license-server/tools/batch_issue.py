#!/usr/bin/env python3
"""batch_issue.py -- Offline batch generator and uploader for Ghost Proxifier license pools.

Plan A architecture:
  - Your official root private key NEVER leaves your offline machine and is NEVER
    uploaded to Cloudflare or committed to git.
  - This tool signs batches of Ghost Proxifier v1 offline license blocks locally in
    staggered weekly expiration cohorts (so buyers always receive [baseDays, baseDays+7]
    days of validity without needing an online signing key).
  - Outputs BOTH:
      1. `import_payload.json` (for `POST /api/admin/import`)
      2. `import_d1.sql`       (for `wrangler d1 execute ghost-licenses --remote --file=...`)

Examples:
  # Generate 100 codes per tier (month/quarter/year) for PAT All in One outside any repo:
  python tools/batch_issue.py generate \\
      --key C:\\offline-keys\\root-private.pem \\
      --plugin com.ghostproxifier.pat-all-in-one \\
      --count 100 --cohorts 10 \\
      --out C:\\ghost-license-batches\\pat-20261207

  # Upload an existing batch JSON to your deployed Worker:
  python tools/batch_issue.py upload \\
      --file C:\\ghost-license-batches\\pat-20261207\\import_payload.json \\
      --url https://ghost-license-server.<subdomain>.workers.dev/api/admin/import

Requires Python 3.9+ and `cryptography` (`pip install cryptography`).
"""

import argparse
import base64
import datetime
import json
import os
import re
import secrets
import sys
import urllib.error
import urllib.request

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


def sql_quote(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def resolve_plugins(plugin_args, all_plugins: bool):
    if all_plugins:
        return [
            ("com.ghostproxifier.pat-all-in-one", "PAT"),
            ("com.ghostproxifier.snagbox", "SNAG"),
        ]
    out = []
    seen = set()
    for raw in plugin_args or []:
        if raw in KNOWN_PLUGINS:
            pid, short = KNOWN_PLUGINS[raw]
        else:
            pid = raw.strip()
            if not PLUGIN_ID_RE.match(pid) or len(pid) > 64:
                raise ValueError(f"invalid plugin id: {raw!r}")
            tail = pid.split(".")[-1]
            short = re.sub(r"[^A-Za-z0-9]", "", tail).upper()[:8] or "PLUG"
        if pid not in seen:
            seen.add(pid)
            out.append((pid, short))
    if not out:
        raise ValueError("specify --plugin <id> (repeatable) or --all-plugins")
    return out


def upload_items(items, upload_url: str, admin_token: str, chunk_size: int = 200):
    if not admin_token:
        raise ValueError("admin token is required for upload (--admin-token or ADMIN_IMPORT_TOKEN env var)")
    total_inserted = 0
    total_dups = 0
    for start in range(0, len(items), chunk_size):
        chunk = items[start : start + chunk_size]
        body = json.dumps({"items": chunk}).encode("utf-8")
        req = urllib.request.Request(
            upload_url,
            data=body,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {admin_token}",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                resp_data = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8", "replace")
            raise RuntimeError(f"upload failed (HTTP {e.code}) on chunk {start}: {err_body}")
        if not resp_data.get("ok"):
            raise RuntimeError(f"upload rejected on chunk {start}: {resp_data}")
        total_inserted += int(resp_data.get("inserted", 0))
        total_dups += int(resp_data.get("duplicates", 0))
        print(
            f"  uploaded chunk {start + 1}-{start + len(chunk)} / {len(items)}: "
            f"inserted={resp_data.get('inserted')} duplicates={resp_data.get('duplicates')}"
        )
    print(f"upload complete: total={len(items)}, inserted={total_inserted}, duplicates={total_dups}")


def cmd_generate(args):
    if not args.allow_in_repo:
        repo = git_work_tree_of(args.out)
        if repo is not None:
            raise ValueError(
                f"--out {args.out} is inside git repo {repo}; write live license batches OUTSIDE any repo "
                "(e.g. C:\\ghost-license-batches\\...), or pass --allow-in-repo for throwaway tests."
            )

    if args.count <= 0:
        raise ValueError("--count must be positive")
    if args.cohorts <= 0:
        raise ValueError("--cohorts must be positive")
    if args.step_days <= 0:
        raise ValueError("--step-days must be positive")

    tiers = [t.strip() for t in args.tiers.split(",") if t.strip()]
    for t in tiers:
        if t not in TIER_SPEC:
            raise ValueError(f"unknown tier {t!r}; allowed: {', '.join(TIER_SPEC.keys())}")

    caps_list = [c.strip() for c in (args.caps or "").split(",") if c.strip()]
    for cap in caps_list:
        if cap not in CAPS:
            raise ValueError(f"unknown capability {cap!r}; allowed: {', '.join(CAPS)}")
    caps_set = set(caps_list)

    plugins = resolve_plugins(args.plugin, args.all_plugins)

    key = load_private_key(args.key)
    pub_xy = public_xy_bytes(key)
    pub_b64 = base64.b64encode(pub_xy).decode("ascii")
    if not args.allow_custom_key and pub_b64 != OFFICIAL_ROOT_PUBKEY_B64:
        raise ValueError(
            "the provided private key does NOT match Ghost Proxifier's official production root public key! "
            "Refusing to sign a production batch (pass --allow-custom-key only for local tests)."
        )

    now_sec = parse_iso(args.now) if args.now else int(datetime.datetime.now(datetime.timezone.utc).timestamp())
    date_tag = datetime.datetime.fromtimestamp(now_sec, datetime.timezone.utc).strftime("%Y%m%d")

    items = []
    summary_lines = [
        f"Ghost Proxifier Offline License Batch Summary",
        f"Generated At (UTC): {format_iso(now_sec)}",
        f"Public Key Match:   {'OFFICIAL_ROOT' if pub_b64 == OFFICIAL_ROOT_PUBKEY_B64 else 'CUSTOM_TEST_KEY'}",
        f"Caps Granted:       {', '.join(sorted(caps_set)) or '(plugin-only)'}",
        f"Cohort Step Days:   {args.step_days}",
        "",
    ]

    for plugin_id, short in plugins:
        summary_lines.append(f"Plugin: {plugin_id}")
        for tier in tiers:
            spec = TIER_SPEC[tier]
            base_days = spec["base_days"]
            tier_short = spec["short"]

            # Split `count` evenly across `cohorts` waves
            per_cohort = args.count // args.cohorts
            remainder = args.count % args.cohorts

            seq = 0
            summary_lines.append(f"  Tier: {tier} (base {base_days}d, total {args.count}, {args.cohorts} cohorts)")
            for w in range(args.cohorts):
                n = per_cohort + (1 if w < remainder else 0)
                if n <= 0:
                    continue
                valid_days = base_days + (w + 1) * args.step_days
                expires_sec = now_sec + valid_days * 86400
                expires_iso = format_iso(expires_sec)
                summary_lines.append(f"    cohort {w + 1:02d}: {n:4d} codes -> expiresAt {expires_iso} (+{valid_days}d)")
                for _ in range(n):
                    seq += 1
                    rand_hex = secrets.token_hex(2).upper()
                    license_id = f"GP-{short}-{tier_short}-{date_tag}-{seq:04d}-{rand_hex}"
                    block = build_and_sign_license(
                        key=key,
                        pub_xy=pub_xy,
                        license_id=license_id,
                        plugin_id=plugin_id,
                        caps_set=caps_set,
                        issued_sec=now_sec,
                        expires_sec=expires_sec,
                    )
                    items.append(
                        {
                            "licenseId": license_id,
                            "pluginId": plugin_id,
                            "tier": tier,
                            "expiresAt": expires_sec,
                            "expiresAtIso": expires_iso,
                            "licenseBlock": block,
                        }
                    )
        summary_lines.append("")

    os.makedirs(args.out, exist_ok=True)
    json_path = os.path.join(args.out, "import_payload.json")
    sql_path = os.path.join(args.out, "import_d1.sql")
    summary_path = os.path.join(args.out, "summary.txt")

    with open(json_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(
            {
                "generatedAt": format_iso(now_sec),
                "total": len(items),
                "items": items,
            },
            f,
            indent=2,
            ensure_ascii=False,
        )
        f.write("\n")

    with open(sql_path, "w", encoding="utf-8", newline="\n") as f:
        f.write("-- Auto-generated Ghost Proxifier offline license pool batch.\n")
        f.write("-- Import with: wrangler d1 execute ghost-licenses --remote --file=import_d1.sql\n")
        f.write("-- NEVER commit this file to git!\n\n")
        for it in items:
            f.write(
                "INSERT OR IGNORE INTO license_pool "
                "(license_id, plugin_id, tier, expires_at, license_block, status, created_at) VALUES ("
                f"{sql_quote(it['licenseId'])}, "
                f"{sql_quote(it['pluginId'])}, "
                f"{sql_quote(it['tier'])}, "
                f"{int(it['expiresAt'])}, "
                f"{sql_quote(it['licenseBlock'])}, "
                "'unused', "
                f"{int(now_sec)});\n"
            )

    with open(summary_path, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(summary_lines) + "\n")

    print(f"generated and self-verified {len(items)} license blocks:")
    print(f"  JSON:    {json_path}")
    print(f"  D1 SQL:  {sql_path}")
    print(f"  Summary: {summary_path}")

    if args.upload_url:
        token = args.admin_token or os.environ.get("ADMIN_IMPORT_TOKEN", "").strip()
        upload_items(items, args.upload_url, token)


def cmd_upload(args):
    with open(args.file, "r", encoding="utf-8") as f:
        data = json.load(f)
    items = data if isinstance(data, list) else data.get("items", [])
    if not items:
        raise ValueError(f"no items found in {args.file}")
    token = args.admin_token or os.environ.get("ADMIN_IMPORT_TOKEN", "").strip()
    upload_items(items, args.url, token, chunk_size=args.chunk_size)


def cmd_verify(args):
    pub_b64 = args.pub or OFFICIAL_ROOT_PUBKEY_B64
    if os.path.isfile(pub_b64):
        with open(pub_b64, "r", encoding="ascii") as f:
            pub_b64 = f.read().strip()
    pub_xy = base64.b64decode(pub_b64, validate=True)
    if len(pub_xy) != 64:
        raise ValueError("public key must decode to 64 bytes")

    with open(args.file, "r", encoding="utf-8") as f:
        data = json.load(f)
    items = data if isinstance(data, list) else data.get("items", [])
    if not items:
        raise ValueError("empty batch file")

    for idx, it in enumerate(items):
        parts = it["licenseBlock"].strip().split(".")
        if len(parts) != 2:
            raise ValueError(f"item {idx}: malformed block")
        payload = b64url_decode(parts[0])
        sig = b64url_decode(parts[1])
        if len(sig) != 64 or not verify_raw_p1363(pub_xy, payload, sig):
            raise ValueError(f"item {idx} ({it.get('licenseId')}): signature verification FAILED")
        doc = json.loads(payload.decode("utf-8"))
        if doc["licenseId"] != it["licenseId"]:
            raise ValueError(f"item {idx}: licenseId mismatch")
        if it["pluginId"] not in doc.get("plugins", []):
            raise ValueError(f"item {idx}: pluginId not in signed plugins")
        if parse_iso(doc["expiresAt"]) != int(it["expiresAt"]):
            raise ValueError(f"item {idx}: expiresAt mismatch")
        if doc["machineId"] != "*":
            raise ValueError(f"item {idx}: machineId is not '*'")

    print(f"OK: verified all {len(items)} signed license blocks in {args.file}")


def main(argv=None):
    ap = argparse.ArgumentParser(prog="batch_issue.py")
    sub = ap.add_subparsers(dest="cmd", required=True)

    g = sub.add_parser("generate", help="offline-sign a staggered license pool batch")
    g.add_argument("--key", required=True, help="path to offline root-private.pem")
    g.add_argument("--plugin", action="append", help="plugin id or shortcut (pat-all-in-one, snagbox)")
    g.add_argument("--all-plugins", action="store_true", help="generate for all built-in paid plugins")
    g.add_argument("--tiers", default="month,quarter,year", help="comma list of tiers (default: month,quarter,year)")
    g.add_argument("--count", type=int, default=100, help="codes per plugin per tier (default: 100)")
    g.add_argument("--cohorts", type=int, default=10, help="weekly staggered cohorts per tier (default: 10)")
    g.add_argument("--step-days", type=int, default=7, help="days between cohorts (default: 7)")
    g.add_argument("--caps", default="", help="optional comma list of capabilities (default: plugin-only)")
    g.add_argument("--now", help="optional fixed UTC ISO timestamp YYYY-MM-DDTHH:MM:SSZ")
    g.add_argument("--out", required=True, help="output directory (must be outside any git repo)")
    g.add_argument("--upload-url", help="optional Worker POST /api/admin/import URL")
    g.add_argument("--admin-token", help="optional ADMIN_IMPORT_TOKEN (or set env var)")
    g.add_argument("--allow-in-repo", action="store_true", help="tests only: allow writing inside git repo")
    g.add_argument("--allow-custom-key", action="store_true", help="tests only: allow non-production key")

    u = sub.add_parser("upload", help="upload an import_payload.json batch to /api/admin/import")
    u.add_argument("--file", required=True, help="path to import_payload.json")
    u.add_argument("--url", required=True, help="Worker POST /api/admin/import URL")
    u.add_argument("--admin-token", help="ADMIN_IMPORT_TOKEN (or set env var)")
    u.add_argument("--chunk-size", type=int, default=200, help="items per HTTP batch (default: 200)")

    v = sub.add_parser("verify", help="cryptographically verify all license blocks in an import_payload.json")
    v.add_argument("--file", required=True, help="path to import_payload.json")
    v.add_argument("--pub", help="optional custom root-public.b64 path or 88-char string")

    args = ap.parse_args(argv)
    try:
        if args.cmd == "generate":
            cmd_generate(args)
        elif args.cmd == "upload":
            cmd_upload(args)
        elif args.cmd == "verify":
            cmd_verify(args)
    except Exception as exc:
        sys.stderr.write(f"error: {exc}\n")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
