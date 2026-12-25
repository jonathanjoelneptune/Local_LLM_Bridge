import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {settings,localClient} from '../src/local.mjs';
import {createBridge,tools} from '../src/bridge.mjs';
import {loadSuite} from '../src/suite.mjs';

const cfg=settings({BRIDGE_CHAT:'1'});
const modelList=()=>Response.json({data:[{id:cfg.model}]});
const answer=content=>Response.json({choices:[{finish_reason:'stop',message:{content}}],usage:{completion_tokens:5}});
const suite={revision:'fixture',conversations:Array.from({length:100},(_,i)=>({
  id:i+1,discovery:'Example '+i,second:'A detail.',third:'A correction.',criterion:'Listening',focus:'detail'
})),reviewSignals:rows=>({total:rows.length}),companionReply:async(input,config,send)=>{
  const messages=[{role:'user',content:input.discovery}];
  for(const t of [...(input.history||[]),input.follow].filter(Boolean))messages.push({role:'assistant',content:t.question},{role:'user',content:t.answer});
  const res=await send(config.local.url,{method:'POST',signal:AbortSignal.timeout(2000),
    body:JSON.stringify({model:input.model,messages,stream:false})});
  return (await res.json()).choices[0].message.content;
}};
async function finish(bridge,id){
  for(let i=0;i<300;i++){
    const state=await bridge.call('evaluation_status',{job_id:id});
    if(!['running','queued','cancelling'].includes(state.state))return state;
    await wait(10);
  }
  assert.fail('Batch stalled');
}
test('configuration, endpoint isolation and request limits',async()=>{
  assert.throws(()=>settings({LLM_PORT:'1234/path'}));
  assert.throws(()=>settings({LLM_MODEL:'remote-cloud'}));
  const bridge=createBridge(settings({}),null);
  assert.equal(tools.length,10);
  await assert.rejects(bridge.call('run_inference',{prompt:'test'}),/opt-in/);
  await assert.rejects(bridge.call('start_evaluation',{request_id:'test'}),/trusted checkout/);
  await assert.rejects(bridge.call('list_models',{url:'other'}));
  await assert.rejects(bridge.call('run_inference',{prompt:'x'.repeat(3001)}));
  await assert.rejects(bridge.call('get_results',{job_id:'missing',limit:11}));
  await assert.rejects(bridge.call('shell',{}));
});
test('single and multi-turn chat use only fixed loopback, with no tools or system roles',async()=>{
  const bridge=createBridge(cfg,null,async(url,opts)=>{
    assert.equal(opts.redirect,'error');
    if(url===cfg.base+'/models')return modelList();
    assert.equal(url,cfg.base+'/chat/completions');
    const body=JSON.parse(opts.body);
    assert.equal(body.model,cfg.model);assert.equal(body.tools,undefined);
    return answer('Turns '+body.messages.length);
  });
  const user={role:'user',content:'Hi.'};
  assert.equal((await bridge.call('run_inference',{prompt:'Test'})).text,'Turns 1');
  assert.equal((await bridge.call('run_conversation',{messages:[user,{role:'assistant',content:'Hi'},user]})).text,'Turns 3');
  for(const messages of [[user,user],[{role:'system',content:'untrusted'}],[user,user,user]])
    await assert.rejects(bridge.call('run_conversation',{messages}));
  assert.equal((await bridge.call('performance_diagnostics')).responses,2);
});
test('full background run, deduplication, comparison, pagination and eviction',async()=>{
  let n=0;
  const bridge=createBridge(cfg,suite,async(url,opt)=>{
    if(url.endsWith('/models'))return modelList();
    assert.equal(JSON.parse(opt.body).messages.length,1+2*(n%3));
    return answer('Reply '+(++n));
  });
  const start=request_id=>bridge.call('start_evaluation',{request_id});
  const a=await start('a');
  assert.equal(a.processed,0);
  assert.equal((await start('a')).job_id,a.job_id);
  await assert.rejects(start('b'),/busy/);
  assert.equal((await finish(bridge,a.job_id)).completed,100);assert.equal(n,300);
  const last=await bridge.call('get_results',{job_id:a.job_id,offset:99});
  assert.equal(last.next_offset,100);assert.equal(last.results[0].turns[2],'Reply 300');
  const b=await start('b');await finish(bridge,b.job_id);
  const diff=await bridge.call('compare_runs',{before:a.job_id,after:b.job_id});
  assert.equal(diff.changed.length,100);assert.equal(diff.after.responses,300);
  for(const request_id of ['c','d','e']){
    const job=await bridge.call('start_evaluation',{request_id,count:1});
    await finish(bridge,job.job_id);
  }
  await assert.rejects(bridge.call('get_results',{job_id:a.job_id}),/expired/);
});
test('cancellation aborts inference and unlocks the worker',async()=>{
  const bridge=createBridge(cfg,suite,async(url,opt)=>{
    if(url.endsWith('/models'))return modelList();
    await wait(2000,null,{signal:opt.signal});return answer('late');
  });
  const {job_id}=await bridge.call('start_evaluation',{request_id:'stop'});
  await wait(20);
  await bridge.call('cancel_evaluation',{job_id});
  assert.equal((await finish(bridge,job_id)).state,'cancelled');
  assert.equal((await bridge.call('llm_status')).busy,false);
});
test('three provider failures stop the run without forwarding error bodies',async()=>{
  const bridge=createBridge(cfg,suite,async url=>url.endsWith('/models')?modelList():new Response('private',{status:503}));
  const {job_id}=await bridge.call('start_evaluation',{request_id:'err'});
  const final=await finish(bridge,job_id);
  assert.equal(final.state,'failed');assert.equal(final.incomplete,3);
  assert.doesNotMatch(JSON.stringify(await bridge.call('get_results',{job_id})),/private/);
});
test('invalid output, tool calls, missing models, oversized and malformed responses fail closed',async()=>{
  for(const reply of [()=>Response.json({choices:[{finish_reason:'stop',message:{content:'bad',tool_calls:[{}]}}]}),
    ()=>new Response('bad'),()=>new Response('x'.repeat(524289)),()=>answer('')]){
    await assert.rejects(localClient(cfg,reply).complete([]));
  }
  await assert.rejects(localClient(cfg,()=>Response.json({data:[]})).ready(),/missing/);
});
test('private integration checks all real scenario IDs and turn ordering with fake inference',{skip:!process.env.HELLO_ME_DIR},async()=>{
  const actual=await loadSuite();assert.ok(actual);
  let n=0;
  const steps=actual.conversations.flatMap(s=>Array.from({length:s.limit||3},(_,i)=>({s,i})));
  const bridge=createBridge(cfg,actual,async(url,opt)=>{
    if(url.endsWith('/models'))return modelList();
    const {messages}=JSON.parse(opt.body),{s,i}=steps[n];
    // Newer suites minimize the final stop request. Older suites include history.
    if((i===2&&s.focus==='closure'||i===s.limit-1)&&messages.length===2){
      assert.deepEqual(messages.map(m=>m.role),['system','user']);
      assert.equal(messages[1].content,'End the conversation here.');
      assert.ok(!messages[0].content.includes(s.discovery));
      return answer('Fictional reply number '+(++n)+'.');
    }
    if(i&&messages.length===2){
      const body=JSON.parse(messages[1].content);
      assert.deepEqual(messages.map(m=>m.role),['system','user']);
      assert.deepEqual(Object.keys(body).sort(),['earlierStatements','question']);
      assert.ok(body.earlierStatements.length&&body.earlierStatements.length<=5);
      assert.ok(!messages[1].content.includes('Fictional reply number'));
      assert.equal(body.question,s.limit?actual.nextLine(s,Array(i).fill('ok')).line:i===1?s.second:s.third);
      return answer('Fictional reply number '+(++n)+'.');
    }
    assert.equal(messages.length,2+2*Math.min(i,5));
    assert.equal(JSON.parse(messages[1].content).discovery,s.discovery);
    if(i&&!s.limit)assert.equal(JSON.parse(messages.at(-1).content).answer,i===1?s.second:s.third);
    return answer('Fictional reply number '+(++n)+'.');
  });
  const {job_id,related_jobs}=await bridge.call('start_evaluation',{request_id:'integration'});
  for(const id of related_jobs||[job_id])assert.equal((await finish(bridge,id)).completed,100);
  assert.equal(n,steps.length);
  const stats=await bridge.call('performance_diagnostics',{job_id});
  assert.equal(stats.signals.completed,100);
  assert.equal(stats.signals.byFocus.closure.complete,20);
});
test('standalone demo is explicit and cannot silently replace a missing suite',async()=>{
  const bridge=createBridge(settings({}),null,async url=>url.endsWith('/models')?modelList():answer('Demo reply'));
  await assert.rejects(bridge.call('start_evaluation',{request_id:'demo'}),/trusted/);
  const {job_id}=await bridge.call('start_evaluation',{request_id:'demo',suite:'demo'});
  assert.equal((await finish(bridge,job_id)).completed,3);
  assert.equal((await bridge.call('performance_diagnostics',{job_id})).responses,9);
  await assert.rejects(bridge.call('start_evaluation',{request_id:'other',first:4,suite:'demo'}));
});

