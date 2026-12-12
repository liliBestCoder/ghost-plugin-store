import fs from "node:fs";
import { webcrypto } from "node:crypto";
import { importP256PublicKey,base64ToBytes } from "../license-server/src/crypto.js";

const feed = JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
const raw=fs.readFileSync(process.argv[3]);
const sig=base64ToBytes(fs.readFileSync(process.argv[4],"utf8").trim());
if (!await webcrypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},await importP256PublicKey(),sig,raw))
  throw Error("Invalid published registry");
const reg=JSON.parse(raw);
const file="v1/catalog.json";
const catalog=JSON.parse(fs.readFileSync(file,"utf8"));
let changed=false;
for(const entry of feed.approved) {
  if (entry.seq>reg.seq || catalog.plugins.some(p=>p.id===entry.id)) continue;
  const verified=reg.plugins.find(p=>p.id===entry.id && p.repo===entry.repo && p.devKey===entry.devKey &&
    p.status==="listed" && p.paid===false);
  if (!verified || reg.revoked?.some(r=>r.id===entry.id && (r.versions.includes("*")||r.versions.includes(entry.version)))) continue;
  const {id,version,minAppVersion,repo,name,description}=entry;
  if (!name || name.length>64 || !description || description.length>240) throw Error("Invalid display metadata");
  catalog.plugins.push({id,version,minAppVersion,name:{zh:name,en:name},description:{zh:description,en:description},
    homepage:"https://github.com/"+repo});
  changed=true;
}
if(changed)fs.writeFileSync(file,JSON.stringify(catalog,null,2)+"\n");
