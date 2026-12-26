import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {randomInt} from 'node:crypto';
import {createRequire} from 'node:module';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {storage} from './state.mjs';
import {port,digest,hostOK} from './phone.mjs';
const backend='http://127.0.0.1:'+port;
export function inspectServe(config,host){
 if(!hostOK(host)||!config||typeof config!=='object')throw Error('Check Tailscale DNS.');
 const addr=host+':8443',web=config.Web?.[addr];
 if(config.AllowFunnel?.[addr])throw Error('Port 8443 is public. Do not use Funnel.');
 if(!config.TCP?.['8443']&&!web)return false;
 if(config.TCP?.['8443']?.HTTPS!==true||web?.Handlers?.['/']?.Proxy!==backend||Object.keys(web.Handlers).length!==1)
  throw Error('Tailscale port 8443 is already in use. Left it unchanged.');
 return true;
}
async function main(){
 const db=storage(join(process.env.LOCALAPPDATA,'LocalLLMBridge','phone'));
 const stop=process.argv.includes('--stop');
 if(stop){db.remove('phones.json');db.remove('invite.json');db.remove('enabled.json');console.log('All phone access revoked.');}
 const exe=join(process.env.ProgramFiles,'Tailscale','tailscale.exe');
 if(!existsSync(exe))throw Error('Install Tailscale for Windows and sign in first. https://tailscale.com/download/windows');
 const run=async(...args)=>JSON.parse((await promisify(execFile)(exe,args,{timeout:12000,windowsHide:true})).stdout);
 const state=await run('status','--json');
 const host=state.Self?.DNSName?.toLowerCase().replace(/\.$/,'');
 if(state.BackendState!=='Running'||!hostOK(host))throw Error('Connect Tailscale and enable MagicDNS.');
 const status=async()=>inspectServe(await run('serve','status','--json'),host);
 const present=await status();
 if(stop&&!present)return;
 if(stop||!present){
  console.log(stop?'Removing the chat route.':'Creating a private HTTPS route. If Tailscale offers a link, enable Serve there.');
  await new Promise((ok,bad)=>{
   const p=spawn(exe,['serve','--bg','--https=8443',...(stop?['off']:[backend])],{stdio:'inherit'});
   p.once('error',bad);p.once('exit',code=>code===0?ok():bad(Error('Tailscale Serve setup did not complete.')));
  });
 }
 if(stop)return;
 if(!await status())throw Error('Could not verify the private Serve route.');
 db.write('enabled.json',{enabled:true});
 let ready=false;
 for(let i=0;i<8;i++){
  await wait(700);
  try{const res=await fetch(backend+'/check',{method:'POST',headers:{'Content-Type':'application/json','Tailscale-User-Login':'probe'},body:'{}',signal:AbortSignal.timeout(1000),redirect:'error'});if(res.status===401){ready=true;break;}}catch{}
 }
 if(!ready)throw Error('Start Hello Me and keep it open, then run Pair Android again.');
 const code=String(randomInt(1e10)).padStart(10,'0'),expires=Date.now()+600000;
 db.write('invite.json',{hash:digest(code),tries:0,expires});
 const value=host+'#'+code;
 // Use the offline QR encoder bundled with npm when available. No web QR service.
 try{
  const qr=createRequire(import.meta.url)(join(dirname(process.execPath),'node_modules','npm','node_modules','qrcode-terminal'));
  console.log('Scan this as TEXT with your Android camera, then copy and paste into Hello, me.');
  qr.generate('HelloMe '+value,{small:true});
 }catch{}
 console.log('\nOn Android, open Hello, me. > Settings > Connect home PC.\nType this line or transfer it privately and paste once.\n\n  '+value+'\n\nSingle use. Expires in 10 minutes. Keep it private.\nKeep Start Hello Me and Tailscale running. This window can close.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{
 console.error(e.code?'Check the Tailscale app, login and Serve permissions.':e.message);process.exitCode=1;
});
