import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

function store(copyOK = true, standalone = false) {
  const sent = [], nodes = {};
  const html = fs.readFileSync(new URL("../../v1/index.html", import.meta.url), "utf8");
  function element() {
    return {
      addEventListener(k, fn) { this[k] = fn; },
      getAttribute() { return null; }, setAttribute() {}, appendChild() {},
      focus() {}, select() {}, showModal() { this.open = true; },
      close() { this.open = false; }
    };
  }
  for (const [,id] of html.matchAll(/id="([^"]+)"/g)) nodes[id] = element();
  nodes.gsDevice.addEventListener = function(type, fn) {
    if (type === "close") this.close = function() { this.open = false; fn(); };
  };
  const window = { parent: {postMessage(m) { sent.push(m); }}, location: {search:"?lang=zh"}, addEventListener() {} };
  if (standalone) window.parent = window;
  nodes.gsNotice.parentNode = element();
  nodes.gsModalTargetPlugin.parentNode = {parentNode:element()};
  const document = {documentElement: element(), getElementById: id=>nodes[id], execCommand:()=>copyOK};
  const source = fs.readFileSync(new URL("../../v1/store.js",import.meta.url), "utf8");
  vm.runInNewContext(source, {window, document, URLSearchParams, URL, setTimeout, clearTimeout,
    fetch: () => new Promise(()=>{})});
  const page = window.ghostStorePage;
  const message = (type,extra={},origin=page.SHELL_ORIGIN)=>page.handleMessage({
    origin,source:window.parent,data:{ch:page.CHANNEL,v:1,type,opId:"operation-1",...extra}});
  const buy = href=>nodes.gsCatalog.click({target:{closest:()=>({
    getAttribute:k=>k==="data-link"?"buy":"PAT · 1 month",href,closest:()=>null
  })},preventDefault(){}});
  return {sent,nodes,message,buy};
}

test("purchase sends only the original checkout URL after consent and copy", ()=>{
  const {sent,nodes,message,buy} = store();
  const url = "https://wzyp.cn/item/example";
  buy(url);
  assert.equal(sent.at(-1).type,"requestMachineId");
  message("accepted");
  message("machineId",{value:"f".repeat(16)},"https://other.example");
  message("machineId",{value:"f".repeat(16),opId:"other"});
  message("machineId",{value:"a".repeat(16)});
  message("result",{ok:true});
  assert.ok(!nodes.gsDevice.open);
  assert.equal(sent.filter(m=>m.type==="openLink").length,1);
  assert.equal(sent.find(m=>m.type==="openLink").url,url);
  assert.equal(nodes.gsLocalId.value,"");
  assert.ok(!JSON.stringify(sent).includes("a".repeat(16)));
});

test("cancellation, manual copy and machine-only view keep the shop closed", ()=>{
  const {sent,nodes,message,buy} = store(false);
  buy("https://wzyp.cn/item/example");
  message("accepted");
  message("result",{ok:false,error:"user_cancelled"});
  assert.ok(!nodes.gsDevice.open);
  nodes.gsActivateModal.hidden = false;
  nodes.gsMachine.click();
  message("accepted");
  message("machineId",{value:"a".repeat(16)});
  message("result",{ok:true});
  nodes.gsLocalGo.click();
  assert.ok(!nodes.gsDevice.open && !nodes.gsLocal.hidden);
  nodes.gsLocalGo.click();
  assert.ok(nodes.gsLocal.hidden);
  assert.ok(!sent.some(m=>m.type==="openLink"));
});

test("browser checkout shows one explanation and never requests a local machine ID", ()=>{
  const {sent,nodes,buy} = store(false,true);
  buy("https://wzyp.cn/item/example");
  assert.ok(nodes.gsDevice.open);
  assert.equal(nodes.gsOrder.textContent,"PAT · 1 month");
  assert.equal(nodes.gsDeviceGo.href,"https://wzyp.cn/item/example");
  nodes.gsDeviceCancel.click();
  assert.ok(!nodes.gsDevice.open);
  assert.ok(!sent.some(m=>m.type==="requestMachineId"));
});

