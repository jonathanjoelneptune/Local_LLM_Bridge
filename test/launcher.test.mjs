import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';

test('preflight exits with open suite handles and the Windows handoff keeps credentials out of the suite',
  {timeout:10000,skip:process.platform==='win32' && 'POSIX tunnel executable fixture'},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'bridge-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const server=createServer((req,res)=>res.end(JSON.stringify({data:[{id:'fixture'}]})));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>server.close());
  const bin=join(dir,'client');
  await writeFile(bin,`#!/usr/bin/env node
const e=process.env;
if(e.CONTROL_PLANE_TUNNEL_ID!=='tunnel_example'||e.CONTROL_PLANE_API_KEY!=='fixture-key'||e.BRIDGE_LAUNCH_KEY||e.MCP_SERVER_URL)process.exit(2);
console.log('mock-'+process.argv[2]);
`,{mode:0o700});
  await mkdir(join(dir,'scripts'));
  await mkdir(join(dir,'apps/intelligence'),{recursive:true});
  await writeFile(join(dir,'scripts/conversations-100.mjs'),`
    if(process.env.BRIDGE_LAUNCH_KEY||process.env.CONTROL_PLANE_API_KEY)throw Error();
    setInterval(()=>{},60000);
    export function reviewSignals(){}
    export const conversations=Array.from({length:100},(_,i)=>({id:i+1,discovery:'',second:'',third:'',criterion:'',focus:''}));
  `);
  await writeFile(join(dir,'scripts/companion-review.mjs'),'');
  for(const f of ['contract','companion','provider'])await writeFile(join(dir,'apps/intelligence/'+f+'.mjs'),'export function companionReply(){}');
  const child=spawn(process.execPath,['src/connect.mjs','--hello-me','--chat','--from-powershell'],{env:{
    ...process.env,HELLO_ME_DIR:dir,LLM_MODEL:'fixture',LLM_PORT:String(server.address().port),
    BRIDGE_LAUNCH_ID:'tunnel_example',BRIDGE_LAUNCH_KEY:'fixture-key',TUNNEL_CLIENT_EXE:bin,MCP_SERVER_URL:'old'
  }});
  t.after(()=>child.kill());
  let out='';
  for(const stream of [child.stdout,child.stderr])stream.on('data',buf=>out+=buf);
  const [code]=await once(child,'close');
  assert.doesNotMatch(out,/fixture-key/);
  assert.equal(code,0,out);
  assert.match(out,/Preflight passed[\s\S]*mock-doctor[\s\S]*mock-run/);
});
