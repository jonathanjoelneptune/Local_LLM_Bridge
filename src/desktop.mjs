import {watchPhone} from './phone.mjs';
// Windows one-click supervisor. No web control endpoint or saved key in the checkout.
import {spawn,execFile} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {createConnection} from 'node:net';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import {settings,localClient} from './local.mjs';
import {credentials} from './windows.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const local=port=>'http://127.0.0.1:'+port;
export const previews=['studio','vault','releases','mobile'];
const safePath=p=>/^[A-Za-z0-9_./:-]+$/.test(p);
const plain=p=>p.replaceAll('\\','/');
const alive=c=>!!c&&c.exitCode===null&&c.signalCode===null&&!c.killed;
const run=promisify(execFile);
async function unattended(bin,args,options){
  const task=run(bin,args,options);
  task.child.stdin?.end();
  return task;
}

export function environment(source){
  return Object.fromEntries(Object.entries(source).filter(([k])=>
    !/^(?:CONTROL_PLANE_|MCP_|HEALTH_|TUNNEL_CLIENT_|OPENAI_|BRIDGE_|LLM_TOKEN$|NODE_OPTIONS$|HELLO_ME_OPENAI_)/i.test(k)));
}
export function tunnelEnv(base,home,server,{id,key},token){
  if(!safePath(plain(home))||!safePath(plain(server)))throw Error('Use checkout paths without spaces.');
  if(!/^tunnel_[A-Za-z0-9_-]+$/.test(id)||typeof key!=='string'||!/^\S{12,}$/.test(key))throw Error('Press C to reset the tunnel ID and runtime key.');
  return {...environment(base),CONTROL_PLANE_TUNNEL_ID:id,CONTROL_PLANE_API_KEY:key,
    MCP_COMMAND:'node '+plain(server)+' --suite-dir='+plain(home)+' --chat',
    MCP_STDIO_SEND_INITIALIZED_NOTIFICATION:'true',HEALTH_LISTEN_ADDR:'127.0.0.1:8097',
    ...(token?{LLM_TOKEN:token}:{})};
}
export function occupied(port){
  return new Promise(done=>{
    const socket=createConnection({host:'127.0.0.1',port});
    const finish=value=>{socket.destroy();done(value);};
    socket.setTimeout(1500,()=>finish(true));
    socket.once('connect',()=>finish(true)).once('error',e=>finish(e.code!=='ECONNREFUSED'));
  });
}
async function until(fn,ms){
  const end=Date.now()+ms;
  do {if(await fn())return true;await delay(350);}while(Date.now()<end);
  return false;
}
async function http(url,expected){
  try{
    const res=await fetch(url,{signal:AbortSignal.timeout(1800),redirect:'error'});
    if(expected===undefined){await res.body?.cancel();return res.ok;}
    return res.ok&&(await res.text()).replaceAll('\r\n','\n').trim()===expected;
  }catch{return false;}
}
export async function preview(home,app,port,env,launch){
  const folder=join(home,'apps',app),url=local(port)+'/';
  const html=readFileSync(join(folder,'index.html'),'utf8').replaceAll('\r\n','\n').trim();
  if(await occupied(port)){
    if(await http(url,html))return 'already running';
    throw Error('Port '+port+' is in use. Left that process alone.');
  }
  const c=launch(process.execPath,[join(folder,'server.mjs')],home,{...env,PORT:String(port)},app);
  if(!await until(async()=>!alive(c)||await http(url,html),15000)||!alive(c))
    throw Error('Could not verify '+url+' Check your Hello Me checkout.');
  return 'started';
}

export async function modelReady(client,port,model,cli){
  async function advertised(){try{return (await client.models()).includes(model);}catch{return false;}}
  if(await advertised())return;
  if(!await occupied(port)){
    await cli(['daemon','up']);
    await cli(['server','start','--bind','127.0.0.1','--port',String(port)]);
    if(!await until(()=>occupied(port),10000))throw Error('Start LM Studio Local Server on '+port+', then press R.');
  }
  if(await advertised())return;
  try{await client.models();}catch{throw Error('Check LM Studio access and port '+port+', then press R.');}
  await cli(['load',model,'--identifier',model]);
  if(!await until(advertised,10000))throw Error('Load '+model+' in LM Studio, then press R.');
}

