// One foreground launcher. Tunnel secrets are never passed on a command line.
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {settings} from './local.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const windows=process.platform==='win32';
const exe=process.env.TUNNEL_CLIENT_EXE||(windows?resolve(root,'../TunnelClient/tunnel-client.exe'):'tunnel-client');
function run(file,args,env,preflight=false){
  return new Promise((ok,fail)=>{
    const child=spawn(file,args,{env,stdio:preflight?['ignore','inherit','inherit']:'inherit',cwd:root,shell:false,timeout:preflight?20000:0});
    child.on('error',()=>fail(Error('Could not start '+file)));
    child.on('exit',(code,signal)=>code===0?ok():fail(Error(preflight&&signal?'Preflight timed out or was interrupted.':'Command stopped with status '+(code??signal))));
  });
}
async function ask(prompt,secret=false){
  if(!process.stdin.isTTY)throw Error('Use an interactive terminal.');
  const output=secret?new Writable({write(chunk,encoding,done){done();}}):process.stdout;
  const input=createInterface({input:process.stdin,output,terminal:true,historySize:0});
  try{
    if(secret)process.stdout.write(prompt);
    return (await input.question(secret?'':prompt)).trim();
  }finally{input.close();if(secret)console.log();}
}
async function connect(){
  const server=resolve(root,'src/server.mjs').replaceAll('\\','/');
  if(!/^[A-Za-z0-9_./:-]+$/.test(server))throw Error('Use a simple bridge path without spaces, e.g. E:/Projects/Local_LLM_Bridge');
  const native=process.argv.includes('--from-powershell');
  const providedId=process.env.BRIDGE_LAUNCH_ID;
  const providedKey=process.env.BRIDGE_LAUNCH_KEY;
  delete process.env.BRIDGE_LAUNCH_ID;
  delete process.env.BRIDGE_LAUNCH_KEY;
  const env={...process.env};
  for(const k of Object.keys(env)){
    if(/^(MCP_|CONTROL_PLANE_|TUNNEL_CLIENT_|OPENAI_|HEALTH_|BRIDGE_CHAT$|HELLO_ME_DIR$)/i.test(k))delete env[k];
  }
  if(process.argv.includes('--hello-me'))env.HELLO_ME_DIR=resolve(process.env.HELLO_ME_DIR||resolve(root,'../hello-me'));
  if(process.argv.includes('--chat'))env.BRIDGE_CHAT='1';
  if(Number(process.versions.node.split('.')[0])<22)throw Error('Install Node.js 22 or newer.');
  if(env.HELLO_ME_DIR&& !/^[A-Za-z0-9_./:-]+$/.test(env.HELLO_ME_DIR.replaceAll('\\','/')))throw Error('Use a simple suite path without spaces.');
  const cfg=settings(env);
  console.log('Model:',cfg.model,'Chat enabled:',cfg.chat,'Suite:',env.HELLO_ME_DIR||'disabled');
  await run(process.execPath,[server,'--doctor'],env,true);
  if(process.argv.includes('--check'))return;
  if(windows&&!existsSync(exe))throw Error('Set TUNNEL_CLIENT_EXE to your tunnel-client.exe path.');
  console.log(native?'Preflight passed. Checking the tunnel.':'Preflight passed. Enter the tunnel ID first.');
  const tunnel=native?(providedId||''):await ask('Dedicated Local LLM tunnel ID: ');
  if(!/^tunnel_[a-zA-Z0-9_-]+$/.test(tunnel))throw Error('Invalid tunnel ID.');
  const key=native?(providedKey||''):await ask('Runtime API key (hidden): ',true);
  if(!key||/\s/.test(key))throw Error('Invalid runtime key.');
  Object.assign(env,{CONTROL_PLANE_TUNNEL_ID:tunnel,CONTROL_PLANE_API_KEY:key,
    MCP_COMMAND:'node '+server+(env.HELLO_ME_DIR?' --suite-dir='+env.HELLO_ME_DIR.replaceAll('\\','/'):'')+(cfg.chat?' --chat':''),MCP_STDIO_SEND_INITIALIZED_NOTIFICATION:'true',
    HEALTH_LISTEN_ADDR:'127.0.0.1:8097'});
  await run(exe,['doctor','--explain'],env);
  console.log('Starting tunnel. Leave this window open. Press Ctrl+C to stop.');
  await run(exe,['run'],env);
}
connect().catch(e=>{console.error(e.message);process.exitCode=1;});
