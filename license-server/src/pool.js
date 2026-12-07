// Atomic, idempotent license-pool dispensing backed by Cloudflare D1.
//
// Core guarantees:
//   1. Idempotency: the same Mianbaoduo order_id ALWAYS returns the exact same
//      license key, whether triggered by webhook retries or repeated /api/claim
//      submissions, without consuming extra stock or calling Mianbaoduo again.
//   2. Validity floor: every dispensed license has `expires_at >= now + minDays`,
//      picking the earliest-expiring cohort first (`ORDER BY expires_at ASC, id ASC`)
//      so staggered weekly batches always deliver [minDays, minDays + 7] days.
//   3. Concurrency safety: atomic `UPDATE ... WHERE id = (SELECT ... LIMIT 1) RETURNING`
//      prevents double-dispensing a pool row, and a UNIQUE primary key on
//      `orders.order_id` with pool-row rollback resolves simultaneous races.

import { findProductMeta } from "./products.js";
import { sanitizeOrderId, verifyMbdOrder } from "./mbd.js";

function toIsoUtc(epochSec) {
  return new Date(Number(epochSec) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function formatOrderRecord(row, env) {
  const meta = findProductMeta(row.plugin_id, row.tier, env);
  return {
    orderId: row.order_id,
    outOrderId: row.out_order_id || "",
    productUrlKey: row.product_url_key,
    pluginId: row.plugin_id,
    pluginName: meta.pluginName,
    tier: row.tier,
    tierLabel: meta.tierLabel,
    amount: Number(row.amount || 0),
    licenseId: row.license_id,
    licenseKey: row.license_block,
    expiresAt: Number(row.expires_at),
    expiresAtIso: toIsoUtc(row.expires_at),
    source: row.source,
    createdAt: Number(row.created_at)
  };
}

export async function findExistingOrder(db, rawId, rawOutId = "") {
  const id = sanitizeOrderId(rawId);
  const outId = sanitizeOrderId(rawOutId);
  if (!id && !outId) return null;

  if (id && outId && id !== outId) {
    return await db
      .prepare(
        "SELECT * FROM orders WHERE order_id = ? OR out_order_id = ? OR order_id = ? OR out_order_id = ? LIMIT 1"
      )
      .bind(id, id, outId, outId)
      .first();
  }
  const probe = id || outId;
  return await db
    .prepare("SELECT * FROM orders WHERE order_id = ? OR out_order_id = ? LIMIT 1")
    .bind(probe, probe)
    .first();
}

export async function sendTelegramAlert(text, env, fetchImpl = fetch) {
  const token = env && typeof env.TELEGRAM_BOT_TOKEN === "string" ? env.TELEGRAM_BOT_TOKEN.trim() : "";
  const chatId = env && typeof env.TELEGRAM_CHAT_ID === "string" ? env.TELEGRAM_CHAT_ID.trim() : "";
  if (!token || !chatId) return false;
  try {
    await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text })
    });
    return true;
  } catch {
    return false;
  }
}

export async function checkRateLimit(db, ip, maxPerMin, nowSec) {
  if (!ip || !maxPerMin || maxPerMin <= 0) return { allowed: true, hits: 0 };
  const windowMin = Math.floor(nowSec / 60);
  const row = await db
    .prepare(
      "INSERT INTO rate_limits (ip, window_min, hits) VALUES (?, ?, 1) " +
        "ON CONFLICT (ip, window_min) DO UPDATE SET hits = hits + 1 " +
        "RETURNING hits"
    )
    .bind(ip, windowMin)
    .first();

  // Opportunistic cleanup of old windows
  if (row && Number(row.hits) === 1) {
    try {
      await db.prepare("DELETE FROM rate_limits WHERE window_min < ?").bind(windowMin - 5).run();
    } catch {
      // Non-fatal cleanup
    }
  }

  const hits = row ? Number(row.hits) : 1;
  return { allowed: hits <= maxPerMin, hits };
}

/**
 * Verifies a Mianbaoduo order and atomically dispenses (or returns the already
 * dispensed) pre-signed Ghost Proxifier license block.
 */
