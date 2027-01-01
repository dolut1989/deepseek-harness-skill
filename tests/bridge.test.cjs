const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');

test('discovery only accepts the local Harness origin', async () => {
  const {loopbackEntry} = await import('../skills/deepseek-harness/scripts/discovery.mjs');
  const webServer = {port:12345, protocol:'http:'};
  const url = 'http://127.0.0.1:12345/?token=demo';
  const ctx = {webServer,connection:{},emit(web, name, base, entries) {
    entries.push({label:'dsh web',open:true,url});
  }};
  assert.equal(loopbackEntry(ctx),url);
  for (const bad of ['https://example.invalid/?token=test','http://127.0.0.1:99/?token=test','http://127.0.0.1:12345/']) {
    assert.throws(()=>loopbackEntry({webServer,connection:{authenticatedUrl:()=>bad}}));
  }
});

test('rejects unexpected redirects and filters credentials from errors', () => {
  const {validateRedirect,safeError} = require('../skills/deepseek-harness/scripts/api.cjs');
  const local = new URL('http://127.0.0.1:12345/');
  assert.equal(validateRedirect(local,'/api/remote.mux').protocol,'ws:');
  for (const location of [null,'/admin','//example.invalid/api/remote.mux','//user@127.0.0.1:12345/api/remote.mux']) {
    assert.throws(()=>validateRedirect(local,location));
  }
  for (const msg of ['?token=sampleValue','Set-Cookie: key=sampleValue','Authorization: Bearer sampleValue']) {
    assert.doesNotMatch(safeError(new Error(msg)),/sampleValue/);
  }
});

test('fake host accepts one request and recovers after a lost acknowledgment', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(),'harness-cli-'));
  if (!process.env.HARNESS_KEEP_FIXTURES) t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  // Isolate both modules before any CLI operation. No connection or real account.
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Network disabled for tests'); });
  t.mock.method(os, 'homedir', () => temp);
  const apiPath = require.resolve('../skills/deepseek-harness/scripts/api.cjs');
  delete require.cache[apiPath];
  const api = require(apiPath);
  assert.equal(api.stateDir, path.join(temp,'.codex','deepseek-harness'));
  await fs.mkdir(api.stateDir,{recursive:true});
  const {main} = require('../skills/deepseek-harness/scripts/cli.cjs');
  await assert.rejects(api.connect(),/Нет данных подключения/);
  const project=path.join(temp,'project');
  await fs.mkdir(project);
  let count=0, provider='deepseek-account';
  let text='';
  const events=[];
  const row=(type,seq,data)=>({event:{type,seq,data}});
  const host={async close(){},async rpc(method,args) {
    if(method==='session/list')return {items:[{sessionId:'demo',cwd:project,projections:{values:{title:'Review'}}}]};
    if(method==='session/projections')return {values:{title:'Review',workingDirectory:project,modelSelection:{next:{provider,model:'deepseek-flash'}}}};
    if(method==='session/state')return {running:false,queue:[],pendingInput:[],cursor:0};
    if(method==='session/events')return {cursor:4,hasMore:false,records:events};
    if(method==='session/prompt'){
      ++count;
      const {requestId,content}=args.request;
      text=content[0].text;
      events.push(row('turn/start',1,{turn:42}),row('user/message',2,{source:{rpcId:requestId}}),
        row('assistant/message',3,{turn:42,message:{content:[{type:'text',text:'All good'}]}}),
        row('turn/end',4,{turn:42,reason:{kind:'completed'}}));
      throw new Error('Connection interrupted');
    }
    throw new Error('Unexpected method');
  }};
  const results=[];
  t.mock.method(console,'log',line=>results.push(JSON.parse(line)));
  const run=(...argv)=>main([...argv,'--project',project],async()=>host);
  const file=path.join(project,'question.txt');
  await fs.writeFile(file,'Example packet');
  await run('bind','--chat','Review');
  const send=()=>run('send','--prompt-file',file,'--request-id','demo1');
  await assert.rejects(send(),/wait --run demo1/);
  assert.ok(text.includes('Example packet'));
  assert.ok(!text.includes(path.basename(temp)));
  await run('wait','--run','demo1');
  assert.equal(results.at(-1).status,'completed');
  assert.equal(results.at(-1).text,'All good');
  await send();
  assert.equal(results.at(-1).resent,false);
  await fs.writeFile(file,'Changed packet');
  await assert.rejects(send(),/request-id/);
  provider='other';
  await assert.rejects(run('send','--prompt-file',file,'--request-id','demo2'),/direct DeepSeek/);
  assert.equal(count,1);
});
