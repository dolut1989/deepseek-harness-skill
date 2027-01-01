'use strict';
// A journal makes an ambiguous create recoverable without creating another session.
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {stateDir}=require('./api.cjs');
const {hash,projectKey,ensureBinding,ensureIdle}=require('./core.cjs');

const routes=path.join(stateDir,'routes-v3.jsonl');
async function records(){
  try{return (await fs.readFile(routes,'utf8')).split('\n').filter(Boolean).map(s=>JSON.parse(s));}
  catch(e){if(e.code==='ENOENT')return [];throw e;}
}
async function append(file,record){
  await fs.appendFile(file,JSON.stringify(record)+'\n',{mode:0o600,flush:true});
}
async function verifyFolder(chat,project){
  if(!chat || chat.subagent || !chat.cwd || projectKey(await fs.realpath(chat.cwd))!==projectKey(project))
    throw Error('Missing chat or wrong project. No automatic replacement.');
}
async function isPrivateCaller(project,who){
  if(!who)return false;
  return (await records()).some(r=>r.projectKey===projectKey(project) && r.role==='reviewer' && r.owner===hash(who));
}
async function protect(sessionId,role,who){
  const route=(await records()).findLast(r=>r.sessionId===sessionId);
  if(!route) {
    if(role==='reviewer')throw Error('Independent review needs a managed private session.');
    return;
  }
  if(route.role==='reviewer' || role==='reviewer'){
    if(!who || role!=='reviewer' || route.role!==role || route.owner!==hash(who))
      throw Error('Private review session.');
  } else if(route.role!=='chat' && role!==route.role)throw Error('Reserved analysis session.');
}
async function rotation(api,last,chat,project,lock,routeKey){
  if(!last || last.status!=='bound' || last.sessionId!==chat.sessionId)return last;
  const target={request:{sessionId:last.sessionId}};
  const current=(await api.rpc('session/projections',target)).values;
  const p=current.contextPressure;
  const used=p?.projectedTokens ?? p?.pressureTokens;
  if(!Number.isFinite(used) || !Number.isFinite(p?.contextWindow) || p.contextWindow<=0 || used<0.85*p.contextWindow)return last;
  const unlock=await lock(last.sessionId);
  try{
    await verifyFolder({cwd:current.workingDirectory},project);
    if(current.title!==last.title)throw Error('Changed rollover destination.');
    const state=await api.rpc('session/state',target);
    ensureIdle(state);
    const defaults=(await api.rpc('models/catalog',{})).default;
    const model=current.modelSelection?.next ?? defaults;
    if(!model?.provider?.startsWith('deepseek-') || !model.model?.startsWith('deepseek-') ||
       model.provider!==defaults?.provider || model.model!==defaults.model ||
       model.reasoningEffort!==defaults.reasoningEffort)throw Error('Confirm the default DeepSeek model before rollover.');
    const generation=(last.generation||1)+1;
    const title=(last.base||last.title)+' · '+generation;
    const next={routeKey,projectKey:last.projectKey,role:last.role,owner:last.owner,sessionId:'session-'+randomUUID(),
      title,previous:last.sessionId,retiredAt:Date.now(),oldCursor:state.cursor,oldUpdatedAt:chat.updatedAt,base:last.base||last.title,generation,model,status:'creating'};
    return next;
  }finally{await unlock();}
}
async function resume(api,project,run,chats){
  const key=projectKey(project);
  if(run.projectKey!==key || await isPrivateCaller(project,process.env.CODEX_THREAD_ID))throw Error('Wrong project or role.');
  const item=(await chats(api)).find(c=>c.sessionId===run.sessionId);
  await verifyFolder(item,project);
  await protect(item.sessionId,'chat');
  if(item.title!==run.chat)throw Error('Original title changed.');
  return {...item,projectKey:key,project};
}
// Preserve only an explicitly approved short brief for the same project and Codex thread.
function validateBrief(text){
  if(Buffer.byteLength(text)>4096 || /[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]|@|password|пароль|secret|token|key\s*[:=]|bearer|private key|gh[pousr]_|(?:\d\D?){10}/iu.test(text.replace(/\r\n/g,'\n')))
    throw Error('Unsafe or oversized handoff.');
  const value=JSON.parse(text);
  if(!value || !Object.keys(value).length || Object.entries(value).some(([k,v])=>
    !['decisions','constraints','next','keyFact'].includes(k) || typeof v!=='string' || !v.trim() ||
    /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]|@|password|пароль|secret|token|key\s*[:=]|bearer|private key|gh[pousr]_|(?:\d\D?){10}/iu.test(v)))
    throw Error('Use decisions, constraints or next with one line of approved text each.');
  if(value.keyFact && (value.keyFact.length<4 || value.keyFact.length>160 || !value.decisions?.includes(value.keyFact)))
    throw Error('Include a short keyFact in decisions.');
  return value;
}
async function handoff(bound,who,file){
  const log=await records();
  const route=log.findLast(r=>r.sessionId===bound.sessionId && r.status==='bound');
  if(!who || !route || route.role!=='chat' || route.projectKey!==bound.projectKey){
    if(file)throw Error('Handoff requires an automatic project chat and a Codex identity.');
    return '';
  }
  const store=path.join(stateDir,'brief-'+hash(JSON.stringify([route.routeKey,who]))+'.jsonl');
  if(file){
    const root=bound.project;
    const p=path.resolve(root,file);
    const rel=path.relative(root,p);
    if(!rel || path.isAbsolute(rel) || rel.split(path.sep).some(s=>s.startsWith('.') || s.includes(':')) ||
       !rel.toLowerCase().endsWith('.json') || projectKey(await fs.realpath(p))!==projectKey(p))
      throw Error('Use a regular JSON brief in this project.');
    const stat=await fs.lstat(p);
    if(!stat.isFile() || stat.nlink!==1 || stat.size>4096)throw Error('Invalid brief.');
    const data=validateBrief((await fs.readFile(p,'utf8')).replace(/^\uFEFF/,''));
    return 'Согласованный контекст. Сверяй с текущим запросом.\n'+JSON.stringify(data)+'\n\n';
  }
  if(!route.previous)return '';
  let entries;
  try{entries=(await fs.readFile(store,'utf8')).trim().split('\n').map(s=>JSON.parse(s));}
  catch(e){if(e.code==='ENOENT')return '';throw e;}
  const entry=entries.at(-1);
  if(!entry || entry.id!==route.previous || Date.now()<entry.at || Date.now()-entry.at>7*86400000 ||
    !log.some(r=>r.routeKey===route.routeKey && r.sessionId===entry.id && r.status==='bound'))return '';
  const brief=JSON.stringify(validateBrief(JSON.stringify(entry.data)));
  return 'Ранее согласованный контекст. Сверяй с текущим запросом.\n'+brief+'\n\n';
}
async function ensure(api,project,role,who,{lock,bindings,chats,rotate}){
  if(!['chat','analyst','editor','reviewer'].includes(role) || (role==='reviewer' && !who))
    throw Error('Invalid role or missing reviewer identity.');
  if(!path.isAbsolute(project) || project===path.parse(project).root || projectKey(project)===projectKey(os.homedir()) || project.startsWith('\\\\'))
    throw Error('Select a local project directory.');
  const key=projectKey(project);
  if(role==='chat' && await isPrivateCaller(project,process.env.CODEX_THREAD_ID))
    throw Error('Use the private reviewer route in this thread.');
  const owner=role==='reviewer'?hash(who):'';
  const routeKey=hash(JSON.stringify([key,role,owner]));
  const release=await lock('bindings');
  try{
    const prior=await bindings();
    const log=await records();
    const visible=await chats(api);
    const bound=role==='chat' && prior[key];
    const previous=log.findLast(r=>r.routeKey===routeKey);
    let last=previous;
    if(bound){
      const chat=visible.find(c=>c.sessionId===bound.sessionId);
      await verifyFolder(chat,project);
      await protect(chat.sessionId,'chat');
      if(chat.title!==bound.chat)throw Error('Bound title changed. Confirm the destination.');
      const latest=log.findLast(r=>r.routeKey===routeKey && r.sessionId===chat.sessionId);
      if(!latest || bound.manual || !rotate)return {...chat,project,projectKey:key,created:false};
      if(last.sessionId!==chat.sessionId && last.previous!==chat.sessionId)
        throw Error('Confirm the current binding.');
    }
    if(rotate && last?.status==='bound'){
      const active=visible.find(c=>c.sessionId===last.sessionId);
      await verifyFolder(active,project);
      if(active.title!==last.title)throw Error('Chat name changed.');
      last=await rotation(api,last,active,project,lock,routeKey);
      if(last===previous && (!bound || bound.sessionId===last.sessionId))
        return {...active,project,projectKey:key,created:false};
    }
    const suffix=role==='reviewer' ? 'review-'+owner.slice(0,8) : role;
    const label=last?.title || 'Codex · '+Array.from(path.basename(project)).slice(0,36).join('')+' · '+suffix+' · '+routeKey.slice(0,8);
    const sessionId=last?.sessionId || 'session-'+randomUUID();
    const record={...last,routeKey,projectKey:key,role,owner,sessionId,title:label};
    let chat=visible.find(c=>c.sessionId===sessionId);
    if(!last || last!==previous){
      if(chat || visible.some(c=>c.title===label && c.cwd && projectKey(c.cwd)===key))
        throw Error('Ambiguous destination. Check the existing session.');
      await append(routes,{...record,status:'creating'});
      const made=await api.rpc('session/create',{request:{sessionId,cwd:project}});
      if(made.sessionId!==sessionId)throw Error('Unexpected new session ID. Check Harness.');
      const renamed=await api.rpc('session/rename',{request:{sessionId,title:label}});
      if(renamed.title!==label)throw Error('Unexpected session title.');
      chat=(await chats(api)).find(c=>c.sessionId===sessionId);
    }
    await verifyFolder(chat,project);
    if(chat.title!==label)throw Error('Chat name changed or creation incomplete. Check Harness.');
    if(record.previous && record.status!=='bound'){
      const p=(await api.rpc('session/projections',{request:{sessionId}})).values;
      const model=p?.modelSelection?.next ?? (await api.rpc('models/catalog',{})).default;
      if(!model || ['provider','model','reasoningEffort'].some(k=>model[k]!==record.model[k]))
        throw Error('Rollover model mismatch.');
      ensureIdle(await api.rpc('session/state',{request:{sessionId}}));
    }
    ensureBinding(prior,key,chat);
    if(last?.status!=='bound')await append(routes,{...record,status:'bound'});
    if(role==='chat'){
      await append(path.join(stateDir,'bindings.jsonl'),{projectKey:key,project,sessionId,chat:label,
        harnessCwd:chat.cwd,boundAt:new Date().toISOString()});
    }
    return {...chat,project,projectKey:key,created:!last || last!==previous};
  }finally{await release();}
}
async function remember(bound,who,brief){
  if(!brief || !who)return;
  const route=(await records()).findLast(r=>r.sessionId===bound.sessionId && r.status==='bound');
  if(!route || route.role!=='chat' || route.projectKey!==bound.projectKey)return;
  const store=path.join(stateDir,'brief-'+hash(JSON.stringify([route.routeKey,who]))+'.jsonl');
  await append(store,{id:route.sessionId,data:validateBrief(brief.split('\n')[1]),at:Date.now()});
}
module.exports={remember,records,ensure,handoff,resume,validateBrief,verifyFolder,protect,isPrivateCaller};
