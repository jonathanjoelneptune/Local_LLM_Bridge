// One optional, interactive test. Never reads a book, phone, or chat.
import {createInterface} from 'node:readline/promises';
import {askAstra} from './astra.mjs';

const activity={chapter:12,title:'One small try',task:'Practice just the opening line of your question. You can keep it private.',origin:'example'};
const preview={mode:'chapter',style:2,lines:[
 {...activity,role:'plan',prompt:activity.task,answer:'Hi, who picks the singers for a game?'},
 {...activity,role:'memory',prompt:'How did it feel to try the first line?',answer:'I liked trying it with no audience.'}
]};
if(!process.stdin.isTTY||!process.stdout.isTTY)process.exit(1);
const rl=createInterface({input:process.stdin,output:process.stdout});
try{
 console.log('Astra setup check. Only the fictional example below goes to OpenAI with the companion instructions.');
 console.log(JSON.stringify(preview,null,2));
 if((await rl.question('Send one paid test request? Type YES to continue. ')).trim()==='YES'){
  const reply=JSON.parse(await askAstra(preview));
  console.log('\nAstra replied. Check that this is about rehearsing a question, not singing a lyric.\n');
  console.log(reply.note);
  for(const option of reply.choices)console.log('  '+option);
 }else console.log('Cancelled. No request sent.');
}catch(e){
 console.log(({403:'Run Set up Astra.cmd and check Responses permissions and model access.',
  422:'The response did not pass the reading checks. No retry was made.',
  429:'A usage or rate limit was reached.'})[e.status]||'Test unavailable. Check internet access and API project settings.');
 process.exitCode=1;
}finally{rl.close();}
