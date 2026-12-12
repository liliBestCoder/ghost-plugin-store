import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

function store(copyOK = true) {
  const sent = [], nodes = {};
  const html = fs.readFileSync(new URL("../../v1/index.html", import.meta.url), "utf8");
  function element() {
    return {
      addEventListener(k, fn) { this[k] = fn; },
      getAttribute() { return null; }, setAttribute() {},
      focus() {}, select() {}, showModal() { this.open = true; },
      close() { this.open = false; }
    };
  }
  for (const [,id] of html.matchAll(/id="([^"]+)"/g)) nodes[id] = element();
  nodes.gsDevice.addEventListener = function(type, fn) {
    if (type === "close") this.close = function() { this.open = false; fn(); };
  };
  const window = { parent: {postMessage(m) { sent.push(m); }}, location: {search:"?lang=zh"}, addEventListener() {} };
  const document = {documentElement: element(), getElementById: id=>nodes[id], execCommand:()=>copyOK};
  const source = fs.readFileSync(new URL("../../v1/store.js",import.meta.url), "utf8");
  vm.runInNewContext(source, {window, document, URLSearchParams, URL, setTimeout, clearTimeout,
    fetch: () => new Promise(()=>{})});
  const page = window.ghostStorePage;
  const message = (type,extra={},origin=page.SHELL_ORIGIN)=>page.handleMessage({
    origin,source:window.parent,data:{ch:page.CHANNEL,v:1,type,opId:"operation-1",...extra}});
  const buy = href=>nodes.gsCatalog.click({target:{closest:()=>({getAttribute:()=>"buy",href})},preventDefault(){}});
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
  assert.equal(nodes.gsDeviceId.value,"a".repeat(16));
  assert.equal(sent.at(-1).type,"requestMachineId");
  nodes.gsDeviceGo.click();
  assert.equal(sent.at(-1).url,url);
  assert.equal(nodes.gsDeviceId.value,"");
  assert.ok(!JSON.stringify(sent).includes("a".repeat(16)));
});

test("cancellation, manual copy and machine-only view keep the shop closed", ()=>{
  const {sent,nodes,message,buy} = store(false);
  buy("https://wzyp.cn/item/example");
  message("accepted");
  message("result",{ok:false,error:"user_cancelled"});
  assert.ok(!nodes.gsDevice.open);
  nodes.gsMachine.click();
  message("accepted");
  message("machineId",{value:"a".repeat(16)});
  message("result",{ok:true});
  nodes.gsDeviceGo.click();
  assert.equal(nodes.gsDeviceError.hidden,false);
  assert.ok(nodes.gsDevice.open);
  nodes.gsDeviceGo.click();
  assert.ok(!nodes.gsDevice.open);
  assert.ok(!sent.some(m=>m.type==="openLink"));
});