async function main(){
  const [major,minor]=process.versions.node.split('.').map(Number);
  if(process.platform!=='win32'||major<22||(major===22&&minor<13))throw Error('Use Windows with Node.js 22.13 or later.');
  const home=resolve(process.env.HELLO_ME_DIR||join(root,'..','hello-me'));
  const exe=resolve(process.env.TUNNEL_CLIENT_EXE||join(root,'..','TunnelClient','tunnel-client.exe'));
  const server=join(root,'src','server.mjs'),cfg=settings(),port=new URL(cfg.base).port||'80';
  const env={...environment(process.env),HELLO_ME_LOCAL_AI_MODEL:cfg.model,HELLO_ME_LOCAL_AI_PORT:port};
  const managed=!!process.send&&!!process.env.BRIDGE_STATE_DIR;
  const stopPhone=watchPhone(join(process.env.LOCALAPPDATA,'LocalLLMBridge','phone'),home,cfg);
  const notify=message=>{if(managed&&process.connected)process.send(message);};
  const children=new Set();
  let stopping=false,busy=false,tunnel,opened=false,ready=false,monitor;
  function launch(file,args,cwd,vars,label){
    if(stopping)throw Error('Stopping');
    const c=spawn(file,args,{cwd,env:vars,windowsHide:true,stdio:'ignore',shell:false});
    children.add(c);
    c.once('error',()=>console.log('Could not open '+label+'.'));
    c.once('close',code=>{
      children.delete(c);
      if(!stopping&&!c.killed)notify({lost:label});
      if(!stopping&&!c.killed)console.log(label+' stopped ('+code+'). Press R to retry.');
    });
    return c;
  }
  function stop(){
    if(stopping)return;
    stopping=true;
    stopPhone();
    clearInterval(monitor);
    for(const c of children)if(alive(c))c.kill();
    if(managed&&process.connected)process.disconnect();
    process.stdin.pause();
    if(process.stdin.isTTY)process.stdin.setRawMode(false);
    console.log('Stopped launcher services. Existing services and LM Studio were left alone.');
    setTimeout(()=>process.exit(0),1200).unref();
  }
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  function open(){
    spawn(join(process.env.SystemRoot,'explorer.exe'),[local(4176)+'/'],{stdio:'ignore',env})
      .on('error',()=>console.log('Open '+local(4176)+' in your browser.'));
  }
  async function cli(args){
    const usual=join(process.env.USERPROFILE,'.lmstudio','bin','lms.exe');
    const bin=process.env.LMS_EXE||(existsSync(usual)?usual:'lms.exe');
    console.log('LM Studio: '+args.join(' '));
    try{await unattended(bin,args,{env,windowsHide:true,timeout:120000,maxBuffer:1048576});}
    catch{console.log('Could not confirm the CLI operation. Checking LM Studio directly.');}
  }
  async function start(edit=false){
    if(busy||stopping)return;
    busy=true;
    try{
      console.log('\nHello Me    |    Local services\n');
      if(!existsSync(join(home,'apps','mobile','server.mjs')))throw Error('Cannot find Hello Me at '+home+'. Set HELLO_ME_DIR to the checkout.');
      await Promise.all(previews.map(async(app,i)=>{
        const port=4173+i;
        try{
          const state=await preview(home,app,port,env,launch);
          if(managed&&state!=='started')throw Error('Existing service left alone.');
          console.log(app.padEnd(10),local(port),state);
          if(i===3&&!opened&&!stopping&&!process.env.BRIDGE_QUIET){opened=true;open();}
        }catch(e){if(managed)throw e;console.log(app+' unavailable: '+e.message);}
      }));
      if(alive(tunnel)){
        console.log('This launcher already has a tunnel. Quit before changing credentials.');
        return;
      }
      if(await occupied(8097)){
        if(managed)throw Error('Port 8097 is already occupied.');
        const ok=await http(local(8097)+'/readyz');
        console.log(ok?'Port 8097 already reports ready. No duplicate tunnel started.':'Port 8097 is occupied but not ready. Close the old bridge, then press R.');
        return;
      }
      if(stopping)return;
      if(!existsSync(exe))throw Error('Cannot find '+exe+'. Set TUNNEL_CLIENT_EXE to the installed tunnel client.');
      if(!safePath(plain(home))||!safePath(plain(server)))throw Error('Use project paths without spaces.');
      let auth;
      try{auth=await credentials(root,edit);}
      catch{throw Error('Windows could not open the saved connection. Press C to set it up again.');}
      if(!auth&&managed)throw Error('Complete setup in Start Hello Me first.');
      if(!auth){console.log('Previews only. Press C to connect.');return;}
      if(stopping)return;
      await modelReady(localClient(cfg),Number(port),cfg.model,cli);
      let check;
      try{
        const p=await run(process.execPath,[server,'--doctor','--chat','--suite-dir='+plain(home)],
          {cwd:root,env:{...env,...(cfg.token?{LLM_TOKEN:cfg.token}:{})},timeout:22000,windowsHide:true});
        check=JSON.parse(p.stdout);
      }catch{throw Error('Bridge check failed. Check the model and Hello Me folder, then press R.');}
      if(![100,200,300,400].includes(check.scenarios)||!check.suite_revision||!check.model_available||!check.chat_enabled)
        throw Error('Expected a compatible Hello Me suite and chat. Update both checkouts and retry.');
      console.log('Model     ',check.model,' | '+check.scenarios+' scenarios | revision',check.suite_revision);
      if(stopping)return;
      const vars=tunnelEnv(env,home,server,auth,cfg.token);
      if(managed){
        if(check.model!=='qwen3.5-9b'||check.scenarios!==400||check.comparison_model||
          (process.env.BRIDGE_EXPECT&&check.suite_revision!==process.env.BRIDGE_EXPECT))throw Error('Expected release, suite or model mismatch.');
        vars.MCP_COMMAND+=' --managed';
      }
      if(process.argv.includes('--compare')){
        const other=(await localClient(cfg).models()).filter(m=>m!==cfg.model&&!/embed|cloud|rerank/i.test(m));
        const compare=cfg.compare||(other.length===1?other[0]:null);
        if(!compare||!other.includes(compare))throw Error('Select one other local chat model with LLM_COMPARE_MODEL, then restart.');
        vars.LLM_COMPARE_MODEL=compare;
        console.log('Comparison model:',compare,'(fictional batches only)');
      }
      auth=null;
      try{await unattended(exe,['doctor','--explain'],{cwd:root,env:vars,timeout:30000,windowsHide:true});}
      catch(e){
        const failed=[...String(e.stdout||'').matchAll(/^CHECK\s+([a-z_]+)\s+FAIL/gmi)].map(m=>m[1]);
        throw Error('Tunnel check failed'+(failed.length?' ('+failed.join(', ')+')':'')+'. Check network or press C to replace credentials.');
      }
      tunnel=launch(exe,['run'],root,vars,'Tunnel');
      delete vars.CONTROL_PLANE_API_KEY;
      ready=false;
      clearInterval(monitor);
      const checkReady=async()=>{
        const now=alive(tunnel)&&await http(local(8097)+'/readyz');
        if(stopping)return;
        if(now!==ready)console.log(now?'READY    Tunnel connected. Keep this window open.':'Tunnel disconnected. Waiting for reconnection.');
        if(now!==ready)notify({ready:now,revision:check.suite_revision,model:check.model});
        ready=now;
      };
      console.log('Connecting the tunnel...');
      await checkReady();
      monitor=setInterval(checkReady,3000);
    }catch(e){console.log(e.message);notify({failed:true});}
    finally{busy=false;if(!stopping&&!managed)console.log('\nO  Open app    R  Retry    C  Connection setup    Q  Stop and quit\n');}
  }
  if(managed){
    process.on('disconnect',stop);
    process.on('message',m=>{if(m==='quit')stop();if(m==='open')open();});
    return start();
  }
  if(process.stdin.isTTY)process.stdin.setRawMode(true);
  process.stdin.on('data',buf=>{
    const k=buf.toString().toLowerCase();
    if(k==='q'||k==='\u0003')stop();
    else if(k==='o'&&opened)open();
    else if(k==='r'||k==='c')void start(k==='c');
  });
  await start();
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
  main().catch(e=>{console.error(e.message);process.exitCode=1;});
