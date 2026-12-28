import test from 'node:test';
import assert from 'node:assert/strict';
import {buildReading,reader} from '../src/astra.mjs';

import {preview,explainFailure} from '../src/check-astra.mjs';
import {phoneReply} from '../src/phone-request.mjs';

const base={chapter:12,title:'One small try',task:'Practice just the opening line of your question. You can keep it private.',prompt:'What would you ask?',answer:'Hi, who picks the singers for a game?',origin:'example',role:'plan'};
const memory={...base,role:'memory',prompt:'How did it feel to try the first line?',answer:'I liked trying it with no audience.'};
const input={mode:'chapter',style:0,lines:[base,memory]};
const other={...base,chapter:4,role:'answer',answer:'A private walk.'};
const reply={kind:'question',note:'You tried the question with no audience. What part would you want to keep private?',sources:[1,2],choices:['I’d keep the first try private.','I’m fine sharing it all.','I’d keep the words to myself.']};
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
  const expected=mode==='letter'?{kind:'notice',note:'A private walk, and no audience for the first try.',choices:[],sources:[1,2]}:reply;
  assert.deepEqual(JSON.parse(await reader({key,transport:async()=>mock(expected)})(multi)),expected);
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

test('setup example uses phone constraints at generation time, including a valid empty abstention',()=>{
 const req=buildReading(preview);
 const {note,sources,choices}=req.text.format.schema.properties;
 const allowed=new RegExp(note.pattern);
 assert.ok(allowed.test('')&&allowed.test(reply.note));
 assert.ok(!allowed.test('Was it fun? Would you repeat it?'));
 assert.ok(!allowed.test('Would you repeat it? Another thought.'));
 assert.equal(sources.items.minimum,1);assert.equal(sources.items.maximum,2);
 assert.equal(choices.items.maxLength,70);assert.equal(choices.maxItems,4);
 assert.ok(!new RegExp(choices.items.pattern).test('What?'));
 assert.match(req.instructions,/word of three or more letters exactly/);
 assert.match(req.instructions,/one question mark/);
});

