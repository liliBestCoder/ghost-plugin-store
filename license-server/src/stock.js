import { CARD_CODES, PAT } from "./products.js";
import { bytesToBase64Url } from "./crypto.js";
const utf = new TextEncoder();
const random = n => crypto.getRandomValues(new Uint8Array(n));
export const hex = a => Array.from(a, x => x.toString(16).padStart(2,"0")).join("");
export const sha = async v => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", typeof v === "string" ? utf.encode(v) : v)));

export async function stockProof(row, secret) {
  if (!secret || secret.length < 32) throw new Error("Missing inventory key");
  const data = ["stock-v3", row.token_hash,row.license_id,row.plugin_id,row.tier,row.first_day,row.last_day].join("|");
  const key = await crypto.subtle.importKey("raw",utf.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return "stock-v3:" + hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,utf.encode(data))));
}

export async function newCard(tier, now, secret, batch = crypto.randomUUID(), index = 0, pluginId = PAT) {
  if (!["month","quarter","year"].includes(tier)) throw new Error("Invalid tier");
  if (!Object.hasOwn(CARD_CODES,pluginId)) throw new Error("Invalid product");
  const p = "GP-" + CARD_CODES[pluginId] + "-" + tier[0].toUpperCase() + "-";
  // Keep the exact derivation used by previously issued PAT batches.
  const scope = pluginId === PAT ? "export-v3" : "export-v3:" + pluginId;
  const key = await crypto.subtle.importKey("raw",utf.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const token = p + bytesToBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC",key,
    utf.encode([scope,batch,tier,index].join("|")))).slice(0,24));
  const day = Math.floor((now+28800)/86400);
  const row = { token_hash:await sha(token), license_id:p+hex(random(12)), plugin_id:pluginId,
    tier, first_day:day, last_day:day+1094 };
  row.sealed = await stockProof(row,secret);
  return {row,token};
}
