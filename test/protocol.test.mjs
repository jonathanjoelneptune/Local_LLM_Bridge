import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';

test('a standard stdio exchange can discover and use the model without arbitrary tools',{timeout:12000},async t=>{
  const http=createServer(async(req,res)=>{
    if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'fixture'}]}));
    assert.equal(req.url,'/v1/chat/completions');
    assert.equal(req.headers.authorization,'Bearer mock-token');
    let raw='';
    for await(const chunk of req)raw+=chunk;
    const data=JSON.parse(raw);
    assert.deepEqual(data.messages,[{role:'user',content:'Hello'}]);
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'World'}}]}));
  });
  http.listen(0,'127.0.0.1');await once(http,'listening');
  t.after(()=>http.close());
  const child=spawn(process.execPath,[fileURLToPath(new URL('../src/server.mjs',import.meta.url))],{
    env:{...process.env,LLM_MODEL:'fixture',LLM_PORT:String(http.address().port),HELLO_ME_DIR:'',BRIDGE_CHAT:'1',LLM_TOKEN:'mock-token'}
  });
  t.after(()=>child.kill());
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const send=(method,params={},id)=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',method,params,id})+'\n');
  const next=async()=>{
    const {value}=await lines.next();
    assert.doesNotMatch(value,/mock-token/);
    return JSON.parse(value);
  };
  send('initialize',{protocolVersion:'2025-11-25'},1);
  assert.equal((await next()).result.serverInfo.version,'0.2.10');
  send('notifications/initialized');
  send('tools/list',{},2);
  const tools=(await next()).result.tools;
  assert.equal(new Set(tools.map(t=>t.name)).size,10);
  send('tools/call',{name:'llm_status'},3);
  assert.equal((await next()).result.structuredContent.model_available,true);
  send('tools/call',{name:'run_inference',arguments:{prompt:'Hello'}},4);
  assert.equal((await next()).result.structuredContent.text,'World');
  send('tools/call',{name:'run_inference',arguments:{prompt:'Hello',url:'other'}},5);
  assert.equal((await next()).result.isError,true);
  send('tools/call',{name:'execute'},6);
  assert.equal((await next()).error.code,-32602);
  child.stdin.write('bad json\n');
  assert.equal((await next()).error.code,-32700);
  send('ping',{},7);assert.equal((await next()).id,7);
  const exit=once(child,'exit');child.stdin.end();
  assert.equal((await exit)[0],0);
});
