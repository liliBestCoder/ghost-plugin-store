// Public instructions only. The existing developer group remains the intake channel.
export const application = `Ghost Proxifier 免费社区插件上架申请
插件 ID、版本、分类：
作者与联系方式：
中英文名称和简介：
源码仓库与完整 Commit SHA：
构建说明：
GitHub Release 链接：
开发者公钥（dev-public.b64 内容）：
请求的权限与逐项用途：
测试步骤和预期结果（请用测试数据）：
附件：对应版本的 .gpkg 和 128×128 PNG 图标`;

export function guide() {
  const nonce=crypto.randomUUID().replaceAll("-","");
  return new Response(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>申请上架社区插件 · Ghost Proxifier</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#f3f6fb;color:#172943;font:15px/1.75 system-ui,"Microsoft YaHei",sans-serif}
main{max-width:760px;margin:auto;padding:32px 16px}header{color:#2358af;font-weight:650}h1{font-size:26px;margin:10px 0}
h2{font-size:18px;margin:0 0 8px}section{margin:14px 0;padding:20px;border:1px solid #d9e3f1;border-radius:14px;background:white}
p{margin:6px 0}code{font-size:14px;overflow-wrap:anywhere;color:#194f9f}a{color:#1a54b4}strong{color:#1353b5}
textarea{display:block;resize:vertical;width:100%;margin:14px 0;padding:12px;font:14px/1.6 system-ui;border:1px solid #d1dded;border-radius:9px;background:#f7f9fc;color:inherit}
button{border:0;border-radius:8px;background:#1959bf;color:white;padding:9px 16px;font:inherit;cursor:pointer}span{font-size:13px;margin-left:10px}
</style></head><body><main><header>Ghost Proxifier · 开发者指南</header>
<h1>申请上架免费社区插件</h1>
<p>向官方开发者 QQ 群 <strong>945138408</strong> 提交材料。管理员会代你录入审核系统，你无需登录管理后台。</p>
<section><h2>1　打包并签名</h2>
<p>先在客户端开发者模式下测试。用你自己的开发者私钥签署发布说明 <code>ghost-plugin.json</code>，并用开发者公钥验证签名。只分享 <code>dev-public.b64</code>，请勿发送私钥、访问令牌或真实用户数据。</p>
<a href="https://github.com/liliBestCoder/ghost-plugin-sdk/blob/main/docs/plugin-sdk/publish-walkthrough.md" rel="noreferrer" target="_blank">查看 SDK 打包、签名和发布命令（第 4–5 节） ↗</a></section>
<section><h2>2　发布到 GitHub</h2>
<p>把正式版本设为公开仓库的最新 Release。标签使用 <code>v主版本.次版本.修订号</code>，例如 <code>v1.0.0</code>。上传以下三个文件。</p>
<ul><li><code>ghost-plugin.json</code>　发布说明</li><li><code>ghost-plugin.json.sig</code>　对应签名</li><li><code>*.gpkg</code>　发布说明中指定的安装包，最大 32 MiB</li></ul>
<p>文件名、版本、大小和 SHA-256 必须与签名的发布说明一致。等待审核期间请勿替换文件或切换最新版本。</p></section>
<section><h2>3　填好模板，发到 QQ 群 945138408</h2>
<textarea id="template" rows="12" readonly aria-label="上架申请模板">${application}</textarea>
<button id="copy">复制申请模板</button><span id="result" role="status"></span></section>
<section><h2>提交后会发生什么</h2>
<p>管理员核对源码、权限、公钥和安装包。通过后，官方签名服务会把你的公钥登记到插件注册表并签署新版注册表。注册表发布后，商店自动同步。</p>
<p>在<a href="https://store.ghostproxifier.com/v1/?lang=zh" target="_blank" rel="noreferrer">插件商店</a>搜索插件名称确认上架。如需补充材料，请在原申请群里说明插件 ID 和版本。</p></section></main>
<script nonce="${nonce}">document.getElementById("copy").onclick=async()=>{
 const field=document.getElementById("template"),status=document.getElementById("result");
 try{await navigator.clipboard.writeText(field.value);status.textContent="已复制，填写后发送到群里"}
 catch{field.focus();field.select();status.textContent="请手动复制选中的模板"}
}</script></body></html>`,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store",
    "Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff",
    "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"}});
}
