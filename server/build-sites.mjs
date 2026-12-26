import {mkdir, readdir, rename, cp, writeFile, readFile} from "node:fs/promises";
// Vite builds the client normally; publish the existing SPA alongside the Worker.
await mkdir("dist/client",{recursive:true});
for(const entry of await readdir("dist"))if(entry!=="client"&&entry!=="server"&&entry!==".openai")await rename("dist/"+entry,"dist/client/"+entry);
await mkdir("dist/server",{recursive:true});
await cp("server/site-worker.mjs","dist/server/index.js");
await cp("server/project-api.mjs","dist/server/project-api.mjs");
await writeFile("dist/server/wrangler.json",JSON.stringify({
  name:"uplink-production-planner",main:"index.js",compatibility_date:"2026-05-15",
  assets:{directory:"../client",binding:"ASSETS",not_found_handling:"single-page-application",run_worker_first:true},
  d1_databases:[{binding:"DB",database_name:"uplink-projects",database_id:"00000000-0000-4000-8000-000000000000"}]
},null,2));
await mkdir("dist/.openai",{recursive:true});
await writeFile("dist/.openai/hosting.json",await readFile(".openai/hosting.json"));
