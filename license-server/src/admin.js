// Admin API endpoints (protected by constant-time Bearer `ADMIN_IMPORT_TOKEN`):
//   POST /api/admin/import  -- bulk-insert offline-signed license pool batches
//   GET  /api/admin/stock   -- inspect remaining valid / expired / assigned stock

import { OFFICIAL_ROOT_PUBKEY_B64, timingSafeEqual, verifyGhostLicenseBlock } from "./crypto.js";
import { getProductCatalog, TIER_DEFAULTS } from "./products.js";

const MAX_IMPORT_BATCH = 500;

function authorizeAdmin(request, env) {
  const secret =
    env && typeof env.ADMIN_IMPORT_TOKEN === "string" ? env.ADMIN_IMPORT_TOKEN.trim() : "";
  if (!secret) {
    return { ok: false, status: 503, error: "admin_token_not_configured" };
  }
  const auth = request.headers.get("Authorization") || "";
  const prefix = "Bearer ";
  if (!auth.startsWith(prefix)) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  const token = auth.slice(prefix.length).trim();
  if (!timingSafeEqual(token, secret)) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  return { ok: true };
}

export async function handleAdminImport(request, env, respond, deps = {}) {
  if (request.method !== "POST") {
    return respond({ ok: false, error: "method_not_allowed" }, 405, env);
  }
  const auth = authorizeAdmin(request, env);
  if (!auth.ok) return respond({ ok: false, error: auth.error }, auth.status, env);

  const db = env && env.DB;
  if (!db) return respond({ ok: false, error: "db_not_configured" }, 500, env);

  let body;
  try {
    body = await request.json();
  } catch {
    return respond({ ok: false, error: "bad_json" }, 400, env);
  }

  const items = Array.isArray(body) ? body : body && Array.isArray(body.items) ? body.items : null;
  if (!items || items.length === 0) {
    return respond({ ok: false, error: "empty_items" }, 400, env);
  }
  if (items.length > MAX_IMPORT_BATCH) {
    return respond(
      { ok: false, error: "batch_too_large", max: MAX_IMPORT_BATCH },
      400,
      env
    );
  }

  const nowSec = typeof deps.nowSec === "number" ? deps.nowSec : Math.floor(Date.now() / 1000);
  const rootPub =
    (env && typeof env.ROOT_PUBKEY_B64 === "string" && env.ROOT_PUBKEY_B64.trim()) ||
    OFFICIAL_ROOT_PUBKEY_B64;

  const validated = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || typeof it !== "object") {
      return respond({ ok: false, error: "invalid_item", index: i }, 400, env);
    }
    const licenseId = typeof it.licenseId === "string" ? it.licenseId.trim() : "";
    const pluginId = typeof it.pluginId === "string" ? it.pluginId.trim() : "";
    const tier = typeof it.tier === "string" ? it.tier.trim() : "";
    const licenseBlock = typeof it.licenseBlock === "string" ? it.licenseBlock.trim() : "";
    const expiresAt = Number(it.expiresAt);

    if (!licenseId || !pluginId || !tier || !licenseBlock || !Number.isFinite(expiresAt)) {
      return respond({ ok: false, error: "missing_fields", index: i }, 400, env);
    }

    // Cryptographically verify every imported license against the official root PUBLIC key
    const verified = await verifyGhostLicenseBlock(licenseBlock, rootPub);
    if (!verified.ok) {
      return respond(
        { ok: false, error: verified.error, index: i, licenseId },
        400,
        env
      );
    }

    const { doc, expiresAtSec } = verified;
    if (doc.licenseId !== licenseId) {
      return respond({ ok: false, error: "license_id_mismatch", index: i }, 400, env);
    }
    if (!Array.isArray(doc.plugins) || !doc.plugins.includes(pluginId)) {
      return respond({ ok: false, error: "plugin_id_mismatch", index: i }, 400, env);
    }
    if (expiresAtSec !== expiresAt) {
      return respond({ ok: false, error: "expires_at_mismatch", index: i }, 400, env);
    }
    if (doc.machineId !== "*") {
      return respond(
        { ok: false, error: "pool_requires_wildcard_machine_id", index: i, licenseId },
        400,
        env
      );
    }

    validated.push({ licenseId, pluginId, tier, expiresAt: expiresAtSec, licenseBlock });
  }

  const stmt = db.prepare(
    "INSERT OR IGNORE INTO license_pool " +
      "(license_id, plugin_id, tier, expires_at, license_block, status, created_at) " +
      "VALUES (?, ?, ?, ?, ?, 'unused', ?)"
  );
  const statements = validated.map((v) =>
    stmt.bind(v.licenseId, v.pluginId, v.tier, v.expiresAt, v.licenseBlock, nowSec)
  );
  const results = await db.batch(statements);

  let inserted = 0;
  for (const r of results) {
    const changes = r && r.meta && typeof r.meta.changes === "number" ? r.meta.changes : 0;
    inserted += changes;
  }

  return respond(
    {
      ok: true,
      received: validated.length,
      inserted,
      duplicates: validated.length - inserted
    },
    200,
    env
  );
}

