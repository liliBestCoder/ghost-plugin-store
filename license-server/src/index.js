// Ghost Proxifier License Server -- Cloudflare Worker + D1 (Plan A).
//
// Architecture:
//   - Offline root private key NEVER leaves the maintainer's offline machine.
//   - Pre-signed ECDSA P-256 Ghost license blocks are imported into Cloudflare D1
//     (`license_pool`) in staggered weekly cohorts.
//   - Mianbaoduo payment webhook (`POST /api/webhook/mbd`) and self-service buyer
//     claim page (`GET /claim`, `POST /api/claim`) both verify orders directly
//     against Mianbaoduo's authenticated API (`x.mbd.pub/api/order-detail`) and
//     atomically dispense one valid license per paid order (100% idempotent).
//   - Zero dependencies, runs natively on Cloudflare Workers.

import { handleMbdWebhook } from "./webhook.js";
import { handleClaimApi, renderClaimPage } from "./claim.js";
import { handleAdminImport, handleAdminStock } from "./admin.js";

function respond(body, status, env) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };
  const origin = env && typeof env.ALLOWED_ORIGIN === "string" ? env.ALLOWED_ORIGIN.trim() : "";
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
    headers["Access-Control-Allow-Methods"] = "POST, GET, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
  }
  return new Response(JSON.stringify(body), { status: status || 200, headers });
}

export function createWorker(deps = {}) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "") || "/";

      if (request.method === "OPTIONS") {
        return respond({}, 204, env);
      }

      if (path === "/health" && request.method === "GET") {
        return respond({ ok: true, mode: "d1-presigned-pool" }, 200, env);
      }

      if ((path === "/" || path === "/claim") && request.method === "GET") {
        return renderClaimPage(request, env);
      }

      if (path === "/api/webhook/mbd" || path === "/api/webhook") {
        return handleMbdWebhook(request, env, respond, deps);
      }

      if (path === "/api/claim") {
        return handleClaimApi(request, env, respond, deps);
      }

      if (path === "/api/admin/import") {
        return handleAdminImport(request, env, respond, deps);
      }

      if (path === "/api/admin/stock") {
        return handleAdminStock(request, env, respond, deps);
      }

      return respond({ ok: false, error: "not_found" }, 404, env);
    }
  };
}

export default createWorker();
