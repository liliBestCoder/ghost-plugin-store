// POST /api/webhook/mbd (and alias /api/webhook)
//
// Receives Mianbaoduo (mbd.pub) work-page payment callbacks:
//   {
//     "order_id": "3faa1cfd5a364d29a5d2aec8606a2fxa",
//     "out_order_id": "211234132",
//     "product_name": "...",
//     "product_url_key": "YZaXk5ZpZw==",
//     "amount": 9.9,
//     "state": 1
//   }
//
// SECURITY: Mianbaoduo work-page webhooks carry NO HMAC signature header.
// Therefore we NEVER trust `state`, `amount`, or `product_url_key` from the
// request body; `fulfillOrder` always re-verifies the order directly against
// `https://x.mbd.pub/api/order-detail` using `MBD_DEVELOPER_KEY`.

import { fulfillOrder } from "./pool.js";

export async function handleMbdWebhook(request, env, respond, deps = {}) {
  if (request.method !== "POST") {
    return respond({ ok: false, error: "method_not_allowed" }, 405, env);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return respond({ ok: false, error: "bad_json" }, 400, env);
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return respond({ ok: false, error: "bad_json" }, 400, env);
  }

  // Mianbaoduo work-page callback uses numeric `state: 1` for paid orders.
  const rawState = payload.state;
  const isPaidEvent = rawState === 1 || rawState === "1" || rawState === "success";
  if (!isPaidEvent) {
    return respond({ ok: true, ignored: true, reason: "state_not_paid" }, 200, env);
  }

  const orderId = typeof payload.order_id === "string" ? payload.order_id.trim() : "";
  const outOrderId = typeof payload.out_order_id === "string" ? payload.out_order_id.trim() : "";
  if (!orderId && !outOrderId) {
    return respond({ ok: false, error: "missing_order_id" }, 400, env);
  }

  const result = await fulfillOrder(
    { orderId, outOrderId, source: "webhook" },
    env,
    deps
  );

  if (!result.ok) {
    return respond(
      { ok: false, error: result.error },
      result.status || 400,
      env
    );
  }

  // Never echo the full licenseKey back in the webhook response.
  return respond(
    {
      ok: true,
      orderId: result.order.orderId,
      pluginId: result.order.pluginId,
      tier: result.order.tier,
      licenseId: result.order.licenseId,
      alreadyIssued: result.alreadyIssued
    },
    200,
    env
  );
}
