import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import { hashToken, payload } from "../src/voucher.js";
import { createSigner } from "../src/signer.js";
import { createWorker } from "../src/index.js";
import { verifyGhostLicenseBlock } from "../src/crypto.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_SQL = fs.readFileSync(path.join(__dirname, "..", "schema.sql"), "utf8");

// ---- Minimal D1 adapter over real Node SQLite (`DatabaseSync`) ----
function createD1FromSqlite() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(SCHEMA_SQL);

  class BoundStmt {
    constructor(sql, params = []) {
      this.sql = sql;
      this.params = params;
    }
    bind(...args) {
      return new BoundStmt(this.sql, args);
    }
    async first() {
      const stmt = sqlite.prepare(this.sql);
      const row = stmt.get(...this.params);
      return row === undefined ? null : { ...row };
    }
    async all() {
      const stmt = sqlite.prepare(this.sql);
      const rows = stmt.all(...this.params).map((r) => ({ ...r }));
      return { success: true, results: rows };
    }
    async run() {
      const stmt = sqlite.prepare(this.sql);
      const info = stmt.run(...this.params);
      return { success: true, meta: { changes: Number(info.changes || 0) } };
    }
  }

  return {
    sqlite,
    prepare(sql) {
      return new BoundStmt(sql);
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    }
  };
}

// ---- Test ECDSA P-256 keypair generator (Web Crypto, throwaway in-memory key) ----
async function createTestKeyPair() {
  const kp = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const rawUncompressed = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  // Strip leading 0x04 -> raw 64-byte X||Y -> 88-char standard base64
  const xy = rawUncompressed.slice(1);
  let bin = "";
  for (const b of xy) bin += String.fromCharCode(b);
  const pubB64 = btoa(bin);
  return { privateKey: kp.privateKey, pubB64 };
}

const now = Date.UTC(2026, 11, 12, 15, 59, 59) / 1000;
const first = Math.floor((now + 28800) / 86400);
const token = "GP-PAT-M-" + "a".repeat(32);
const enc = new TextEncoder();

const machineId = "0123456789abcdef";
async function fixture(tier="month") {
  const token = "GP-PAT-" + tier[0].toUpperCase() + "-" + "a".repeat(32);
  const DB = createD1FromSqlite();
  const {privateKey, pubB64} = await createTestKeyPair();
  const row = {license_id: token.slice(0,9) + "b".repeat(24), plugin_id: "com.ghostproxifier.pat-all-in-one", tier};
  const raw = new Uint8Array(128);
  for (let i=0; i<2; i++) {
    const signature = await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"}, privateKey, payload(row, first + i));
    raw.set(new Uint8Array(signature), i*64);
  }
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256",enc.encode("seal:"+token)), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = enc.encode([row.license_id,row.plugin_id,row.tier,first,first+1].join("|"));
  const cipher = await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData},key,raw);
  const sealed = Buffer.concat([iv,new Uint8Array(cipher)]).toString("base64");
  DB.sqlite.prepare("INSERT INTO vouchers VALUES(?,?,?,?,?,?,?,NULL)").run(
    await hashToken(token),row.license_id,row.plugin_id,row.tier,first,first+1,sealed);
  const secrets = { DB, LICENSE_ROOT_PKCS8: Buffer.from(await crypto.subtle.exportKey("pkcs8", privateKey)).toString("base64") };
  async function post(data, at=now, ip="") {
    const worker = createWorker({nowSec:at});
    const internal = createSigner({root:pubB64, nowSec:at});
    const SIGNER = {fetch: (url, init) => internal.fetch(new Request(url, init), secrets)};
    return worker.fetch(new Request("https://example.test/api/claim",{
      method:"POST", headers:{"Content-Type":"application/json","CF-Connecting-IP":ip},
      body:JSON.stringify(data)
    }), {DB, SIGNER, CLAIM_RATE_LIMIT_PER_MIN:1});
  }
  return {DB,post,pubB64,token,secrets};
}

test("concurrent requests across midnight pin one license, including subsequent retrieval",async()=>{
  const {post,pubB64}=await fixture();
  const results=await Promise.all([now,now+1].map(async t=>(await post({token,machineId},t)).json()));
  assert.equal(results.filter(x=>x.alreadyIssued===false).length,1);
  const [a,b]=results;
  assert.equal(a.order.licenseKey,b.order.licenseKey);
  const verify=await verifyGhostLicenseBlock(a.order.licenseKey,pubB64);
  assert.ok(verify.ok);
  assert.equal(verify.doc.plugins[0],"com.ghostproxifier.pat-all-in-one");
  assert.equal(verify.doc.machineId, machineId);
  assert.equal(verify.expiresAtSec-verify.issuedAtSec,30*86400);
  const later=await (await post({token,machineId},now+40*86400)).json();
  assert.equal(later.order.licenseKey,a.order.licenseKey);
});

