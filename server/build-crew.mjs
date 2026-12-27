import {build} from "esbuild";
import {mkdir,readFile,writeFile} from "node:fs/promises";
await build({entryPoints:["src/crewServerEngine.ts"],bundle:true,platform:"node",format:"esm",target:"node24",outfile:"server/crew-engine.generated.mjs",minify:true});
if(process.argv.includes("--engine-only"))process.exit(0);
await mkdir("dist",{recursive:true});
const buildResult=await build({entryPoints:["src/crewPage.ts"],bundle:true,platform:"browser",format:"iife",target:"es2022",minify:true,write:false});
const js=buildResult.outputFiles[0].text.replace(/<\/script/gi,"<\\/script");
const css=await readFile("src/crewPage.css","utf8");
await writeFile("dist/crew.html",'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow"><title>Uplink · Crew checklist</title><style>'+css+'</style></head><body><main id="crew"></main><script>'+js+'</script></body></html>');
