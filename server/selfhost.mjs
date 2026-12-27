import {crewApi,crewApiPath,crewLinksApi} from "./crew-api.mjs";
import http from "node:http";
import {mkdirSync, statSync, createReadStream, readFileSync} from "node:fs";
import {resolve, dirname, extname, sep} from "node:path";
import {Readable} from "node:stream";
import {projectApi,projectApiPath} from "./project-api.mjs";
import {openProjectDb} from "./sqlite-adapter.mjs";
import {createAuth} from "./selfhost-auth.mjs";
const password=process.env.UPLINK_PASSWORD_FILE?readFileSync(process.env.UPLINK_PASSWORD_FILE,"utf8").replace(/\r?\n$/,""):process.env.UPLINK_PASSWORD;
const auth=createAuth({username:process.env.UPLINK_USERNAME||"uplink",password,publicOrigin:process.env.UPLINK_PUBLIC_ORIGIN});
const dbFile=process.env.UPLINK_DB||"/data/projects.sqlite";
mkdirSync(dirname(dbFile),{recursive:true});
const db=openProjectDb(dbFile), root=resolve(process.env.UPLINK_STATIC||"dist");
if(!statSync(resolve(root,"index.html")).isFile())throw new Error("Built application is missing.");
const mime={".html":"text/html; charset=utf-8",".js":"application/javascript",".mjs":"application/javascript",".css":"text/css",".json":"application/json",".webmanifest":"application/manifest+json",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp",".ico":"image/x-icon",".ttf":"font/ttf",".woff2":"font/woff2",".woff":"font/woff",".gz":"application/gzip",".pdf":"application/pdf",".zip":"application/zip"};
const send=(response,res)=>{
  res.writeHead(response.status,Object.fromEntries(response.headers));
  if(response.body)Readable.fromWeb(response.body).pipe(res);else res.end();
};
const server=http.createServer(async(req,res)=>{
  try{
    // A configured public origin is independent of untrusted forwarded headers.
    const host=req.headers.host||"localhost",origin=auth.origin||"http://"+host;
    const url=new URL(req.url||"/",origin);
    if(url.origin!==origin){res.writeHead(400).end("Invalid request target");return;}
    if(url.pathname==="/healthz"&&req.method==="GET"){res.writeHead(200,{"Content-Type":"text/plain","Cache-Control":"no-store"}).end("ok");return;}
    const request=new Request(url,{method:req.method,headers:req.headers,...(["GET","HEAD"].includes(req.method)?{}:{body:Readable.toWeb(req),duplex:"half"})});
    const authResponse=await auth.handle(request);
    if(authResponse){send(authResponse,res);return;}
    if(url.pathname==="/api/uplink/runtime"&&req.method==="GET"){send(Response.json({mode:"selfhost",authenticated:auth.authenticated(request)},{headers:{"Cache-Control":"no-store"}}),res);return;}
    // The public app is a standalone document with no private app assets or credentials.
    if(url.pathname===crewApiPath){send(await crewApi(request,db),res);return;}
    if(url.pathname==="/crew"&&["GET","HEAD"].includes(req.method)){
      const html=readFileSync(resolve(root,"crew.html"));
      res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});res.end(req.method==="HEAD"?undefined:html);return;
    }
    if(!auth.authenticated(request)){send(auth.requireLogin(request),res);return;}
    if(url.pathname.startsWith(projectApiPath)){send(await projectApi(request,db,"selfhost-owner",crewLinksApi),res);return;}
    if(!["GET","HEAD"].includes(req.method)){res.writeHead(405).end();return;}
    let target=resolve(root,"."+decodeURIComponent(url.pathname));
    if(target!==root&&!target.startsWith(root+sep)){res.writeHead(404).end();return;}
    try{if(!statSync(target).isFile())target=resolve(root,"index.html");}catch{if(extname(target)||url.pathname.startsWith("/api/")||url.pathname.startsWith("/auth/")){res.writeHead(404).end();return;}target=resolve(root,"index.html");}
    const info=statSync(target);
    res.writeHead(200,{"Content-Type":mime[extname(target)]||"application/octet-stream","Content-Length":info.size,"Cache-Control":url.pathname.startsWith("/assets/")?"private, max-age=31536000, immutable":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"same-origin"});
    if(req.method==="HEAD")res.end();else createReadStream(target).pipe(res);
  }catch(error){console.error(error.message);if(!res.headersSent)res.writeHead(500,{"Cache-Control":"no-store"});res.end("Server error");}
});
server.requestTimeout=30000;
server.listen(Number(process.env.PORT||8080),"0.0.0.0",()=>console.log("Uplink planner listening on "+server.address().port));
const stop=()=>server.close(()=>{db.close();process.exit(0);});
process.on("SIGTERM",stop);process.on("SIGINT",stop);
