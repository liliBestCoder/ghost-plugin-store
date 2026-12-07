// End-to-end automated test suite for Ghost Proxifier License Server (Plan A: D1 Pre-Signed Pool).
// Runs with Node's built-in test runner & real SQLite (`node:sqlite`):
//   node --test tests/worker.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import { createWorker } from "../src/index.js";
import { bytesToBase64Url, verifyGhostLicenseBlock } from "../src/crypto.js";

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

async function signTestLicense(privateKey, { licenseId, pluginId, issuedSec, expiresSec, machineId = "*" }) {
  const toIso = (sec) => new Date(sec * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const doc = {
    caps: {
      aiAnalysis: false,
      manager: false,
      plugins: false,
      pro: false,
      qos: false,
      udpRelay: false
    },
    expiresAt: toIso(expiresSec),
    issuedAt: toIso(issuedSec),
    licenseId,
    machineId,
    plugins: [pluginId],
    v: 1
  };
  const payload = new TextEncoder().encode(JSON.stringify(doc));
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, payload)
  );
  assert.equal(sig.length, 64);
  return `${bytesToBase64Url(payload)}.${bytesToBase64Url(sig)}`;
}

// ---- Mock Mianbaoduo + Telegram fetch ----
function createMockFetch(orderMap, telegramLog = []) {
  return async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname === "api.telegram.org") {
      telegramLog.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (u.hostname === "x.mbd.pub" && u.pathname === "/api/order-detail") {
      const token = init.headers && (init.headers["x-token"] || init.headers["X-Token"]);
      if (token !== "test-mbd-dev-key") {
        return new Response(JSON.stringify({ code: 401, msg: "bad token" }), { status: 200 });
      }
      const oid = u.searchParams.get("order_id") || u.searchParams.get("out_order_id");
      const found = orderMap.get(oid);
      if (!found) {
        return new Response(JSON.stringify({ code: 404, msg: "order not found" }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: 200, result: found }), { status: 200 });
    }
    throw new Error(`unexpected fetch url: ${url}`);
  };
}

const BASE_NOW = Math.floor(Date.parse("2026-12-07T12:00:00Z") / 1000);
const DAY = 86400;

