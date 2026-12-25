// Single-user local state. Only the supervisor opts in. No free-form chat or credentials.
import {mkdirSync,readFileSync,writeFileSync,renameSync,unlinkSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

export function storage(dir){
  mkdirSync(dir,{recursive:true,mode:0o700});
  function read(name){
    try{return JSON.parse(readFileSync(join(dir,name),'utf8'));}
    catch(e){if(e.code==='ENOENT')return null;throw Error('Cannot read supervisor state: '+name);}
  }
  function write(name,data){
    const target=join(dir,name),tmp=target+'.'+randomUUID()+'.tmp';
    try{writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:'wx'});for(let i=0;;i++){
      try{renameSync(tmp,target);break;}
      catch(e){
        if(!['EBUSY','EACCES','EPERM'].includes(e.code)||i>=4)throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20*(2**i));
      }
    }}
    finally{rmSync(tmp,{force:true});}
  }
  function remove(name){rmSync(join(dir,name),{force:true});}
  function lock(name){
    const file=join(dir,name),id=randomUUID();
    for(let attempt=0;attempt<2;attempt++){
      try{
        writeFileSync(file,JSON.stringify({pid:process.pid,id}),{flag:'wx',mode:0o600});
        return ()=>{if(read(name)?.id===id)remove(name);};
      }catch(e){
        if(e.code!=='EEXIST')throw e;
        const owner=read(name);
        if(!owner)continue;
        try{process.kill(owner.pid,0);return null;}
        catch(err){if(err.code!=='ESRCH')return null;}
        if(read(name)?.id===owner.id)try{unlinkSync(file);}catch{return null;}
      }
    }
    return null;
  }
  return {read,write,remove,lock};
}
export function pending(saved){
  return !!saved?.jobs.some(j=>['running','queued'].includes(j.state));
}
export function checkpoint(db,queue){
  const jobs=queue.map(({runner,controller,...data})=>data);
  const saved={at:Date.now(),jobs};
  db.write('evaluation.json',saved);
  if(!pending(saved)){
    const history=db.read('history.json')||[];
    const summaries=jobs.map(j=>({id:j.id,model:j.model,revision:j.revision,first:j.first,total:j.count,
      state:j.state,processed:j.rows.length,completed:j.rows.filter(r=>r.complete).length,at:saved.at}));
    db.write('history.json',[...summaries,...history.filter(j=>!jobs.some(k=>k.id===j.id))].slice(0,60));
  }
}
