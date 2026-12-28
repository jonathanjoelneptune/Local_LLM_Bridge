// Session-only credentials. The entire session dies with its temporary tunnel.
import {createServer} from 'node:http';
import {randomBytes,createHash,createHmac,createCipheriv,createDecipheriv} from 'node:crypto';

const b64=b=>b.toString('base64url');
const decode=s=>Buffer.from(s,'base64url');
const exact=(obj,keys)=>obj&&Object.getPrototypeOf(obj)===Object.prototype&&Object.keys(obj).sort().join()===keys;
const idOf=k=>b64(createHash('sha256').update(k).digest().subarray(0,16));
const key=(secret,direction)=>createHmac('sha256',secret).update('HelloMe/1/'+direction).digest();
export function unpack(secret,host,nonce,data){
 const bytes=decode(data);
 const d=createDecipheriv('aes-256-gcm',key(secret,'request'),decode(nonce));
 d.setAAD(Buffer.from('HelloMe/1|'+host+'|request'));
 d.setAuthTag(bytes.subarray(-16));
 return Buffer.concat([d.update(bytes.subarray(0,-16)),d.final()]).toString();
}
function pack(secret,host,nonce,body){
 const iv=randomBytes(12);
 const c=createCipheriv('aes-256-gcm',key(secret,'response'),iv);
 c.setAAD(Buffer.from('HelloMe/1|'+host+'|'+nonce));
 return b64(iv)+'.'+b64(Buffer.concat([c.update(JSON.stringify(body)),c.final(),c.getAuthTag()]));
}

export function webGateway(answer,available,event=()=>{},now=Date.now){
 let host='',invite,busy=false,next=0,total=0,reset=0;
 const devices=new Map();
 let browser=false,posts=0,last='No request received',clockIssue=false;
 function diagnostics(){
  const code=!invite?'used or absent':now()>=invite.expires?'expired':'active';
  return 'Browser check: '+(browser?'reached':'not seen')+'. POSTs since code: '+posts+'. Last: '+last+'. Code: '+code+'.'+(clockIssue?' Check automatic date and time on both devices.':'');
 }
 const server=createServer({requestTimeout:10000,headersTimeout:6000,maxHeaderSize:16384,connectionsCheckingInterval:2000},async(req,res)=>{
  function send(code,body={}){
   if(res.destroyed||res.headersSent)return;
   res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',Connection:'close'});
   res.end(JSON.stringify(body));
  }
  try{
   if(!host||req.socket.remoteAddress!=='127.0.0.1')return send(403);
   if(req.method==='GET'&&['/','/ready','/ready/'].includes(req.url.split('?')[0])){
    browser=true;
    res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    return res.end('Hello, me. Route ready. Return to the PC and press P then Enter for a private pairing code.');
   }
   if(req.method!=='POST')return send(403);
   posts++;
   last='unexpected route or headers';
   if(req.url!=='/v1'||req.headers.origin!==undefined||
      req.headers['content-type']!=='application/json'||req.headers['content-encoding']||req.headers.authorization)return send(403);
   last='request limit';
   if(now()>=reset){total=0;reset=now()+60000;}
   if(++total>240)return send(429);
   last='invalid body or size';
   const size=req.headers['content-length'];
   if(size!==undefined&&(!/^\d+$/.test(size)||Number(size)>34000))return send(413);
   const chunks=[];
   let received=0;
   for await(const b of req){
    received+=b.length;
    if(received>34000)return send(413);
    chunks.push(b);
   }
   const outer=JSON.parse(Buffer.concat(chunks).toString());
   if(!exact(outer,'packet')||typeof outer.packet!=='string'||!/^[-\w]{22}\.[-\w]{16}\.[-\w]{22,33000}$/.test(outer.packet))return send(400);
   const [id,nonce,ciphertext]=outer.packet.split('.');
   const pairing=invite?.id===id&&now()<invite.expires;
   const device=pairing?invite:devices.get(id);
   if(!device){last=invite?.id===id?'expired code':'unknown or replaced code';return send(401);}
   last='failed authentication';
   const secret=device.secret;
   let msg;
   try{msg=JSON.parse(unpack(secret,host,nonce,ciphertext));}catch{return send(401);}
   const respond=(status,data={})=>send(200,{packet:pack(secret,host,nonce,{status,...data})});
   last='invalid request format';
   if(!exact(msg,'body,op,ts')||!Number.isSafeInteger(msg.ts))return send(401);
   if(Math.abs(now()-msg.ts)>120000){clockIssue=true;last='clock mismatch';return send(401);}
   const {op,body}=msg;
   if(pairing){
    if(op!=='pair'||!exact(body,'')||devices.size>=8)return send(403);
    last='paired';invite=null;
    const bytes=randomBytes(32),number=++next;
    devices.set(idOf(bytes),{number,secret:bytes,seen:new Map(),quota:0,until:0});
    event('Paired phone '+number);
    return respond(200,{token:b64(bytes)});
   }
   last='authenticated request';
   if(now()>=device.until){device.quota=0;device.until=now()+60000;}
   if(++device.quota>25)return respond(429);
   for(const [n,expires] of device.seen)if(expires<now())device.seen.delete(n);
   if(device.seen.has(nonce))return send(401);
   device.seen.set(nonce,msg.ts+120000);
   if(busy)return respond(429);
   if(op==='check'&&exact(body,''))return respond(await available()&&devices.has(id)?200:503);
   if(op!=='chat'||!exact(body,'discovery,follow,history')||typeof body.discovery!=='string'||body.discovery.length>600||
     !Array.isArray(body.history)||body.history.length>4||(!body.follow&&body.history.length)||Buffer.byteLength(JSON.stringify(body))>24000)return respond(400);
   if(body.follow===null)delete body.history;
   busy=true;
   const controller=new AbortController();
   device.controller=controller;
   res.once('close',()=>controller.abort());
   try{
    const text=await answer(body,controller.signal);
    if(!devices.has(id))return send(401);
    if(typeof text!=='string'||!text.trim()||text.length>240)return respond(503);
    respond(200,{text});
   }catch(e){respond(e.message==='Ineligible'?422:503);}
   finally{busy=false;delete device.controller;}
  }catch{send(400);}
 });
 server.maxConnections=16;
 return {
  server,diagnostics,
  configure(name){
   if(host||!/^([a-z0-9-]{1,63})\.trycloudflare\.com$/.test(name))throw Error('Invalid temporary address');
   host=name;
  },
  issue(){
   if(!host||devices.size>=8)throw Error('Check the tunnel or revoke a phone.');
   const secret=randomBytes(32);
   posts=0;clockIssue=false;last='No request received';
   invite={secret,id:idOf(secret),expires:now()+600000};
   return 'HelloWeb '+host+'#'+b64(secret);
  },
  list:()=>Array.from(devices.values(),d=>d.number),
  revoke(number){
   for(const [id,d] of devices)if(d.number===number){
    devices.delete(id);d.controller?.abort();return true;
   }
   return false;
  }
 };
}
