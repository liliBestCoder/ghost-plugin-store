// Mianbaoduo (mbd.pub) Open API client -- secondary order verification.
//
// Mianbaoduo work-page webhooks carry NO cryptographic signature header, so
// the webhook body is treated purely as an untrusted hint. Every order MUST be
// verified directly against Mianbaoduo's authenticated order-detail endpoint:
//
//   GET https://x.mbd.pub/api/order-detail?order_id=<id>
//   Header: x-token: <MBD_DEVELOPER_KEY>

import { resolveProduct } from "./products.js";

const MBD_ORDER_DETAIL_URL = "https://x.mbd.pub/api/order-detail";
const ORDER_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;

export function sanitizeOrderId(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!ORDER_ID_RE.test(trimmed)) return "";
  return trimmed;
}

async function queryOrderDetail(paramName, value, developerKey, fetchImpl) {
  const url = `${MBD_ORDER_DETAIL_URL}?${paramName}=${encodeURIComponent(value)}`;
  let resp;
  try {
    resp = await fetchImpl(url, {
      method: "GET",
      headers: {
        "x-token": developerKey,
        Accept: "application/json"
      }
    });
  } catch (err) {
    return { ok: false, error: "mbd_api_error", status: 502, detail: String(err && err.message || err) };
  }

  if (!resp.ok) {
    return { ok: false, error: "mbd_api_error", status: 502, httpStatus: resp.status };
  }

  let data;
  try {
    data = await resp.json();
  } catch {
    return { ok: false, error: "mbd_api_error", status: 502, detail: "invalid_json" };
  }

  if (!data || Number(data.code) !== 200 || !data.result || typeof data.result !== "object") {
    return {
      ok: false,
      error: "order_not_found",
      status: 404,
      mbdCode: data ? data.code : null,
      mbdMsg: data && data.msg ? String(data.msg) : ""
    };
  }

  return { ok: true, result: data.result };
}

/**
 * Verifies a Mianbaoduo order via `x.mbd.pub/api/order-detail`.
 * Tries `?order_id=` first, and if not found falls back to `?out_order_id=`
 * so buyers who paste their Alipay/WeChat transaction number still succeed.
 */
export async function verifyMbdOrder(orderInput, env, fetchImpl = fetch) {
  const cleanId = sanitizeOrderId(orderInput);
  if (!cleanId) {
    return { ok: false, error: "invalid_order_id", status: 400 };
  }

  const devKey = env && typeof env.MBD_DEVELOPER_KEY === "string" ? env.MBD_DEVELOPER_KEY.trim() : "";
  if (!devKey) {
    return { ok: false, error: "server_misconfigured", status: 500 };
  }

  let lookup = await queryOrderDetail("order_id", cleanId, devKey, fetchImpl);
  if (!lookup.ok && lookup.error === "order_not_found") {
    const fallback = await queryOrderDetail("out_order_id", cleanId, devKey, fetchImpl);
    if (fallback.ok) lookup = fallback;
  }
  if (!lookup.ok) return lookup;

  const r = lookup.result;

  // Optional creatorid guard
  const expectedCreator = env && typeof env.MBD_CREATOR_ID === "string" ? env.MBD_CREATOR_ID.trim() : "";
  if (expectedCreator && String(r.creatorid || "").trim() !== expectedCreator) {
    return { ok: false, error: "creator_mismatch", status: 403 };
  }

  const state = String(r.state || "").trim().toLowerCase();
  if (state !== "success") {
    return { ok: false, error: "order_not_paid", status: 409, state };
  }

  const product = resolveProduct(String(r.urlkey || ""), env);
  if (!product) {
    return {
      ok: false,
      error: "unknown_product",
      status: 422,
      urlkey: String(r.urlkey || "")
    };
  }

  const amount = Number(r.orderamount || 0);
  if (
    env &&
    String(env.ENFORCE_MIN_AMOUNT || "").toLowerCase() === "true" &&
    product.minAmount > 0 &&
    amount < product.minAmount - 0.01
  ) {
    return { ok: false, error: "amount_mismatch", status: 422, amount, expected: product.minAmount };
  }

  const canonicalOrderId = sanitizeOrderId(String(r.orderid || "")) || cleanId;
  const outOrderId = sanitizeOrderId(String(r.out_order_id || ""));

  return {
    ok: true,
    orderId: canonicalOrderId,
    outOrderId,
    urlkey: String(r.urlkey || ""),
    amount,
    payway: String(r.payway || ""),
    orderTime: Number(r.ordertime || 0),
    product
  };
}
