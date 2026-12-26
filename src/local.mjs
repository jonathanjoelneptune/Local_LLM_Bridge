// All downstream traffic stays on the operator's fixed IPv4 loopback endpoint.
export class BridgeError extends Error {}
export function check(condition, message='Invalid arguments'){
  if(!condition) throw new BridgeError(message);
}
const safeId = id => typeof id==='string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,119}$/.test(id);
export function settings(env=process.env){
  const port=Number(env.LLM_PORT||1234);
  const model=env.LLM_MODEL||'qwen3.5-9b';
  check(Number.isInteger(port)&&port>0&&port<=65535,'Invalid LLM_PORT');
  check(safeId(model)&&!/cloud/i.test(model),'Invalid local model ID');
  const compare=env.LLM_COMPARE_MODEL||'';
  check(!compare||(safeId(compare)&&compare!==model&&!/cloud|embed/i.test(compare)),'Invalid comparison model');
  const trial=env.LLM_TRIAL_MODEL||'';
  check(!trial||(!compare&&safeId(trial)&&trial!==model&&!/cloud|embed|rerank/i.test(trial)),'Invalid trial model');
  return {...(trial?{trial}:{}),...(compare?{compare}:{}),base:'http://127.0.0.1:'+port+'/v1',model,token:env.LLM_TOKEN||'',chat:env.BRIDGE_CHAT==='1'};
}
export function safeError(error){
  return error instanceof BridgeError ? error.message : 'Operation failed';
}
export function localClient(config,transport=fetch){
  const {base,model,token}=config;
  const url=base+'/chat/completions';
  async function request(payload,signal,timeout,native=false){
    const headers={'Content-Type':'application/json'};
    if(token)headers.Authorization='Bearer '+token;
    const deadline=AbortSignal.timeout(timeout);
    const combined=signal?AbortSignal.any([signal,deadline]):deadline;
    try{
      const response=await transport(native?new URL('/api/v1/models',base).href:payload?url:base+'/models',{
        method:payload?'POST':'GET',headers,redirect:'error',signal:combined,
        body:payload?JSON.stringify(payload):undefined
      });
      if(!response.ok){
        await response.body?.cancel();
        throw new BridgeError('LM Studio HTTP '+response.status);
      }
      const chunks=[];
      let size=0;
      for await(const chunk of response.body){
        size+=chunk.length;
        check(size<=524288,'LM Studio response too large');
        chunks.push(chunk);
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    }catch(error){
      if(error instanceof BridgeError)throw error;
      if(signal?.aborted)throw new BridgeError('Cancelled');
      if(deadline.aborted)throw new BridgeError('LM Studio timeout');
      throw new BridgeError('Check local server, port and response format');
    }
  }
  async function models(){
    const data=await request(null,null,5000);
    check(Array.isArray(data?.data),'Invalid model list');
    return [...new Set(data.data.map(m=>m?.id).filter(safeId))].slice(0,256);
  }
  async function ready(){
    check((await models()).includes(model),'Configured model missing. Check list_models and LLM_MODEL.');
  }
  async function complete(messages,signal,{temperature=0.65,max_tokens=768,timeout=30000}={}){
    const start=performance.now();
    // Match the low-latency companion profile on the two managed local models.
    const fast=(config.directPhone===true&&model==='qwen3.5-9b')||config.trial==='gemma-4-26b-a4b-it'&&[config.trial,'qwen3.5-9b'].includes(model);
    const data=await request({model,messages,temperature,max_tokens,stream:false,...(fast?{reasoning_effort:'none'}:{})},signal,timeout);
    const choice=data?.choices?.[0];
    check(choice?.finish_reason!=='length','Reply reached the token limit');
    check(choice?.finish_reason==='stop','Model did not finish with stop');
    const message=choice.message;
    check(message && !message.refusal,'Missing message or refusal');
    const calls=message.tool_calls;
    check((calls==null || (Array.isArray(calls)&&calls.length===0)) && message.function_call==null,'Unexpected tool or function call');
    const text=choice.message.content;
    check(typeof text==='string'&&text.trim()&&text.length<=8000,'Invalid text response');
    const tokens=data.usage?.completion_tokens;
    return {text,ms:Math.round(performance.now()-start),tokens:Number.isSafeInteger(tokens)&&tokens>=0?tokens:null};
  }
  async function residency(){
    if(!config.trial)return null;
    try{
      const data=await request(null,null,3000,true);
      const number=n=>Number.isSafeInteger(n)&&n>=0?n:null;
      return [model,config.trial].map(id=>{
        const m=data.models.find(x=>x.key===id||x.loaded_instances?.some(i=>i.id===id));
        if(!m)return null;
        return {model:id,bytes:number(m.size_bytes),quantization:/^[A-Z0-9_]{1,16}$/.test(m.quantization?.name)?m.quantization.name:null,
          instances:m.loaded_instances.slice(0,4).map(({config:c})=>({context:number(c?.context_length),parallel:number(c?.parallel)}))};
      });
    }catch{return null;}
  }
  return {models,ready,complete,url,residency};
}
