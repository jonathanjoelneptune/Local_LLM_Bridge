import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash,createHmac,createCipheriv,createDecipheriv} from 'node:crypto';
import {once} from 'node:events';
import {webGateway,unpack} from '../src/web-gateway.mjs';
import {probe,quickHost,webChatReadiness} from '../src/web-chat.mjs';
import {phoneHandlers} from '../src/phone.mjs';
import {settings} from '../src/local.mjs';

const host='phone-test.trycloudflare.com',body={discovery:'There was an orange kite.',follow:null,history:[]};
const b64=b=>b.toString('base64url');
const un=s=>Buffer.from(s,'base64url');
function client(token){
 const secret=un(token);
 const key=d=>createHmac('sha256',secret).update('HelloMe/1/'+d).digest();
 return (op,body={},ts=Date.now())=>{
  const nonce=randomBytes(12);
  const c=createCipheriv('aes-256-gcm',key('request'),nonce);
  c.setAAD(Buffer.from('HelloMe/1|'+host+'|request'));
  const data=Buffer.concat([c.update(JSON.stringify({op,ts,body})),c.final(),c.getAuthTag()]);
  const id=createHash('sha256').update(secret).digest().subarray(0,16);
  const packet=[id,nonce,data].map(b64).join('.');
  return {packet,open:reply=>{
   const [iv,bytes]=reply.split('.').map(un);
   const d=createDecipheriv('aes-256-gcm',key('response'),iv);
   d.setAAD(Buffer.from('HelloMe/1|'+host+'|'+b64(nonce)));
   d.setAuthTag(bytes.subarray(-16));
   return JSON.parse(Buffer.concat([d.update(bytes.subarray(0,-16)),d.final()]).toString());
  }};
 };
}
async function setup(t,answer=async()=> 'A bright orange kite!',available=async()=>true,astra){
 let time=Date.now();
 const gateway=webGateway(answer,available,()=>{},()=>time,astra);
 gateway.configure(host);
 gateway.server.listen(0,'127.0.0.1');
 await once(gateway.server,'listening');
 t.after(()=>gateway.server.close());
 const url='http://127.0.0.1:'+gateway.server.address().port;
 const post=(msg,path='/v1',headers={})=>fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(msg)});
 const request=async msg=>{
  const res=await post(msg);
  if(!res.ok)return {http:res.status};
  const raw=await res.text();
  assert.doesNotMatch(raw,/kite|discovery|token|history/);
  return msg.open(JSON.parse(raw).packet);
 };
 const fresh=()=>client(gateway.issue().split('#')[1]);
 const pair=async()=>client((await request(fresh()('pair'))).token);
 return {post,request,pair,fresh,gateway,advance:ms=>time+=ms,url};
}
test('JVM known packet authenticates with the same host and key',()=>{
 const secret=Buffer.alloc(32);
 const nonce='AAAAAAAAAAAAAAAA',data='mHcNRlJmoXB615-OuniAeS1m91In';
 assert.equal(unpack(secret,'phone.example.com',nonce,data),'hello');
 assert.throws(()=>unpack(secret,host,nonce,data));
});
test('quick tunnel discovery and unprivileged startup probe',async t=>{
 assert.equal(quickHost('| https://'+host+'    |'),host);
 assert.equal(quickHost('https://'+host+'.bad.test '),undefined);
 const {url}=await setup(t);
 const ready=await fetch(url+'/ready');
 assert.equal(ready.status,200);
 assert.match(await ready.text(),/Route ready/);
 assert.equal((await fetch(url+'/v1')).status,403);
 assert.equal(await probe(host,(u,o)=>fetch(url+new URL(u).pathname,o)),true);
 let diagnostic;
 assert.equal(await probe(host,async()=>new Response('',{status:502}),s=>diagnostic=s),false);
 assert.equal(diagnostic,'HTTP 502 from network');
});
test('no plaintext, proxy impersonation, alternate routes, browser origin or oversize',async t=>{
 const {post,url}=await setup(t);
 for(const [length,expected] of [[2,400],[35000,413]]){
  const payload=async function*(){yield '{}';yield ' '.repeat(length);};
  const chunked=await fetch(url+'/v1',{method:'POST',headers:{'Content-Type':'application/json'},body:payload(),duplex:'half'});
  assert.equal(chunked.status,expected);
 }
 for(const path of ['/check','/pair','/chat','/astra','/v1/chat/completions','/v1?x=1','/admin'])assert.equal((await post({},path)).status,403);
 assert.equal((await post(body,'/v1',{'Tailscale-User-Login':'fixture'})).status,400);
 assert.equal((await post(body,'/v1',{Origin:'https://example.com'})).status,403);
 assert.equal((await post({packet:'x'.repeat(35000)})).status,413);
});
test('single use, expiry, revocation and independence',async t=>{
 const {request,fresh,pair,gateway,advance}=await setup(t);
 const old=fresh(),a=fresh();
 assert.equal((await request(old('pair'))).http,401);
 const first=client((await request(a('pair'))).token);
 assert.equal((await request(a('pair'))).http,401);
 const second=await pair();
 assert.deepEqual(gateway.list(),[1,2]);
 assert.ok(gateway.revoke(1));
 assert.equal((await request(first('check'))).http,401);
 assert.equal((await request(second('check'))).status,200);
 const expired=fresh();advance(600001);
 assert.equal((await request(expired('pair',{},Date.now()+600001))).http,401);
});
test('reject tamper, stale, replayed or expanded input and limit calls',async t=>{
 let calls=0;
 const {request,pair}=await setup(t,async data=>{calls++;assert.equal(data.history,undefined);return 'A kite!';});
 const phone=await pair();
 const msg=phone('chat',body);
 const fake={packet:msg.packet.slice(0,-4)+'Axyz'};
 assert.equal((await request(fake)).http,401);
 assert.equal((await request(phone('chat',body,Date.now()-180000))).http,401);
 assert.equal((await request(phone('chat',{...body,memory:{}}))).status,400);
 assert.deepEqual(await request(msg),{status:200,text:'A kite!'});
 assert.equal((await request(msg)).http,401);
 for(let i=0;i<22;i++)assert.equal((await request(phone('check'))).status,200);
 assert.equal((await request(phone('chat',body))).status,429);
 assert.equal(calls,1);
});
test('one inference at a time, unavailable model and in-flight revocation',async t=>{
 const started=Promise.withResolvers(),done=Promise.withResolvers();
 const {request,pair,gateway}=await setup(t,async(_,signal)=>{
  started.resolve();await done.promise;assert.ok(signal.aborted);return 'A kite!';
 },async()=>false);
 const phone=await pair();
 assert.equal((await request(phone('check'))).status,503);
 const pending=request(phone('chat',body));await started.promise;
 assert.equal((await request(phone('chat',body))).status,429);
 gateway.revoke(1);done.resolve();
 assert.equal((await pending).http,401);
});
test('real companion contract with a simulated local model',{skip:!process.env.HELLO_ME_DIR},async t=>{
 let calls=0;
 const handlers=await phoneHandlers(process.env.HELLO_ME_DIR,settings({}),async(url,opt)=>{
  assert.equal(url,'http://127.0.0.1:1234/v1/chat/completions');
  const input=JSON.parse(opt.body);calls++;
  assert.equal(input.model,'qwen3.5-9b');assert.equal(input.tools,undefined);
  return Response.json({choices:[{finish_reason:'stop',message:{content:'That orange kite is quite a sight.'}}]});
 });
 const {request,pair}=await setup(t,...handlers),phone=await pair();
 assert.equal((await request(phone('chat',{...body,discovery:'diagnosis'}))).status,422);
 assert.equal((await request(phone('chat',body))).text,'That orange kite is quite a sight.');
 assert.equal(calls,1);
});
test('route variants and local diagnostics never echo a code, message or address',async t=>{
 const {url,gateway,request,fresh}=await setup(t);
 const line=gateway.issue(),secret=line.split('#')[1];
 for(const path of ['/','/ready/','/ready?test'])assert.match(await (await fetch(url+path)).text(),/Route ready/);
 assert.match(gateway.diagnostics(),/Browser check: reached. POSTs since code: 0/);
 const phone=client(secret);
 assert.equal((await request(phone('pair',{},Date.now()-600000))).http,401);
 assert.match(gateway.diagnostics(),/clock mismatch/);
 fresh();
 assert.equal((await request(phone('pair'))).http,401);
 const status=gateway.diagnostics();
 assert.match(status,/POSTs since code: 1. Last: unknown or replaced code/);
 for(const field of [host,secret,line])assert.ok(!status.includes(field));
});

