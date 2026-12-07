// Self-service Buyer Claim Page (GET / and GET /claim) + API (POST /api/claim).
//
// Because Mianbaoduo does not expose buyer email/WeChat or a buyer-DM API,
// buyers paste their Mianbaoduo order_id here (linked from the product's
// paid-delivery text) to retrieve their offline-signed Ghost license key.
//
// Works even if Mianbaoduo's webhook was delayed or missed: `/api/claim`
// verifies live against `x.mbd.pub/api/order-detail` and dispenses atomically.

import { checkRateLimit, fulfillOrder } from "./pool.js";

const ERROR_MESSAGES = {
  invalid_order_id: "订单号格式不正确，请粘贴面包多完整的订单号（仅包含字母、数字、下划线或连字符）。",
  order_not_found: "未查到该订单，请核对订单号是否复制完整（可在面包多「我的 → 订单」中查看）。",
  order_not_paid: "该订单尚未完成支付或已取消，请在支付成功后再提取授权码。",
  unknown_product: "该订单对应的商品暂不支持在此页面自动发码，请联系作者处理。",
  out_of_stock: "该版本的离线授权码当前库存已发完，系统已自动通知作者补货，请稍后重试或联系作者。",
  rate_limited: "查询过于频繁，请 1 分钟后再试。",
  mbd_api_error: "暂时无法连接面包多订单接口，请稍等几秒后重试。",
  server_misconfigured: "服务端暂未完成配置，请联系作者处理。"
};