test('plain text may have empty tool metadata but never calls or a cut-off answer',async()=>{
  const run=(extra,finish_reason='stop')=>localClient(cfg,()=>Response.json({
    choices:[{finish_reason,message:{content:'Ready',...extra}}]
  })).complete([]);
  for(const tool_calls of [null,[]])assert.equal((await run({tool_calls})).text,'Ready');
  for(const tool_calls of [false,{},'',[{}]])await assert.rejects(run({tool_calls}),/tool or function/);
  await assert.rejects(run({function_call:{}}),/tool or function/);
  await assert.rejects(run({refusal:'Declined'}),/refusal/);
  await assert.rejects(run({tool_calls:[]},'length'),/token limit/);
});

test('comparison uses ordered ranges and only the selected local models',async()=>{
 const c=settings({LLM_MODEL:'primary',LLM_COMPARE_MODEL:'other'});
 const extended={...suite,conversations:Array.from({length:300},(_,i)=>({...suite.conversations[i%100],id:i+1}))};
 let n=0;
 const bridge=createBridge(c,extended,async(url,opts)=>{
  if(url.endsWith('/models'))return Response.json({data:[{id:'primary'},{id:'other'}]});
  assert.equal(JSON.parse(opts.body).model,n<900?'primary':'other');
  return answer('Turn '+(++n));
 });
 const start=()=>bridge.call('start_evaluation',{request_id:'pair'});
 const {related_jobs:ids}=await start();assert.equal(ids.length,6);
 assert.deepEqual((await start()).related_jobs,ids);
 for(const [i,job_id] of ids.entries()){
  const result=await finish(bridge,job_id);
  assert.equal(result.completed,100);assert.equal(result.first,1+100*(i%3));
  assert.equal((await bridge.call('get_results',{job_id,offset:99})).results[0].id,100+100*(i%3));
 }
 assert.equal(n,1800);
 assert.equal((await bridge.call('compare_runs',{before:ids[0],after:ids[3]})).changed.length,100);
 await assert.rejects(bridge.call('compare_runs',{before:ids[0],after:ids[1]}));
 assert.throws(()=>settings({LLM_COMPARE_MODEL:'embedding'}));
});
test('pinned trial is isolated from normal jobs, preview requests and demo',async()=>{
 const cfg=settings({LLM_MODEL:'normal',LLM_TRIAL_MODEL:'candidate',BRIDGE_CHAT:'1'});
 const seen=[];
 const bridge=createBridge(cfg,suite,async(url,opts)=>{
  if(url.endsWith('/models'))return Response.json({data:[{id:'normal'},{id:'candidate'}]});
  seen.push(JSON.parse(opts.body).model);return answer('Reply '+seen.length);
 });
 assert.equal((await bridge.call('llm_status')).trial_model,'candidate');
 for(const request_id of ['trial-first','regular']){
  const j=await bridge.call('start_evaluation',{request_id,count:1,suite:'hello_me'});
  assert.equal(j.model,request_id==='regular'?'normal':'candidate');
  assert.equal((await finish(bridge,j.job_id)).completed,1);
 }
 await bridge.call('run_inference',{prompt:'Fictional sample'});
 assert.deepEqual(seen,['candidate','candidate','candidate','normal','normal','normal','normal']);
 await assert.rejects(bridge.call('start_evaluation',{request_id:'trial-x',suite:'demo'}));
 await assert.rejects(createBridge(settings({}),suite).call('start_evaluation',{request_id:'trial-x'}));
 assert.throws(()=>settings({LLM_TRIAL_MODEL:'remote-cloud'}));
 assert.throws(()=>settings({LLM_TRIAL_MODEL:'abc',LLM_COMPARE_MODEL:'def'}));
});

