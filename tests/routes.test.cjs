const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
test('provision once, keep existing bindings, fail closed on conflicts',async t=>{
  const home=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'harness-router-')));
  t.mock.method(os,'homedir',()=>home);
  const {stateDir}=require('../skills/deepseek-harness/scripts/api.cjs');
  const {ensureRoute}=require('../skills/deepseek-harness/scripts/cli.cjs');
  const {protect}=require('../skills/deepseek-harness/scripts/routes.cjs');
  await fs.mkdir(stateDir,{recursive:true});
  const project=path.join(home,'Тест'),other=path.join(home,'Other');
  for(const dir of [project,other])await fs.mkdir(dir);
  const items=[];
  let fail=false;
  const api={async rpc(method,{request}){
    if(method==='session/list')return {items};
    if(method==='session/create'){
      const {sessionId,cwd}=request;
      items.push({sessionId,cwd,formatStatus:'current',running:false,blank:false,updatedAt:Date.now(),projections:{values:{title:'New'}}});
      if(fail)throw Error('interrupted');
      return {sessionId};
    }
    if(method==='session/rename'){
      const c=items.find(r=>r.sessionId===request.sessionId);
      assert.equal(c.projections.values.title,'New');
      c.projections.values.title=request.title;
      return {title:request.title};
    }
    assert.fail(method);
  }};
  const [one,two]=await Promise.all([ensureRoute(api,project),ensureRoute(api,project)]);
  assert.equal(one.sessionId,two.sessionId);
  assert.notEqual(one.created,two.created);
  assert.equal((await ensureRoute(api,project)).sessionId,one.sessionId);
  assert.equal(items.length,1);
  const analyst=await ensureRoute(api,project,'analyst','A');
  assert.equal((await ensureRoute(api,project,'analyst','B')).sessionId,analyst.sessionId);
  const editor=await ensureRoute(api,project,'editor','A');
  const reader=await ensureRoute(api,project,'reviewer','R1');
  const second=await ensureRoute(api,project,'reviewer','R2');
  assert.equal(new Set([one,analyst,editor,reader,second].map(c=>c.sessionId)).size,5);
  await assert.rejects(ensureRoute(api,project,'reviewer'));
  await assert.rejects(protect(reader.sessionId,'reviewer','R2'));
  await assert.rejects(protect(reader.sessionId,'chat'));
  await assert.rejects(protect(analyst.sessionId,'reviewer','R1'));
  await protect(reader.sessionId,'reviewer','R1');
  // Context pressure applies to idle, automatically managed sessions only.
  const routes=require('../skills/deepseek-harness/scripts/routes.cjs');
  const model={provider:'deepseek-account',model:'deepseek-flash',reasoningEffort:'high'};
  let pressure=849,running=false,wrong=false;
  const normal=api.rpc.bind(api);
  api.rpc=async(method,params)=>{
    if(method==='models/catalog')return {default:model};
    if(method==='session/state')return {running,cursor:19};
    if(method==='session/projections'){
      const c=items.find(r=>r.sessionId===params.request.sessionId);
      return {values:{title:c.projections.values.title,workingDirectory:c.cwd,
        modelSelection:{next:wrong?{...model,model:'other'}:model},contextPressure:{projectedTokens:pressure,contextWindow:1000}}};
    }
    return normal(method,params);
  };
  const rotate=()=>ensureRoute(api,project,'chat','user-one',true);
  assert.equal((await rotate()).sessionId,one.sessionId);
  const approved=path.join(project,'approved.json');
  await fs.writeFile(approved,JSON.stringify({decisions:'Approved choice'}));
  await routes.remember(one,'user-one',await routes.handoff(one,'user-one',approved));
  assert.throws(()=>routes.validateBrief('{"next":"password in text"}'));
  assert.throws(()=>routes.validateBrief('{"next":"\\u0070assword"}'));
  await assert.rejects(routes.handoff(one,'user-one','../other.json'));
  pressure=850;running=true;
  await assert.rejects(rotate());
  running=false;wrong=true;
  await assert.rejects(rotate());
  wrong=false;
  assert.equal(items.length,5);
  const next=await rotate();
  assert.notEqual(next.sessionId,one.sessionId);
  assert.equal(next.title,one.title+' · 2');
  const carry=await routes.handoff(next,'user-one');
  assert.match(carry,/Approved choice/);
  await routes.remember(next,'user-one',carry);
  assert.equal(await routes.handoff(next,'user-one'),'');
  assert.equal(await routes.handoff(next,'user-two'),'');
  assert.equal(await routes.handoff(reader,'user-one'),'');
  const original=await routes.resume(api,project,{...one,chat:one.title},async()=>[one,next]);
  assert.equal(original.sessionId,one.sessionId);
  await assert.rejects(routes.resume(api,other,{...one,chat:one.title},async()=>[one,next]));
  // No real clock, no real workspace changes.
  const retention=require('../skills/deepseek-harness/scripts/retention.cjs');
  const {bindings,lock}=require('../skills/deepseek-harness/scripts/cli.cjs');
  const marked=new Set(),pinned=new Set();
  api.visibility=async()=>({pinned,archived:marked});
  const real=api.rpc.bind(api);
  let prompts=[];
  api.rpc=async(method,params)=>{
    if(method==='session/state')return {cursor:19,running:false,queue:[],pendingInput:prompts};
    if(method==='workspace/archiveSession'){
      assert.deepEqual(params.request,{sessionId:one.sessionId});
      marked.add(one.sessionId);
      return {archivedSessionIds:[...marked]};
    }
    if(method==='workspace/unarchiveSession'){
      assert.deepEqual(params.request,{sessionId:one.sessionId});
      marked.clear();return {archivedSessionIds:[]};
    }
    return real(method,params);
  };
  const keep=(opts={})=>retention.maintain(api,project,{lock,bindings,now:Date.now()+91*86400000,...opts});
  assert.equal((await keep({now:Date.now()+89*86400000}))[0].status,'retained');
  assert.equal((await keep())[0].status,'needs-review');
  const {hash}=require('../skills/deepseek-harness/scripts/core.cjs');
  const checkFact='Approved choice',wire='Memo '+checkFact;
  const receipt={briefHash:hash(wire),wireHash:hash(wire),checkFact,sessionId:next.sessionId,projectKey:next.projectKey};
  const ev={completion:'completed',toolsObserved:[],text:'wrong',turn:1,userSeq:3};
  const h=[{event:{seq:3,data:{content:[{type:'text',text:wire}]}}}];
  await retention.confirm(receipt,ev,h);
  assert.equal((await keep())[0].status,'needs-review');
  ev.text=checkFact;
  await retention.confirm(receipt,ev,h);
  assert.equal((await keep())[0].status,'eligible');
  assert.equal(marked.size,0);
  pinned.add(one.sessionId);await keep({apply:true});pinned.clear();
  prompts=['pending'];await keep({apply:true});prompts=[];
  items[0].updatedAt++;await keep({apply:true});items[0].updatedAt--;
  items[2].parentSessionId=one.sessionId;await keep({apply:true});items[2].parentSessionId=undefined;
  assert.equal(marked.size,0);
  assert.equal((await keep({apply:true}))[0].status,'archived');
  assert.equal(marked.size,1);
  await assert.rejects(keep({restore:next.sessionId}));
  assert.equal((await keep({restore:one.sessionId}))[0].status,'restored');
  await keep({apply:true});
  assert.equal(marked.size,0);
  await fs.appendFile(path.join(stateDir,'bindings.jsonl'),JSON.stringify({...one,chat:one.title,manual:true})+'\n');
  assert.equal((await rotate()).sessionId,one.sessionId);
  assert.equal(items.length,6);
  const old=items[0].cwd;
  items[0].cwd=other;
  await assert.rejects(ensureRoute(api,project),/wrong project/);
  items[0].cwd=old;
  items[0].projections.values.title='Changed';
  await assert.rejects(ensureRoute(api,project),/title changed/);
  items.shift();
  await assert.rejects(ensureRoute(api,project));
  assert.equal(items.length,5);
  fail=true;
  await assert.rejects(ensureRoute(api,other),/interrupted/);
  await assert.rejects(ensureRoute(api,other),/incomplete/);
  assert.equal(items.length,6);
  await assert.rejects(ensureRoute(api,home));
});