test("full lifecycle: admin import, webhook verify, staggered expiry selection, idempotency, claim page", async () => {
  const { privateKey, pubB64 } = await createTestKeyPair();
  const db = createD1FromSqlite();
  const telegramLog = [];
  const orders = new Map();
  orders.set("mbd-order-001", {
    orderid: "mbd-order-001",
    out_order_id: "wx-20261207-001",
    ordertime: BASE_NOW,
    orderamount: 9.9,
    payway: "wechat",
    creatorid: "creator-42",
    state: "success",
    urlkey: "YZaXk5ZpZw==" // PAT All in One month (30d)
  });
  orders.set("wx-20261207-001", orders.get("mbd-order-001"));

  const env = {
    DB: db,
    MBD_DEVELOPER_KEY: "test-mbd-dev-key",
    ADMIN_IMPORT_TOKEN: "super-secret-admin-token",
    ROOT_PUBKEY_B64: pubB64,
    LOW_STOCK_THRESHOLD: "1",
    TELEGRAM_BOT_TOKEN: "bot-token",
    TELEGRAM_CHAT_ID: "123456"
  };

  const worker = createWorker({
    fetchImpl: createMockFetch(orders, telegramLog),
    nowSec: BASE_NOW
  });

  // 1. Seed 3 staggered month codes: one too short (+25d < 30d), one ideal (+37d), one later cohort (+44d)
  const items = [];
  const specs = [
    { id: "GP-PAT-M-TOO-SHORT", exp: BASE_NOW + 25 * DAY },
    { id: "GP-PAT-M-COHORT-2", exp: BASE_NOW + 44 * DAY },
    { id: "GP-PAT-M-COHORT-1", exp: BASE_NOW + 37 * DAY }
  ];
  for (const s of specs) {
    items.push({
      licenseId: s.id,
      pluginId: "com.ghostproxifier.pat-all-in-one",
      tier: "month",
      expiresAt: s.exp,
      licenseBlock: await signTestLicense(privateKey, {
        licenseId: s.id,
        pluginId: "com.ghostproxifier.pat-all-in-one",
        issuedSec: BASE_NOW,
        expiresSec: s.exp
      })
    });
  }

  // Unauthorized import rejected
  const unauthRes = await worker.fetch(
    new Request("https://lic.example/api/admin/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items })
    }),
    env
  );
  assert.equal(unauthRes.status, 401);

  // Authorized import succeeds and verifies signatures
  const impRes = await worker.fetch(
    new Request("https://lic.example/api/admin/import", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer super-secret-admin-token"
      },
      body: JSON.stringify({ items })
    }),
    env
  );
  assert.equal(impRes.status, 200);
  const impJson = await impRes.json();
  assert.deepEqual(impJson, { ok: true, received: 3, inserted: 3, duplicates: 0 });

  // Re-importing same batch is idempotent (0 new inserts)
  const dupImpRes = await worker.fetch(
    new Request("https://lic.example/api/admin/import", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer super-secret-admin-token"
      },
      body: JSON.stringify({ items })
    }),
    env
  );
  const dupImpJson = await dupImpRes.json();
  assert.deepEqual(dupImpJson, { ok: true, received: 3, inserted: 0, duplicates: 3 });

  // Check admin stock: 2 validUnused (+37d, +44d) and 1 expiredUnused (+25d < 30d)
  const stockRes = await worker.fetch(
    new Request("https://lic.example/api/admin/stock", {
      headers: { Authorization: "Bearer super-secret-admin-token" }
    }),
    env
  );
  const stockJson = await stockRes.json();
  assert.equal(stockJson.ok, true);
  const patMonth = stockJson.stock.find(
    (s) => s.pluginId === "com.ghostproxifier.pat-all-in-one" && s.tier === "month"
  );
  assert.equal(patMonth.validUnused, 2);
  assert.equal(patMonth.expiredUnused, 1);
  assert.equal(patMonth.assigned, 0);

  // 2. Real Mianbaoduo webhook triggers dispense of COHORT-1 (+37d, NOT +25d and NOT +44d)
  const whRes = await worker.fetch(
    new Request("https://lic.example/api/webhook/mbd", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: "mbd-order-001",
        out_order_id: "wx-20261207-001",
        product_name: "PAT All in One 月度版",
        product_url_key: "YZaXk5ZpZw==",
        amount: 9.9,
        state: 1
      })
    }),
    env
  );
  assert.equal(whRes.status, 200);
  const whJson = await whRes.json();
  assert.equal(whJson.ok, true);
  assert.equal(whJson.licenseId, "GP-PAT-M-COHORT-1");
  assert.equal(whJson.alreadyIssued, false);
  assert.equal(whJson.licenseKey, undefined, "webhook response must not expose full licenseKey");

  // Remaining valid stock dropped to 1 (<= LOW_STOCK_THRESHOLD 1) -> Telegram alert fired!
  assert.equal(telegramLog.length, 1);
  assert.match(telegramLog[0].text, /Low Stock Warning/);

  // 3. Duplicate webhook retry is 100% idempotent (same license, no second code consumed)
  const whRetry = await worker.fetch(
    new Request("https://lic.example/api/webhook/mbd", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: "mbd-order-001", state: 1 })
    }),
    env
  );
  const whRetryJson = await whRetry.json();
  assert.equal(whRetryJson.licenseId, "GP-PAT-M-COHORT-1");
  assert.equal(whRetryJson.alreadyIssued, true);

  // 4. Buyer claims via POST /api/claim (both by order_id and by out_order_id!)
  const claimRes = await worker.fetch(
    new Request("https://lic.example/api/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.2.3.4" },
      body: JSON.stringify({ orderId: "wx-20261207-001" })
    }),
    env
  );
  assert.equal(claimRes.status, 200);
  const claimJson = await claimRes.json();
  assert.equal(claimJson.ok, true);
  assert.equal(claimJson.alreadyIssued, true);
  assert.equal(claimJson.order.licenseId, "GP-PAT-M-COHORT-1");

  // Verify the dispensed key passes Ghost's cryptographic signature verification!
  const verified = await verifyGhostLicenseBlock(claimJson.order.licenseKey, pubB64);
  assert.equal(verified.ok, true);
  assert.equal(verified.doc.licenseId, "GP-PAT-M-COHORT-1");
  assert.deepEqual(verified.doc.plugins, ["com.ghostproxifier.pat-all-in-one"]);

  // 5. Claim HTML page renders cleanly with prefilled order_id
  const pageRes = await worker.fetch(
    new Request("https://lic.example/claim?order_id=mbd-order-001"),
    env
  );
  assert.equal(pageRes.status, 200);
  const html = await pageRes.text();
  assert.match(html, /Ghost Proxifier 授权码提取/);
  assert.match(html, /value="mbd-order-001"/);
});