test('the actual setup question can be quoted before one follow-up, never two',async()=>{
 const original=structuredClone(preview);
 const send=note=>reader({key,transport:async()=>mock({...reply,note})})(preview);
 for(const [open,close] of [['“','”'],['"','"'],['‘','’'],["'","'"]]){
  const text=open+preview.lines[0].answer+close+' You liked trying it with no audience.\tWhich part felt easier to practice?';
  const v=JSON.parse(await send(text));
  assert.equal(v.note.split('?').length,2);
  assert.ok(v.note.startsWith('You liked trying it with no audience.'));
  const inline=JSON.parse(await send('You tried saying '+open+preview.lines[0].answer+close+' with no audience. Which part was easiest?'));
  assert.ok(inline.note.includes('who picks the singers for a game'));
  assert.equal(inline.note.split('?').length,2);
  assert.ok(v.note.endsWith('Which part felt easier to practice?'));
  assert.ok(!v.note.includes('\t'));
 }
 assert.deepEqual(preview,original);
 for(const note of ['Who was in the audience? Was it fun?','“Who was in the audience?” Was it fun?'])
  await assert.rejects(send(note),{status:422,check:'QUESTION'});
 await assert.rejects(reader({key,transport:async()=>mock({...reply,sources:[2],
  note:'“Hi, who picks the singers for a game?” Did you like the audience?'})})(preview),{check:'QUESTION'});
});
test('a split JSON answer works, with refusals and incomplete results still blocked',async()=>{
 const json=JSON.stringify(reply);
 const part=text=>({type:'output_text',text});
 const message={type:'message',role:'assistant',status:'completed',content:[part(json.slice(0,15)),part(json.slice(15))]};
 const send=data=>reader({key,transport:async()=>({ok:true,json:async()=>data})})(preview);
 assert.deepEqual(JSON.parse(await send({status:'completed',output:[{type:'reasoning'},message]})),reply);
 for(const [data,check] of [
  [{status:'incomplete',incomplete_details:{reason:'max_output_tokens'}},'LIMIT'],
  [{status:'failed'},'INCOMPLETE'],
  [{status:'completed',output:[message,message]},'ENVELOPE'],
  [{status:'completed',output:[{...message,content:[part(json),{type:'refusal'}]}]},'REFUSAL'],
  [{status:'completed',output:[{...message,content:[part('private marker')]}]},'JSON']
 ])await assert.rejects(send(data),{status:422,check});
});
test('diagnostic codes identify the failed check but never relay raw prose to the tester or phone',async()=>{
 const marker='PRIVATE-MARKER';
 for(const [patch,check] of [
  [{note:'',choices:[],sources:[]},'ABSTAIN'],
  [{sources:[0]},'SOURCES'],[{choices:['Yes','yes!']},'CHOICES'],
  [{note:'Where was the audience? Why?'},'QUESTION'],
  [{note:'Maybe it was fun with no audience?'},'VOICE'],
  [{note:'You sang with no audience. What made that fun?'},'CONTEXT'],
  [{note:'What color is the carpet?'},'GROUNDING'],
  [{note:'Would you contact '+marker+'@fake.invalid in the audience?'},'CONTENT']
 ]){
  let count=0;
  const start=reader({key,transport:async()=>{count++;return mock({...reply,...patch});}});
  await assert.rejects(start(preview),e=>{
   assert.equal(e.check,check);assert.equal(e.status,422);
   const diagnostic=explainFailure(e);assert.ok(diagnostic.includes('['+check+']'));
   assert.ok(!diagnostic.includes(marker)&&!JSON.stringify(e).includes(marker));return true;
  });
  assert.equal(count,1);
  const result=await phoneReply('astra',preview,undefined,null,start);
  assert.deepEqual(result,{status:422});
  assert.equal(count,2);
 }
 assert.ok(!explainFailure({status:422,check:marker,message:marker}).includes(marker));
});
test('the test reports API request errors separately from a rejected reading',async()=>{
 for(const [status,code] of [[400,'REQUEST'],[403,'ACCESS'],[429,'USAGE'],[500,'UNAVAILABLE']]){
  let sent=0;
  await assert.rejects(reader({key,transport:async()=>{sent++;return {ok:false,status};}})(preview),e=>{
   assert.ok(explainFailure(e).includes('['+code+']'));return true;
  });
  assert.equal(sent,1);
 }
});

test('an appreciative or quiet thought stands alone, including quoted endings',async()=>{
 const send=v=>reader({key,transport:async()=>mock(v)})(input);
 for(const kind of ['notice','celebrate']){
  const thought={kind,note:'The audience for that first try was “just me.”',sources:[2],choices:[]};
  assert.deepEqual(JSON.parse(await send(thought)),thought);
  for(const note of ['The audience','You had an audience?','An audience? You!'])
   await assert.rejects(send({...thought,note}),{check:'ENDING'});
  await assert.rejects(send({...thought,choices:['Yes']}),{check:'CHOICES'});
  assert.match(explainFailure({status:422,check:'ENDING'}),/\[ENDING\]/);
 }
 await assert.rejects(send({...reply,kind:'unsolicited'}),{check:'FORMAT'});
 await assert.rejects(send({...reply,kind:undefined}),{check:'FORMAT'});
});

test('the response menu is short, editable and free of near-duplicates',async()=>{
 const send=choices=>reader({key,transport:async()=>mock({...reply,choices})})(input);
 const four=[...reply.choices,'I’d only share the greeting.'];
 assert.deepEqual(JSON.parse(await send(four)).choices,four);
 for(const choices of [four.slice(0,2),four.concat('More.'),reply.choices.concat('Try again?'),
  reply.choices.concat('x'.repeat(71)),reply.choices.concat('First\nNext'),
  reply.choices.concat('For me, I’m fine sharing it all!')]){
  await assert.rejects(send(choices),{check:'CHOICES'});
 }
});

