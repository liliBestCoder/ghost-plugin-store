import { ops } from "./ops.js";
import { redeem } from "./voucher.js";

function reply(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

// Service binding only. No signing API accepts a caller-provided payload.
export function createSigner(deps = {}) {
  return {
    async fetch(request, env) {
      if (request.method==="POST" && ["/ops","/feed"].includes(new URL(request.url).pathname)) return ops(request,env,deps);
      if (request.method !== "POST" || new URL(request.url).pathname !== "/claim") return reply({ok:false}, 404);
      try {
        const body = await request.json();
        const token = typeof body?.token === "string" ? body.token.trim() : "";
        const machineId = typeof body?.machineId === "string" ? body.machineId.trim().toLowerCase() : "";
        const result = await redeem(env, token, machineId, deps.nowSec ?? Math.floor(Date.now()/1000),
          deps.root, body?.preview === true);
        if (result.error === "invalid") return reply({ ok: false, message: "请检查链动小铺订单中的完整兑换码。" }, 400);
        if (result.error === "machine") return reply({ ok: false, message: "请从 Ghost Proxifier 商店复制 16 位机器码。" }, 400);
        if (result.error === "bound") return reply({ ok: false, message: "此卡已绑定其他机器。请使用首次领取时的机器码找回授权。" }, 409);
        if (!result.order) return reply({ ok: false, message: "该卡暂时无法领取，请联系店铺处理。" }, 409);
        return reply({ ok: true, ...result });
      } catch {
        return reply({ ok: false, message: "暂时无法领取，请稍后重试或联系店铺。" }, 503);
      }
    }
  };
}

export default createSigner();
