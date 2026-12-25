import test from 'node:test';
import assert from 'node:assert/strict';
import {environment,tunnelEnv,preview,modelReady,previews} from '../src/desktop.mjs';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';

test('preview env excludes tunnel settings and model credentials',()=>{
  const clean=environment({mCp_Command:'other',CONTROL_PLANE_API_KEY:'secret',LLM_TOKEN:'token',OPENAI_API_KEY:'key',NODE_OPTIONS:'options',HEALTH_LISTEN_ADDR:'other',PORT:'4176'});
  assert.deepEqual(clean,{PORT:'4176'});
  const auth={id:'tunnel_test',key:'fictional-test-key'};
  const vars=tunnelEnv(clean,'E:/Projects/hello-me','E:/Bridge/server.mjs',auth);
  assert.equal(vars.CONTROL_PLANE_API_KEY,auth.key);
  assert.equal(vars.HEALTH_LISTEN_ADDR,'127.0.0.1:8097');
  assert.equal(vars.MCP_COMMAND,'node E:/Bridge/server.mjs --suite-dir=E:/Projects/hello-me --chat');
  assert.throws(()=>tunnelEnv(clean,'bad path','server',auth));
  assert.throws(()=>tunnelEnv(clean,'home','server',{...auth,key:'bad key'}));
});
test('a running model needs no CLI and an absent model uses the configured identifier',async t=>{
  let models=['fixture'],commands=[];
  const client={models:async()=>models};
  const cli=async args=>{commands.push(args);models=['fixture'];};
  await modelReady(client,1234,'fixture',cli);
  assert.deepEqual(commands,[]);
  const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>s.close());
  models=[];
  await modelReady(client,s.address().port,'fixture',cli);
  assert.deepEqual(commands,[['load','fixture','--identifier','fixture']]);
});
test('cold start brings up the daemon and loopback listener only',async t=>{
  const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');
  const port=s.address().port;s.close();await once(s,'close');
  const commands=[];
  await modelReady({models:async()=>s.listening?['fixture']:[]},port,'fixture',async args=>{
    commands.push(args);
    if(args[0]==='server'){s.listen(port,'127.0.0.1');await once(s,'listening');t.after(()=>s.close());}
  });
  assert.deepEqual(commands,[['daemon','up'],['server','start','--bind','127.0.0.1','--port',String(port)]]);
});
test('matching preview is reused and a conflicting service is left alone',async t=>{
  const home=await mkdtemp(join(tmpdir(),'preview-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  await mkdir(join(home,'apps/mobile'),{recursive:true});
  await writeFile(join(home,'apps/mobile/index.html'),'expected');
  let page='expected';
  const s=createServer((req,res)=>res.end(page));s.listen(0,'127.0.0.1');await once(s,'listening');t.after(()=>s.close());
  const start=()=>preview(home,'mobile',s.address().port,{},()=>assert.fail('should not launch'));
  assert.equal(await start(),'already running');
  page='unrelated';
  await assert.rejects(start(),/in use/);
  assert.ok(s.listening);
});
test('optional integration starts all four actual previews in temporary data directories',{skip:!process.env.HELLO_ME_DIR},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'hello-services-'));
  const children=[];
  t.after(async()=>{
    await Promise.all(children.filter(c=>c.exitCode===null&&c.signalCode===null).map(c=>{const done=once(c,'close');c.kill();return done;}));
    await rm(dir,{recursive:true,force:true});
  });
  const env={...environment(process.env),HOME:dir,USERPROFILE:dir,HELLO_ME_VAULT_DATA:join(dir,'vault'),HELLO_ME_VAULT_BACKUP:join(dir,'backup'),HELLO_ME_RELEASE_DATA:join(dir,'publisher')};
  for(const app of previews){
    const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');
    const port=s.address().port;s.close();await once(s,'close');
    const launch=(bin,args,cwd,env)=>{const c=spawn(bin,args,{cwd,env,stdio:['ignore','ignore','inherit']});children.push(c);return c;};
    const start=()=>preview(resolve(process.env.HELLO_ME_DIR),app,port,env,launch);
    assert.equal(await start(),'started',app);
    assert.equal(await start(),'already running',app);
  }
  assert.equal(children.length,4);
});
