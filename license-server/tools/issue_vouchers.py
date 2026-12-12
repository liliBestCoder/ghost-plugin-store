"""Offline signing for 链动小铺. Never put the private key or delivery TXT files in Git."""
import argparse
import base64
import hashlib
import json
import secrets
import time
from pathlib import Path
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
import batch_issue as b

DAY = 86400
OFFSET = 28800
CLAIM = 'https://ghost-license-server.ghostproxifier.workers.dev/claim'


def issue(key, out, plugin='pat-all-in-one', count=50, days=1095):
    public = b.public_xy_bytes(key)
    if public != base64.b64decode(b.OFFICIAL_ROOT_PUBKEY_B64):
        raise ValueError('Key does not match the client root')
    if not 1 <= days <= 1095 or not 1 <= count <= 1000:
        raise ValueError('Invalid batch size or signing window')
    out = Path(out).resolve()
    if b.git_work_tree_of(out):
        raise ValueError('Use a new private directory outside Git')
    out.mkdir(mode=0o700, parents=True, exist_ok=False)
    first = (int(time.time()) + OFFSET) // DAY
    last = first + days - 1
    pid, short = b.KNOWN_PLUGINS[plugin]
    with (out / 'vouchers.sql').open('x', encoding='ascii') as sql:
        for tier, spec in b.TIER_SPEC.items():
            prefix = 'GP-' + short + '-' + spec['short'] + '-'
            with (out / (tier + '.txt')).open('x', encoding='ascii') as cards:
                for _ in range(count):
                    lid = prefix + secrets.token_hex(12)
                    token = prefix + secrets.token_urlsafe(24)
                    digest = hashlib.sha256(token.encode()).hexdigest()
                    # One verified signature per possible first-claim date. Only the
                    # selected signature is returned, never the encrypted calendar.
                    signatures = bytearray()
                    for day in range(first, last + 1):
                        start = day * DAY - OFFSET
                        end = start + (spec['base_days'] + 1) * DAY
                        block = b.build_and_sign_license(key, public, lid, pid, set(), start, end)
                        signatures.extend(b.b64url_decode(block.split('.')[1]))
                    salt = secrets.token_bytes(12)
                    aes = AESGCM(hashlib.sha256(('seal:' + token).encode()).digest())
                    aad = f'{lid}|{pid}|{tier}|{first}|{last}'.encode()
                    sealed = base64.b64encode(salt + aes.encrypt(salt, bytes(signatures), aad)).decode()
                    line = ("INSERT INTO vouchers(token_hash,license_id,plugin_id,tier,first_day,last_day,sealed) "
                            f"VALUES('{digest}','{lid}','{pid}','{tier}',{first},{last},'{sealed}');")
                    assert len(line) < 99000
                    sql.write(line + '\n')
                    cards.write(CLAIM + '#' + token + '\n')
            print(tier, count, 'first claim before UTC', b.format_iso((last+1)*DAY-OFFSET))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--key', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--plugin', choices=['pat-all-in-one','snagbox'], default='pat-all-in-one')
    parser.add_argument('--count', type=int, default=50)
    parser.add_argument('--days', type=int, default=1095)
    args = parser.parse_args()
    issue(b.load_private_key(args.key), args.out, args.plugin, args.count, args.days)
