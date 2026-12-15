import admin from "../src/admin.js";
import {sha} from "../src/stock.js";
import {ops} from "../src/ops.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import { newCard, stockProof } from "../src/stock.js";
import { hashToken } from "../src/voucher.js";
import { createSigner } from "../src/signer.js";
import { createWorker } from "../src/index.js";
import { verifyGhostLicenseBlock } from "../src/crypto.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_SQL = fs.readFileSync(path.join(__dirname, "..", "schema.sql"), "utf8");

// ---- Minimal D1 adapter over real Node SQLite (`DatabaseSync`) ----
function createD1FromSqlite() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(SCHEMA_SQL);

  class BoundStmt {
    constructor(sql, params = []) {
      this.sql = sql;
      this.params = params;
    }
    bind(...args) {
      return new BoundStmt(this.sql, args);
    }
    async first() {
      const stmt = sqlite.prepare(this.sql);
      const row = stmt.get(...this.params);
      return row === undefined ? null : { ...row };
    }
    async all() {
      const stmt = sqlite.prepare(this.sql);
      const rows = stmt.all(...this.params).map((r) => ({ ...r }));
      return { success: true, results: rows };
    }
    async run() {
      const stmt = sqlite.prepare(this.sql);
      const info = stmt.run(...this.params);
      return { success: true, meta: { changes: Number(info.changes || 0) } };
    }
  }

  return {
    sqlite,
    prepare(sql) {
      return new BoundStmt(sql);
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    }
  };
}

// ---- Test ECDSA P-256 keypair generator (Web Crypto, throwaway in-memory key) ----
async function createTestKeyPair() {
  const kp = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const rawUncompressed = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  // Strip leading 0x04 -> raw 64-byte X||Y -> 88-char standard base64
  const xy = rawUncompressed.slice(1);
  let bin = "";
  for (const b of xy) bin += String.fromCharCode(b);
  const pubB64 = btoa(bin);
  return { privateKey: kp.privateKey, pubB64 };
}

const now = Date.UTC(2026, 11, 12, 15, 59, 59) / 1000;
const first = Math.floor((now + 28800) / 86400);
const token = "GP-PAT-M-" + "a".repeat(32);


const machineId = "0123456789abcdef";
async function fixture(tier="month") {
  const token = "GP-PAT-" + tier[0].toUpperCase() + "-" + "a".repeat(32);
  const DB = createD1FromSqlite();
  const {privateKey, pubB64} = await createTestKeyPair();
  const row = {license_id: token.slice(0,9) + "b".repeat(24), plugin_id: "com.ghostproxifier.pat-all-in-one", tier};
  const STOCK_KEY = "K".repeat(48);
  const sealed = await stockProof({...row,token_hash:await hashToken(token),first_day:first,last_day:first+1}, STOCK_KEY);
  DB.sqlite.prepare("INSERT INTO vouchers VALUES(?,?,?,?,?,?,?,NULL)").run(
    await hashToken(token),row.license_id,row.plugin_id,row.tier,first,first+1,sealed);
  const secrets = { DB, STOCK_KEY, LICENSE_ROOT_PKCS8: Buffer.from(await crypto.subtle.exportKey("pkcs8", privateKey)).toString("base64") };
  async function post(data, at=now, ip="") {
    const worker = createWorker({nowSec:at});
    const internal = createSigner({root:pubB64, nowSec:at});
    const SIGNER = {fetch: (url, init) => internal.fetch(new Request(url, init), secrets)};
    return worker.fetch(new Request("https://example.test/api/claim",{
      method:"POST", headers:{"Content-Type":"application/json","CF-Connecting-IP":ip},
      body:JSON.stringify(data)
    }), {DB, SIGNER, CLAIM_RATE_LIMIT_PER_MIN:1});
  }
  return {DB,post,pubB64,token,secrets};
}

