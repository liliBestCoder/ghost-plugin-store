import { timingSafeEqual } from "./crypto.js";
import { newCard, sha } from "./stock.js";
import { TIERS, CARD_CODES, PAT } from "./products.js";
import { Invalid, requireValid, inspect, currentRegistry, checkNew, signAddition } from "./registry.js";

const json = (data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const rows = async stmt=>(await stmt.all()).results;
const delivery = "https://ghost-license-server.ghostproxifier.workers.dev/claim#";
const uuid = x=>typeof x==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);

async function stock(env, body, now) {
  const db=env.DB;
  const batch=body.batch;
  requireValid(uuid(batch),"批次无效");
  const existing=await db.prepare("SELECT b.*,p.plugin_id FROM batches b LEFT JOIN batch_products p USING(batch) WHERE b.batch=?").bind(batch).first();
  const {tier,qty}=existing||body;
  const pluginId=existing ? (existing.plugin_id ?? PAT) : (body.pluginId ?? PAT);
  requireValid(Object.hasOwn(CARD_CODES,pluginId) && typeof pluginId==="string","不支持该插件的兑换卡");
  if (existing && body.action==="create") {
    requireValid((body.pluginId ?? PAT)===pluginId && body.tier===tier && body.qty===qty,"批次与请求不匹配");
  }
  requireValid(Object.hasOwn(TIERS,tier) && Number.isInteger(qty) && qty>=1 && qty<=50,"每批限 1 至 50 张兑换卡");
  requireValid(existing || body.action==="create","批次不存在");
  const cards=await Promise.all(Array.from({length:qty},(_,i)=>newCard(tier,existing?.created||now,env.STOCK_KEY,batch,i,pluginId)));
  if (!existing) {
    const stmts=[];
    for(let offset=0;offset<cards.length;offset+=10) {
      const group=cards.slice(offset,offset+10);
      stmts.push(db.prepare("INSERT INTO vouchers (token_hash,license_id,plugin_id,tier,first_day,last_day,sealed) VALUES "+
        group.map(()=>"(?,?,?,?,?,?,?)").join(",")).bind(...group.flatMap(({row:r})=>
          [r.token_hash,r.license_id,r.plugin_id,r.tier,r.first_day,r.last_day,r.sealed])));
    }
    await db.batch([db.prepare("INSERT INTO batches VALUES(?,?,?,?)").bind(batch,now,tier,qty),
      db.prepare("INSERT INTO batch_products(batch,plugin_id) VALUES(?,?)").bind(batch,pluginId),...stmts]);
  }
  const available=await rows(db.prepare("SELECT token_hash FROM vouchers WHERE claimed_at IS NULL AND last_day>=? AND token_hash IN ("+
    cards.map(()=>"?").join(",")+")").bind(Math.floor((now+28800)/86400),...cards.map(c=>c.row.token_hash)));
  const keep=new Set(available.map(r=>r.token_hash));
  return {batch,tier,pluginId,links:cards.filter(c=>keep.has(c.row.token_hash)).map(c=>delivery+c.token)};
}

