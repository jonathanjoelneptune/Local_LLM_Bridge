import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {buildPhone,gateway,digest,hostOK} from '../src/phone.mjs';
import {inspectServe} from '../src/pair-phone.mjs';
import {settings} from '../src/local.mjs';

function database(){
 const map=new Map();
 return {read:k=>map.get(k),write:(k,v)=>map.set(k,v),remove:k=>map.delete(k)};
}
const invite=db=>db.write('invite.json',{hash:digest('0123456789'),tries:0,expires:Date.now()+10000});
async function setup(t,server){
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>server.close());
 return async(path,body={},token='',user='fixture',extras={})=>{
  const headers={'Content-Type':'application/json',Authorization:'Bearer '+token,...extras};
  if(user)headers['Tailscale-User-Login']=user;
  return fetch('http://127.0.0.1:'+server.address().port+'/'+path,{method:'POST',headers,body:JSON.stringify(body)});
 };
}
test('one-use pairing requires private proxy identity and cannot authorize a different login',async t=>{
 const db=database(),post=await setup(t,gateway(db,async()=> 'Hi',async()=>true));
 invite(db);
 const pair={code:'0123456789'};
 for(const r of [await post('pair',pair,'',null),await post('pair',pair,'','fixture',{Origin:'https://other.invalid'}),await post('pair',{code:'bad'})])assert.equal(r.status,403);
 const {token}=await (await post('pair',pair)).json();
 assert.equal(token.length,43);
 assert.ok(!JSON.stringify(db.read('phones.json')).includes(token));
 assert.equal((await post('pair',pair)).status,403);
 assert.equal((await post('check',{},token,'other')).status,401);
 assert.equal((await post('check',{},token)).status,200);
 assert.equal((await post('admin',{},token)).status,403);
 assert.equal((await post('chat',{url:'any'},token)).status,400);
 assert.equal((await post('chat',{text:'a'.repeat(25000)},token)).status,413);
 db.remove('phones.json');assert.equal((await post('check',{},token)).status,401);
});
test('expired and exhausted codes cannot be redeemed',async t=>{
 const db=database(),post=await setup(t,gateway(db));
 invite(db);db.read('invite.json').expires=0;
 assert.equal((await post('pair',{code:'0123456789'})).status,403);
 invite(db);for(let i=0;i<5;i++)await post('pair',{code:'bad'});
 assert.equal((await post('pair',{code:'0123456789'})).status,403);
});
test('Serve rejects public, foreign and conflicting routes',()=>{
 const h='desktop.demo.ts.net',addr=h+':8443';
 const conf={TCP:{8443:{HTTPS:true}},Web:{[addr]:{Handlers:{'/':{Proxy:'http://127.0.0.1:4187'}}}}};
 assert.ok(inspectServe(conf,h));assert.ok(!inspectServe({},h));
 for(const host of ['desktop.local','a.b.ts.net.invalid','x@y.z.ts.net','127.0.0.1'])assert.ok(!hostOK(host));
 assert.throws(()=>inspectServe({...conf,AllowFunnel:{[addr]:true}},h));
 conf.Web[addr].Handlers['/'].Proxy='http://127.0.0.1:1234';
 assert.throws(()=>inspectServe(conf,h));
});
test('real Hello Me planner, restricted Qwen transport and no injected memory',{skip:!process.env.HELLO_ME_DIR},async t=>{
 let calls=0,seen;
 const db=database(),server=await buildPhone(db,process.env.HELLO_ME_DIR,settings({}),async(url,opt)=>{
  calls++;assert.equal(url,'http://127.0.0.1:1234/v1/chat/completions');
  seen=JSON.parse(opt.body);
  return Response.json({choices:[{finish_reason:'stop',message:{content:'That orange kite is quite a sight.'}}]});
 });
 const post=await setup(t,server);
 invite(db);const {token}=await (await post('pair',{code:'0123456789'})).json();
 const message={discovery:'There was an orange kite.',follow:null,history:[]};
 // The deployed Astra handler validates a malformed request before any key or API access.
 assert.equal((await post('astra',{mode:'letter',style:1,lines:[]},token)).status,400);
 assert.equal((await post('chat',{...message,memory:{}},token)).status,400);
 assert.equal((await post('chat',{...message,discovery:'diagnosis'},token)).status,422);
 assert.equal(calls,0);
 assert.deepEqual(await (await post('chat',message,token)).json(),{text:'That orange kite is quite a sight.'});
 assert.equal(seen.model,'qwen3.5-9b');assert.equal(seen.reasoning_effort,'none');
 assert.equal(seen.messages.length,2);assert.equal(seen.tools,undefined);
 assert.equal(calls,1);
});

const reflection={mode:'chapter',style:2,lines:[
 {chapter:1,title:'Kites',task:'Look up',prompt:'What did you see?',answer:'A kite.',origin:'written',role:'answer'}
]};
test('Tailscale Astra requires the paired identity, bounds input and output, and never falls back',async t=>{
 let calls=0,chat=0,result='x'.repeat(1200);
 const db=database(),post=await setup(t,gateway(db,async()=>{chat++;return 'chat';},async()=>false,async(data,signal)=>{
  calls++;
  assert.deepEqual(data,reflection);
  assert.ok(signal instanceof AbortSignal);
  if(typeof result==='number')throw Object.assign(Error('private provider message'),{status:result});
  return result;
 }));
 invite(db);
 const {token}=await (await post('pair',{code:'0123456789'})).json();
 assert.equal((await post('astra',reflection,token,null)).status,403);
 assert.equal((await post('astra',reflection,token,'another')).status,401);
 assert.equal((await post('astra',reflection)).status,401);
 assert.equal((await post('astra',{...reflection,url:'other'},token)).status,400);
 assert.equal((await post('astra',{...reflection,lines:['é'.repeat(10000)]},token)).status,413);
 assert.equal(calls,0);
 assert.equal((await post('check',{},token)).status,503);
 assert.deepEqual(await (await post('astra',reflection,token)).json(),{text:result});
 for(const [error,expected] of [[400,400],[403,403],[422,422],[429,429],[503,503],[401,503],['',503],['x'.repeat(1201),503]]){
  result=error;
  const res=await post('astra',reflection,token);
  assert.equal(res.status,expected);
  assert.deepEqual(await res.json(),{});
 }
 assert.equal(chat,0);
 db.remove('phones.json');
 assert.equal((await post('astra',reflection,token)).status,401);
 assert.equal(calls,9);
});

test('Tailscale Astra defaults to disabled independently of local chat',async t=>{
 const db=database(),post=await setup(t,gateway(db,async()=> 'Hello',async()=>true));
 invite(db);
 const {token}=await (await post('pair',{code:'0123456789'})).json();
 assert.equal((await post('astra',reflection,token)).status,403);
 assert.deepEqual(await (await post('chat',{discovery:'Hi',follow:null,history:[]},token)).json(),{text:'Hello'});
});
