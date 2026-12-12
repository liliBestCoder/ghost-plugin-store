export function renderClaimPage() {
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
        <span class="badge">单机许可</span>
      </div>
      <p class="sub">
        首次提取时绑定一台电脑并开始计时。用原兑换码和同一机器码可找回授权，到期日不变。
      </p>

      <form id="claimForm">
        <label for="token">链动小铺兑换码</label>
        <div class="row">
          <input
            id="token"
            spellcheck="false" autocapitalize="off" maxlength="256"
            type="text"
            autocomplete="off"
            placeholder="粘贴领码链接或 GP- 开头的兑换码"
            required
          />
        </div>
        <div class="hint">可粘贴完整领码链接或 # 后的兑换码。请勿分享给他人。</div>
        <label for="machine" style="margin-top:16px">使用插件的电脑 · 机器码</label>
        <div class="row">
          <input id="machine" type="text" required autocomplete="off" spellcheck="false" autocapitalize="off"
            placeholder="粘贴 16 位机器码" />
          <button id="submitBtn" type="submit">提取授权码</button>
        </div>
        <div class="hint">
          打开 Ghost Proxifier → 插件中心 → 商店 → 输入许可 → 查看机器码，确认后复制。绑定后无法自行换机。
        </div>
      </form>

      <div id="errBox" class="msg err" style="display:none" role="alert"></div>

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
          <span id="copyTip" class="copy-tip">单机授权码，客户端本地验签生效</span>
          <button id="copyBtn" type="button" class="btn-ghost">一键复制授权码</button>
        </div>
      </div>

      <div class="steps">
        <h2>如何在 Ghost Proxifier 中激活</h2>
        <ol>
          <li>打开 <strong>Ghost Proxifier</strong>，进入左侧「<strong>插件中心</strong>」。</li>
          <li>在「商店」页面右上角点击「<strong>输入许可</strong>」（或在「设置 → 授权」中打开激活框）。</li>
          <li>粘贴上方整段授权码并确认，客户端将立即离线验签并解锁插件（仅限绑定的电脑）。</li>
        </ol>
      </div>
    </div>

    <div class="foot">
      遇到问题请通过链动小铺订单联系商家。请勿公开兑换码或许可密钥。
    </div>
  </div>

  <script>
    const form = document.getElementById("claimForm");
    const input = document.getElementById("token");
    const machine = document.getElementById("machine");
    machine.addEventListener("input", () => {
      resultBox.classList.remove("show");
      licenseKeyEl.value = "";
    });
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

    async function doClaim(token, machineId) {
      errBox.style.display = "none";
      resultBox.classList.remove("show");
      licenseKeyEl.value = "";
      submitBtn.disabled = true;
      machine.disabled = input.disabled = true;
      submitBtn.textContent = "查询中...";
      try {
        const resp = await fetch("/api/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, machineId })
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data || !data.ok) {
          showError((data && data.message) || "提取失败，请检查兑换码后重试。");
          return;
        }
        const o = data.order;
        document.getElementById("resTitle").textContent = data.alreadyIssued
          ? "已找回原授权码"
          : "授权码提取成功";
        document.getElementById("mPlugin").textContent = o.pluginName + " (" + o.pluginId + ")";
        document.getElementById("mTier").textContent = o.tierLabel;
        document.getElementById("mLicenseId").textContent = o.licenseId;
        document.getElementById("mExpires").textContent = formatLocalDate(o.expiresAt, o.expiresAtIso);
        licenseKeyEl.value = o.licenseKey;
        copyTip.textContent = "可用原兑换码和同一机器码找回";
        resultBox.classList.add("show");
      } catch {
        showError("网络请求失败，请检查网络连接后重试。");
      } finally {
        machine.disabled = input.disabled = false;
        submitBtn.disabled = false;
        submitBtn.textContent = "提取授权码";
      }
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = input.value.trim();
      if (!val) return showError("请输入链动小铺兑换码。");
      const id = machine.value.trim().toLowerCase();
      if (!/^[a-f0-9]{16}$/.test(id)) return showError("请复制完整的 16 位机器码。");
      if (confirm("请核对机器码 " + id + "。首次领取后只能在这台电脑上使用，确认继续？")) {
        doClaim(val.split("#").pop().trim(), id);
      }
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

    function prefill() {
      if (!location.hash) return;
      input.value = location.hash.slice(1);
      history.replaceState(null, "", location.pathname);
      resultBox.classList.remove("show");
      licenseKeyEl.value = "";
      const token = input.value;
      fetch("/api/claim", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, preview: true })
      }).then(r => r.json()).then(data => {
        if (data.ok && token === input.value && !submitBtn.disabled && !resultBox.classList.contains("show")) {
          submitBtn.textContent = data.alreadyIssued ? "找回授权码" : "提取授权码";
          document.querySelector(".hint").textContent = data.order.pluginName + " · " + data.order.tierLabel;
        }
      }).catch(() => {});
    }
    input.addEventListener("input", () => {
      resultBox.classList.remove("show");
      submitBtn.textContent = "提取授权码";
      document.querySelector(".hint").textContent = "请勿将链接或兑换码分享给他人。";
    });
    prefill();
    window.addEventListener("hashchange", prefill);
  </script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'"
    }
  });
}