test("concurrent requests across midnight pin one license, including subsequent retrieval",async()=>{
  const {post,pubB64}=await fixture();
  const results=await Promise.all([now,now+1].map(async t=>(await post({token,machineId},t)).json()));
  assert.equal(results.filter(x=>x.alreadyIssued===false).length,1);
  const [a,b]=results;
  assert.equal(a.order.licenseKey,b.order.licenseKey);
  const verify=await verifyGhostLicenseBlock(a.order.licenseKey,pubB64);
  assert.ok(verify.ok);
  assert.equal(verify.doc.plugins[0],"com.ghostproxifier.pat-all-in-one");
  assert.equal(verify.doc.machineId, machineId);
  assert.equal(verify.expiresAtSec-verify.issuedAtSec,30*86400);
  const later=await (await post({token,machineId},now+40*86400)).json();
  assert.equal(later.order.licenseKey,a.order.licenseKey);
});

test("invalid inputs, rate limits, expired stock and modified tier do not consume inventory",async()=>{
  const {post,DB}=await fixture();
  assert.equal((await post({orderId:"123"})).status,400);
  assert.equal((await post({token:token.replace("M-","Q-")},now,"192.0.2.1")).status,400);
  assert.equal((await post({token,machineId},now,"192.0.2.1")).status,429);
  assert.equal((await post({token,machineId},now+3*86400)).status,409);
  DB.sqlite.exec("UPDATE vouchers SET tier='year'");
  assert.equal((await post({token,machineId})).status,503);
  assert.equal(DB.sqlite.prepare("SELECT claimed_at FROM vouchers").get().claimed_at,null);
});

test("claim page has no GET side effect and the old payment API is absent",async()=>{
  const worker = createWorker();
  const get = p=>worker.fetch(new Request("https://example.test"+p),{});
  const page = await get("/claim?token=never-echo");
  const html = await page.text();
  assert.equal(page.headers.get("cache-control"),"no-store");
  assert.ok(!html.includes("never-echo"));
  assert.ok(html.includes("location.hash"));
  assert.equal((await get("/api/webhook")).status,404);
  assert.equal((await get("/api/admin/stock")).status,401);
  assert.equal((await get("/api/claim")).status,405);
});

test("preview verifies the card without returning a license or starting its term", async () => {
  const {post, DB} = await fixture();
  const preview = await (await post({token, preview:true})).json();
  assert.equal(preview.preview, true);
  assert.equal(preview.order.licenseKey, undefined);
  assert.equal(DB.sqlite.prepare("SELECT claimed_at FROM vouchers").get().claimed_at, null);
  assert.equal((await post({token,machineId})).status, 200);
  assert.equal((await (await post({token, preview:true})).json()).order.licenseKey, undefined);
});

test("two machines racing can never receive two usable licenses", async () => {
  const {post, DB, secrets} = await fixture();
  const ids = [machineId, "0123456789abcdee"];
  const responses = await Promise.all(ids.map(machineId=>post({token,machineId})));
  assert.deepEqual(responses.map(r=>r.status).sort(), [200,409]);
  const winner = responses.findIndex(r=>r.ok);
  const original = (await responses[winner].json()).order.licenseKey;
  const saved = DB.sqlite.prepare("SELECT sealed FROM vouchers").get().sealed;
  assert.ok(saved.startsWith("bound-v2:") && !saved.includes(original) && !saved.includes(ids[winner]));
  delete secrets.LICENSE_ROOT_PKCS8;
  const again = await post({token,machineId:ids[winner]},now+3600);
  assert.equal((await again.json()).order.licenseKey,original);
  assert.equal((await post({token,machineId:ids[1-winner]})).status,409);
});

