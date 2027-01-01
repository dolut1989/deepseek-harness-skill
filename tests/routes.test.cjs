const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
test('provision once, keep existing bindings, fail closed on conflicts',async t=>{
  const home=await fs.mkdtemp(path.join(os.tmpdir(),'harness-router-'));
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
      items.push({sessionId,cwd,projections:{values:{title:'New'}}});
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
  const old=items[0].cwd;
  items[0].cwd=other;
  await assert.rejects(ensureRoute(api,project),/wrong project/);
  items[0].cwd=old;
  items[0].projections.values.title='Changed';
  await assert.rejects(ensureRoute(api,project),/title changed/);
  items.shift();
  await assert.rejects(ensureRoute(api,project));
  assert.equal(items.length,4);
  fail=true;
  await assert.rejects(ensureRoute(api,other),/interrupted/);
  await assert.rejects(ensureRoute(api,other),/incomplete/);
  assert.equal(items.length,5);
  await assert.rejects(ensureRoute(api,home));
});