test("security: forged webhook rejected, tampered license rejected, claim fallback works when webhook missed", async () => {
  const { privateKey, pubB64 } = await createTestKeyPair();
  const otherKey = await createTestKeyPair();
  const db = createD1FromSqlite();
  const telegramLog = [];
  const orders = new Map();

  // Unpaid/cancelled order
  orders.set("mbd-cancelled", {
    orderid: "mbd-cancelled",
    orderamount: 9.9,
    state: "cancel",
    urlkey: "YZaXk5ZpZw=="
  });
  // Paid Snagbox yearly order (webhook never arrived!)
  orders.set("mbd-snag-year", {
    orderid: "mbd-snag-year",
    orderamount: 179.9,
    state: "success",
    urlkey: "YZaWkp9paw==" // Snagbox year (365d)
  });

  const env = {
    DB: db,
    MBD_DEVELOPER_KEY: "test-mbd-dev-key",
    ADMIN_IMPORT_TOKEN: "tok",
    ROOT_PUBKEY_B64: pubB64,
    CLAIM_RATE_LIMIT_PER_MIN: "3",
    TELEGRAM_BOT_TOKEN: "bot-token",
    TELEGRAM_CHAT_ID: "123456"
  };

  const worker = createWorker({
    fetchImpl: createMockFetch(orders, telegramLog),
    nowSec: BASE_NOW
  });

  // Reject license signed with WRONG key at import time
  const badBlock = await signTestLicense(otherKey.privateKey, {
    licenseId: "GP-BAD-KEY-1",
    pluginId: "com.ghostproxifier.snagbox",
    issuedSec: BASE_NOW,
    expiresSec: BASE_NOW + 372 * DAY
  });
  const badImp = await worker.fetch(
    new Request("https://lic.example/api/admin/import", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
      body: JSON.stringify({
        items: [
          {
            licenseId: "GP-BAD-KEY-1",
            pluginId: "com.ghostproxifier.snagbox",
            tier: "year",
            expiresAt: BASE_NOW + 372 * DAY,
            licenseBlock: badBlock
          }
        ]
      })
    }),
    env
  );
  assert.equal(badImp.status, 400);
  const badImpJson = await badImp.json();
  assert.equal(badImpJson.error, "license_bad_sig");

  // Forged webhook claiming state:1 for a cancelled order -> rejected (409)
  const forged = await worker.fetch(
    new Request("https://lic.example/api/webhook/mbd", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: "mbd-cancelled", state: 1, amount: 9.9 })
    }),
    env
  );
  assert.equal(forged.status, 409);

  // Forged webhook for non-existent order -> rejected (404)
  const ghost = await worker.fetch(
    new Request("https://lic.example/api/webhook/mbd", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: "mbd-nonexistent", state: 1 })
    }),
    env
  );
  assert.equal(ghost.status, 404);

  // Out-of-stock order on /api/claim returns 503 and fires Telegram OUT OF STOCK alert
  const oos = await worker.fetch(
    new Request("https://lic.example/api/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "9.9.9.9" },
      body: JSON.stringify({ orderId: "mbd-snag-year" })
    }),
    env
  );
  assert.equal(oos.status, 503);
  const oosJson = await oos.json();
  assert.equal(oosJson.error, "out_of_stock");
  assert.match(telegramLog[0].text, /OUT OF STOCK/);

  // Now restock 1 Snagbox year code and retry /api/claim (fallback without webhook)
  const goodBlock = await signTestLicense(privateKey, {
    licenseId: "GP-SNAG-Y-0001",
    pluginId: "com.ghostproxifier.snagbox",
    issuedSec: BASE_NOW,
    expiresSec: BASE_NOW + 372 * DAY
  });
  await worker.fetch(
    new Request("https://lic.example/api/admin/import", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
      body: JSON.stringify({
        items: [
          {
            licenseId: "GP-SNAG-Y-0001",
            pluginId: "com.ghostproxifier.snagbox",
            tier: "year",
            expiresAt: BASE_NOW + 372 * DAY,
            licenseBlock: goodBlock
          }
        ]
      })
    }),
    env
  );

  const claimOk = await worker.fetch(
    new Request("https://lic.example/api/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "9.9.9.9" },
      body: JSON.stringify({ orderId: "mbd-snag-year" })
    }),
    env
  );
  assert.equal(claimOk.status, 200);
  const claimOkJson = await claimOk.json();
  assert.equal(claimOkJson.order.licenseId, "GP-SNAG-Y-0001");
  assert.equal(claimOkJson.order.pluginId, "com.ghostproxifier.snagbox");

  // Rate limit triggers on 4th request from same IP in same minute (limit=3)
  await worker.fetch(
    new Request("https://lic.example/api/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "9.9.9.9" },
      body: JSON.stringify({ orderId: "mbd-snag-year" })
    }),
    env
  );
  const rl4 = await worker.fetch(
    new Request("https://lic.example/api/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "9.9.9.9" },
      body: JSON.stringify({ orderId: "mbd-snag-year" })
    }),
    env
  );
  assert.equal(rl4.status, 429);
});
