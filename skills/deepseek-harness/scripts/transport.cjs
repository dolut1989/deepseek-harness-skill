'use strict';
// A pinned session, never the mutable project binding. Run under the installed Desktop runtime.
const path = require('node:path');
const fs = require('node:fs/promises');
const scripts = __dirname;
const {connect} = require(path.join(scripts,'api.cjs'));
const {protect,isPrivateCaller}=require('./routes.cjs');
const {history,lock,ensureRoute} = require(path.join(scripts,'cli.cjs'));
const {projectKey,ensureIdle,analyzeEvents} = require(path.join(scripts,'core.cjs'));

async function invoke(api, cmd, save) {
  const {session,project,model,id} = cmd;
  const target = {sessionId:session};
  const projections = (await api.rpc('session/projections',{request:target})).values;
  const here = projections.workingDirectory;
  const actual = projections.modelSelection?.next ?? (await api.rpc('models/catalog',{})).default;
  if (!here || projectKey(await fs.realpath(here)) !== projectKey(await fs.realpath(project)))
    return {state:'wrong-project'};
  if (!actual?.model || !actual.provider || !projections.title) return {state:'missing-session-metadata'};
  const identity = [actual.provider,actual.model,actual.reasoningEffort||''].join('/');
  const state = () => api.rpc('session/state',{request:target});
  if (cmd.action === 'inspect') {
    const st=await state();
    return {state:'identified',title:projections.title,model:identity,
            busy:!!(st.running || st.queue?.length || st.pendingInput?.length)};
  }
  if (identity !== model || projections.title !== cmd.title) return {state:'changed-session'};
  let baseline = cmd.baseline;
  if (cmd.action === 'send') {
    const st=await state();
    try {ensureIdle(st);} catch {return {state:'busy'};}
    baseline=st.cursor;
    if(!Number.isSafeInteger(baseline) || !cmd.text?.trim() || Buffer.byteLength(cmd.text)>1048576)
      return {state:'bad-input'};
    // Commit the recovery point BEFORE calling the host. A timeout is never a reason to resend.
    await save({id,session,baseline,model});
    await api.rpc('session/prompt',{request:{requestId:id,sessionId:session,mode:'queue',
      content:[{type:'text',text:cmd.text}],clientTimeZone:Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'}});
  } else if (cmd.action !== 'wait' || !Number.isSafeInteger(baseline)) throw Error('bad action');
  const until=Date.now()+Math.min(cmd.seconds||0,30)*1000;
  for(;;){
    const h=await history(api,session,baseline);
    const e=analyzeEvents(h.records,id,baseline);
    if(e.complete) return {state:e.completion==='completed'?'completed':'ended',id,session,model,...e};
    const st=await state();
    if(st.pendingInput?.length) return {state:'input-required'};
    if(Date.now()>=until) return {state:st.running || st.queue?.length?'pending':'not-confirmed'};
    await api.rpc('session/wait',{request:{...target,afterSeq:h.cursor,
      timeoutMs:Math.max(1,Math.min(10000,until-Date.now())),maxMessages:20}},20000);
  }
}
async function run(cmd,save) {
  if(cmd.action==='ensure'){
    const api=await connect();
    try{
      const chat=await ensureRoute(api,cmd.project,cmd.role,cmd.caller,true);
      return {state:'bound',session:chat.sessionId,title:chat.title,created:chat.created};
    }finally{await api.close();}
  }
  if(cmd.role!=='reviewer' && await isPrivateCaller(cmd.project,cmd.caller))
    throw Error('Private review only.');
  await protect(cmd.session,cmd.role||'chat',cmd.caller);
  const release = await lock(cmd.session);
  try {
    const api=await connect();
    try { return await invoke(api,cmd,save); } finally {await api.close();}
  } finally {await release();}
}
module.exports={invoke,run};
if(require.main===module) (async()=>{
  let input='';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input+=chunk;
  const cmd=JSON.parse(input.replace(/^\uFEFF/,''));
  const r=await run(cmd,receipt=>fs.writeFile(cmd.receipt,JSON.stringify(receipt),{flag:'wx',encoding:'utf8'}));
  process.stdout.write(JSON.stringify(r)+'\n');
})().catch(err=>{
  const msg = err.message.includes('Другой вызов')?'busy':'transport-error';
  process.stdout.write(JSON.stringify({state:msg})+'\n');process.exitCode=1;
});
