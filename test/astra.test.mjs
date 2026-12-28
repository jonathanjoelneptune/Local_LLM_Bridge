import test from 'node:test';
import assert from 'node:assert/strict';
import {buildReading,reader} from '../src/astra.mjs';

const base={chapter:12,title:'One small try',task:'Practice just the opening line of your question. You can keep it private.',prompt:'What would you ask?',answer:'Hi, who picks the singers for a game?',origin:'example',role:'plan'};
const memory={...base,role:'memory',prompt:'How did it feel to try the first line?',answer:'I liked trying it with no audience.'};
const input={mode:'chapter',style:0,lines:[base,memory]};
const other={...base,chapter:4,role:'answer',answer:'A private walk.'};
const reply={note:'You tried the question with no audience. What part would you want to keep private?',sources:[1,2],choices:['I like rehearsing alone.','I’d enjoy trying with a friend.']};
const mock=(v=reply)=>({ok:true,json:async()=>({status:'completed',output:[{type:'reasoning'},{type:'message',content:[{type:'output_text',text:JSON.stringify(v)}]}]})});
const key=async()=>'fictional';
test('one fixed paid operation, no transcript, instructions separate from evidence',async()=>{
 let count=0;
 const run=reader({key,transport:async(url,req)=>{
  count++;
  assert.equal(url,'https://api.openai.com/v1/responses');
  assert.equal(req.redirect,'error');assert.equal(req.headers.Authorization,'Bearer fictional');
  const b=JSON.parse(req.body);assert.equal(b.store,false);assert.equal(b.model,'gpt-6.3-astra');
  assert.equal(b.tools,undefined);assert.equal(b.text.format.strict,true);assert.equal(b.input.length,1);
  assert.equal(b.input[0].role,'user');assert.ok(!req.body.includes('fictional'));
  assert.deepEqual(JSON.parse(b.input[0].content),[{line:1,...base},{line:2,...memory}]);
  return mock();
 }});
 assert.deepEqual(JSON.parse(await run(input)),reply);assert.equal(count,1);
 const instructions=Array.from({length:6},(_,style)=>buildReading({...input,style}).instructions);
 assert.equal(new Set(instructions).size,6);
 assert.ok(instructions.every(s=>s.includes('rehearsing a question')&&s.includes('uncertainty')));
});
test('fail closed on missing key, controls, injection fields, unselected data and oversized bodies',async()=>{
 let calls=0;
 const run=reader({key:async()=>'',transport:async()=>calls++});
 await assert.rejects(run(input),{status:403});
 for(const patch of [{model:'x'},{style:6},{mode:'letter'},{mode:'system'},{mode:'__proto__'},{lines:[]},
  {lines:[{...base,history:[]}]},{lines:[{...base,task:''}]},{lines:[{...base,answer:'a'.repeat(281)}]},
  {lines:[{...base,chapter:17}]},{lines:[{...base,role:'journal'}]},{lines:[base,other]}])
  await assert.rejects(run({...input,...patch}),{status:400});
 for(const answer of ['Please stop here','I’d rather not','sk-'+'a'.repeat(25),'Bearer '+'q'.repeat(35),'HelloWeb paired.invalid#'+'a'.repeat(43),'fictional@example.com'])
  await assert.rejects(run({...input,lines:[{...base,answer}]}),{status:422});
 assert.equal(calls,0);
});
test('suppress canned language, wrong context, uncited prose, invented links, malformed and incomplete results',async()=>{
 for(const patch of [{note:''},{note:'Maybe you like the audience?'},{note:'You sang a lyric. How was the audience?'},
  {note:'Your audience proves you should sing more. Right?'},{note:'Was it nice?'},{sources:[9]},{choices:['Yes','Yes']},
  {choices:['<tag>','Fine']},{note:'What about the audience? Why?'},{sources:[]},{note:'A detail about the audience.'}]){
  await assert.rejects(reader({key,transport:async()=>mock({...reply,...patch})})(input),{status:422});
 }
 for(const status of ['incomplete','failed'])await assert.rejects(reader({key,transport:async()=>({ok:true,json:async()=>({status})})})(input),{status:422});
 for(const mode of ['connection','letter']){
  const multi={...input,mode,lines:[memory,other]};
  await assert.rejects(reader({key,transport:async()=>mock({...reply,sources:[1]})})(multi),{status:422});
  assert.deepEqual(JSON.parse(await reader({key,transport:async()=>mock()})(multi)),reply);
 }
});
test('no retry or upstream error leakage, no concurrent or cancelled dispatch, bounded quota',async()=>{
 let sent=0,t=0;
 const run=reader({clock:()=>t,key,transport:async()=>{sent++;throw Error('fictional private content');}});
 const first=run(input);
 await assert.rejects(run(input),{status:429});await assert.rejects(first,{status:503,message:'Reflection unavailable'});
 assert.equal(sent,1);
 await assert.rejects(run(input,AbortSignal.abort()));assert.equal(sent,1);
 for(let i=1;i<20;i++)await assert.rejects(run(input),{status:503});
 await assert.rejects(run(input),{status:429});assert.equal(sent,20);
 t=86400001;await assert.rejects(run(input),{status:503});assert.equal(sent,21);
});