export async function handleClaimApi(request, env, respond, deps = {}) {
  if (request.method !== "POST") {
    return respond({ ok: false, error: "method_not_allowed" }, 405, env);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return respond({ ok: false, error: "bad_json", message: "请求格式错误" }, 400, env);
  }

  const orderId =
    body && typeof body.orderId === "string"
      ? body.orderId.trim()
      : body && typeof body.order_id === "string"
        ? body.order_id.trim()
        : "";

  const nowSec = typeof deps.nowSec === "number" ? deps.nowSec : Math.floor(Date.now() / 1000);
  const ip =
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For") ||
    "";
  const maxPerMin = Number((env && env.CLAIM_RATE_LIMIT_PER_MIN) || 20);

  if (env && env.DB && ip) {
    const rl = await checkRateLimit(env.DB, ip, maxPerMin, nowSec);
    if (!rl.allowed) {
      return respond(
        { ok: false, error: "rate_limited", message: ERROR_MESSAGES.rate_limited },
        429,
        env
      );
    }
  }

  const result = await fulfillOrder({ orderId, source: "claim" }, env, deps);
  if (!result.ok) {
    return respond(
      {
        ok: false,
        error: result.error,
        message: ERROR_MESSAGES[result.error] || "提取失败，请稍后重试或联系作者。"
      },
      result.status || 400,
      env
    );
  }

  const o = result.order;
  return respond(
    {
      ok: true,
      alreadyIssued: result.alreadyIssued,
      order: {
        orderId: o.orderId,
        pluginId: o.pluginId,
        pluginName: o.pluginName,
        tier: o.tier,
        tierLabel: o.tierLabel,
        licenseId: o.licenseId,
        licenseKey: o.licenseKey,
        expiresAt: o.expiresAt,
        expiresAtIso: o.expiresAtIso
      }
    },
    200,
    env
  );
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderClaimPage(request, env) {
  const url = new URL(request.url);
  const prefill = (url.searchParams.get("order_id") || url.searchParams.get("orderId") || "").trim();
  const supportUrl =
    (env && typeof env.SUPPORT_CONTACT === "string" && env.SUPPORT_CONTACT.trim()) ||
    "https://github.com/liliBestCoder/ghost-plugin-store/issues";

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Ghost Proxifier 插件授权码自助提取</title>
  <style>
    :root {
      --bg: #f6f8fb;
      --card: #ffffff;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #64748b;
      --primary: #2563eb;
      --primary-hover: #1d4ed8;
      --ok-bg: #ecfdf5;
      --ok-border: #a7f3d0;
      --ok-text: #065f46;
      --err-bg: #fef2f2;
      --err-border: #fecaca;
      --err-text: #991b1b;
      --code-bg: #f8fafc;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0b1220;
        --card: #111a2e;
        --border: #1f2a44;
        --text: #f1f5f9;
        --muted: #94a3b8;
        --primary: #3b82f6;
        --primary-hover: #2563eb;
        --ok-bg: #052e23;
        --ok-border: #065f46;
        --ok-text: #6ee7b7;
        --err-bg: #2f1215;
        --err-border: #7f1d1d;
        --err-text: #fca5a5;
        --code-bg: #0a1020;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      background: var(--bg);
      color: var(--text);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
    }
    .wrap {
      width: 100%;
      max-width: 580px;
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 28px;
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.06);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 8px;
    }
    .badge {
      display: inline-block;
      font-size: 12px;
      font-weight: 600;
      padding: 3px 9px;
      border-radius: 999px;
      background: rgba(37, 99, 235, 0.12);
      color: var(--primary);
    }
    h1 {
      font-size: 22px;
      line-height: 1.3;
      margin: 0;
    }
    .sub {
      color: var(--muted);
      font-size: 14px;
      line-height: 1.6;
      margin: 8px 0 22px;
    }
    label {
      display: block;
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 8px;
    }
    .row {
      display: flex;
      gap: 10px;
    }
    input[type="text"] {
      flex: 1;
      min-width: 0;
      padding: 11px 14px;
      font-size: 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--code-bg);
      color: var(--text);
      outline: none;
    }
    input[type="text"]:focus {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15);
    }
    button {
      border: none;
      border-radius: 10px;
      padding: 11px 18px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      background: var(--primary);
      color: #fff;
      white-space: nowrap;
      transition: background 0.15s ease, opacity 0.15s ease;
    }
    button:hover { background: var(--primary-hover); }
    button:disabled { opacity: 0.6; cursor: not-allowed; }
    .btn-ghost {
      background: transparent;
      color: var(--primary);
      border: 1px solid var(--border);
      padding: 8px 14px;
      font-size: 13px;
    }
    .btn-ghost:hover { background: rgba(37, 99, 235, 0.08); }
    .hint {
      font-size: 12px;
      color: var(--muted);
      margin-top: 8px;
      line-height: 1.5;
    }
    .msg {
      display: none;
      margin-top: 18px;
      padding: 12px 14px;
      border-radius: 10px;
      font-size: 13px;
      line-height: 1.6;
    }
    .msg.err {
      display: block;
      background: var(--err-bg);
      border: 1px solid var(--err-border);
      color: var(--err-text);
    }
    .result {
      display: none;
      margin-top: 20px;
      padding: 18px;
      border-radius: 12px;
      background: var(--ok-bg);
      border: 1px solid var(--ok-border);
    }
    .result.show { display: block; }
    .res-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: 12px;
      color: var(--ok-text);
      font-weight: 600;
      font-size: 14px;
    }
    .meta {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 14px;
      font-size: 13px;
      margin-bottom: 14px;
    }
    .meta span { color: var(--muted); display: block; font-size: 12px; }
    .meta strong { word-break: break-all; }
    textarea {
      width: 100%;
      height: 112px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--code-bg);
      color: var(--text);
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      line-height: 1.5;
      resize: none;
      word-break: break-all;
    }
    .actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 10px;
      gap: 10px;
    }
    .copy-tip {
      font-size: 12px;
      color: var(--ok-text);
    }
    .steps {
      margin-top: 22px;
      padding-top: 18px;
      border-top: 1px solid var(--border);
      font-size: 13px;
      color: var(--muted);
      line-height: 1.75;
    }
    .steps h2 {
      font-size: 14px;
      color: var(--text);
      margin: 0 0 8px;
    }
    .steps ol {
      margin: 0;
      padding-left: 18px;
    }
    .foot {
      margin-top: 16px;
      font-size: 12px;
      color: var(--muted);
      text-align: center;
    }
    .foot a { color: var(--primary); text-decoration: none; }
    .foot a:hover { text-decoration: underline; }
    @media (max-width: 480px) {
      .card { padding: 20px; }
      .row { flex-direction: column; }
      .meta { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="brand">
        <h1>Ghost Proxifier 授权码提取</h1>
        <span class="badge">官方离线许可</span>
      </div>
      <p class="sub">
        在面包多完成付费后，输入订单号即可自动领取离线签名授权码。同一订单号可随时重复查询，找回原授权码。
      </p>

      <form id="claimForm">
        <label for="orderId">面包多订单号</label>
        <div class="row">
          <input
            id="orderId"
            name="orderId"
            type="text"
            autocomplete="off"
            placeholder="例如：3faa1cfd5a364d29a5d2aec8606a2fxa"
            value="${escapeHtml(prefill)}"
            required
          />
          <button id="submitBtn" type="submit">提取授权码</button>
        </div>
        <div class="hint">
          打开面包多「我的 → 订单」，复制订单详情里的订单号粘贴到此处（支持面包多订单号或支付单号）。
        </div>
      </form>

      <div id="errBox" class="msg err" role="alert"></div>

      <div id="resultBox" class="result">
        <div class="res-head">
          <span id="resTitle">授权码已签发</span>
          <span id="resBadge"></span>
        </div>
        <div class="meta">
          <div><span>插件</span><strong id="mPlugin"></strong></div>
          <div><span>版本周期</span><strong id="mTier"></strong></div>
          <div><span>授权编号</span><strong id="mLicenseId"></strong></div>
          <div><span>有效期至</span><strong id="mExpires"></strong></div>
        </div>
        <textarea id="licenseKey" readonly></textarea>
        <div class="actions">
          <span id="copyTip" class="copy-tip">离线签名授权码，客户端本地验签生效</span>
          <button id="copyBtn" type="button" class="btn-ghost">一键复制授权码</button>
        </div>
      </div>

      <div class="steps">
        <h2>如何在 Ghost Proxifier 中激活</h2>
        <ol>
          <li>打开 <strong>Ghost Proxifier</strong>，进入左侧「<strong>插件中心</strong>」。</li>
          <li>在「商店」页面右上角点击「<strong>输入许可</strong>」（或在「设置 → 授权」中打开激活框）。</li>
          <li>粘贴上方整段授权码并确认，客户端将立即离线验签并解锁插件（不绑机、无需联网复核）。</li>
        </ol>
      </div>
    </div>

    <div class="foot">
      遇到问题？请保留您的订单号并前往 <a href="${escapeHtml(supportUrl)}" target="_blank" rel="noopener noreferrer">问题反馈</a> 联系我们。
    </div>
  </div>

  <script>
    const form = document.getElementById("claimForm");
    const input = document.getElementById("orderId");
    const submitBtn = document.getElementById("submitBtn");
    const errBox = document.getElementById("errBox");
    const resultBox = document.getElementById("resultBox");
    const licenseKeyEl = document.getElementById("licenseKey");
    const copyBtn = document.getElementById("copyBtn");
    const copyTip = document.getElementById("copyTip");

    function showError(msg) {
      resultBox.classList.remove("show");
      errBox.textContent = msg;
      errBox.style.display = "block";
    }

    function formatLocalDate(epochSec, isoStr) {
      try {
        const d = new Date(Number(epochSec) * 1000);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const day = String(d.getDate()).padStart(2, "0");
        const hh = String(d.getHours()).padStart(2, "0");
        const mm = String(d.getMinutes()).padStart(2, "0");
        return y + "-" + m + "-" + day + " " + hh + ":" + mm;
      } catch {
        return isoStr || "";
      }
    }

    async function doClaim(orderId) {
      errBox.style.display = "none";
      submitBtn.disabled = true;
      submitBtn.textContent = "查询中...";
      try {
        const resp = await fetch("/api/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId })
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data || !data.ok) {
          showError((data && data.message) || "提取失败，请检查订单号后重试。");
          return;
        }
        const o = data.order;
        document.getElementById("resTitle").textContent = data.alreadyIssued
          ? "已找回该订单对应的授权码"
          : "授权码提取成功";
        document.getElementById("mPlugin").textContent = o.pluginName + " (" + o.pluginId + ")";
        document.getElementById("mTier").textContent = o.tierLabel;
        document.getElementById("mLicenseId").textContent = o.licenseId;
        document.getElementById("mExpires").textContent = formatLocalDate(o.expiresAt, o.expiresAtIso);
        licenseKeyEl.value = o.licenseKey;
        copyTip.textContent = "请妥善保存，也随时可用同一订单号再次查询";
        resultBox.classList.add("show");
      } catch {
        showError("网络请求失败，请检查网络连接后重试。");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "提取授权码";
      }
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = input.value.trim();
      if (!val) return showError("请输入面包多订单号。");
      doClaim(val);
    });

    copyBtn.addEventListener("click", async () => {
      const text = licenseKeyEl.value;
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        copyTip.textContent = "已复制到剪贴板！现在可以去 Ghost Proxifier 粘贴激活。";
      } catch {
        licenseKeyEl.select();
        document.execCommand("copy");
        copyTip.textContent = "已复制到剪贴板！";
      }
    });

    if (input.value.trim()) {
      doClaim(input.value.trim());
    }
  </script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}
