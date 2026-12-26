import http from "node:http";
import {timingSafeEqual,createHash} from "node:crypto";
import {mkdirSync, statSync, createReadStream} from "node:fs";
import {resolve, dirname, extname, sep} from "node:path";
import {Readable} from "node:stream";
import {projectApi,projectApiPath} from "./project-api.mjs";
import {openProjectDb} from "./sqlite-adapter.mjs";
const password=process.env.UPLINK_PASSWORD;
if(!password || password.length<12){console.error("Set UPLINK_PASSWORD to a unique password of at least 12 characters.");process.exit(1);}
const username=process.env.UPLINK_USERNAME||"uplink";
const compare=(a,b)=>timingSafeEqual(createHash("sha256").update(a).digest(),createHash("sha256").update(b).digest());
const dbFile=process.env.UPLINK_DB||"/data/projects.sqlite";
mkdirSync(dirname(dbFile),{recursive:true});
const db=openProjectDb(dbFile), root=resolve(process.env.UPLINK_STATIC||"dist");
const mime={".html":"text/html; charset=utf-8",".js":"application/javascript",".mjs":"application/javascript",".css":"text/css",".json":"application/json",".webmanifest":"application/manifest+json",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp",".ico":"image/x-icon",".ttf":"font/ttf",".woff2":"font/woff2",".woff":"font/woff",".gz":"application/gzip",".pdf":"application/pdf"};
const server=http.createServer(async(req,res)=>{
  try{
    let supplied="";
    if(req.headers.authorization?.startsWith("Basic "))supplied=Buffer.from(req.headers.authorization.slice(6),"base64").toString();
    if(!compare(supplied,username+":"+password)){res.writeHead(401,{"WWW-Authenticate":'Basic realm="Uplink Production Planner"',"Cache-Control":"no-store"}).end("Authentication required");return;}
    // Use Origin's scheme for a reverse-proxied HTTPS request while binding host to the actual request host.
    const scheme=req.headers["x-forwarded-proto"]==="https"?"https":"http";
    const host=req.headers.host||"localhost";
    const url=new URL(req.url||"/",scheme+"://"+host);
    if(url.pathname.startsWith(projectApiPath)){
      const request=new Request(url,{method:req.method,headers:req.headers,...(["GET","HEAD"].includes(req.method)?{}:{body:Readable.toWeb(req),duplex:"half"})});
      const response=await projectApi(request,db,"selfhost-owner");
      res.writeHead(response.status,Object.fromEntries(response.headers));
      if(response.body)Readable.fromWeb(response.body).pipe(res);else res.end();
      return;
    }
    if(!["GET","HEAD"].includes(req.method)){res.writeHead(405).end();return;}
    let target=resolve(root,"."+decodeURIComponent(url.pathname));
    if(target!==root&&!target.startsWith(root+sep)){res.writeHead(404).end();return;}
    try{if(!statSync(target).isFile())target=resolve(root,"index.html");}catch{if(extname(target)){res.writeHead(404).end();return;}target=resolve(root,"index.html");}
    const info=statSync(target);
    res.writeHead(200,{"Content-Type":mime[extname(target)]||"application/octet-stream","Content-Length":info.size,"Cache-Control":url.pathname.startsWith("/assets/")?"private, max-age=31536000, immutable":"no-cache","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY"});
    if(req.method==="HEAD")res.end();else createReadStream(target).pipe(res);
  }catch(error){console.error(error.message);if(!res.headersSent)res.writeHead(500,{"Cache-Control":"no-store"});res.end("Server error");}
});
server.listen(Number(process.env.PORT||8080),"0.0.0.0",()=>console.log("Uplink planner listening"));
