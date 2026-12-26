import {randomBytes,scryptSync,timingSafeEqual} from "node:crypto";
const COOKIE="uplink_session";
const json=(error,status)=>Response.json({error},{status,headers:{"Cache-Control":"no-store"}});
const redirect=(to,cookie)=>new Response(null,{status:303,headers:{Location:to,"Cache-Control":"no-store",...(cookie?{"Set-Cookie":cookie}:{})}});
const safeNext=(next)=>typeof next==="string"&&/^\/(?![\/\\])/.test(next)&&!/[\r\n\\]/.test(next)&&!next.startsWith("/auth/")?next:"/";
const ttl=7*24*60*60*1000;
export function createAuth({username,password,publicOrigin,now=Date.now}){
  if(typeof username!=="string"||!username.trim()||username.length>100||typeof password!=="string"||password.length<12||password.length>1024)throw new Error("Set UPLINK_USERNAME and a unique UPLINK_PASSWORD (12–1024 characters).");
  const origin=publicOrigin?new URL(publicOrigin):null;
  if(origin&&(!["http:","https:"].includes(origin.protocol)||origin.origin!==publicOrigin))throw new Error("UPLINK_PUBLIC_ORIGIN must be an exact http(s) origin, without a trailing slash or path.");
  const secure=origin?.protocol==="https:", salt=randomBytes(16), expected=scryptSync(username+"\0"+password,salt,32);
  const sessions=new Map();let failures=0,blockedUntil=0,lastFailure=0;
  const cookie=(value,age)=>COOKIE+"="+value+"; Path=/; HttpOnly; SameSite=Lax; Max-Age="+age+(secure?"; Secure":"");
  const token=request=>request.headers.get("cookie")?.split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="))?.slice(COOKIE.length+1)??"";
  const authenticated=request=>{const t=token(request),expiry=sessions.get(t);if(!expiry||expiry<=now()){sessions.delete(t);return false;}return true;};
  const sameOrigin=request=>request.headers.get("sec-fetch-site")!=="cross-site"&&request.headers.get("origin")===new URL(request.url).origin;
  const loginHtml=(next,message="",status=200)=>new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in · Uplink</title><style>body{background:#f3f5f8;font:16px system-ui;color:#172033;display:grid;place-items:center;min-height:100vh;margin:0}main{padding:28px;max-width:360px;width:calc(100% - 72px);background:white;border:1px solid #d8dee7;border-radius:12px}h1{font-size:25px;margin:0 0 6px}p{line-height:1.5;color:#64748b}form{display:grid;gap:12px}label{display:grid;gap:6px;font-weight:600}input,button{font:inherit;padding:12px;border-radius:6px;border:1px solid #c7d0db;min-width:0}button{background:#2563eb;color:white;font-weight:600;cursor:pointer}p.error{color:#b45309}</style></head><body><main><h1>Uplink Production Planner</h1><p>Sign in to your self-hosted workspace.</p>${message?'<p class="error" role="alert">'+message+'</p>':''}<form method="post" action="/auth/login"><input type="hidden" name="next" value="${safeNext(next).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}"><label>Username<input name="username" autocomplete="username" required autofocus maxlength="100"></label><label>Password<input type="password" name="password" autocomplete="current-password" required maxlength="1024"></label><button>Sign in</button></form></main></body></html>`,{status,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
  const handle=async(request)=>{
    const url=new URL(request.url);
    if(url.pathname==="/auth/login"){
      if(request.method==="GET")return authenticated(request)?redirect(safeNext(url.searchParams.get("next"))):loginHtml(url.searchParams.get("next"));
      if(request.method!=="POST")return json("Method not allowed.",405);
      if(!sameOrigin(request))return json("Cross-origin sign-in denied.",403);
      if(now()<blockedUntil)return loginHtml("/","Too many attempts. Try again in one minute.",429);
      if(!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))return json("Expected form data.",415);
      const reader=request.body?.getReader();const chunks=[];let size=0;
      if(!reader)return json("Missing form data.",400);
      while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();return json("Form too large.",413);}chunks.push(value);}
      const body=new URLSearchParams(Buffer.concat(chunks).toString("utf8")),name=body.get("username")??"",pw=body.get("password")??"",next=body.get("next");
      const valid=name.length<=100&&pw.length<=1024&&timingSafeEqual(scryptSync(name+"\0"+pw,salt,32),expected);
      if(!valid){if(now()-lastFailure>60000)failures=0;lastFailure=now();if(++failures>=5){blockedUntil=now()+60000;failures=0;}return loginHtml(next,"Incorrect username or password.",401);}
      failures=0;blockedUntil=0;
      for(const [key,expiry] of sessions)if(expiry<=now())sessions.delete(key);
      if(sessions.size>=100)sessions.delete(sessions.keys().next().value);
      sessions.delete(token(request));const id=randomBytes(32).toString("hex");sessions.set(id,now()+ttl);
      return redirect(safeNext(next),cookie(id,ttl/1000));
    }
    if(url.pathname==="/auth/logout"){
      if(request.method!=="POST")return json("Method not allowed.",405);
      if(!sameOrigin(request))return json("Cross-origin sign-out denied.",403);
      sessions.delete(token(request));
      return redirect("/auth/login",cookie("",0));
    }
    return null;
  };
  return {authenticated,handle,origin:origin?.origin,requireLogin:request=>{
    const u=new URL(request.url);
    return u.pathname.startsWith("/api/")?json("Session expired. Sign in again.",401):redirect("/auth/login?next="+encodeURIComponent(u.pathname+u.search));
  }};
}
