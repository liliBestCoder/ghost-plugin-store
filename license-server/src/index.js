import { renderClaimPage } from "./claim.js";
import { redeem } from "./voucher.js";
import { checkRateLimit } from "./pool.js";
import { timingSafeEqual } from "./crypto.js";

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

export function createWorker(deps = {}) {
  return {
    async fetch(request, env) {
      const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/";
      const now = deps.nowSec ?? Math.floor(Date.now() / 1000);
      if (path === "/health") return json({ ok: true, mode: "ldxp-voucher-v1" });
      if (path === "/" || path === "/claim") return renderClaimPage();
      if (path === "/api/admin/stock" && request.method === "GET") {
        if (!env.ADMIN_IMPORT_TOKEN || !timingSafeEqual(request.headers.get("Authorization"), "Bearer " + env.ADMIN_IMPORT_TOKEN)) {
          return json({ ok: false }, 401);
        }
        const day = Math.floor((now + 28800) / 86400);
        const stock = await env.DB.prepare(
          "SELECT plugin_id,tier,count(*) total,count(claimed_at) claimed," +
          "sum(claimed_at IS NULL AND ? BETWEEN first_day AND last_day) available," +
          "min(CASE WHEN claimed_at IS NULL THEN last_day END) last_day FROM vouchers GROUP BY plugin_id,tier"
        ).bind(day).all();
        return json({ ok: true, stock: stock.results });
      }
      if (path !== "/api/claim") return json({ ok: false }, 404);
      if (request.method !== "POST") return json({ ok: false }, 405);
      if (!/^application\/json\b/i.test(request.headers.get("Content-Type") || "")) return json({ ok: false }, 415);
      if (Number(request.headers.get("Content-Length")) > 1024) return json({ ok: false }, 413);
      try {
        const ip = request.headers.get("CF-Connecting-IP");
        if (ip && !(await checkRateLimit(env.DB, ip, Number(env.CLAIM_RATE_LIMIT_PER_MIN || 20), now)).allowed) {
          return json({ ok: false, message: "请求过多，请稍后再试。" }, 429);
        }
        const body = await request.json().catch(() => null);
        const token = typeof body?.token === "string" ? body.token.trim() : "";
        const result = await redeem(env.DB, token, now, deps.root, body?.preview === true);
        if (result.error === "invalid") return json({ ok: false, message: "请检查链动小铺订单中的完整兑换码。" }, 400);
        if (result.error || !result.order) return json({ ok: false, message: "该卡暂时无法领取，请联系店铺处理。" }, 409);
        return json({ ok: true, ...result });
      } catch {
        return json({ ok: false, message: "暂时无法领取，请稍后重试或联系店铺。" }, 503);
      }
    }
  };
}

export default createWorker();