test('status exposes only pinned residency metadata and tolerates older servers',async()=>{
 const config=settings({LLM_TRIAL_MODEL:'candidate'});
 const client=localClient(config,async url=>{
   assert.equal(url,'http://127.0.0.1:1234/api/v1/models');
   return Response.json({models:[{key:'candidate',size_bytes:99,quantization:{name:'Q4_K_M'},loaded_instances:[{id:'private',config:{context_length:8192,parallel:1,path:'private'}}]},{key:'other'}]});
 });
 assert.deepEqual(await client.residency(),[null,{model:'candidate',bytes:99,quantization:'Q4_K_M',instances:[{context:8192,parallel:1}]}]);
 assert.equal(await localClient(config,modelList).residency(),null);
});

test('only the managed companion pair requests direct responses',async()=>{
  const managed=settings({LLM_TRIAL_MODEL:'gemma-4-26b-a4b-it'});
  for(const c of [cfg,managed,{...managed,model:managed.trial},{...managed,model:'other'}]){
    let sent;
    await localClient(c,async(_,options)=>{sent=JSON.parse(options.body);return answer('Ready');}).complete([{role:'user',content:'Ready?'}]);
    assert.equal(sent.reasoning_effort,c.trial&&c.model!=='other'?'none':undefined);
    assert.equal(sent.max_tokens,768);
    assert.equal(sent.temperature,0.65);
  }
});
