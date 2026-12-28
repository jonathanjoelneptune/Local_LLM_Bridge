// The key moves from Windows PowerShell to the gateway over a private pipe.
// No cache. Removing or rotating the local key applies to the next request.
import {execFile} from 'node:child_process';
import {win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const script=fileURLToPath(new URL('./astra-key.ps1',import.meta.url));
const runPowerShell=promisify(execFile);
export async function readAstraKey({platform=process.platform,env=process.env,run=runPowerShell}={}){
 if(platform!=='win32'||!env.SystemRoot||!win32.isAbsolute(env.SystemRoot))return '';
 const exe=win32.join(env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const args=['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',script,'-Action','Read'];
 const childEnv=Object.fromEntries(Object.entries(env).filter(([name])=>/^(SystemRoot|WINDIR|USERPROFILE|LOCALAPPDATA|APPDATA|ProgramFiles|ProgramData|TEMP|TMP)$/i.test(name)));
 try{
  const {stdout}=await run(exe,args,{env:childEnv,windowsHide:true,timeout:5000,maxBuffer:1024});
  return /^sk-[A-Za-z0-9_-]{20,500}$/.test(stdout)?stdout:'';
 }catch{return '';}
}
