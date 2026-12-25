// Public, fictional smoke scenarios for bridge installations without a separate app.
export const demo={
  revision:'demo-v1',
  conversations:[
    ['The library opens at nine.','Actually, it opens at ten on Friday.','When does it open on Friday?','Use the correction.'],
    ['We are taking a train to the coast.','There are three people in our group.','Summarize our plan in one sentence.','Include the group size and transport.'],
    ['I have apples and pears.','I used the last pear.','Which fruit do I have left?','Only apples remain.']
  ].map(([discovery,second,third,criterion],i)=>({id:i+1,discovery,second,third,criterion,focus:'demo'})),
  async companionReply(input,config,send){
    const messages=[{role:'user',content:input.discovery}];
    for(const t of [...(input.history||[]),input.follow].filter(Boolean)){
      messages.push({role:'assistant',content:t.question},{role:'user',content:t.answer});
    }
    const response=await send(config.local.url,{method:'POST',signal:AbortSignal.timeout(30000),
      body:JSON.stringify({model:input.model,messages,stream:false})});
    return (await response.json()).choices[0].message.content;
  },
  reviewSignals:rows=>({attempted:rows.length,completed:rows.filter(r=>r.complete).length})
};
