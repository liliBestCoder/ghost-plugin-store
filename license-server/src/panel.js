export function page() {
  const nonce=crypto.randomUUID().replaceAll("-","");
  return new Response(`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Ghost · 插件管理</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#f3f5f9;color:#16263b;font:14px/1.65 system-ui,"Microsoft YaHei",sans-serif}main,header>div{max-width:1110px;margin:auto;padding:22px}header{background:#11243b;color:white}header>div,.row,nav{display:flex;gap:12px;align-items:center;flex-wrap:wrap}header strong{font-size:18px;font-weight:600}header b{background:#5edbc0;color:#10273b;padding:3px 9px;border-radius:9px}header span{margin-right:auto;color:#b4c6da}
h1,h2,h3,p{margin:0 0 12px}h1{font-size:23px}h2{font-size:17px}small,.muted,summary{color:#536881}summary{cursor:pointer}a{color:#1153ae}input,button,select{font:inherit;padding:8px 13px;border:1px solid #c9d4e0;border-radius:7px;background:white;color:inherit;max-width:100%}button{cursor:pointer;font-weight:550}button:hover{background:#edf5ff}button.primary,nav .on{background:#1753be;color:white;border-color:#1753be}button:disabled{opacity:.5;cursor:wait}header button{background:transparent;border-color:#526780}header button:hover{background:#233d59}section,.box{padding:22px;border:1px solid #dae2ec;border-radius:13px;margin-bottom:18px;background:white}#login{max-width:430px;margin:10vh auto;box-shadow:0 12px 40px #16263b0d;padding:32px}#login input,#login button{width:100%;margin-top:12px}
nav{margin-bottom:20px}nav button{border:0;background:transparent}#msg{color:#0c7260;min-height:24px;margin:0 0 10px;overflow-wrap:anywhere}#msg.bad{color:#b83030}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}label{display:grid;gap:5px;color:#42536a}strong.num{font-size:32px;display:block;font-variant-numeric:tabular-nums}.pill{background:#e0f6ed;border-radius:5px;color:#096c53;padding:3px 8px;font-size:12px}.box{border-top:3px solid #2464d3}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:10px 8px;border-bottom:1px solid #e4e9f0;font-size:13px;vertical-align:middle;white-space:nowrap}th{font-weight:500;color:#4e6179;background:#f7f9fc}code{font:13px/1.65 Consolas,monospace;overflow-wrap:anywhere}article{padding:15px 0;border-top:1px solid #dce5ed;overflow-wrap:anywhere}.grow{flex:1}details{margin:12px 0}form .row{margin-top:12px}input:focus-visible,button:focus-visible{outline:3px solid #80abf0}
[hidden]{display:none!important}@media(max-width:600px){main,header>div,section{padding:14px}.grid{gap:6px}.box{padding:14px;margin-bottom:7px}nav{gap:3px}nav button{padding:7px}#login{margin-top:6vh}}
#msg:empty{display:none}#reviews h2{margin:0}#reviews h3{font-size:15px;margin:0 0 5px}#reviews a{font-weight:550;text-decoration:none}#reviews a:hover{text-decoration:underline}
.steps{counter-reset:step;list-style:none;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:18px 0}
.steps li{padding:14px 14px 14px 52px;position:relative;background:#f5f8fd;border:1px solid #e6ecf5;border-radius:10px}
.steps li::before{counter-increment:step;content:counter(step);position:absolute;left:14px;top:14px;border-radius:50%;font-weight:700;color:#154fb0;background:#deebff;width:26px;height:26px;text-align:center;line-height:26px}
.steps p,.workflow p,.nextStep{font-size:13px;line-height:1.7;color:#425672;margin:3px 0}
.steps a,.guide-actions span,.workflow{font-size:13px}
#review{border-top:1px solid #dae2ec;margin-top:20px;padding-top:16px}
#review label{margin-bottom:12px;min-width:0}#review input,#guideUrl{width:100%}
#review .grid{align-items:start}#reviewError:empty{display:none}
#tickets{margin-top:14px}#tickets article{padding:16px 0}#tickets h3{margin:0}#tickets .row{gap:8px}
#tickets .nextStep,.emptyReview{background:#f5f8fd;border-radius:8px;padding:12px;margin:10px 0}
#tickets .decision{background:#f5f8fd;padding:14px;border-radius:10px;margin-top:12px}
.decision label{margin:8px 0}.decision input{width:100%}
.problem{color:#ad2929;margin:8px 0}.problem:empty{display:none}.pill.wait{background:#fff3d8;color:#855311}.pill.info{color:#1a4d9a;background:#e6effe}.pill.off{background:#eef1f6;color:#4e5c74}
#tickets code{display:block;margin:6px 0;color:#324966}
.workflow{border-top:1px solid #dae2ec;padding-top:14px;margin:14px 0 0}
.workflow summary{color:#1753be;font-weight:600}
@media(max-width:620px){.steps{grid-template-columns:1fr;gap:8px}.steps li{padding:10px 12px 10px 44px}.steps li::before{left:10px;top:10px}.guide-actions{gap:8px}#reviews .row button{font-size:13px;padding:7px 10px}}
</style>
<header><div><b>G</b><strong>Ghost Proxifier</strong><span>插件管理</span><button id="reload" hidden>刷新</button><button id="logout" hidden>退出</button></div></header>
<main>
<p id="msg" role="status"></p>
<section id="login"><h1>登录管理后台</h1><p class="muted">使用管理员密钥访问。密钥只保留在当前页面内，刷新后需重新登录。</p>
<form id="auth"><input type="password" id="key" required autocomplete="off" placeholder="管理员密钥" aria-label="管理员密钥"><button class="primary">登录</button></form></section>
<div id="workspace" hidden>
<nav><button class="on" data-tab="stock">兑换卡库存</button><button data-tab="history">发放记录</button><button data-tab="reviews">社区插件审核</button><button data-tab="logs">操作记录</button></nav>
<div id="stock"><h1>兑换卡库存</h1><label>插件 <select id="product"><option value="com.ghostproxifier.pat-all-in-one">PAT All in One</option><option value="com.ghostproxifier.tunnels">隧道（Tunnels）</option></select></label><p class="muted">按领码时间计算有效期。库存包含已售出、尚未领取的卡，与店铺可售数量可能不同。</p>
<div class="grid" id="stats"></div>
<section><h2>新建兑换卡</h2><form class="row" id="create"><select id="tier" aria-label="套餐"><option value="month">月度 · 30 天</option><option value="quarter">季度 · 90 天</option><option value="year">年度 · 365 天</option></select><input id="qty" type="number" required min="1" max="50" value="10" aria-label="数量"><button class="primary">生成并下载 TXT</button></form><p class="muted">每批 1 至 50 张。请将文件导入对应的链动小铺商品，避免重复上架同一批卡。</p></section>
<section><h2>后台生成的批次</h2><p class="muted">可重新下载尚未领取的链接。迁移前的卡仍使用原交付文件。</p><div class="scroll" id="batches"></div></section></div>
<div id="history" hidden><section><h2>首次发放记录</h2><form id="find" class="row"><input id="query" maxlength="64" placeholder="筛选授权编号"><button>查询</button></form><div id="records" class="scroll"></div><div class="row"><button id="prev">上一页</button><button id="next">下一页</button></div></section></div>
<div id="reviews" hidden>
<section class="review-guide">
<div class="row"><h2 class="grow">免费社区插件上架</h2><span class="pill" id="seq">正在查询注册表</span></div>
<ol class="steps">
<li><h3>开发者提交</h3><p>开发者用自己的私钥签署发布说明，在 GitHub 发布新版，并将材料发到官方 QQ 群 <b>945138408</b>。</p>
<a href="/apply" target="_blank" rel="noreferrer">提交指南与申请模板 ↗</a></li>
<li><h3>管理员录入与审核</h3><p>收到群内申请后，点「录入申请」。系统校验签名和安装包后生成待审卡片。你再核对公钥、源码、权限与实测结果。</p></li>
<li><h3>批准并签名</h3><p>在待审卡片点「批准并签名」，输入插件 ID 确认。Cloudflare 会复核发布文件，用官方根私钥签署新版注册表。无需上传私钥。</p></li>
<li><h3>自动发布和上架</h3><p>GitHub 先验签并发布注册表，再同步商店目录。两项任务各约每 15 分钟检查一次。点「刷新」查看进度，直到显示「已上架」。</p></li>
</ol>
<div class="row guide-actions"><button class="primary" id="startReview">录入申请</button><button id="shareGuide">复制开发者指南链接</button><span id="shareResult" role="status"></span></div>
<input id="guideUrl" aria-label="开发者指南链接" hidden readonly>
<form id="review" hidden>
<h3>代开发者录入申请</h3>
<p class="muted">从群里收到的材料中填写下面四项。插件 ID 和版本从签名文件读取。录入后需单独审批。</p>
<div class="grid"><label>GitHub 仓库<input name="repo" placeholder="例如 owner/my-plugin" required maxlength="140" spellcheck="false"><small>填写账号和仓库名，或粘贴仓库首页地址。</small></label>
<label>商店名称<input name="name" placeholder="例如 连接监视器" maxlength="64" required><small>上架后显示在商店卡片上的名称。</small></label></div>
<label>开发者公钥<input name="devKey" placeholder="粘贴 dev-public.b64 文件中的 88 个字符" required autocomplete="off" spellcheck="false"><small>只需要公钥内容。请通过独立渠道向开发者核对公钥指纹。</small></label>
<label>商店简介<input name="description" placeholder="用一句话介绍插件能做什么" required maxlength="240"></label>
<div class="row"><button class="primary">验证签名和安装包，加入待审</button><button type="button" id="cancelReview">收起</button></div>
<p id="reviewError" class="problem" role="alert"></p>
</form>
</section>
<section><div class="row"><h2 class="grow">申请与上架进度</h2><button id="checkReviews">刷新进度</button></div>
<div id="tickets"></div>
<details class="workflow"><summary>已签名但还没上架，如何处理？</summary>
<p>先查看<a href="https://github.com/liliBestCoder/ghost-plugin-registry/actions/workflows/publish.yml" target="_blank" rel="noreferrer">注册表发布任务 ↗</a>，确认对应的 seq 版本已发布。前一版注册表发布后才能批准下一条申请。</p>
<p>如果注册表已发布，再检查<a href="https://github.com/liliBestCoder/ghost-plugin-store/actions/workflows/sync.yml" target="_blank" rel="noreferrer">商店同步任务 ↗</a>和<a href="https://github.com/liliBestCoder/ghost-plugin-store/deployments" target="_blank" rel="noreferrer">网站部署 ↗</a>。有仓库权限时可按顺序手动运行前两项任务。无需重新提交或重复签名。</p>
<p>若开发者已更换版本、密钥或安装包，请驳回旧申请，待材料更新后重新录入。已有条目的换钥、撤销和付费配置走人工维护流程。</p>
</details>
</section></div>
<div id="logs" hidden><section><h2>操作记录</h2><div class="scroll" id="events"></div></section></div>
</div></main>
<script nonce="${nonce}">
"use strict";
const $=id=>document.getElementById(id), plans={month:"月度",quarter:"季度",year:"年度"};
const labels={review:"录入申请",approved:"已签名",rejected:"已驳回",batch:"生成兑换卡",pending:"待审核"};
const dt=t=>new Date(t*1000).toLocaleString("zh-CN",{hour12:false});
function node(tag,text){let e=document.createElement(tag);e.textContent=text;return e}
function tell(msg,bad=false){$("msg").textContent=msg;$("msg").className=bad?"bad":""}
let key="",page=0,busy=false,state,tab="stock";
async function api(action,extra={}){
 const r=await fetch("/api",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},body:JSON.stringify({...extra,action})});
 const data=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(data.error||(r.status===401?"管理员密钥无效":"无法完成操作，请重试"));
 return data;
}
async function run(fn){
 if(busy)return;
 busy=true;tell("正在处理…");
 document.querySelectorAll("button").forEach(b=>b.disabled=true);
 try{await fn();if($("msg").textContent==="正在处理…")tell("")}
 catch(e){tell(e.message,true);$("msg").scrollIntoView({block:"nearest"})}
 finally{busy=false;document.querySelectorAll("button").forEach(b=>b.disabled=false)}
}
function action(name,fn){const b=node("button",name);b.type="button";b.onclick=()=>run(fn);return b}
function table(id,head,data){
 const t=node("table",""),h=t.createTHead().insertRow();
 head.forEach(x=>h.append(node("th",x)));
 const body=t.createTBody();
 data.forEach(row=>{const r=body.insertRow();row.forEach(x=>r.insertCell().append(x))});
 $(id).replaceChildren(data.length?t:node("p","暂无记录"));
}
async function cards(body){
 const d=await api(body.action,body);
 if(!d.links.length)return tell("此批次没有可下载的卡");
 const a=node("a","");a.download=(d.pluginId==="com.ghostproxifier.tunnels"?"Tunnels-":"PAT-")+d.tier+"-"+d.batch+".txt";
 a.href=URL.createObjectURL(new Blob([d.links.join("\\r\\n")+"\\r\\n"],{type:"text/plain"}));
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 tell("已生成下载文件，共 "+d.links.length+" 张。请妥善保存。");
}
async function refresh(){
 state=await api("state");
 $("login").hidden=true;$("workspace").hidden=$("logout").hidden=$("reload").hidden=false;
 $("stats").replaceChildren();
 for(const k of Object.keys(plans)){
  const v=state.stock.find(x=>x.plugin_id===$("product").value && x.tier===k)||{total:0,claimed:0,available:0};
  const box=node("div","");box.className="box";
  const n=node("strong",v.available);n.className="num";
  box.append(node("b",plans[k]+"可领取"),n,node("small","已领取 "+v.claimed+"   /   总计 "+v.total));$("stats").append(box)
 }
 table("batches",["生成时间","档位","生成数量","批次",""],state.batches.filter(b=>b.plugin_id===$("product").value).map(b=>[dt(b.created),plans[b.tier],b.qty,b.batch.slice(0,8),action("下载未领卡",()=>cards({action:"download",batch:b.batch}))]));
 table("events",["时间","操作","详情"],state.log.map(r=>[dt(r.at),labels[r.action]||r.action,r.detail]));
 if(tab==="history")await historyPage();
 if(tab==="reviews")await tickets();
}
async function historyPage(){
 const d=await api("history",{query:$("query").value,page});
 table("records",["授权编号","套餐","首次领取","到期时间"],d.records.map(r=>[r.license_id,plans[r.tier],dt(r.claimed_at),dt(r.expires)]));
 $("prev").hidden=!page;$("next").hidden=!d.more;
}
function external(text,url){
 const a=node("a",text+" ↗");a.href=url;a.rel="noreferrer noopener";a.target="_blank";return a;
}
function stage(r,reg){
 if(r.status==="pending")return ["待审核","wait","请对照群里收到的材料，核实开发者公钥、源码提交、申请权限和安装包行为。"];
 if(r.status==="rejected")return ["已驳回","off","请把驳回原因反馈给开发者。材料更新后可重新录入。"];
 if(!reg)return ["已签名 · 发布状态未知","info","无法读取线上注册表，请稍后刷新。"];
 if(reg.seq<r.seq)return ["已签名 · 待发布","info","等待 GitHub 验签并发布注册表。无需再次签名。"];
 const s=r.snapshot;
 const entry=reg.plugins.find(p=>p.id===s.id && p.repo===s.repo);
 if(!entry || entry.status!=="listed")return ["需核对注册表","wait","线上版本中没有此插件的有效登记，请检查注册表变更。"];
 if(!Array.isArray(reg.catalog))return ["注册表已发布 · 商店状态未知","info","暂时无法读取商店目录，请稍后刷新。"];
 if(!reg.catalog.some(p=>p.id===s.id && p.homepage==="https://github.com/"+s.repo))
   return ["注册表已发布 · 待同步","info","等待商店同步和网站部署完成。"];
 return ["已上架","","已在商店目录中找到该插件，可打开商店搜索名称确认。"];
}
function decision(box,r,approve){
 const s=r.snapshot;
 box.querySelector(".decision")?.remove();
 const form=node("form","");form.className="decision";
 form.append(node("h3",approve?"确认签署注册表":"驳回申请"));
 if(approve)form.append(node("p","批准后，客户端将信任此公钥为该插件签署的后续版本。签名成功后自动进入发布队列。"));
 const note=node("input","");
 if(!approve){
  const reason=node("label","驳回原因");note.required=true;note.maxLength=160;reason.append(note);form.append(reason);
 }
 const label=node("label","输入插件 ID 确认操作");
 label.append(node("code",s.id));
 const id=node("input","");id.required=true;id.autocomplete="off";id.spellcheck=false;
 label.append(id);form.append(label);
 const bar=node("div","");bar.className="row";
 const yes=node("button",approve?"确认签名并排队上架":"确认驳回");yes.className="primary";
 bar.append(yes,action("取消",()=>form.remove()));form.append(bar);
 const err=node("p","");err.className="problem";err.setAttribute("role","alert");form.append(err);
 form.onsubmit=e=>{
  e.preventDefault();
  if(id.value.trim()!==s.id){err.textContent="插件 ID 与申请不一致，请核对后再试。";return}
  if(!approve && !note.value.trim()){err.textContent="请填写驳回原因。";return}
  run(async()=>{
   err.textContent=approve?"正在复核发布文件并签名…":"正在提交…";
   let d;
   try{d=await api(approve?"approve":"reject",{ticket:r.ticket,confirm:s.id,note:note.value.trim()})}
   catch(e){err.textContent=e.message;return}
   await refresh();tell(approve?"已签署 seq-"+d.seq+"，等待 GitHub 发布。":"已驳回，请在群里反馈原因。");
  });
 };
 box.append(form);(approve?id:note).focus();
}
async function tickets(){
 $("tickets").replaceChildren();$("seq").textContent="查询中";
 const reg=await api("registry").catch(()=>null);
 $("seq").textContent=reg?"注册表 seq-"+reg.seq+" · "+reg.plugins.length+" 项":"注册表暂不可用";
 if(!state.reviews.length){
   const empty=node("div","");empty.className="emptyReview";
   empty.append(node("b","暂无申请"),node("div","QQ群消息不会自动导入。收到材料后，点上方「录入申请」，验证通过后会在这里显示审核按钮。"));
   $("tickets").append(empty);
 }
 for(const r of state.reviews){
  const s=r.snapshot,box=node("article",""),[status,tone,hint]=stage(r,reg);
  const head=node("div","");head.className="row";
  const title=node("h3",s.name+" · v"+s.version);title.className="grow";
  const tag=node("span",status);tag.className="pill "+tone;head.append(title,tag);
  box.append(head,node("code",s.id),node("small","录入于 "+dt(r.created)+(r.seq?" · 签署版本 seq-"+r.seq:"")),node("p",s.description));
  const links=node("div","");links.className="row";
  const repo="https://github.com/"+s.repo;
  links.append(external("查看源码",repo),external("下载并核对发布文件",repo+"/releases/tag/v"+s.version));
  if(r.seq)links.append(external("插件商店","https://store.ghostproxifier.com/v1/?lang=zh"));
  box.append(links);
  const proof=node("details","");proof.open=r.status==="pending";
  proof.append(node("summary","审核材料与校验结果"),node("p",s.repo+" · 最低客户端 "+s.minAppVersion+" · 安装包 "+s.size+" 字节"),
    node("code","开发者公钥 SHA-256 · "+s.keyHash),node("code","安装包 SHA-256 · "+s.packageHash),
    node("small","系统已验证开发者签名和安装包摘要。源码、构建过程与权限用途需人工审核。"));
  box.append(proof);
  const next=node("p",hint);next.className="nextStep";box.append(next);
  if(r.status==="pending"){
    const controls=node("div","");controls.className="row";
    const yes=action("批准并签名",()=>decision(box,r,true));yes.className="primary";
    controls.append(yes,action("驳回",()=>decision(box,r,false)));box.append(controls);
  }
  if(r.note)box.append(node("p","驳回原因 · "+r.note));$("tickets").append(box);
 }
}
$("startReview").onclick=()=>{$("review").hidden=false;$("review").elements.repo.focus()};
$("cancelReview").onclick=()=>{$("review").hidden=true;$("startReview").focus()};
$("checkReviews").onclick=()=>run(refresh);
$("shareGuide").onclick=async()=>{
 const field=$("guideUrl");field.value=location.origin+"/apply";
 try{await navigator.clipboard.writeText(field.value);$("shareResult").textContent="已复制，可直接发给开发者"}
 catch{field.hidden=false;field.select();$("shareResult").textContent="请手动复制下方链接"}
};
$("auth").onsubmit=e=>{e.preventDefault();key=$("key").value.trim();$("key").value="";run(refresh)};
$("logout").onclick=()=>{key="";location.reload()};
$("reload").onclick=()=>run(refresh);
$("product").onchange=()=>run(refresh);
$("create").onsubmit=e=>{e.preventDefault();const pluginId=$("product").value,qty=Number($("qty").value),tier=$("tier").value;if(confirm("确认生成 "+qty+" 张 "+$("product").selectedOptions[0].text+" "+plans[tier]+"兑换卡？"))run(async()=>{await cards({action:"create",batch:crypto.randomUUID(),tier,qty,pluginId});await refresh()})};
$("review").onsubmit=e=>{
 e.preventDefault();const form=e.target,input=Object.fromEntries(new FormData(form));
 for(const k of Object.keys(input))input[k]=input[k].trim();
 input.repo=input.repo.replace(/^https:\\/\\/github[.]com\\//i,"").replace(/\\/$/,"").replace(/[.]git$/i,"");
 if(!/^[A-Za-z0-9+/]{86}==$/.test(input.devKey)){$("reviewError").textContent="请粘贴 dev-public.b64 中的 88 个字符。无需文件名或私钥。";return}
 run(async()=>{
  $("reviewError").textContent="正在校验最新 Release 的开发者签名和安装包…";
  try{await api("submit",input)}catch(e){$("reviewError").textContent=e.message;return}
  form.reset();$("reviewError").textContent="";form.hidden=true;
  await refresh();tell("验证通过，已加入待审核列表。请继续人工审核。");
  $("tickets").scrollIntoView({block:"nearest"});
 });
};
$("find").onsubmit=e=>{e.preventDefault();page=0;run(historyPage)};
$("prev").onclick=()=>{page--;run(historyPage)};
$("next").onclick=()=>{page++;run(historyPage)};
const tabs=[...document.querySelectorAll("[data-tab]")];
tabs.forEach(x=>x.onclick=()=>{tab=x.dataset.tab;tabs.forEach(b=>{b.classList.toggle("on",b===x);$(b.dataset.tab).hidden=b!==x});run(refresh)});
</script></html>`,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
    "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'" }});
}
