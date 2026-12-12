import { page } from "./panel.js";

import { guide } from "./guide.js";

async function liveCatalog() {
  try {
    const response=await fetch("https://store.ghostproxifier.com/v1/catalog.json",{
      redirect:"error",headers:{"Cache-Control":"no-cache"},signal:AbortSignal.timeout(5000)
    });
    if (!response.ok) return null;
    const {plugins}=await response.json();
    return plugins.map(({id,homepage})=>({id,homepage}));
  } catch { return null; }
}

export default {
  async fetch(request,env) {
    const {pathname,origin}=new URL(request.url);
    if(pathname==="/" && request.method==="GET") return page();
    if(pathname==="/apply" && request.method==="GET") return guide();
    const feed=pathname==="/feed" && request.method==="GET";
    if (!feed && (pathname!=="/api" || request.method!=="POST" ||
        request.headers.get("Origin")!==origin ||
        request.headers.get("Content-Type")!=="application/json")) return new Response(null,{status:404});
    const auth=request.headers.get("Authorization")||"";
    if(!/^Bearer [A-Za-z0-9_-]{48}$/.test(auth)) return new Response(null,{status:401});
    if(!feed && (!request.headers.has("Content-Length") || Number(request.headers.get("Content-Length"))>8192)) return new Response(null,{status:413});
    const body=feed?"{}":await request.text();
    let action;
    try { action=JSON.parse(body)?.action; } catch { return new Response(null,{status:400}); }
    const response=await env.SIGNER.fetch("https://internal/"+(feed?"feed":"ops"),{
      method:"POST",headers:{Authorization:auth,"Content-Type":"application/json"},body
    });
    if(!response.ok || action!=="registry") return response;
    const registry=await response.json();
    return Response.json({...registry,catalog:await liveCatalog()},{headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
  }
};