test("invalid machine or wrong signing key never consumes a card", async () => {
  const {post, DB, secrets} = await fixture();
  for(const id of [undefined, "*", "", "abc", "a".repeat(17), ["a".repeat(16)]]) {
    assert.equal((await post({token, machineId:id})).status,400);
  }
  secrets.LICENSE_ROOT_PKCS8 = (await fixture()).secrets.LICENSE_ROOT_PKCS8;
  assert.equal((await post({token,machineId})).status,503);
  assert.equal(DB.sqlite.prepare("SELECT claimed_at FROM vouchers").get().claimed_at,null);
});

for(const [tier,days] of Object.entries({month:30,quarter:90,year:365})) {
  test(tier+" signs exactly the purchased PAT term and no extra capabilities", async () => {
    const {post,pubB64,token} = await fixture(tier);
    const r = await post({token,machineId,plugins:["other"],caps:{pro:true},tier:"year",expiresAt:0});
    const v = await verifyGhostLicenseBlock((await r.json()).order.licenseKey,pubB64);
    assert.equal(v.issuedAtSec,now);
    assert.equal(v.expiresAtSec,now+days*86400);
    assert.deepEqual(v.doc.plugins,["com.ghostproxifier.pat-all-in-one"]);
    assert.ok(Object.values(v.doc.caps).every(value=>value===false));
  });
}

test("compact inventory requires authenticated metadata and yields one bound license", async ()=>{
  const {post,DB,secrets,pubB64} = await fixture();
  secrets.STOCK_KEY = "K".repeat(48);
  const {row,token} = await newCard("quarter",now,secrets.STOCK_KEY);
  DB.sqlite.prepare("INSERT INTO vouchers VALUES(?,?,?,?,?,?,?,NULL)").run(...Object.values(row));
  assert.equal(row.sealed.length,73);
  assert.ok((await (await post({token,preview:true})).json()).preview);
  DB.sqlite.prepare("UPDATE vouchers SET last_day=last_day+1 WHERE token_hash=?").run(row.token_hash);
  assert.equal((await post({token,machineId})).status,503);
  DB.sqlite.prepare("UPDATE vouchers SET last_day=last_day-1 WHERE token_hash=?").run(row.token_hash);
  const r = await (await post({token,machineId})).json();
  assert.equal((await verifyGhostLicenseBlock(r.order.licenseKey,pubB64)).doc.machineId,machineId);
  assert.equal((await post({token,machineId:"f".repeat(16)})).status,409);
});

function testAdmin(env, deps={}) {
  env.DB.sqlite.exec(fs.readFileSync(path.join(__dirname,"..","operations.sql"),"utf8"));
  const secret="a".repeat(48);
  return async (body,auth=secret,feed=false)=>{
    env.OPS_DIGEST=await sha(secret);
    env.FEED_DIGEST=await sha("f".repeat(48));
    return ops(new Request("https://internal/"+(feed?"feed":"ops"),{
      method:"POST",headers:{Authorization:"Bearer "+auth},body:JSON.stringify(body)
    }),env,deps);
  };
}

