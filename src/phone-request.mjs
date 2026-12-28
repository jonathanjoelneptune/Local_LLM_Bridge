// Shared dispatch after phone authentication. Gateways own rate limits and cancellation.
const exact=(obj,fields)=>obj&&Object.getPrototypeOf(obj)===Object.prototype&&
 Object.keys(obj).length===fields.length&&fields.every(k=>Object.hasOwn(obj,k));

export function validPhoneRequest(op,body){
 if(op==='astra'){
  // askAstra validates individual fields before accessing the key or provider.
  return exact(body,['mode','style','lines'])&&Buffer.byteLength(JSON.stringify(body))<=20000;
 }
 return op==='chat'&&exact(body,['discovery','follow','history'])&&typeof body.discovery==='string'&&body.discovery.length<=600&&
  Array.isArray(body.history)&&body.history.length<=4&&(body.follow||!body.history.length)&&Buffer.byteLength(JSON.stringify(body))<=24000;
}

export async function phoneReply(op,body,signal,answer,astra){
 const cloud=op==='astra';
 if(cloud&&!astra)return {status:403};
 if(!cloud&&body.follow===null)delete body.history;
 try{
  const text=await (cloud?astra:answer)(body,signal);
  if(typeof text!=='string'||!text.trim()||text.length>(cloud?1200:240))return {status:503};
  return {status:200,text};
 }catch(e){
  // Never relay provider errors, prompts or credentials to the device.
  if(cloud)return {status:[400,403,422,429,503].includes(e?.status)?e.status:503};
  return {status:e?.message==='Ineligible'?422:503};
 }
}
