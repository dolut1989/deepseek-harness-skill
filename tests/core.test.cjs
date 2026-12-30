const test=require('node:test');
const assert=require('node:assert/strict');
const {chooseChat,ensureBinding,ensureIdle,analyzeEvents,projectKey}=require('../skills/deepseek-harness/scripts/core.cjs');
const {args,lock}=require('../skills/deepseek-harness/scripts/cli.cjs');
const e=(type,seq,data)=>({type:'event',event:{type,seq,data}});
test('duplicate titles fail instead of routing to first chat',()=>{
 const chats=[{sessionId:'a',title:'Демо'},{sessionId:'b',title:'ДЕМО'}];
 assert.throws(()=>chooseChat(chats,'Демо'),/неоднозначно/);
 assert.equal(chooseChat(chats,null,'b').sessionId,'b');
 assert.throws(()=>chooseChat(chats,'Missing'),/не найден/);
 assert.throws(()=>chooseChat(chats,'Another name','b'),/не найден/);
});
test('unsupported routing flags are rejected rather than ignored',()=>{
 assert.throws(()=>args(['send','--chat','Different','--prompt-file','x']),/не применяется/);
 assert.throws(()=>args(['send','--unknown','x']),/Неизвестный/);
 assert.equal(args(['bind','--chat','A']).chat,'A');
});
test('named pipe prevents simultaneous ownership and releases cleanly',async()=>{
 const name='test-'+require('node:crypto').randomUUID();
 const release=await lock(name);
 try { await assert.rejects(lock(name),/Другой вызов/); } finally { await release(); }
 const releaseAgain=await lock(name);await releaseAgain();
});
test('separate projects cannot silently share a bound chat',()=>{
 assert.throws(()=>ensureBinding({a:{projectKey:'c:/a',project:'C:/a',sessionId:'s'}},'c:/b',{sessionId:'s'}),/другому проекту/);
 ensureBinding({a:{projectKey:'c:/a',sessionId:'s'}},'c:/a',{sessionId:'s'});
 assert.equal(projectKey('C:/A/'),projectKey('c:\\a'));
});
test('running, queued and waiting chats reject a new send',()=>{
 for(const state of [null,{running:true},{running:false,queue:[{}]},{pendingInput:[{}]}]) assert.throws(()=>ensureIdle(state));
 ensureIdle({running:false,queue:[],pendingInput:[]});
});
test('answers are correlated by durable request and turn, not latest text',()=>{
 const rows=[e('turn/start',1,{turn:1}),e('user/message',2,{source:{rpcId:'ours'}}),
 e('assistant/message',3,{turn:1,message:{content:[{type:'thinking',text:'private'},{type:'text',text:'Наш ответ'}]}}),
 e('turn/end',4,{turn:1,reason:{kind:'completed'}}),e('turn/start',5,{turn:2}),
 e('user/message',6,{source:{rpcId:'other'}}),e('assistant/message',7,{turn:2,message:{content:[{type:'text',text:'Чужой ответ'}]}}),
 e('turn/end',8,{turn:2,reason:{kind:'completed'}})];
 const result=analyzeEvents(rows,'ours');
 assert.equal(result.text,'Наш ответ');assert.equal(result.endSeq,4);assert.equal(result.turn,1);
 assert.equal(analyzeEvents(rows,'absent').admitted,false);
 assert.equal(analyzeEvents(rows,'ours',3).admitted,false);
});
test('partial, failed and ambiguous histories are not called successful',()=>{
 const rows=[e('turn/start',1,{turn:1}),e('user/message',2,{source:{rpcId:'ours'}})];
 assert.equal(analyzeEvents(rows,'ours').complete,false);
 assert.throws(()=>analyzeEvents(rows.slice(1),'ours'),/начало/);
 assert.throws(()=>analyzeEvents([...rows,e('user/message',3,{source:{rpcId:'ours'}})],'ours'),/нескольких/);
 const failed=analyzeEvents([...rows,e('turn/end',4,{turn:1,reason:{kind:'error'}})],'ours');
 assert.equal(failed.completion,'error');
});
