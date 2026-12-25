import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {git,proposal,move,install,remoteOK} from '../src/releases.mjs';
import {storage,pending} from '../src/state.mjs';
import {createBridge} from '../src/bridge.mjs';
import {settings} from '../src/local.mjs';

const temp=t=>{
 const dir=mkdtempSync(join(tmpdir(),'supervisor-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;
};
const cfg=settings({BRIDGE_CHAT:'1',LLM_TOKEN:'private-test-key'});
const suite={revision:'test',conversations:[1,2,3].map(id=>({id,discovery:'Test '+id,second:'more',third:'last'})),
 companionReply:async input=>input.discovery,reviewSignals:()=>({})};
const transport=async url=>url.endsWith('/models')?Response.json({data:[{id:cfg.model}]}):
 Response.json({choices:[{message:{content:'private reply'},finish_reason:'stop'}]});
async function waitFor(fn){
 for(let i=0;i<200;i++){if(await fn())return;await delay(10);}
 assert.fail('timed out');
}

test('interrupted case resumes on the same version and retains IDs, history and no chat',async t=>{
 const dir=temp(t),db=storage(dir),seen=[];
 let first=createBridge(cfg,{...suite,companionReply:async(input,c,f,signal)=>{
   if(input.discovery==='Test 2')await delay(3000,0,{signal});
   return input.discovery;
 }},transport,db);
 const {job_id}=await first.call('start_evaluation',{request_id:'resume'});
 await waitFor(()=>db.read('evaluation.json').jobs[0].rows.length===1);
 assert.equal(db.lock('activity.lock'),null);
 first.close();
 await waitFor(()=>!db.read('activity.lock'));
 assert.ok(pending(db.read('evaluation.json')));
 const wrong=createBridge(cfg,{...suite,revision:'other'},transport,db);
 await assert.rejects(wrong.call('start_evaluation',{request_id:'other'}),/original revision/);
 const second=createBridge(cfg,{...suite,companionReply:async x=>{seen.push(x.discovery);return x.discovery;}},transport,db);
 await waitFor(()=>!pending(db.read('evaluation.json')));
 assert.deepEqual(seen,['Test 2','Test 2','Test 2','Test 3','Test 3','Test 3']);
 assert.equal((await second.call('get_results',{job_id})).completed,3);
 await second.call('run_inference',{prompt:'private question'});
 const third=createBridge(cfg,suite,transport,db);
 assert.equal((await third.call('start_evaluation',{request_id:'resume'})).job_id,job_id);
 assert.equal((await third.call('llm_status')).history[0].completed,3);
 for(const file of ['history.json','evaluation.json'])assert.doesNotMatch(readFileSync(join(dir,file),'utf8'),/private/);
});
test('cancelled runs stay stopped and update lock prevents a new evaluation',async t=>{
 const db=storage(temp(t)),bridge=createBridge(cfg,suite,transport,db);
 const unlock=db.lock('activity.lock');
 await assert.rejects(bridge.call('start_evaluation',{request_id:'x'}),/progress/);unlock();
 const {job_id}=await bridge.call('start_evaluation',{request_id:'x'});
 await bridge.call('cancel_evaluation',{job_id});
 await waitFor(()=>!db.read('activity.lock'));
 assert.equal((await createBridge(cfg,suite,transport,db).call('evaluation_status',{job_id})).state,'cancelled');
});
test('release rollback after failed readiness, busy deferral and transaction cleanup',async t=>{
 const db=storage(temp(t)),actions=[],plan={after:['a','b'],revision:'next'};
 const ops={stop:async()=>actions.push('stop'),move:async(p,r)=>actions.push(r?'undo':'apply'),
  boot:async r=>{actions.push(r||'original');if(r)throw Error('bad build');}};
 const release=db.lock('activity.lock');
 assert.match(await install(db,plan,ops),/deferred/);release();
 db.write('evaluation.json',{jobs:[{state:'running'}]});
 assert.match(await install(db,plan,ops),/Waiting/);db.remove('evaluation.json');
 assert.match(await install(db,plan,ops),/Restored/);
 assert.deepEqual(actions,['stop','apply','next','stop','undo','original']);
 assert.equal(db.read('transaction.json'),null);
 assert.deepEqual(db.read('failed.json'),plan.after);
 assert.match(await install(db,plan,{...ops,boot:async()=>{}}),/verified/);
 assert.equal(db.read('failed.json'),null);
});
test('origin is exact, no URL fragments or extra hosts',()=>{
 assert.ok(remoteOK('https://github.com/jonathanjoelneptune/hello-me.git','hello-me'));
 assert.ok(!remoteOK('https://github.com.evil.test/jonathanjoelneptune/hello-me.git','hello-me'));
 assert.ok(!remoteOK('https://github.com/jonathanjoelneptune/hello-me.git?x','hello-me'));
});
test('real Git pair fast forwards and rolls back, preserving dirty files',async t=>{
 const dirs=[temp(t),temp(t)],before=[],after=[];
 for(const [i,d] of dirs.entries()){
  await git(d,'init','-b','main');
  await git(d,'config','user.email','test@example.invalid');await git(d,'config','user.name','Test');
  await git(d,'remote','add','origin','https://github.com/jonathanjoelneptune/'+(i?'Local_LLM_Bridge':'hello-me')+'.git');
  await git(d,'commit','--allow-empty','-m','initial');
  before.push(await git(d,'rev-parse','HEAD'));
  writeFileSync(join(d,'release.json'),JSON.stringify({hello:after[0],model:'qwen3.5-9b',scenarios:300,revision:'0123456789abcdef'}));
  await git(d,'add','release.json');await git(d,'commit','-m','[hello-me-release] fixture');
  after.push(await git(d,'rev-parse','HEAD'));
  await git(d,'update-ref','refs/remotes/origin/main',after[i]);
  await git(d,'reset','--keep',before[i]);
 }
 const local=(dir,...args)=>args[0]==='fetch'?Promise.resolve(''):git(dir,...args);
 const plan=await proposal(dirs,local);
 assert.deepEqual(plan.after,after);
 await move(dirs,plan);
 assert.equal(await proposal(dirs,local),null);
 await move(dirs,plan,true);
 assert.equal(await git(dirs[0],'rev-parse','HEAD'),before[0]);
 writeFileSync(join(dirs[1],'notes.txt'),'local edit');
 await assert.rejects(proposal(dirs,local),/clean main/);
 assert.equal(readFileSync(join(dirs[1],'notes.txt'),'utf8'),'local edit');
});

test('resume saved suite execution error at the first unfinished case and preserve completed rows',async t=>{
 const db=storage(temp(t)),seen=[];
 const flaky={...db,write(name,d){
    if(name==='evaluation.json'&&d.jobs[0].state==='running'&&d.jobs[0].rows.length===1)throw Error('test');
    db.write(name,d);
 }};
 const first=createBridge(cfg,suite,transport,flaky);
 const {job_id}=await first.call('start_evaluation',{request_id:'original'});
 await waitFor(()=>!db.read('activity.lock'));
 assert.equal((await first.call('evaluation_status',{job_id})).state,'failed');
 const second=createBridge(cfg,{...suite,companionReply:async x=>{seen.push(x.discovery);return x.discovery;}},transport,db);
 const args={request_id:'resume-failed-original'};
 assert.equal((await second.call('start_evaluation',args)).job_id,job_id);
 await waitFor(()=>!db.read('activity.lock'));
 assert.equal((await second.call('start_evaluation',args)).completed,3);
 assert.deepEqual(seen,['Test 2','Test 2','Test 2','Test 3','Test 3','Test 3']);
});