test("admin shell and feed isolate write permissions, public endpoints never expose inventory",async()=>{
  const {secrets}=await fixture(),api=testAdmin(secrets);
  const res=await admin.fetch(new Request("https://admin.test/"),{});
  const html=await res.text();
  new Function(html.match(/<script nonce="[^"]+">([\s\S]+?)<\/script>/)[1]);
  assert.equal((await api({action:"state"},"f".repeat(48))).status,401);
  assert.equal((await api({action:"state"},"a".repeat(48),true)).status,401);
  assert.equal((await api({action:"state"},"x".repeat(48))).status,401);
  const denied=await admin.fetch(new Request("https://admin.test/api",{method:"POST",headers:{origin:"https://other.test"}}),{});
  assert.equal(denied.status,404);
  const publicApi=createWorker();
  assert.equal((await publicApi.fetch(new Request("https://example.test/ops"),{})).status,404);
});

test("inventory batches are repeatable, preserve claimed licenses and audit once",async()=>{
  const {secrets,post,DB}=await fixture(),api=testAdmin(secrets);
  const batch=crypto.randomUUID();
  const b={action:"create",batch,tier:"month",qty:50};
  assert.equal((await api({...b,qty:51})).status,409);
  const r=await (await api(b)).json();
  assert.equal(r.links.length,50);
  assert.deepEqual((await (await api(b)).json()).links,r.links);
  const token=r.links[0].split("#")[1];
  const now=Math.floor(Date.now()/1000);
  assert.equal((await post({token,machineId},now)).status,200);
  assert.equal((await (await api({action:"history"})).json()).records.length,1);
  const again=await (await api({action:"download",batch})).json();
  assert.deepEqual(again.links,r.links.slice(1));
  assert.equal(DB.sqlite.prepare("SELECT count(*) n FROM operations_log").get().n,1);
});

test("review signs an append only after approval and fresh package verification",async()=>{
  const {secrets,pubB64,DB}=await fixture();
  const key=await crypto.subtle.importKey("pkcs8",Buffer.from(secrets.LICENSE_ROOT_PKCS8,"base64"),{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const dev=await createTestKeyPair(), files={};
  const alg={name:"ECDSA",hash:"SHA-256"};
  async function put(name,doc,k) {
    files[name]=Buffer.from(JSON.stringify(doc));
    files[name+".sig"]=Buffer.from(Buffer.from(await crypto.subtle.sign(alg,k,files[name])).toString("base64")+"\n");
  }
  const orig={v:1,seq:5,plugins:[],revoked:[]};
  await put("registry.json",orig,key);
  const id="com.example.community",pack=Buffer.from("demo");
  files["demo.gpkg"]=pack;
  await put("ghost-plugin.json",{v:1,id,version:"1.2.0",minAppVersion:"1.0.0",package:{name:"demo.gpkg",size:pack.length,sha256:await sha(pack)}},dev.privateKey);
  const api=testAdmin(secrets,{root:pubB64,get:async url=>files[url.split("/").pop()]});
  const b={action:"submit",name:"Demo",description:"Demo plugin",devKey:dev.pubB64,repo:"owner/one"};
  assert.equal((await api({...b,repo:"evil.example/../foo"})).status,409);
  const {ticket}=await (await api(b)).json();
  assert.ok(ticket);
  assert.equal((await api(b)).status,409);
  const approval={action:"approve",ticket,confirm:id};
  assert.equal((await api({...approval,confirm:"bad"})).status,409);
  files["demo.gpkg"]=Buffer.from("fooo");
  assert.equal((await api(approval)).status,409);
  files["demo.gpkg"]=pack;
  assert.equal((await (await api(approval)).json()).seq,6);
  assert.equal((await api(approval)).status,409);
  const data=await (await api({}, "f".repeat(48),true)).json();
  const doc=JSON.parse(data.latest.document);
  assert.deepEqual(doc.plugins,[{id,repo:b.repo,devKey:b.devKey,status:"listed",paid:false}]);
  assert.equal(data.latest.parent_hash,await sha(files["registry.json"]));
  const pub=await crypto.subtle.importKey("raw",Buffer.concat([Buffer.from([4]),Buffer.from(pubB64,"base64")]),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
  assert.ok(await crypto.subtle.verify(alg,pub,Buffer.from(data.latest.signature,"base64"),Buffer.from(data.latest.document)));
  assert.equal(DB.sqlite.prepare("SELECT count(*) n FROM operations_log").get().n,2);
});

test("public developer guide stays separate from admin access and approvals",async()=>{
  const res=await admin.fetch(new Request("https://admin.test/apply"),{});
  assert.equal(res.status,200);
  const html=await res.text();
  assert.match(html,/945138408/);
  assert.match(html,/ghost-plugin\.json\.sig/);
  assert.match(html,/dev-public\.b64/);
  assert.ok(!html.includes("/api") && !html.includes("Bearer "));
  new Function(html.match(/<script nonce="[^"]+">([\s\S]+?)<\/script>/)[1]);
  const post=await admin.fetch(new Request("https://admin.test/apply",{method:"POST"}),{});
  assert.equal(post.status,404);
});

test("review progress distinguishes registry publication from store visibility",async()=>{
  const html=await (await admin.fetch(new Request("https://admin.test/"),{})).text();
  const source=html.slice(html.indexOf("function stage("),html.indexOf("function decision("));
  const stage=new Function(source+";return stage")();
  const s={id:"com.test.first",repo:"owner/first"};
  const r={snapshot:s,status:"approved",seq:6};
  const reg={seq:5,plugins:[]};
  assert.equal(stage(r,reg)[0],"已签名 · 待发布");
  reg.seq=6;
  reg.plugins.push({...s,status:"listed"});
  assert.match(stage(r,reg)[0],/商店状态未知/);
  reg.catalog=[];
  assert.match(stage(r,reg)[0],/待同步/);
  reg.catalog.push({id:s.id,homepage:"https://github.com/"+s.repo});
  assert.equal(stage(r,reg)[0],"已上架");
  reg.plugins[0].status="delisted";
  assert.notEqual(stage(r,reg)[0],"已上架");
});

for (const [tier,days] of Object.entries({month:30,quarter:90,year:365})) {
  test("Tunnels "+tier+" batches only issue their own product and term",async()=>{
    const {secrets,post,DB,pubB64}=await fixture(), api=testAdmin(secrets);
    const pluginId="com.ghostproxifier.tunnels",batch=crypto.randomUUID(),at=Math.floor(Date.now()/1000);
    const patId="com.ghostproxifier.pat-all-in-one";
    await api({action:"create",pluginId:patId,tier:"month",batch:crypto.randomUUID(),qty:1});
    const before=(await (await api({action:"state"})).json()).stock.find(s=>s.plugin_id===patId);
    assert.ok(before.available>=1);
    const req={action:"create",pluginId,tier,batch,qty:50};
    assert.equal((await api({...req,pluginId:"other"})).status,409);
    const {links}=await (await api(req)).json();
    assert.equal(new Set(links).size,50);
    assert.equal((await api({...req,pluginId:"com.ghostproxifier.pat-all-in-one"})).status,409);
    const token=links[0].split("#")[1];
    assert.ok(token.startsWith("GP-TUN-"+tier[0].toUpperCase()+"-"));
    const view=await (await post({token,preview:true},at)).json();
    assert.equal(view.preview,true);
    assert.match(view.order.pluginName,/Tunnels/);
    const result=await (await post({token,machineId},at)).json();
    const v=await verifyGhostLicenseBlock(result.order.licenseKey,pubB64);
    assert.equal(v.expiresAtSec,at+days*86400);
    assert.deepEqual(v.doc.plugins,[pluginId]);
    assert.equal((await post({token,machineId:"0000000000000000"},at)).status,409);
    assert.deepEqual((await (await api({action:"download",batch})).json()).links,links.slice(1));
    const report=await (await api({action:"state"})).json();
    assert.equal(report.stock.find(s=>s.plugin_id===pluginId).available,49);
    assert.deepEqual(report.stock.find(s=>s.plugin_id===patId),before);
    DB.sqlite.exec("UPDATE vouchers SET plugin_id='com.ghostproxifier.pat-all-in-one' WHERE license_id LIKE 'GP-TUN-%'");
    assert.equal((await post({token:links[1].split("#")[1],preview:true},at)).status,503);
  });
}
test("unmapped legacy batches still export unchanged PAT cards",async()=>{
  const {secrets,DB}=await fixture(),api=testAdmin(secrets);
  const batch=crypto.randomUUID(),req={action:"create",tier:"month",qty:3,batch};
  const {links}=await (await api(req)).json();
  DB.sqlite.exec("DELETE FROM batch_products");
  assert.deepEqual((await (await api({action:"download",batch})).json()).links,links);
});
