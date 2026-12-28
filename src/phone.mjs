// Private Tailscale Serve backend. No vault, public listener, admin or model selection.
import {createServer} from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {localClient} from './local.mjs';
import {storage} from './state.mjs';
export const port=4187;
export const digest=s=>createHash('sha256').update(s).digest('hex');
export const hostOK=h=>typeof h==='string'&&/^[a-z0-9][a-z0-9-]{0,62}\.[a-z0-9][a-z0-9-]{0,62}\.ts\.net$/.test(h);
const exact=(o,k)=>o&&Object.keys(o).sort().join()===k;
export function gateway(db,answer,available){
 let busy=false,quota=0,until=0;
 const server=createServer({requestTimeout:10000,headersTimeout:6000,maxHeaderSize:8192},async(req,res)=>{
  const send=(code,value={})=>{
   res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','Connection':'close','X-Content-Type-Options':'nosniff'});
   res.end(JSON.stringify(value));
  };
  if(req.socket.remoteAddress!=='127.0.0.1'||req.method!=='POST'||!req.headers['tailscale-user-login']||
     req.headers.origin||req.headers['content-type']!=='application/json'||!['/pair','/check','/chat'].includes(req.url))return send(403);
  if(!/^\d+$/.test(req.headers['content-length'])||Number(req.headers['content-length'])>24000)return send(413);
  try{
   const chunks=[];
   for await(const buf of req)chunks.push(buf);
   const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   const owner=digest(req.headers['tailscale-user-login']);
   if(req.url==='/pair'){
    const invite=db.read('invite.json');
    if(!exact(data,'code')||typeof data.code!=='string'||!invite||Date.now()>=invite.expires||invite.tries>=5)return send(403);
    if(digest(data.code)!==invite.hash){db.write('invite.json',{...invite,tries:invite.tries+1});return send(403);}
    db.remove('invite.json');
    const token=randomBytes(32).toString('base64url');
    const devices=db.read('phones.json')||[];
    db.write('phones.json',[...devices.slice(-7),{owner,hash:digest(token)}]);
    return send(200,{token});
   }
   const auth=req.headers.authorization||'';
   if(!/^Bearer [A-Za-z0-9_-]{43}$/.test(auth)||!(db.read('phones.json')||[]).some(x=>x.owner===owner&&x.hash===digest(auth.slice(7))))return send(401);
   if(req.url==='/check')return send(await available()?200:503,{});
   if(!exact(data,'discovery,follow,history')||typeof data.discovery!=='string'||data.discovery.length>600||
      !Array.isArray(data.history)||data.history.length>4||(!data.follow&&data.history.length))return send(400);
   if(Date.now()>=until){quota=0;until=Date.now()+60000;}
   if(data.follow===null)delete data.history;
   if(busy||++quota>25)return send(429);
   busy=true;
   const controller=new AbortController();
   res.once('close',()=>controller.abort());
   try{
    const text=await answer(data,controller.signal);
    send(200,{text});
   }catch(e){send(e.message==='Ineligible'?422:503);}
   finally{busy=false;}
  }catch{if(!res.headersSent)send(400);}
 });
 server.maxConnections=12;
 return server;
}
export async function buildPhone(db,home,cfg,transport=fetch){
 return gateway(db,...await phoneHandlers(home,cfg,transport));
}
export async function phoneHandlers(home,cfg,transport=fetch){
 const {companionReply}=await import(pathToFileURL(join(home,'apps/intelligence/companion.mjs')));
 const model='qwen3.5-9b',client=localClient({...cfg,model,chat:false,trial:'',directPhone:true},transport);
 const config={local:{url:client.url,provider:'local',model}};
 return [(data,signal)=>companionReply({...data,area:'myself',tone:'chat',model,destination:new URL(client.url).origin},config,
  async(url,opts)=>{
   if(url!==client.url)throw Error('Invalid destination');
   const body=JSON.parse(opts.body);
   const reply=await client.complete(body.messages,opts.signal,body);
   return Response.json({choices:[{finish_reason:'stop',message:{content:reply.text}}]});
  },signal,{retry:true,fallback:false}),async()=>{try{await client.ready();return true;}catch{return false;}}];
}
export function watchPhone(dir,home,cfg){
 const db=storage(dir);
 let server,loading=false,closed=false;
 async function check(){
  if(loading||closed)return;
  loading=true;
  try{
   if(!db.read('enabled.json')?.enabled){server?.close();server=null;return;}
   if(server)return;
   const active=await buildPhone(db,home,cfg);
   if(closed)return;
   server=active;
   active.on('error',()=>{server=null;});
   active.listen(port,'127.0.0.1',()=>console.log('Phone chat ready on loopback.'));
  }catch{server=null;}finally{loading=false;}
 }
 const timer=setInterval(check,3000);timer.unref();check();
 return ()=>{closed=true;clearInterval(timer);server?.close();server?.closeAllConnections();};
}