export async function handleAdminStock(request, env, respond, deps = {}) {
  if (request.method !== "GET") {
    return respond({ ok: false, error: "method_not_allowed" }, 405, env);
  }
  const auth = authorizeAdmin(request, env);
  if (!auth.ok) return respond({ ok: false, error: auth.error }, auth.status, env);

  const db = env && env.DB;
  if (!db) return respond({ ok: false, error: "db_not_configured" }, 500, env);

  const nowSec = typeof deps.nowSec === "number" ? deps.nowSec : Math.floor(Date.now() / 1000);
  const catalog = getProductCatalog(env);

  // Collect all unique (pluginId, tier) pairs from catalog + DB
  const pairs = new Map();
  for (const item of Object.values(catalog)) {
    const key = `${item.pluginId}::${item.tier}`;
    if (!pairs.has(key)) {
      pairs.set(key, {
        pluginId: item.pluginId,
        pluginName: item.pluginName,
        tier: item.tier,
        tierLabel: item.tierLabel,
        minDays: item.minDays
      });
    }
  }

  const dbGroups = await db
    .prepare("SELECT DISTINCT plugin_id, tier FROM license_pool")
    .all();
  for (const row of (dbGroups && dbGroups.results) || []) {
    const key = `${row.plugin_id}::${row.tier}`;
    if (!pairs.has(key)) {
      const def = TIER_DEFAULTS[row.tier] || { tierLabel: row.tier, minDays: 30 };
      pairs.set(key, {
        pluginId: row.plugin_id,
        pluginName: row.plugin_id,
        tier: row.tier,
        tierLabel: def.tierLabel,
        minDays: def.minDays
      });
    }
  }

  const stock = [];
  for (const meta of pairs.values()) {
    const minExpiresAt = nowSec + meta.minDays * 86400;
    const row = await db
      .prepare(
        "SELECT " +
          "SUM(CASE WHEN status = 'unused' AND expires_at >= ? THEN 1 ELSE 0 END) AS valid_unused, " +
          "SUM(CASE WHEN status = 'unused' AND expires_at < ? THEN 1 ELSE 0 END) AS expired_unused, " +
          "SUM(CASE WHEN status = 'assigned' THEN 1 ELSE 0 END) AS assigned, " +
          "MIN(CASE WHEN status = 'unused' AND expires_at >= ? THEN expires_at ELSE NULL END) AS earliest_valid, " +
          "MAX(CASE WHEN status = 'unused' AND expires_at >= ? THEN expires_at ELSE NULL END) AS latest_valid " +
          "FROM license_pool WHERE plugin_id = ? AND tier = ?"
      )
      .bind(minExpiresAt, minExpiresAt, minExpiresAt, minExpiresAt, meta.pluginId, meta.tier)
      .first();

    stock.push({
      pluginId: meta.pluginId,
      pluginName: meta.pluginName,
      tier: meta.tier,
      tierLabel: meta.tierLabel,
      minDays: meta.minDays,
      validUnused: Number((row && row.valid_unused) || 0),
      expiredUnused: Number((row && row.expired_unused) || 0),
      assigned: Number((row && row.assigned) || 0),
      earliestValidExpiresAt:
        row && row.earliest_valid
          ? new Date(Number(row.earliest_valid) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z")
          : null,
      latestValidExpiresAt:
        row && row.latest_valid
          ? new Date(Number(row.latest_valid) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z")
          : null
    });
  }

  const totalOrdersRow = await db.prepare("SELECT COUNT(*) AS cnt FROM orders").first();

  return respond(
    {
      ok: true,
      now: new Date(nowSec * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
      totalOrders: Number((totalOrdersRow && totalOrdersRow.cnt) || 0),
      stock
    },
    200,
    env
  );
}
