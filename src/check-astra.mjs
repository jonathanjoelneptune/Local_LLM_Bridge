// One optional, interactive test. Never reads a book, phone, or chat.
import {createInterface} from 'node:readline/promises';
import {pathToFileURL} from 'node:url';
import {askAstra,buildReading} from './astra.mjs';

const activity={chapter:12,title:'One small try',task:'Practice just the opening line of your question. You can keep it private.',origin:'example'};
export const preview={mode:'chapter',style:2,lines:[
 {...activity,role:'plan',prompt:activity.task,answer:'Hi, who picks the singers for a game?'},
 {...activity,role:'memory',prompt:'How did it feel to try the first line?',answer:'I liked trying it with no audience.'}
]};

// Only these fixed labels leave the validator. Never print a rejected
// response, the provider's error message, environment or exception details.
const checks={
 LIMIT:'The model ran out of output tokens.',
 INCOMPLETE:'The response did not finish.',
 ENVELOPE:'Expected one completed assistant message.',
 REFUSAL:'The model declined the request.',
 JSON:'The response was not valid JSON.',
 FORMAT:'The reading was missing its expected fields.',
 ABSTAIN:'Astra chose to skip this example.',
 SOURCES:'The references did not match the selected answers.',
 CHAPTERS:'The reading missed a required part of the selected journey.',
 NOTE:'The note was empty, too long or contained invalid characters.',
 QUESTION:'The note needed one follow-up question at the end.',
 ENDING:'A notice or celebration must end without a question.',
 CHOICES:'Expected three or four different short replies for a question and none for a statement.',
 CONTENT:'The response did not pass the content checks.',
 VOICE:'The response used a blocked phrase.',
 CONTEXT:'The response may have mixed up the activity or presumed a motive.',
 GROUNDING:'The note did not reuse a specific word from an answer in each cited chapter.',
 SIZE:'The reading exceeded the phone message limit.'
};
export function explainFailure(error){
 const {check,status}=error||{};
 if(status===400||check==='INPUT')return '[INPUT] The local example failed validation. No request sent.';
 if(status===403)return '[ACCESS] Check the saved project key, Responses permissions and model access.';
 if(status===429)return '[USAGE] A usage or rate limit was reached.';
 if(check==='REQUEST')return '[REQUEST] The API declined the model or request format.';
 if(check==='RESPONSE')return '[RESPONSE] The response could not be read.';
 if(status===422&&typeof check==='string'&&Object.hasOwn(checks,check))
  return 'OpenAI responded. Reading withheld ['+check+'] '+checks[check];
 return '[UNAVAILABLE] Check internet access and API project settings.';
}

async function main(){
 if(!process.stdin.isTTY||!process.stdout.isTTY){process.exitCode=1;return;}
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{
  buildReading(preview);
  console.log('Local example validated. Only the following fictional data and companion instructions go to OpenAI.');
  console.log(JSON.stringify(preview,null,2));
  if((await rl.question('Send one paid test request? Type YES to continue. ')).trim()!=='YES'){
   console.log('Cancelled. No request sent.');
   return;
  }
  const reply=JSON.parse(await askAstra(preview));
  console.log('\n[PASS] OpenAI responded and the reading passed the checks.\nCheck that this is about practicing a question.\n');
  console.log(reply.note);
  for(const option of reply.choices)console.log('  '+option);
 }catch(e){
  console.log(explainFailure(e));
  console.log('No automatic retry. For troubleshooting, share only the bracketed code.');
  process.exitCode=1;
 }finally{rl.close();}
}
if(import.meta.main??(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url))await main();
