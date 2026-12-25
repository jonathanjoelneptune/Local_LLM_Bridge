import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve} from 'node:path';
import {environment} from './desktop.mjs';
import {pending} from './state.mjs';

const run=promisify(execFile);
const sha=/^[a-f0-9]{40}$/;
const names=['hello-me','Local_LLM_Bridge'];
export function remoteOK(url,name){
  return names.includes(name)&&['https://github.com/','git@github.com:','ssh://git@github.com/'].some(prefix=>
    [prefix+'jonathanjoelneptune/'+name,prefix+'jonathanjoelneptune/'+name+'.git'].includes(url.replace(/\/$/,'')));
}
export async function git(cwd,...args){
  const env={...environment(process.env),GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never'};
  for(const key of Object.keys(env))if(/^GIT_(DIR|WORK_TREE|INDEX_FILE|CONFIG|OBJECT_DIRECTORY)/i.test(key))delete env[key];
  try{
    const {stdout}=await run('git',['-c','core.hooksPath=.git/bridge-no-hooks','-c','submodule.recurse=false',...args],
      {cwd,env,timeout:60000,windowsHide:true,maxBuffer:1024*1024});
    return stdout.trim();
  }catch{throw Error('Git '+args[0]+' failed. Check access, branch history and network.');}
}
export async function inspect(dir,index,g=git){
  if(resolve(await g(dir,'rev-parse','--show-toplevel'))!==resolve(dir)||
    !remoteOK(await g(dir,'remote','get-url','origin'),names[index]))throw Error('Check repository path and origin for '+names[index]);
  if(await g(dir,'branch','--show-current')!=='main'||await g(dir,'status','--porcelain','--untracked-files=normal'))
    throw Error('Updates paused. Use clean main in '+names[index]+'. Local files left alone.');
  const id=await g(dir,'rev-parse','HEAD');
  if(!sha.test(id))throw Error('Invalid checkout');
  return id;
}
export async function proposal(dirs,g=git){
  const before=await Promise.all(dirs.map((d,i)=>inspect(d,i,g)));
  for(const d of dirs)await g(d,'fetch','--no-tags','--no-recurse-submodules','origin','refs/heads/main:refs/remotes/origin/main');
  const target=await g(dirs[1],'rev-parse','refs/remotes/origin/main');
  if(!sha.test(target))throw Error('Invalid release');
  if(!(await g(dirs[1],'log','-1','--format=%s',target)).startsWith('[hello-me-release] '))return null;
  const manifest=JSON.parse(await g(dirs[1],'show',target+':release.json'));
  if(!sha.test(manifest.hello)||!/^\w{16}$/.test(manifest.revision)||manifest.model!=='qwen3.5-9b'||manifest.scenarios!==300||![0,100].includes(manifest.adaptiveScenarios??0))
    throw Error('Release metadata mismatch');
  const after=[manifest.hello,target];
  if(after.every((id,i)=>id===before[i]))return null;
  await g(dirs[0],'merge-base','--is-ancestor',after[0],'refs/remotes/origin/main');
  for(const [i,d] of dirs.entries())await g(d,'merge-base','--is-ancestor',before[i],after[i]);
  return {before,after,revision:manifest.revision};
}
export async function move(dirs,plan,reverse=false,g=git){
  for(const i of reverse?[1,0]:[0,1]){
    const from=plan[reverse?'after':'before'][i],to=plan[reverse?'before':'after'][i];
    if(!sha.test(from)||!sha.test(to))throw Error('Invalid revision');
    const dir=dirs[i],actual=await inspect(dir,i,g);
    if(actual===to)continue;
    if(actual!==from)throw Error('Checkout changed during update');
    if(reverse)await g(dir,'reset','--keep',to);
    else await g(dir,'merge','--ff-only','--no-overwrite-ignore',to);
    if(await inspect(dir,i,g)!==to)throw Error('Verification failed');
  }
}
export async function install(db,plan,ops){
  const unlock=db.lock('activity.lock');
  if(!unlock)return 'Evaluation active. Update deferred.';
  try{
    if(pending(db.read('evaluation.json')))return 'Waiting for saved evaluation.';
    await ops.stop();
    db.write('transaction.json',plan);
    try{
      await ops.move(plan,false);
      await ops.boot(plan.revision);
      db.remove('transaction.json');
      db.remove('failed.json');
      return 'Updated and verified';
    }catch{
      await ops.stop();
      db.write('failed.json',plan.after);
      await ops.move(plan,true);
      db.remove('transaction.json');
      await ops.boot();
      return 'Release failed checks. Restored previous versions.';
    }
  }finally{unlock();}
}