test("embedded copy failure keeps the ID inline until the user confirms manual copy", ()=>{
  const {sent,nodes,buy,message} = store(false);
  buy("https://wzyp.cn/item/example");
  message("accepted");
  message("machineId",{value:"a".repeat(16)});
  message("result",{ok:true});
  assert.ok(!nodes.gsDevice.open && !nodes.gsLocal.hidden);
  assert.equal(nodes.gsLocalId.value,"a".repeat(16));
  nodes.gsLocalGo.click();
  assert.ok(!sent.some(m=>m.type==="openLink"));
  nodes.gsLocalGo.click();
  assert.equal(sent.at(-1).url,"https://wzyp.cn/item/example");
  assert.equal(nodes.gsLocalId.value,"");
});

test("only verified client visits count, respecting browser privacy signals", () => {
  const events = [], listeners = {}, storage = new Map();
  let ids = 0;
  const window = {
    parent: {},
    navigator: {},
    crypto: { randomUUID: () => { ids++; return "12345678-abcd-4abc-aabc-123456789012"; } },
    localStorage: {getItem:k=>storage.get(k), setItem:(k,v)=>storage.set(k,v), removeItem:k=>storage.delete(k)},
    addEventListener(type, fn) { listeners[type] = fn; },
    IntersectionObserver: class {
      constructor(fn) { listeners.intersect = visible => fn([{isIntersecting:visible}]); }
      observe() {}
    }
  };
  const document = {addEventListener: window.addEventListener};
  const run = () => vm.runInNewContext(fs.readFileSync(new URL("../../v1/analytics.js",import.meta.url),"utf8"),
    {window,document,IntersectionObserver:window.IntersectionObserver,fetch:(url,options)=>{
      events.push({url,options,...JSON.parse(options.body)});
      return Promise.reject(new Error("offline"));
    }});
  run(); // Ordinary browser embedding the page
  assert.equal(window.ghostStoreStats,undefined);
  window.chrome = {webview:{postMessage(){}}};
  window.parent = window;
  run(); // Top-level WebView
  assert.equal(window.ghostStoreStats,undefined);
  window.parent = {};
  run();
  const click = (...args) => window.ghostStoreStats.click(...args);
  listeners.intersect(true);
  click("install","org.test.example","Example");
  click("buy","org.test.example","Example","year");
  assert.equal(events.length,0);
  assert.equal(storage.size,0);
  window.ghostStoreStats.clientReady();
  window.ghostStoreStats.clientReady();
  listeners.intersect(true);
  listeners.visibilitychange();
  click("install","org.test.example","Example");
  click("buy","org.test.example","Example","year");
  click("enable","org.test.example","Example");
  listeners.intersect(false);
  listeners.intersect(true);
  run();
  window.ghostStoreStats.clientReady();
  listeners.intersect(true);
  assert.deepEqual(events.map(e=>e.event),["$pageview","plugin_install_click","plugin_buy_click","$pageview","$pageview"]);
  assert.equal(new Set(events.map(e=>e.distinct_id)).size,1);
  for (const e of events) {
    assert.equal(e.properties.surface,"plugin_store");
    assert.equal(e.properties.source,"ghost_client");
    assert.equal(e.options.credentials,"omit");
    assert.equal(e.url,"https://t.ghostproxifier.com/capture/");
    assert.equal(e.properties.$process_person_profile,false);
    assert.equal(e.properties.$current_url,"https://store.ghostproxifier.com/v1/");
  }
  assert.equal(events[1].properties.plugin_name,"Example");
  assert.equal(events[2].properties.tier,"year");
  assert.equal(ids,1);
  for (const privacy of [{doNotTrack:"1"}, {globalPrivacyControl:true}]) {
    delete window.ghostStoreStats;
    window.navigator = privacy;
    run();
    assert.equal(storage.size,0);
    assert.equal(window.ghostStoreStats,undefined);
    assert.equal(events.length,5);
  }
});

test("store header has no tracking control", () => {
  const html = fs.readFileSync(new URL("../../v1/index.html",import.meta.url),"utf8");
  assert.doesNotMatch(html, /gsAnalytics|gs-analytics/);
  assert.match(html, /src="analytics\.js\?/);
});
