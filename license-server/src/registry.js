import { importP256PublicKey, base64ToBytes, OFFICIAL_ROOT_PUBKEY_B64 } from "./crypto.js";
import { loadSigner } from "./voucher.js";
import { sha } from "./stock.js";

const utf = new TextEncoder();
const algorithm = {name:"ECDSA",hash:"SHA-256"};
const official = "liliBestCoder/ghost-plugin-registry";
const version = /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/;
const b64 = data => btoa(String.fromCharCode(...new Uint8Array(data)));
export class Invalid extends Error {}
export function requireValid(ok, msg) { if (!ok) throw new Invalid(msg); }
const clean = (v,n) => typeof v === "string" && v.trim().length && v.length<=n && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v);

async function download(url, max) {
  for (let i=0;i<5;i++) {
    const u = new URL(url);
    requireValid(u.protocol==="https:" && ["github.com","release-assets.githubusercontent.com","objects.githubusercontent.com",
      "raw.githubusercontent.com","github-releases.githubusercontent.com"].includes(u.hostname) && !u.port && !u.username && !u.password,"下载目标不受信任");
    const res = await fetch(u.href,{redirect:"manual",headers:{"User-Agent":"Ghost-Plugin-Review","Cache-Control":"no-cache"}});
    if ([301,302,303,307,308].includes(res.status)) {
      await res.body?.cancel();
      url = new URL(res.headers.get("Location"),url).href;
      continue;
    }
    requireValid(res.ok && Number(res.headers.get("Content-Length")||0)<=max,"无法获取发布文件或文件过大");
    const reader=res.body.getReader(), chunks=[];
    let total=0;
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      total+=value.length;
      if (total>max) { await reader.cancel(); throw new Invalid("发布文件超出限制"); }
      chunks.push(value);
    }
    const result=new Uint8Array(total);
    let pos=0;
    for (const chunk of chunks) { result.set(chunk,pos); pos+=chunk.length; }
    return result;
  }
  throw new Invalid("下载重定向过多");
}
const decode = bytes=>new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes);
async function verifiedPair(base,file,publicKey,get) {
  const bytes=await get(base+file,1024*1024);
  const sig=decode(await get(base+file+".sig",256)).trim();
  requireValid(/^[A-Za-z0-9+/]{86}==$/.test(sig) &&
    await crypto.subtle.verify(algorithm,await importP256PublicKey(publicKey),base64ToBytes(sig),bytes),"签名无效，请核对公钥和发布文件");
  return {doc:JSON.parse(decode(bytes)),hash:await sha(bytes)};
}

export async function currentRegistry({get=download,root=OFFICIAL_ROOT_PUBKEY_B64}={}) {
  const r=await verifiedPair("https://github.com/"+official+"/releases/latest/download/","registry.json",root,get);
  requireValid(r.doc.v===1 && Number.isSafeInteger(r.doc.seq) && r.doc.seq>=5 && Array.isArray(r.doc.plugins),"注册表无效");
  return r;
}

export async function inspect(input,{get=download,root=OFFICIAL_ROOT_PUBKEY_B64}={}) {
  const {repo,devKey,name,description}=input;
  requireValid(typeof repo==="string" && /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,38}\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$/.test(repo) &&
    !repo.includes(".."),"请填写 GitHub 仓库 owner/repo");
  requireValid(clean(name,64) && clean(description,240),"请填写插件名称和简介");
  requireValid(typeof devKey==="string" && /^[A-Za-z0-9+/]{86}==$/.test(devKey) &&
    b64(base64ToBytes(devKey))===devKey && devKey!==root,"开发者公钥无效");
  const base="https://github.com/"+repo+"/releases/";
  const {doc:d,hash}=await verifiedPair(base+"latest/download/","ghost-plugin.json",devKey,get);
  const id=d.id;
  requireValid(d.v===1 && typeof id==="string" && id.length<=64 && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.){2,}[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(id) &&
    !/^(con|prn|aux|nul|com\d|lpt\d)\./.test(id) && (!id.startsWith("com.ghostproxifier.") || repo.startsWith("liliBestCoder/")),"插件标识无效或属于保留命名空间");
  requireValid([d.version,d.minAppVersion].every(v=>typeof v==="string" && version.test(v) && v.split(".").every(n=>Number(n)<=65535)),"发布版本格式无效");
  const p=d.package;
  requireValid(p && typeof p.name==="string" && /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,119}$/.test(p.name) &&
    !p.name.includes("..") && Number.isInteger(p.size) && p.size>0 && p.size<=32*1024*1024 &&
    /^[0-9a-f]{64}$/.test(p.sha256),"插件包信息无效或超过 32 MiB");
  const pkg=await get(base+"download/v"+d.version+"/"+p.name,p.size);
  requireValid(pkg.length===p.size && await sha(pkg)===p.sha256,"插件包大小或 SHA-256 不匹配");
  return {id,repo,name,description,devKey,keyHash:await sha(base64ToBytes(devKey)),version:d.version,
    minAppVersion:d.minAppVersion,releaseHash:hash,packageHash:p.sha256,size:p.size};
}

export function checkNew(doc, snap) {
  requireValid(!doc.plugins.some(p=>p.id===snap.id || p.repo.toLowerCase()===snap.repo.toLowerCase()) &&
    !(doc.revoked||[]).some(p=>p.id===snap.id),"该插件已收录或已撤销，不能重复添加");
}

// Only the immutable, reviewed entry is appended to an independently verified release.
export async function signAddition(env,review,deps={}) {
  const fresh = await inspect(review,deps);
  requireValid(JSON.stringify(fresh)===JSON.stringify(review),"发布内容已变化，请重新审核");
  const {doc,hash}=await currentRegistry(deps);
  checkNew(doc,fresh);
  const {id,repo,devKey}=fresh;
  doc.plugins.push({id,repo,devKey,status:"listed",paid:false});
  doc.seq++;
  doc.updatedAt=new Date().toISOString().replace(/\.\d{3}Z$/,"Z");
  const document=JSON.stringify(doc,null,2)+"\n";
  const key=await loadSigner(env.LICENSE_ROOT_PKCS8,deps.root);
  const signature=b64(await crypto.subtle.sign(algorithm,key,utf.encode(document)));
  requireValid(await crypto.subtle.verify(algorithm,await importP256PublicKey(deps.root),base64ToBytes(signature),utf.encode(document)),"签名自检失败");
  return {seq:doc.seq,parent:hash,document,signature};
}