const reflection={mode:'letter',style:5,lines:[
 {chapter:1,title:'Sky',task:'Look up',prompt:'What did you see?',answer:'Orange kite.',origin:'written',role:'answer'},
 {chapter:2,title:'Beach',task:'Listen',prompt:'What did you hear?',answer:'Waves.',origin:'edited',role:'memory'}
]};
test('web startup can use a configured Astra key without requiring or calling a cloud model',async()=>{
 let reads=0;
 const read=async()=>{reads++;return 'fixture';};
 assert.match(await webChatReadiness(async()=>true,read),/Qwen available/);
 assert.equal(reads,0);
 assert.match(await webChatReadiness(async()=>false,read),/Astra configured/);
 assert.equal(reads,1);
 await assert.rejects(webChatReadiness(async()=>false,async()=>''),/Set up Astra/);
});
test('web Astra requires a device, encrypts requests and replies and shares chat exclusion',async t=>{
 let calls=0;
 const started=Promise.withResolvers(),done=Promise.withResolvers();
 const {request,pair,fresh,gateway}=await setup(t,undefined,async()=>false,async(data,signal)=>{
  assert.deepEqual(data,reflection);
  if(++calls===1)return 'kite'.repeat(300);
  if(calls===2)throw Object.assign(Error('provider message'),{status:422});
  started.resolve();
  await done.promise;
  assert.ok(signal.aborted);
  return 'kite';
 });
 assert.equal((await request(fresh()('astra',reflection))).http,403);
 const phone=await pair();
 assert.equal((await request(phone('astra',{...reflection,model:'other'}))).status,400);
 assert.equal((await request(phone('astra',{...reflection,lines:['é'.repeat(10000)]}))).status,400);
 assert.equal(calls,0);
 const msg=phone('astra',reflection);
 assert.doesNotMatch(msg.packet,/Orange kite|"answer"/);
 assert.deepEqual(await request(msg),{status:200,text:'kite'.repeat(300)});
 assert.equal((await request(msg)).http,401);
 assert.deepEqual(await request(phone('astra',reflection)),{status:422});
 const pending=request(phone('astra',reflection));
 await started.promise;
 assert.equal((await request(phone('chat',body))).status,429);
 assert.equal((await request(phone('astra',reflection))).status,429);
 assert.ok(gateway.revoke(1));
 done.resolve();
 assert.equal((await pending).http,401);
 assert.equal(calls,3);
 assert.doesNotMatch(gateway.diagnostics(),/kite|Orange|provider message/);
});
test('no Astra handler returns encrypted denial, leaving local chat functional',async t=>{
 const {request,pair}=await setup(t),phone=await pair();
 assert.deepEqual(await request(phone('astra',reflection)),{status:403});
 assert.equal((await request(phone('chat',body))).status,200);
});
