const test = require('node:test');
const assert = require('node:assert/strict');
const {invoke} = require('../skills/deepseek-harness/scripts/transport.cjs');

const task = {action:'send',title:'Review',project:process.cwd(),session:'demo-session',
  model:'deepseek-account/deepseek-flash/max',id:'example',text:'Approved example only',seconds:0};

function fakeSession(st={}) {
  const events=[];
  const event=(type,seq,data)=>({event:{type,seq,data}});
  return {events, async rpc(method,args){
    if(method==='session/projections')return {values:{title:'Review',workingDirectory:process.cwd(),
      modelSelection:{next:{provider:'deepseek-account',model:'deepseek-flash',reasoningEffort:'max'}}}};
    if(method==='session/state')return {running:false,queue:[],pendingInput:[],cursor:3,...st};
    if(method==='session/events')return {cursor:7,hasMore:false,records:events};
    if(method==='session/prompt'){
      const req=args.request;
      assert.equal(req.content[0].text,task.text);
      assert.equal(req.sessionId,task.session);
      assert.equal(req.clientTimeZone,Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
      events.push(event('turn/start',4,{turn:2}),event('user/message',5,{source:{rpcId:req.requestId}}),
        event('assistant/message',6,{turn:2,message:{content:[{type:'text',text:'Reviewed'}]}}),
        event('turn/end',7,{turn:2,reason:{kind:'completed'}}));
      return {};
    }
    throw new Error('Unapproved operation: '+method);
  }};
}

test('pinned session refuses changed identities and busy work before sending',async()=>{
  for (const [changes,st,expected] of [
    [{title:'Other'},{},'changed-session'],[{model:'Other'},{},'changed-session'],
    [{project:require('node:path').dirname(process.cwd())},{},'wrong-project'],
    [{},{running:true},'busy'],[{},{pendingInput:['example']},'busy']]){
    const api=fakeSession(st);
    const result=await invoke(api,{...task,...changes},()=>assert.fail('unexpected receipt'));
    assert.equal(result.state,expected);
    assert.deepEqual(api.events,[]);
  }
});

test('pinned dispatch persists receipt first and waits without another prompt',async()=>{
  const api=fakeSession();
  let receipt;
  const result=await invoke(api,task,record=>{
    assert.equal(api.events.length,0);
    receipt=record;
  });
  assert.equal(receipt.baseline,3);
  assert.equal(result.state,'completed');
  assert.equal(result.text,'Reviewed');
  const again=await invoke(api,{...task,...receipt,action:'wait'},()=>assert.fail('second send'));
  assert.deepEqual(again,result);
  assert.equal(api.events.length,4);
});
