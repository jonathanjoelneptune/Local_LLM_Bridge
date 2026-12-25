// Windows desktop owner. No listening port, remote shell or arbitrary repository input.
import {fork,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {storage,pending} from './state.mjs';
import {environment,occupied} from './desktop.mjs';
import {install,move,proposal} from './releases.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const home=resolve(process.env.HELLO_ME_DIR||join(root,'..','hello-me'));
const dirs=[home,root];
async function startup(){
  const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const code=`$ErrorActionPreference='Stop'
  $file=Join-Path ([Environment]::GetFolderPath('Startup')) 'Hello Me Supervisor.lnk'
  $shell=New-Object -ComObject WScript.Shell
  $link=$shell.CreateShortcut($file)
  if(Test-Path -LiteralPath $file){
    if($link.TargetPath -ne $env:BRIDGE_START){throw 'Shortcut already in use'}
    Remove-Item -LiteralPath $file
    Write-Output 'Windows sign-in startup OFF'
  }else{
    $link.TargetPath=$env:BRIDGE_START
    $link.WorkingDirectory=$env:BRIDGE_ROOT
    $link.WindowStyle=7
    $link.Save()
    Write-Output 'Windows sign-in startup ON'
  }`;
  const {stdout}=await promisify(execFile)(ps,['-NoProfile','-NonInteractive','-Command',code],
    {env:{...environment(process.env),BRIDGE_ROOT:root,BRIDGE_START:join(root,'Start Hello Me.cmd')},windowsHide:true,timeout:15000});
  console.log(stdout.trim());
}
async function main(){
  if(process.platform!=='win32')throw Error('Windows only.');
  const dir=join(process.env.LOCALAPPDATA,'LocalLLMBridge','supervisor');
  const db=storage(dir);
  if(!process.argv.includes('--enable')&&!db.read('enabled.json')&&!db.read('transaction.json')){
    const normal=fork(join(root,'src','desktop.mjs'),[],{stdio:'inherit'});
    normal.on('exit',code=>{process.exitCode=code??1;});
    return;
  }
  const release=db.lock('supervisor.lock');
  if(!release)throw Error('Another supervisor is running.');
  process.on('exit',release);
  if(process.argv.includes('--enable'))db.write('enabled.json',{enabled:true});
  let child,ready=false,started=false,busy=false,quitting=false,down=0,revision,failedBoots=0;
  let enabled=!!db.read('enabled.json'),next=0,last='',retry=0;
  async function stop(){
    const current=child;child=null;ready=false;
    if(!current)return;
    if(current.exitCode===null&&current.signalCode===null){
      const exit=once(current,'exit');
      if(current.connected)current.send('quit');
      await Promise.race([exit,sleep(10000,null,{ref:false})]);
      if(current.exitCode===null&&current.signalCode===null)throw Error('Services are still shutting down. Updates paused.');
    }
    for(let i=0;i<20&&await occupied(8097);i++)await sleep(250);
    if(await occupied(8097))throw Error('Port 8097 is occupied. Stopped update.');
  }
  async function boot(expected){
    if(quitting)throw Error('Stopping');
    console.log('Starting managed services...');
    const c=child=fork(join(root,'src','desktop.mjs'),[],{cwd:root,stdio:['ignore','inherit','inherit','ipc'],
      env:{...process.env,LLM_COMPARE_MODEL:'',LLM_MODEL:'qwen3.5-9b',BRIDGE_STATE_DIR:dir,
        BRIDGE_EXPECT:expected||'',BRIDGE_QUIET:started?'1':''}});
    started=true;
    await new Promise((ok,fail)=>{
      const timer=setTimeout(()=>reject(),180000);
      function reject(){clearTimeout(timer);fail(Error('Startup failed. Check the launcher details above.'));}
      c.on('message',m=>{
        if(child!==c)return;
        if(m.failed||m.lost){ready=false;down=1;reject();return;}
        if(typeof m.ready!=='boolean')return;
        ready=m.ready;
        if(!ready){down=Date.now();return;}
        down=0;revision=m.revision;clearTimeout(timer);failedBoots=0;ok();
      });
      c.once('error',reject);
      c.once('exit',()=>{if(child===c){ready=false;down=1;}reject();});
    });
  }
  function dashboard(force=false){
    const save=db.read('evaluation.json'),history=db.read('history.json')||[];
    const rows=save?.jobs||[];
    const state=[ready?'READY':'OFFLINE',revision||'-','Updates '+(enabled?'ON':'OFF'),
      ...rows.map(j=>j.first+'-'+(j.first+j.count-1)+' '+j.state+' '+j.rows.length+'/'+j.count)].join(' | ');
    if(force||state!==last)console.log(state);
    last=state;
    if(force){
      for(const j of history.slice(0,6))console.log(new Date(j.at).toLocaleString(),j.revision,j.first,j.state,j.completed+'/'+j.total);
      console.log('D Status/history   U Check release   A Toggle updates   S Toggle sign-in startup   O Open   R Retry   Q Quit');
    }
  }
  async function cycle(manual=false){
    if(busy||quitting)return;
    busy=true;
    try{
      const interrupted=db.read('transaction.json');
      if(interrupted){
        await stop();
        await move(dirs,interrupted,true);
        db.write('failed.json',interrupted.after);db.remove('transaction.json');
        console.log('Restored prior checkouts after interrupted update.');
      }
      if(enabled&&(manual||Date.now()>=next)&&!pending(db.read('evaluation.json'))){
        next=Date.now()+120000;
        try{
          const plan=await proposal(dirs);
          if(plan&&!quitting){
            if(!manual&&JSON.stringify(db.read('failed.json'))===JSON.stringify(plan.after))console.log('Faulty release held. U to retry.');
            else console.log(await install(db,plan,{stop,boot,move:(p,r)=>move(dirs,p,r)}));
          }else if(manual)console.log('No new approved release.');
        }catch(e){
          if(db.read('transaction.json'))throw e;
          console.log('Update check paused. Check clean main branches, origin access and the release file.');
        }
      }else if(manual)console.log('Automatic updates disabled or an evaluation is pending.');
      if(!ready&&(!child||down&&Date.now()-down>45000)&&Date.now()>=retry&&failedBoots<3&&!quitting){
        await stop();
        const manifest=JSON.parse(readFileSync(join(root,'release.json'),'utf8'));
        await boot(db.read('failed.json')?undefined:manifest.revision);
      }
      dashboard(manual||!last);
    }catch(e){
      console.log(e.message);failedBoots++;retry=Date.now()+30000;down=1;
      if(failedBoots>=3)console.log('Startup paused. Press R to retry.');
    }finally{busy=false;}
  }
  async function quit(){
    if(quitting)return;
    quitting=true;
    clearInterval(timer);
    console.log('Finishing any update and stopping managed services...');
    while(busy)await sleep(250);
    try{await stop();}finally{process.exit(0);}
  }
  process.on('SIGINT',quit);process.on('SIGTERM',quit);
  if(process.stdin.isTTY)process.stdin.setRawMode(true);
  process.stdin.on('data',async data=>{
    const key=data.toString().toLowerCase();
    if(key==='q'||key==='\u0003')return quit();
    if(key==='d')return dashboard(true);
    if(key==='o'&&child?.connected)return child.send('open');
    if(key==='s'){try{await startup();}catch{console.log('Could not change the Windows Startup shortcut.');}return;}
    if(busy){console.log('Please wait for the current check.');return;}
    if(key==='a'){
      enabled=!enabled;
      if(enabled)db.write('enabled.json',{enabled:true});else db.remove('enabled.json');
      console.log('Automatic updates '+(enabled?'ON':'OFF. Next launch returns to manual mode.'));
    }
    if(key==='r'){failedBoots=0;retry=0;down=1;}
    if(key==='u'||key==='r')await cycle(true);
  });
  const timer=setInterval(()=>cycle(),5000);
  console.log('Hello Me 0.2.10   |   Qwen 3.5 9B   |   D for dashboard, Q to stop');
  await cycle();
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
