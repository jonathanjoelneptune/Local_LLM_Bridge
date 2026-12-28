import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join,dirname,resolve,isAbsolute,delimiter} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {randomBytes} from 'node:crypto';
import {settings} from './local.mjs';
import {phoneHandlers} from './phone.mjs';
import {webGateway} from './web-gateway.mjs';
import {readAstraKey} from './astra-key.mjs';
import {askAstra} from './astra.mjs';

const port=4188;
const root=fileURLToPath(new URL('../',import.meta.url));
export const quickHost=text=>text.match(/https:\/\/([a-z0-9-]{1,63}\.trycloudflare\.com)(?=[\s|/"])/)?.[1];
function executable(){
 const paths=(process.env.PATH||'').split(delimiter).filter(isAbsolute);
 for(const dir of paths){
  const file=join(dir,process.platform==='win32'?'cloudflared.exe':'cloudflared');
  if(existsSync(file))return file;
 }
}
function display(code){
 console.clear();
 console.log('Hello, me. | Temporary web chat | Keep this window open.\n');
 console.log('Scan as TEXT with the phone camera. Copy the whole line privately.');
 try{
  const qr=createRequire(import.meta.url)(join(dirname(process.execPath),'node_modules','npm','node_modules','qrcode-terminal'));
  qr.generate(code,{small:true});
 }catch{}
 console.log(code);
 console.log('\nSingle use. Expires in 10 minutes. Do not share this line or screenshot.');
 console.log('Settings > Live companion chat > Connect home PC. Paste the whole line.');
 console.log('If already paired, disconnect first. Clear clipboard history after pairing.');
}
export async function probe(host,transport=fetch,report=()=>{}){
 // Deliberately unknown credential. No secret or real message goes through this check.
 const packet=[16,12,32].map(n=>randomBytes(n).toString('base64url')).join('.');
 const res=await transport('https://'+host+'/v1',{method:'POST',redirect:'error',signal:AbortSignal.timeout(3500),
  headers:{'Content-Type':'application/json'},body:JSON.stringify({packet})});
 await res.body?.cancel();
 const type=res.headers.get('content-type')?.split(';')[0];
 const ok=res.status===401&&type==='application/json';
 report(ok?'OK':'HTTP '+res.status+(type==='application/json'?' from gateway':' from network'));
 return ok;
}
export async function webChatReadiness(available,readKey=readAstraKey){
 if(await available())return 'Qwen available.';
 if(await readKey())return 'Astra configured. Qwen chat unavailable.';
 throw Error('Start LM Studio and load qwen3.5-9b, or run Set up Astra.cmd for Astra only.');
}
async function main(){
 const exe=executable();
 if(!exe)throw Error('Install Cloudflare.cloudflared, then open a fresh terminal.');
 const home=resolve(process.env.HELLO_ME_DIR||join(root,'..','hello-me'));
 let answer,available;
 try{[answer,available]=await phoneHandlers(home,settings());}
 catch{throw Error('Check the adjacent hello-me checkout, HELLO_ME_DIR and LM Studio settings.');}
 const readiness=await webChatReadiness(available);
 const help=()=>console.log('P = fresh code, D = diagnostics, L = list, R 1 = revoke phone 1, Q = stop. Press Enter after each command.');
 const gateway=webGateway(answer,available,msg=>{console.clear();console.log(msg+'. Try Check connection on the phone.');help();},Date.now,askAstra);
 let child,rl,closed=false,timer;
 function stop(error){
  if(closed)return;
  closed=true;
  if(error){console.error(error);process.exitCode=1;}
  clearTimeout(timer);
  rl?.close();
  gateway.server.close();
  gateway.server.closeAllConnections();
  if(child&&child.exitCode===null)child.kill();
 }
 process.once('SIGINT',()=>stop());
 process.once('SIGTERM',()=>stop());
 process.once('exit',()=>{if(child&&child.exitCode===null&&!child.killed)child.kill();});
 gateway.server.on('error',()=>stop('Cannot bind loopback port 4188. Close the other web chat window first.'));
 gateway.server.listen(port,'127.0.0.1');
 try{await once(gateway.server,'listening');}catch{return;}
 console.log(readiness+' Starting a temporary Cloudflare Tunnel to the chat gateway...');
 // The child gets no model, developer tunnel or signing credentials.
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(PATH|TEMP|TMP|HOME|SYSTEMROOT|WINDIR|USERPROFILE|LOCALAPPDATA|APPDATA|PROGRAMDATA|PROGRAMFILES|SYSTEMDRIVE)$/i.test(k)));
 child=spawn(exe,['tunnel','--protocol','http2','--url','http://127.0.0.1:'+port],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
 child.on('error',()=>stop('Could not launch cloudflared. Check its installation.'));
 child.on('exit',()=>stop('Cloudflare Tunnel ended. Run Start Web Chat again to get a new code.'));
 timer=setTimeout(()=>stop('Tunnel timed out. Check cloudflared, its configuration, firewall and internet access.'),90000);
 let started=false,registered=false,lastError='';
 async function ready(host){
  gateway.configure(host);
  clearTimeout(timer);
  let last='';
  function report(value){
   if(value!==last&&value!=='OK')console.log('PC route check: '+value);
   last=value;
  }
  async function check(){
   return probe(host,fetch,report).catch(e=>{
    const reason=e.cause?.code||e.name;
    report(/^[A-Za-z0-9_]+$/.test(reason)?reason:'Network error');
    return false;
   });
  }
  function phoneTest(){
   console.log('Tunnel registration seen: '+(registered?'yes':'no')+'.');
   console.log('On mobile data, open this public test URL (no code needed):');
   console.log('https://'+host+'/ready');
   console.log('If it says Route ready, press P then Enter. C rechecks from this PC.');
  }
  console.log('Checking the public route...');
  for(let i=0;!closed&&i<7;i++){
   if(await check()){
    if(closed)return;
    clearTimeout(timer);
    display(gateway.issue());break;
   }
   await wait(1500,undefined,{ref:false});
  }
  if(closed)return;
  if(last!=='OK')phoneTest();
  help();
    rl=createInterface({input:process.stdin,output:process.stdout});
    rl.on('close',()=>stop());
    rl.on('SIGINT',()=>stop());
    rl.on('line',line=>{
     const cmd=line.trim().toLowerCase();
     if(cmd==='q')return stop();
     if(cmd==='d'){
      console.log(gateway.diagnostics());
      return;
     }
     if(cmd==='c'){
      check().then(ok=>{if(ok)console.log('PC route verified. Press P then Enter.');else phoneTest();});
      return;
     }
     if(cmd==='p'){
      if(gateway.list().length>=8)console.log('Revoke a phone first.');
      else display(gateway.issue());
     }else if(cmd==='l')console.log('Paired phones:',gateway.list().join(', ')||'none');
     else if(/^r +\d+$/.test(cmd))console.log(gateway.revoke(Number(cmd.slice(1)))?'Revoked.':'Unknown phone.');
     help();
    });

 }
 for(const stream of [child.stdout,child.stderr]){
  const lines=createInterface({input:stream});
  lines.on('line',line=>{
   if(/Registered tunnel connection/i.test(line)&&!registered){
    registered=true;console.log('Cloudflare tunnel registered.');
   }
   if(/ ERR |level=error/.test(line)){
    const hint=/certificate|x509/i.test(line)?'TLS certificate':/lookup|dns/i.test(line)?'DNS':/origin service/i.test(line)?'loopback gateway':/edge|connection|timeout/i.test(line)?'edge connection':'connector';
    if(lastError!==hint){lastError=hint;console.log('Cloudflare issue: '+hint);}
   }
   const host=quickHost(line+' ');
   if(!started&&host){started=true;ready(host).catch(()=>stop('Could not prepare pairing.'));}
  });
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{
 console.error(e.message);process.exitCode=1;
});
