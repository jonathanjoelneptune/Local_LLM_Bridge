import test from 'node:test';
import assert from 'node:assert/strict';
import {readAstraKey} from '../src/astra-key.mjs';

const env={SystemRoot:'C:\\Windows',USERPROFILE:'C:\\Users\\fixture',LOCALAPPDATA:'C:\\Users\\fixture\\AppData\\Local',
 OPENAI_API_KEY:'not-a-source',LLM_TOKEN:'private',CONTROL_PLANE_TOKEN:'private'};
const platform='win32',key='sk-proj-'+'x'.repeat(30);

test('Astra uses a private pipe to Windows PowerShell with no inherited service secrets',async()=>{
 let calls=0;
 const run=async(exe,args,opts)=>{
  calls++;
  assert.equal(exe,'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.match(args[args.indexOf('-File')+1],/[/\\]astra-key\.ps1$/);
  assert.deepEqual(args.slice(-2),['-Action','Read']);
  assert.ok(args.includes('-NoProfile')&&args.includes('-NonInteractive'));
  assert.deepEqual(Object.keys(opts.env).sort(),['LOCALAPPDATA','SystemRoot','USERPROFILE']);
  assert.ok(!JSON.stringify([exe,args,opts]).includes(key));
  return {stdout:calls===1?key:''};
 };
 assert.equal(await readAstraKey({platform,env,run}),key);
 assert.equal(await readAstraKey({platform,env,run}),'');
 assert.equal(calls,2);
});

test('Astra stays disabled on missing, invalid or inaccessible local keys',async()=>{
 let calls=0;
 const run=async()=>{calls++;throw Error('private failure');};
 assert.equal(await readAstraKey({platform:'linux',env,run}),'');
 assert.equal(await readAstraKey({platform,env:{},run}),'');
 assert.equal(calls,0);
 assert.equal(await readAstraKey({platform,env,run}),'');
 assert.equal(calls,1);
 for(const stdout of ['','sk-too_short',key+'\r\n',key+'\nextra-output','x'.repeat(600)]){
  assert.equal(await readAstraKey({platform,env,run:async()=>({stdout})}),'');
 }
});
