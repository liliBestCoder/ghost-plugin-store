import { page } from "./panel.js";

export default {
  async fetch(request,env) {
    const {pathname,origin}=new URL(request.url);
    if(pathname==="/" && request.method==="GET") return page();
    const feed=pathname==="/feed" && request.method==="GET";
    if (!feed && (pathname!=="/api" || request.method!=="POST" ||
        request.headers.get("Origin")!==origin ||
        request.headers.get("Content-Type")!=="application/json")) return new Response(null,{status:404});
    const auth=request.headers.get("Authorization")||"";
    if(!/^Bearer [A-Za-z0-9_-]{48}$/.test(auth)) return new Response(null,{status:401});
    if(!feed && (!request.headers.has("Content-Length") || Number(request.headers.get("Content-Length"))>8192)) return new Response(null,{status:413});
    return env.SIGNER.fetch("https://internal/"+(feed?"feed":"ops"),{
      method:"POST",headers:{Authorization:auth,"Content-Type":"application/json"},body:feed?"{}":request.body
    });
  }
};