test("invalid inputs, rate limits, expired stock and modified tier do not consume inventory",async()=>{
  const {post,DB}=await fixture();
  assert.equal((await post({orderId:"123"})).status,400);
  assert.equal((await post({token:token.replace("M-","Q-")},now,"192.0.2.1")).status,400);
  assert.equal((await post({token,machineId},now,"192.0.2.1")).status,429);
  assert.equal((await post({token,machineId},now+3*86400)).status,409);
  DB.sqlite.exec("UPDATE vouchers SET tier='year'");
  assert.equal((await post({token,machineId})).status,503);
  assert.equal(DB.sqlite.prepare("SELECT claimed_at FROM vouchers").get().claimed_at,null);
});

test("claim page has no GET side effect and the old payment API is absent",async()=>{
  const worker = createWorker();
  const get = p=>worker.fetch(new Request("https://example.test"+p),{});
  const page = await get("/claim?token=never-echo");
  const html = await page.text();
  assert.equal(page.headers.get("cache-control"),"no-store");
  assert.ok(!html.includes("never-echo"));
  assert.ok(html.includes("location.hash"));
  assert.equal((await get("/api/webhook")).status,404);
  assert.equal((await get("/api/admin/stock")).status,401);
  assert.equal((await get("/api/claim")).status,405);
});

test("preview verifies the card without returning a license or starting its term", async () => {
  const {post, DB} = await fixture();
  const preview = await (await post({token, preview:true})).json();
  assert.equal(preview.preview, true);
  assert.equal(preview.order.licenseKey, undefined);
  assert.equal(DB.sqlite.prepare("SELECT claimed_at FROM vouchers").get().claimed_at, null);
  assert.equal((await post({token,machineId})).status, 200);
  assert.equal((await (await post({token, preview:true})).json()).order.licenseKey, undefined);
});

test("two machines racing can never receive two usable licenses", async () => {
  const {post, DB, secrets} = await fixture();
  const ids = [machineId, "0123456789abcdee"];
  const responses = await Promise.all(ids.map(machineId=>post({token,machineId})));
  assert.deepEqual(responses.map(r=>r.status).sort(), [200,409]);
  const winner = responses.findIndex(r=>r.ok);
  const original = (await responses[winner].json()).order.licenseKey;
  const saved = DB.sqlite.prepare("SELECT sealed FROM vouchers").get().sealed;
  assert.ok(saved.startsWith("bound-v2:") && !saved.includes(original) && !saved.includes(ids[winner]));
  delete secrets.LICENSE_ROOT_PKCS8;
  const again = await post({token,machineId:ids[winner]},now+3600);
  assert.equal((await again.json()).order.licenseKey,original);
  assert.equal((await post({token,machineId:ids[1-winner]})).status,409);
});

test("invalid machine or wrong signing key never consumes a card", async () => {
  const {post, DB, secrets} = await fixture();
  for(const id of [undefined, "*", "", "abc", "a".repeat(17), ["a".repeat(16)]]) {
    assert.equal((await post({token, machineId:id})).status,400);
  }
  secrets.LICENSE_ROOT_PKCS8 = (await fixture()).secrets.LICENSE_ROOT_PKCS8;
  assert.equal((await post({token,machineId})).status,503);
  assert.equal(DB.sqlite.prepare("SELECT claimed_at FROM vouchers").get().claimed_at,null);
});

for(const [tier,days] of Object.entries({month:30,quarter:90,year:365})) {
  test(tier+" signs exactly the purchased PAT term and no extra capabilities", async () => {
    const {post,pubB64,token} = await fixture(tier);
    const r = await post({token,machineId,plugins:["other"],caps:{pro:true},tier:"year",expiresAt:0});
    const v = await verifyGhostLicenseBlock((await r.json()).order.licenseKey,pubB64);
    assert.equal(v.issuedAtSec,now);
    assert.equal(v.expiresAtSec,now+days*86400);
    assert.deepEqual(v.doc.plugins,["com.ghostproxifier.pat-all-in-one"]);
    assert.ok(Object.values(v.doc.caps).every(value=>value===false));
  });
}
