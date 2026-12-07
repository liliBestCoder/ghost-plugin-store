// Cryptographic helpers for Ghost License Server (Web Crypto API, zero dependencies).
//
// IMPORTANT: This Worker NEVER holds any signing private key!
// It only embeds the official Ghost Proxifier root PUBLIC key so that
// POST /api/admin/import can verify every uploaded license block before
// storing it in Cloudflare D1.

export const OFFICIAL_ROOT_PUBKEY_B64 =
  "+jc4yKv3TV7hKxkBsgSjrflI2Wei8ePylSHnURxRVvhyIZEJM08lAnpoQdV+nFbcdpw6Uqm851I3/VOyyCdU/Q==";

const LICENSE_ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const MACHINE_ID_RE = /^(\*|[0-9a-f]{16})$/;
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const B64URL_RE = /^[A-Za-z0-9_-]+$/;
const MAX_BLOCK_BYTES = 16 * 1024;

export function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

export function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeBase64UrlStrict(text) {
  if (typeof text !== "string" || !text || !B64URL_RE.test(text) || text.length % 4 === 1) {
    return null;
  }
  const padLen = (4 - (text.length % 4)) % 4;
  const std = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  let bytes;
  try {
    bytes = base64ToBytes(std);
  } catch {
    return null;
  }
  // Canonical check (matching Ghost client's util_base64url.h)
  if (bytesToBase64Url(bytes) !== text) return null;
  return bytes;
}

export function parseUtcIsoSeconds(iso) {
  if (typeof iso !== "string" || !ISO_UTC_RE.test(iso)) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const sec = Math.floor(ms / 1000);
  // Reject invalid calendar dates like 2026-02-30 that Date.parse might normalize
  const roundTrip = new Date(sec * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  return roundTrip === iso ? sec : null;
}

const pubKeyCache = new Map();

async function importP256PublicKey(pubB64) {
  const keyText = (pubB64 || OFFICIAL_ROOT_PUBKEY_B64).trim();
  if (pubKeyCache.has(keyText)) return pubKeyCache.get(keyText);
  const rawXY = base64ToBytes(keyText);
  if (rawXY.length !== 64) {
    throw new Error("root public key must be 64 raw X||Y bytes");
  }
  // Uncompressed SEC1 point: 0x04 || X || Y
  const uncompressed = new Uint8Array(65);
  uncompressed[0] = 0x04;
  uncompressed.set(rawXY, 1);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    uncompressed,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"]
  );
  pubKeyCache.set(keyText, cryptoKey);
  return cryptoKey;
}

/**
 * Verifies a Ghost Proxifier license block against the official root public key
 * using the same structural and ECDSA P-256 rules as the Ghost desktop client.
 *
 * Returns { ok: true, doc, issuedAtSec, expiresAtSec } or { ok: false, error }.
 */
export async function verifyGhostLicenseBlock(blockText, rootPubB64 = OFFICIAL_ROOT_PUBKEY_B64) {
  if (typeof blockText !== "string") return { ok: false, error: "license_malformed" };
  const trimmed = blockText.trim();
  const byteLen = new TextEncoder().encode(trimmed).length;
  if (!trimmed || byteLen > MAX_BLOCK_BYTES) return { ok: false, error: "license_malformed" };

  const parts = trimmed.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, error: "license_malformed" };
  }

  const payloadBytes = decodeBase64UrlStrict(parts[0]);
  const sigBytes = decodeBase64UrlStrict(parts[1]);
  if (!payloadBytes || !sigBytes || sigBytes.length !== 64) {
    return { ok: false, error: "license_malformed" };
  }

  // Reject UTF-8 BOM
  if (
    payloadBytes.length >= 3 &&
    payloadBytes[0] === 0xef &&
    payloadBytes[1] === 0xbb &&
    payloadBytes[2] === 0xbf
  ) {
    return { ok: false, error: "license_malformed" };
  }

  let doc;
  try {
    doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payloadBytes));
  } catch {
    return { ok: false, error: "license_malformed" };
  }

  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, error: "license_malformed" };
  }
  if (!Number.isInteger(doc.v) || doc.v !== 1) return { ok: false, error: "license_malformed" };
  if (typeof doc.licenseId !== "string" || !LICENSE_ID_RE.test(doc.licenseId)) {
    return { ok: false, error: "license_malformed" };
  }
  if (typeof doc.machineId !== "string" || !MACHINE_ID_RE.test(doc.machineId)) {
    return { ok: false, error: "license_malformed" };
  }
  if (!doc.caps || typeof doc.caps !== "object" || Array.isArray(doc.caps)) {
    return { ok: false, error: "license_malformed" };
  }
  if (doc.plugins !== undefined && !Array.isArray(doc.plugins)) {
    return { ok: false, error: "license_malformed" };
  }
  const issuedAtSec = parseUtcIsoSeconds(doc.issuedAt);
  const expiresAtSec = parseUtcIsoSeconds(doc.expiresAt);
  if (issuedAtSec === null || expiresAtSec === null) {
    return { ok: false, error: "license_malformed" };
  }

  let pubKey;
  try {
    pubKey = await importP256PublicKey(rootPubB64);
  } catch {
    return { ok: false, error: "invalid_root_pubkey" };
  }

  const validSig = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    pubKey,
    sigBytes,
    payloadBytes
  );
  if (!validSig) return { ok: false, error: "license_bad_sig" };

  return { ok: true, doc, issuedAtSec, expiresAtSec };
}
