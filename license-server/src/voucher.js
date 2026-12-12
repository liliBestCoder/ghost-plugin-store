import { base64ToBytes, bytesToBase64Url, verifyGhostLicenseBlock } from "./crypto.js";
import { PLUGINS, TIERS } from "./products.js";

export const TOKEN = /^GP-(PAT|SNAG)-[MQY]-[A-Za-z0-9_-]{32}$/;
const utf8 = new TextEncoder();
const digest = async text => new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(text)));
const dayOf = seconds => Math.floor((seconds + 28800) / 86400);
const iso = sec => new Date(sec * 1000).toISOString().replace(".000Z", "Z");

export async function hashToken(token) {
  return Array.from(await digest(token), n => n.toString(16).padStart(2, "0")).join("");
}

// Must match the sorted JSON signed by tools/issue_vouchers.py byte for byte.
export function payload(row, day) {
  const start = day * 86400 - 28800;
  const end = start + (TIERS[row.tier].days + 1) * 86400;
  return utf8.encode(JSON.stringify({
    caps: { aiAnalysis: false, manager: false, plugins: false, pro: false, qos: false, udpRelay: false },
    expiresAt: iso(end), issuedAt: iso(start), licenseId: row.license_id,
    machineId: "*", plugins: [row.plugin_id], v: 1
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

export async function redeem(db, token, now, root, preview = false) {
  if (!TOKEN.test(token)) return { error: "invalid" };
  const hash = await hashToken(token);
  const row = await db.prepare("SELECT * FROM vouchers WHERE token_hash = ?").bind(hash).first();
  if (!row) return { error: "invalid" };
  if (!Object.hasOwn(PLUGINS, row.plugin_id) || !Object.hasOwn(TIERS, row.tier)) {
    throw new Error("Invalid stock metadata");
  }
  const signatures = await unseal(row, token);
  async function licenseAt(time) {
    const day = dayOf(time);
    if (day < row.first_day || day > row.last_day) return null;
    const offset = (day - row.first_day) * 64;
    const sig = signatures.subarray(offset, offset + 64);
    const licenseKey = bytesToBase64Url(payload(row, day)) + "." + bytesToBase64Url(sig);
    const verified = await verifyGhostLicenseBlock(licenseKey, root);
    if (!verified.ok) throw new Error("Invalid stock signature");
    return {
      pluginId: row.plugin_id, pluginName: PLUGINS[row.plugin_id], tierLabel: TIERS[row.tier].label,
      licenseId: row.license_id, expiresAt: verified.expiresAtSec, licenseKey
    };
  }
  if (row.claimed_at !== null) {
    const issued = await licenseAt(row.claimed_at);
    return { alreadyIssued: true, order: preview ? { pluginName: issued.pluginName, tierLabel: issued.tierLabel } : issued };
  }
  const order = await licenseAt(now);
  if (!order) return { error: "window" };
  if (preview) return { preview: true, order: { pluginName: order.pluginName, tierLabel: order.tierLabel } };
  // Do not consume a card until verification succeeds. A racing claimant
  // always receives the winner's original block, even across local midnight.
  const won = await db.prepare(
    "UPDATE vouchers SET claimed_at=? WHERE token_hash=? AND claimed_at IS NULL RETURNING claimed_at"
  ).bind(now, hash).first();
  if (won) return { alreadyIssued: false, order };
  const existing = await db.prepare("SELECT claimed_at FROM vouchers WHERE token_hash=?").bind(hash).first();
  if (existing?.claimed_at == null) throw new Error("Missing claim");
  return { alreadyIssued: true, order: await licenseAt(existing.claimed_at) };
}