export async function fulfillOrder({ orderId, outOrderId = "", source = "claim" }, env, deps = {}) {
  const db = env && env.DB;
  if (!db) return { ok: false, error: "db_not_configured", status: 500 };

  const fetchImpl = deps.fetchImpl || fetch;
  const nowSec = typeof deps.nowSec === "number" ? deps.nowSec : Math.floor(Date.now() / 1000);

  const cleanOrderId = sanitizeOrderId(orderId);
  const cleanOutOrderId = sanitizeOrderId(outOrderId);
  if (!cleanOrderId && !cleanOutOrderId) {
    return { ok: false, error: "invalid_order_id", status: 400 };
  }

  // 1. Fast path: already fulfilled in D1 (no external Mianbaoduo call needed)
  const existing = await findExistingOrder(db, cleanOrderId, cleanOutOrderId);
  if (existing) {
    return { ok: true, alreadyIssued: true, order: formatOrderRecord(existing, env) };
  }

  // 2. Mandatory secondary verification against Mianbaoduo API
  const verified = await verifyMbdOrder(cleanOrderId || cleanOutOrderId, env, fetchImpl);
  if (!verified.ok) return verified;

  // Re-check with canonical orderId returned by Mianbaoduo (handles lookup by out_order_id)
  const existingCanonical = await findExistingOrder(db, verified.orderId, verified.outOrderId);
  if (existingCanonical) {
    return { ok: true, alreadyIssued: true, order: formatOrderRecord(existingCanonical, env) };
  }

  const { product } = verified;
  const minExpiresAt = nowSec + product.minDays * 86400;

  // 3. Atomically reserve the tightest valid unused license from D1 pool
  const claimed = await db
    .prepare(
      "UPDATE license_pool " +
        "SET status = 'assigned', assigned_order_id = ?, assigned_at = ? " +
        "WHERE id = (" +
        "  SELECT id FROM license_pool " +
        "  WHERE plugin_id = ? AND tier = ? AND status = 'unused' AND expires_at >= ? " +
        "  ORDER BY expires_at ASC, id ASC " +
        "  LIMIT 1" +
        ") " +
        "RETURNING id, license_id, plugin_id, tier, expires_at, license_block"
    )
    .bind(verified.orderId, nowSec, product.pluginId, product.tier, minExpiresAt)
    .first();

  if (!claimed) {
    await sendTelegramAlert(
      `[Ghost License Server] OUT OF STOCK!\nPlugin: ${product.pluginName} (${product.pluginId})\nTier: ${product.tierLabel} (${product.tier})\nPending Order: ${verified.orderId}`,
      env,
      fetchImpl
    );
    return {
      ok: false,
      error: "out_of_stock",
      status: 503,
      pluginId: product.pluginId,
      pluginName: product.pluginName,
      tier: product.tier,
      tierLabel: product.tierLabel
    };
  }

  // 4. Record the order; handle concurrent duplicate race cleanly without leaking stock
  const finalOutOrderId = verified.outOrderId || cleanOutOrderId || null;
  try {
    await db
      .prepare(
        "INSERT INTO orders " +
          "(order_id, out_order_id, product_url_key, plugin_id, tier, amount, license_id, license_block, expires_at, source, created_at) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
      .bind(
        verified.orderId,
        finalOutOrderId,
        verified.urlkey,
        product.pluginId,
        product.tier,
        verified.amount,
        claimed.license_id,
        claimed.license_block,
        claimed.expires_at,
        source,
        nowSec
      )
      .run();
  } catch (err) {
    // Another request won the race for this exact order_id: release our extra pool row!
    await db
      .prepare(
        "UPDATE license_pool SET status = 'unused', assigned_order_id = NULL, assigned_at = NULL " +
          "WHERE id = ? AND assigned_order_id = ?"
      )
      .bind(claimed.id, verified.orderId)
      .run();

    const winner = await findExistingOrder(db, verified.orderId, verified.outOrderId);
    if (winner) {
      return { ok: true, alreadyIssued: true, order: formatOrderRecord(winner, env) };
    }
    throw err;
  }

  // 5. Check remaining valid inventory and send low-stock alert if needed
  const stockRow = await db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM license_pool " +
        "WHERE plugin_id = ? AND tier = ? AND status = 'unused' AND expires_at >= ?"
    )
    .bind(product.pluginId, product.tier, minExpiresAt)
    .first();
  const remainingStock = stockRow ? Number(stockRow.cnt) : 0;
  const lowThreshold = Number((env && env.LOW_STOCK_THRESHOLD) || 20);
  if (remainingStock <= lowThreshold) {
    await sendTelegramAlert(
      `[Ghost License Server] Low Stock Warning\nPlugin: ${product.pluginName} (${product.pluginId})\nTier: ${product.tierLabel} (${product.tier})\nRemaining valid codes: ${remainingStock} (threshold: ${lowThreshold})`,
      env,
      fetchImpl
    );
  }

  const orderRow = {
    order_id: verified.orderId,
    out_order_id: finalOutOrderId || "",
    product_url_key: verified.urlkey,
    plugin_id: product.pluginId,
    tier: product.tier,
    amount: verified.amount,
    license_id: claimed.license_id,
    license_block: claimed.license_block,
    expires_at: claimed.expires_at,
    source,
    created_at: nowSec
  };

  return {
    ok: true,
    alreadyIssued: false,
    remainingStock,
    order: formatOrderRecord(orderRow, env)
  };
}
