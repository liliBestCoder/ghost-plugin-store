export function page() {
  const nonce=crypto.randomUUID().replaceAll("-","");
  return new Response(`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Ghost · 插件管理</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#f3f5f9;color:#16263b;font:14px/1.65 system-ui,"Microsoft YaHei",sans-serif}main,header>div{max-width:1110px;margin:auto;padding:22px}header{background:#11243b;color:white}header>div,.row,nav{display:flex;gap:12px;align-items:center;flex-wrap:wrap}header strong{font-size:18px;font-weight:600}header b{background:#5edbc0;color:#10273b;padding:3px 9px;border-radius:9px}header span{margin-right:auto;color:#b4c6da}
h1,h2,h3,p{margin:0 0 12px}h1{font-size:23px}h2{font-size:17px}small,.muted,summary{color:#536881}summary{cursor:pointer}a{color:#1153ae}input,button,select{font:inherit;padding:8px 13px;border:1px solid #c9d4e0;border-radius:7px;background:white;color:inherit;max-width:100%}button{cursor:pointer;font-weight:550}button:hover{background:#edf5ff}button.primary,nav .on{background:#1753be;color:white;border-color:#1753be}button:disabled{opacity:.5;cursor:wait}header button{background:transparent;border-color:#526780}header button:hover{background:#233d59}section,.box{padding:22px;border:1px solid #dae2ec;border-radius:13px;margin-bottom:18px;background:white}#login{max-width:430px;margin:10vh auto;box-shadow:0 12px 40px #16263b0d;padding:32px}#login input,#login button{width:100%;margin-top:12px}
nav{margin-bottom:20px}nav button{border:0;background:transparent}#msg{color:#0c7260;min-height:24px;margin:0 0 10px;overflow-wrap:anywhere}#msg.bad{color:#b83030}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}label{display:grid;gap:5px;color:#42536a}strong.num{font-size:32px;display:block;font-variant-numeric:tabular-nums}.pill{background:#e0f6ed;border-radius:5px;color:#096c53;padding:3px 8px;font-size:12px}.box{border-top:3px solid #2464d3}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:10px 8px;border-bottom:1px solid #e4e9f0;font-size:13px;vertical-align:middle;white-space:nowrap}th{font-weight:500;color:#4e6179;background:#f7f9fc}code{font:13px/1.65 Consolas,monospace;overflow-wrap:anywhere}article{padding:15px 0;border-top:1px solid #dce5ed;overflow-wrap:anywhere}.grow{flex:1}details{margin:12px 0}form .row{margin-top:12px}input:focus-visible,button:focus-visible{outline:3px solid #80abf0}#submit input{width:100%}#submit label{margin-bottom:12px}#submit summary{font-size:16px;font-weight:600;cursor:pointer;margin-bottom:12px}
[hidden]{display:none!important}@media(max-width:600px){main,header>div,section{padding:14px}.grid{gap:6px}.box{padding:14px;margin-bottom:7px}nav{gap:3px}nav button{padding:7px}#login{margin-top:6vh}}
</style>
<header><div><b>G</b><strong>Ghost Proxifier</strong><span>插件管理</span><button id="reload" hidden>刷新</button><button id="logout" hidden>退出</button></div></header>
<main>
<p id="msg" role="status"></p>
<section id="login"><h1>登录管理后台</h1><p class="muted">使用管理员密钥访问。密钥只保留在当前页面内，刷新后需重新登录。</p>
<form id="auth"><input type="password" id="key" required autocomplete="off" placeholder="管理员密钥" aria-label="管理员密钥"><button class="primary">登录</button></form></section>
<div id="workspace" hidden>
<nav><button class="on" data-tab="stock">兑换卡库存</button><button data-tab="history">发放记录</button><button data-tab="reviews">社区插件审核</button><button data-tab="logs">操作记录</button></nav>
<div id="stock"><h1>PAT All in One</h1><p class="muted">按领码时间计算有效期。库存包含已售出、尚未领取的卡，与店铺可售数量可能不同。</p>
<div class="grid" id="stats"></div>
<section><h2>新建兑换卡</h2><form class="row" id="create"><select id="tier" aria-label="套餐"><option value="month">月度 · 30 天</option><option value="quarter">季度 · 90 天</option><option value="year">年度 · 365 天</option></select><input id="qty" type="number" required min="1" max="50" value="10" aria-label="数量"><button class="primary">生成并下载 TXT</button></form><p class="muted">每批 1 至 50 张。请将文件导入对应的链动小铺商品，避免重复上架同一批卡。</p></section>
<section><h2>后台生成的批次</h2><p class="muted">可重新下载尚未领取的链接。迁移前的卡仍使用原交付文件。</p><div class="scroll" id="batches"></div></section></div>
<div id="history" hidden><section><h2>首次发放记录</h2><form id="find" class="row"><input id="query" maxlength="64" placeholder="筛选授权编号"><button>查询</button></form><div id="records" class="scroll"></div><div class="row"><button id="prev">上一页</button><button id="next">下一页</button></div></section></div>
<div id="reviews" hidden>
<section><div class="row"><h2 class="grow">社区插件上架</h2><span class="pill" id="seq"></span></div>
<p>仅新增免费插件。审核前请独立确认开发者公钥及插件源码、权限和安装包。批准将信任该开发者后续签发的版本。</p>
<details id="submit"><summary>录入社区申请</summary><form id="review">
<div class="grid"><label>GitHub 仓库<input name="repo" placeholder="owner/repo" required></label><label>商店名称<input name="name" maxlength="64" required></label></div>
<label>开发者公钥<input name="devKey" placeholder="dev-public.b64" required maxlength="88" spellcheck="false"></label>
<label>商店简介<input name="description" required maxlength="240"></label>
<button class="primary">验证开发者签名和安装包，加入待审</button></form></details>
<p class="muted">批准后由 GitHub 定时拉取并验签发布，商店在注册表发布后同步。下一条审批需等待前一版上线。</p>
<div id="tickets"></div></section></div>
<div id="logs" hidden><section><h2>操作记录</h2><div class="scroll" id="events"></div></section></div>
</div></main>
<script nonce="${nonce}">
"use strict";
const $=id=>document.getElementById(id), plans={month:"月度",quarter:"季度",year:"年度"};
const labels={review:"录入申请",approved:"已签名",rejected:"已驳回",batch:"生成兑换卡",pending:"待审核"};
const dt=t=>new Date(t*1000).toLocaleString("zh-CN",{hour12:false});
function node(tag,text){let e=document.createElement(tag);e.textContent=text;return e}
function tell(msg,bad=false){$("msg").textContent=msg;$("msg").className=bad?"bad":""}
let key="",page=0,busy=false,state,tab="stock",published=0;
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
 const a=node("a","");a.download="PAT-"+d.tier+"-"+d.batch+".txt";
 a.href=URL.createObjectURL(new Blob([d.links.join("\\r\\n")+"\\r\\n"],{type:"text/plain"}));
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 tell("已生成下载文件，共 "+d.links.length+" 张。请妥善保存。");
}
async function refresh(){
 state=await api("state");
 $("login").hidden=true;$("workspace").hidden=$("logout").hidden=$("reload").hidden=false;
 $("stats").replaceChildren();
 for(const k of Object.keys(plans)){
  const v=state.stock.find(x=>x.tier===k)||{total:0,claimed:0,available:0};
  const box=node("div","");box.className="box";
  const n=node("strong",v.available);n.className="num";
  box.append(node("b",plans[k]+"可领取"),n,node("small","已领取 "+v.claimed+"   /   总计 "+v.total));$("stats").append(box)
 }
 table("batches",["生成时间","档位","生成数量","批次",""],state.batches.map(b=>[dt(b.created),plans[b.tier],b.qty,b.batch.slice(0,8),action("下载未领卡",()=>cards({action:"download",batch:b.batch}))]));
 table("events",["时间","操作","详情"],state.log.map(r=>[dt(r.at),labels[r.action]||r.action,r.detail]));
 if(tab==="history")await historyPage();
 if(tab==="reviews")await tickets();
}
async function historyPage(){
 const d=await api("history",{query:$("query").value,page});
 table("records",["授权编号","套餐","首次领取","到期时间"],d.records.map(r=>[r.license_id,plans[r.tier],dt(r.claimed_at),dt(r.expires)]));
 $("prev").hidden=!page;$("next").hidden=!d.more;
}
async function decide(r,approve){
 const s=r.snapshot;
 const note=approve?"":prompt("请填写驳回原因");
 if(!approve&&!note)return;
 const id=prompt((approve?"将使用生产根私钥签名并排队发布。":"将驳回申请。")+"请输入插件 ID 确认操作。"+s.id);
 if(!id)return;
 if(id!==s.id)throw Error("插件 ID 不一致");
 const d=await api(approve?"approve":"reject",{ticket:r.ticket,confirm:id,note});
 await refresh();tell(approve?"已签署 seq-"+d.seq+"，等待 GitHub 发布":"已驳回");
}
async function tickets(){
 $("tickets").replaceChildren();$("seq").textContent="查询中";
 const reg=await api("registry").catch(()=>null);
 published=reg?.seq||0;$("seq").textContent=reg?"线上 seq-"+published+" · "+reg.plugins.length+" 项":"暂时无法取得线上版本";
 if(!state.reviews.length)$("tickets").append(node("p","暂无申请"));
 for(const r of state.reviews){
  const s=r.snapshot,box=node("article","");
  const status=r.seq?(reg?.plugins.some(p=>p.id===s.id && p.repo===s.repo)?"已发布":"已签名，待发布")+" · seq-"+r.seq:labels[r.status];
  box.append(node("h3",s.name+" · "+status),node("small",dt(r.created)+" · "+s.id+" · v"+s.version+" · 最低客户端 "+s.minAppVersion));
  const link=node("a",s.repo);link.href="https://github.com/"+s.repo+"/releases/tag/v"+s.version;link.target="_blank";link.rel="noreferrer noopener";
  box.append(node("p",s.description),link,node("p","安装包 "+s.size+" 字节"),node("code","开发者公钥 SHA-256 · "+s.keyHash),node("br",""),node("code","安装包 SHA-256 · "+s.packageHash));
  if(r.status==="pending"){
    const controls=node("div","");controls.className="row";
    const yes=action("批准签名并上架",()=>decide(r,true));yes.className="primary";
    controls.append(yes,action("驳回",()=>decide(r,false)));box.append(controls);
  }
  if(r.note)box.append(node("p",r.note));$("tickets").append(box);
 }
}
$("auth").onsubmit=e=>{e.preventDefault();key=$("key").value.trim();$("key").value="";run(refresh)};
$("logout").onclick=()=>{key="";location.reload()};
$("reload").onclick=()=>run(refresh);
$("create").onsubmit=e=>{e.preventDefault();const qty=Number($("qty").value),tier=$("tier").value;if(confirm("确认生成 "+qty+" 张 PAT "+plans[tier]+"兑换卡？"))run(async()=>{await cards({action:"create",batch:crypto.randomUUID(),tier,qty});await refresh()})};
$("review").onsubmit=e=>{e.preventDefault();const input=Object.fromEntries(new FormData(e.target));run(async()=>{await api("submit",input);e.target.reset();$("submit").open=false;await refresh();tell("验证通过，已加入待审核列表")})};
$("find").onsubmit=e=>{e.preventDefault();page=0;run(historyPage)};
$("prev").onclick=()=>{page--;run(historyPage)};
$("next").onclick=()=>{page++;run(historyPage)};
const tabs=[...document.querySelectorAll("[data-tab]")];
tabs.forEach(x=>x.onclick=()=>{tab=x.dataset.tab;tabs.forEach(b=>{b.classList.toggle("on",b===x);$(b.dataset.tab).hidden=b!==x});run(refresh)});
</script></html>`,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
    "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'" }});
}
