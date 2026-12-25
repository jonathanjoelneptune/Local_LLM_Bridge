import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {check} from './local.mjs';

// Optional trusted local checkout. No tool can specify paths or fetch code.
export async function loadSuite(root=process.env.HELLO_ME_DIR){
  if(!root)return null;
  const path=relative=>resolve(root,relative);
  try{
    const digest=createHash('sha256');
    for(const file of ['scripts/conversations-100.mjs','scripts/companion-review.mjs','apps/intelligence/companion.mjs','apps/intelligence/contract.mjs','apps/intelligence/provider.mjs']){
      digest.update((await readFile(path(file),'utf8')).replaceAll('\r\n','\n'));
    }
    const {conversations:original,reviewSignals,expanded,nextLine}=await import(pathToFileURL(path('scripts/conversations-100.mjs')));
    const {companionReply,personalityFiles}=await import(pathToFileURL(path('apps/intelligence/companion.mjs')));
    if(personalityFiles){
      for(const file of ['apps/intelligence/personality/rules.json','apps/intelligence/personality/planner.mjs'])
        digest.update((await readFile(path(file),'utf8')).replaceAll('\r\n','\n'));
    }
    const conversations=expanded||original;
    if(expanded){
      check([200,300,400].includes(expanded.length)&&original.length===100&&original.every((s,i)=>s===expanded[i]));
      digest.update((await readFile(path('scripts/new-conversations.mjs'),'utf8')).replaceAll('\r\n','\n'));
    }
    if(expanded?.length>=300){
      check(expanded.slice(200).every(s=>s.tone==='chat'));
      digest.update((await readFile(path('scripts/friendship.mjs'),'utf8')).replaceAll('\r\n','\n'));
    }
    if(expanded?.length===400){
      check(typeof nextLine==='function'&&expanded.slice(300).every(s=>Number.isInteger(s.limit)&&s.limit>=8&&s.limit<=15));
      digest.update((await readFile(path('scripts/adaptive.mjs'),'utf8')).replaceAll('\r\n','\n'));
    }
    check([100,200,300,400].includes(conversations.length)&&conversations.every((s,i)=>s.id===i+1&&
      ['discovery','second','third','criterion','focus'].every(k=>typeof s[k]==='string'&&s[k].length<=2000)));
    check(typeof reviewSignals==='function'&&typeof companionReply==='function');
    return {conversations,reviewSignals,companionReply,nextLine,revision:digest.digest('hex').slice(0,16)};
  }catch{return null;}
}

// Reuse the application's message builder and response validator. The bridge
// supplies only the fixed transport. It cannot follow a model-supplied URL.
export async function play(s,job,suite,client,record){
  const config={local:{provider:'local',url:client.url,model:job.model}};
  const base={destination:new URL(client.url).origin,model:job.model,area:'myself',tone:s.tone==='chat'?'chat':'listen',discovery:s.discovery};
  const turns=[],diagnostics=[],started=performance.now(),history=[];
  let failure='validation',follow=null;
  const send=async(url,opts)=>{
    check(url===client.url&&opts.method==='POST');
    const body=JSON.parse(opts.body);
    check(body.model===job.model&&body.stream===false&&!body.tools);
    try{
      const reply=await client.complete(body.messages,AbortSignal.any([job.controller.signal,opts.signal]),body);
      record(reply);
      return Response.json({choices:[{finish_reason:'stop',message:{content:reply.text}}]});
    }catch(error){failure='provider';throw error;}
  };
  const inputs=[],branches=[],limit=s.limit||3;
  for(let i=0;i<limit;i++){
    const {line,branch}=s.limit?suite.nextLine(s,turns):{line:[s.discovery,s.second,s.third][i],branch:'fixed'};
    inputs.push(line);branches.push(branch);
    if(i)follow={question:turns.at(-1),answer:line};
    if(job.controller.signal.aborted)break;
    job.turn=turns.length+1;
    try{
      const question=await suite.companionReply({...base,follow,...(history.length?{history:history.slice(-4)}:{})},config,send,job.controller.signal,{retry:true,fallback:false,report:d=>diagnostics.push(d)});
      turns.push(question);
      if(follow)history.push(follow);

    }catch{break;}
  }
  return {...s,turns,...(s.limit?{inputs,branches}:{}),...(diagnostics.length?{diagnostics}:{}),complete:turns.length===limit,milliseconds:Math.round(performance.now()-started),
    failure:turns.length===limit?null:failure};
}
