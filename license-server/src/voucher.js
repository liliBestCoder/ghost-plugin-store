import { importP256PublicKey, base64ToBytes, bytesToBase64Url, verifyGhostLicenseBlock } from "./crypto.js";
import { PLUGINS, TIERS } from "./products.js";

export const TOKEN = /^GP-PAT-[MQY]-[A-Za-z0-9_-]{32}$/;
const utf8 = new TextEncoder();
const digest = async text => new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(text)));
const dayOf = seconds => Math.floor((seconds + 28800) / 86400);
const iso = sec => new Date(sec * 1000).toISOString().replace(".000Z", "Z");

export async function hashToken(token) {
  return Array.from(await digest(token), n => n.toString(16).padStart(2, "0")).join("");
}

// Must match the sorted JSON signed by tools/issue_vouchers.py byte for byte.
export function payload(row, day) {
  return build(row, day * 86400 - 28800, "*", TIERS[row.tier].days + 1);
}

function build(row, start, machineId, days) {
  const end = start + days * 86400;
  return utf8.encode(JSON.stringify({
    caps: { aiAnalysis: false, manager: false, plugins: false, pro: false, qos: false, udpRelay: false },
    expiresAt: iso(end), issuedAt: iso(start), licenseId: row.license_id,
    machineId, plugins: [row.plugin_id], v: 1
  }));
}

async function unseal(row, token) {
  const key = await crypto.subtle.importKey("raw", await digest("seal:" + token), "AES-GCM", false, ["decrypt"]);
  const sealed = base64ToBytes(row.sealed);
  const aad = [row.license_id, row.plugin_id, row.tier, row.first_day, row.last_day].join("|");
  return new Uint8Array(await crypto.subtle.decrypt({
    name: "AES-GCM", iv: sealed.subarray(0, 12), additionalData: utf8.encode(aad)
  }, key, sealed.subarray(12)));
}

const algorithm = { name: "ECDSA", hash: "SHA-256" };
const prefix = "bound-v2:";
const block = (data, sig) => bytesToBase64Url(data) + "." + bytesToBase64Url(sig);

// Original stock must prove offline issuance. Never return its wildcard signature.
async function checkStock(row, token, day, root) {
  const signatures = await unseal(row, token);
  const offset = (day - row.first_day) * 64;
  const proof = block(payload(row, day), signatures.subarray(offset, offset + 64));
  if (!(await verifyGhostLicenseBlock(proof, root)).ok) throw new Error("Invalid stock");
}

async function loadSigner(secret, root) {
  const key = await crypto.subtle.importKey("pkcs8", base64ToBytes(secret),
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const probe = utf8.encode("ghost-license-signer/self-test/v1");
  const sig = await crypto.subtle.sign(algorithm, key, probe);
  if (!await crypto.subtle.verify(algorithm, await importP256PublicKey(root), sig, probe)) {
    throw new Error("Signer mismatch");
  }
  return key;
}

async function storage(row, token, time, iv) {
  const key = await crypto.subtle.importKey("raw", await digest("bound-v2:" + token),
    "AES-GCM", false, ["encrypt", "decrypt"]);
  const additionalData = utf8.encode([row.license_id, row.plugin_id, row.tier, time].join("|"));
  return [{ name: "AES-GCM", iv, additionalData }, key];
}

export async function redeem(env, token, machineId, now, root, preview) {
  if (!TOKEN.test(token)) return { error: "invalid" };
  if (!preview && !/^[0-9a-f]{16}$/.test(machineId)) return { error: "machine" };
  const hash = await hashToken(token);
  const db = env.DB;
  const get = () => db.prepare("SELECT * FROM vouchers WHERE token_hash=?").bind(hash).first();
  const row = await get();
  if (!row) return { error: "invalid" };
  if (row.plugin_id !== "com.ghostproxifier.pat-all-in-one" || !Object.hasOwn(TIERS, row.tier) ||
      !/^GP-PAT-[MQY]-[0-9a-f]{24}$/.test(row.license_id) ||
      !row.license_id.startsWith(token.slice(0, 9)) || row.tier[0].toUpperCase() !== token[7]) {
    throw new Error("Invalid stock metadata");
  }
  const info = { pluginName: PLUGINS[row.plugin_id], tierLabel: TIERS[row.tier].label };
  async function checked(licenseKey, time, alreadyIssued) {
    const v = await verifyGhostLicenseBlock(licenseKey, root);
    if (!v.ok || v.doc.machineId === "*") throw new Error("Invalid license");
    if (v.doc.machineId !== machineId) return { error: "bound" };
    const expected = build(row, time, machineId, TIERS[row.tier].days);
    if (licenseKey.split(".")[0] !== bytesToBase64Url(expected)) throw new Error("License mismatch");
    return { alreadyIssued, order: { ...info, pluginId: row.plugin_id, licenseId: row.license_id,
      expiresAt: v.expiresAtSec, licenseKey } };
  }
  async function retrieve(saved) {
    if (!saved.sealed.startsWith(prefix)) throw new Error("Old claim");
    if (preview) return { alreadyIssued: true, order: info };
    const bytes = base64ToBytes(saved.sealed.slice(prefix.length));
    const params = await storage(saved, token, saved.claimed_at, bytes.slice(0,12));
    const clear = await crypto.subtle.decrypt(...params, bytes.slice(12));
    return checked(new TextDecoder().decode(clear), saved.claimed_at, true);
  }
  if (row.claimed_at !== null) return retrieve(row);
  const day = dayOf(now);
  if (day < row.first_day || day > row.last_day) return { error: "window" };
  await checkStock(row, token, day, root);
  const key = await loadSigner(env.LICENSE_ROOT_PKCS8, root);
  if (preview) return { preview: true, order: info };
  const data = build(row, now, machineId, TIERS[row.tier].days);
  const sig = new Uint8Array(await crypto.subtle.sign(algorithm, key, data));
  const licenseKey = block(data, sig);
  const result = await checked(licenseKey, now, false);
  if (!result.order) throw new Error("Verification failed");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const params = await storage(row, token, now, iv);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(...params, utf8.encode(licenseKey)));
  const sealed = prefix + btoa(String.fromCharCode(...iv, ...encrypted));
  // Only release the winning license. Concurrent callers must match the winning machine.
  const won = await db.prepare(
    "UPDATE vouchers SET claimed_at=?,sealed=? WHERE token_hash=? AND claimed_at IS NULL " +
    "AND license_id=? AND plugin_id=? AND tier=? AND sealed=? RETURNING claimed_at"
  ).bind(now, sealed, hash, row.license_id, row.plugin_id, row.tier, row.sealed).first();
  return won ? result : retrieve(await get());
}