test('the rehearsal is not an exchange and the follow-up cannot dictate a motive',async()=>{
 const send=(v,b=input)=>reader({key,transport:async()=>mock({...reply,...v})})(b);
 await assert.rejects(send({note:'No audience this time. What mattered more, being alone or being brave?'}),{check:'CONTEXT'});
 await assert.rejects(send({choices:[...reply.choices,'I liked not having to wait for a reply.']}),{check:'CONTEXT'});
 const note='You liked rehearsing without having to wait for a reply. How did that feel?';
 await assert.rejects(send({note}),{check:'CONTEXT'});
 await send({note},{...input,lines:[base,{...memory,answer:'I liked not having to wait for a reply.'}]});
});

test('cross-chapter observations and letters must carry a detail from each cited chapter',async()=>{
 for(const mode of ['connection','letter']){
  const b={...input,mode,lines:[memory,other,{...other,chapter:7,answer:'Running with my dog.'}]};
  const send=note=>reader({key,transport:async()=>mock({kind:'notice',sources:[1,2,3],note,choices:[]})})(b);
  await assert.rejects(send('A private walk and no audience. You liked trying it with me.'),{check:'GROUNDING'});
  await send('No audience for the rehearsal, a private walk and a run with your dog.');
 }
});

test('voice and emotional boundaries stay in place across styles and modes',()=>{
 for(const mode of ['chapter','letter','connection'])for(let style=0;style<6;style++){
  const req=buildReading({mode,style,lines:mode==='chapter'?input.lines:[memory,other]});
  assert.deepEqual(req.text.format.schema.properties.kind.enum,mode==='letter'?['notice']:['question','notice','celebrate']);
  for(const phrase of ['never at her expense','hold both','never a reason to force','Each task is its own scene','Each directly answers','Do not assume a hidden motive'])
   assert.ok(req.instructions.includes(phrase));
 }
});

test('a letter uses the reviewed early, middle and final chapters and asks nothing',async()=>{
 const lines=['My blue mug','Reading aloud','A funny card','A quiet song','Finding my voice'].map((answer,i)=>({...base,task:'Choose a detail.',chapter:[1,3,8,14,16][i],answer,role:'answer'}));
 const letter={mode:'letter',lines,style:2};
 const valid={kind:'notice',note:'Your blue mug, a funny card and finding your voice.',choices:[],sources:[1,3,5]};
 const send=(patch={},body=letter)=>reader({key,transport:async()=>mock({...valid,...patch})})(body);
 const req=buildReading(letter),schema=req.text.format.schema.properties;
 assert.equal(schema.choices.maxItems,0);
 assert.deepEqual(schema.kind.enum,['notice']);
 assert.equal(buildReading({...letter,style:0}).instructions,req.instructions);
 assert.match(req.instructions,/\(1\) \/ \(8\) \/ \(16\)/);
 assert.deepEqual(JSON.parse(await send()),valid);
 for(const sources of [[1,5],[2,3,5],[1,3,4]])await assert.rejects(send({sources}),{check:'CHAPTERS'});
 for(const patch of [{kind:'question'},{kind:'celebrate'},{note:'Your mug, card and voice?'}])await assert.rejects(send(patch),{check:'ENDING'});
 await assert.rejects(send({choices:['Add a note.']}),{check:'CHOICES'});
 const partial={...letter,lines:[lines[1],lines[3]]};
 await send({sources:[1,2],note:'Reading aloud and a quiet song.'},partial);
 assert.doesNotMatch(buildReading(partial).instructions,/\(16\)/);
});

test('a final chapter reading ends without a quiz, even if an older phone requests one',async()=>{
 const closing={...input,lines:input.lines.map(x=>({...x,chapter:16}))};
 assert.equal(buildReading(closing).text.format.schema.properties.choices.maxItems,0);
 await assert.rejects(reader({key,transport:async()=>mock()})(closing),{check:'ENDING'});
});