export async function ops(request,env,deps={}) {
  const auth=request.headers.get("Authorization")||"";
  const feed=new URL(request.url).pathname==="/feed";
  const expected=feed ? env.FEED_DIGEST : env.OPS_DIGEST;
  if (!expected || !/^Bearer [A-Za-z0-9_-]{48}$/.test(auth) ||
      !timingSafeEqual(await sha(auth.slice(7)),expected)) return json({error:"请检查访问密钥"},401);
  const db=env.DB, now=Math.floor(Date.now()/1000);
  try {
    if(feed) {
      const latest=await db.prepare("SELECT seq,document,signature,parent_hash FROM reviews WHERE status='approved' ORDER BY seq DESC LIMIT 1").first();
      const approved=await rows(db.prepare("SELECT seq,snapshot FROM reviews WHERE status='approved' ORDER BY seq"));
      return json({latest,approved:approved.map(r=>({seq:r.seq,...JSON.parse(r.snapshot)}))});
    }
    const b=await request.json();
    if(b.action==="state") {
      const day=Math.floor((now+28800)/86400);
      const stock=await rows(db.prepare("SELECT plugin_id,tier,COUNT(*) total,COUNT(claimed_at) claimed,SUM(claimed_at IS NULL AND ? BETWEEN first_day AND last_day) available FROM vouchers GROUP BY plugin_id,tier").bind(day));
      const batches=await rows(db.prepare("SELECT b.*,COALESCE(p.plugin_id,'com.ghostproxifier.pat-all-in-one') plugin_id FROM batches b LEFT JOIN batch_products p USING(batch) ORDER BY b.created DESC LIMIT 100"));
      const reviews=await rows(db.prepare("SELECT ticket,snapshot,created,status,note,seq,decision FROM reviews ORDER BY (status='pending') DESC,created DESC LIMIT 100"));
      const log=await rows(db.prepare("SELECT * FROM operations_log ORDER BY id DESC LIMIT 80"));
      return json({stock,batches,log,reviews:reviews.map(r=>({...r,snapshot:JSON.parse(r.snapshot)}))});
    }
    if (b.action==="history") {
      const page=Number.isInteger(b.page) && b.page>=0 ? b.page : 0;
      const q=typeof b.query==="string" ? b.query.trim().slice(0,64) : "";
      const records=await rows(db.prepare("SELECT license_id,tier,claimed_at FROM vouchers WHERE claimed_at IS NOT NULL AND instr(lower(license_id),lower(?))>0 ORDER BY claimed_at DESC,license_id LIMIT 51 OFFSET ?").bind(q,page*50));
      return json({more:records.length>50,records:records.slice(0,50).map(r=>({...r,expires:r.claimed_at+TIERS[r.tier].days*86400}))});
    }
    if(b.action==="create" || b.action==="download") return json(await stock(env,b,now));
    if(b.action==="registry") {
      const {doc}=await currentRegistry(deps);
      return json({seq:doc.seq,plugins:doc.plugins.map(p=>({id:p.id,repo:p.repo,status:p.status}))});
    }
    if(b.action==="inspect" || b.action==="submit") {
      const snapshot=await inspect(b,deps);
      if(b.action==="inspect") return json({snapshot});
      checkNew((await currentRegistry(deps)).doc,snapshot);
      const ticket=crypto.randomUUID();
      const stored=await db.prepare("INSERT OR IGNORE INTO reviews(ticket,created,snapshot,status) VALUES(?,?,?,'pending') RETURNING ticket")
        .bind(ticket,now,JSON.stringify(snapshot)).first();
      requireValid(stored,"已有相同插件待审核");
      return json({ticket});
    }
    if(b.action==="approve" || b.action==="reject") {
      requireValid(uuid(b.ticket),"申请无效");
      const row=await db.prepare("SELECT snapshot FROM reviews WHERE ticket=? AND status='pending'").bind(b.ticket).first();
      requireValid(row,"已处理或不存在");
      const snap=JSON.parse(row.snapshot);
      requireValid(b.confirm===snap.id,"请输入准确的插件 ID");
      if(b.action==="reject") {
        const note=String(b.note||"").trim().slice(0,160);
        requireValid(note,"请填写驳回原因");
        const changed=await db.prepare("UPDATE reviews SET status='rejected',decision=?,note=? WHERE ticket=? AND status='pending' RETURNING ticket")
          .bind(now,note,b.ticket).first();
        requireValid(changed,"申请已处理");
        return json({ok:true});
      }
      const signed=await signAddition(env,snap,deps);
      const win=await db.prepare("UPDATE OR IGNORE reviews SET status='approved',decision=?,seq=?,parent_hash=?,document=?,signature=? WHERE ticket=? AND status='pending' AND snapshot=? AND NOT EXISTS (SELECT 1 FROM reviews WHERE seq>=?) RETURNING seq")
        .bind(now,signed.seq,signed.parent,signed.document,signed.signature,b.ticket,row.snapshot,signed.seq).first();
      requireValid(win,"前一版仍待发布，或此申请已处理。请刷新后再试");
      return json(win);
    }
    return json({error:"未知操作"},400);
  } catch(e) {
    return e instanceof Invalid ? json({error:e.message},409) : json({error:"操作失败，请核对开发者公钥、GitHub Release 和网络后重试"},503);
  }
}
