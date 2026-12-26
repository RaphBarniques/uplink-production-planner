import {projectApi, projectApiPath} from "./project-api.mjs";
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname.startsWith(projectApiPath))return projectApi(request,env.DB,request.headers.get("oai-authenticated-user-id"));
    if(!env.ASSETS)return new Response("Application assets unavailable.",{status:503});
    return env.ASSETS.fetch(request);
  }
};
