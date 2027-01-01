'use strict';
// A journal makes an ambiguous create recoverable without creating another session.
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {stateDir}=require('./api.cjs');
const {hash,projectKey,ensureBinding}=require('./core.cjs');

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
async function ensure(api,project,role,who,{lock,bindings,chats}){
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
    if(bound){
      const chat=visible.find(c=>c.sessionId===bound.sessionId);
      await verifyFolder(chat,project);
      await protect(chat.sessionId,'chat');
      if(chat.title!==bound.chat)throw Error('Bound title changed. Confirm the destination.');
      return {...chat,project,projectKey:key,created:false};
    }
    const last=log.findLast(r=>r.routeKey===routeKey);
    const suffix=role==='reviewer' ? 'review-'+owner.slice(0,8) : role;
    const label=last?.title || 'Codex · '+Array.from(path.basename(project)).slice(0,36).join('')+' · '+suffix+' · '+routeKey.slice(0,8);
    const sessionId=last?.sessionId || 'session-'+randomUUID();
    const record={routeKey,projectKey:key,role,owner,sessionId,title:label};
    let chat=visible.find(c=>c.sessionId===sessionId);
    if(!last){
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
    ensureBinding(prior,key,chat);
    if(last?.status!=='bound')await append(routes,{...record,status:'bound'});
    if(role==='chat'){
      await append(path.join(stateDir,'bindings.jsonl'),{projectKey:key,project,sessionId,chat:label,
        harnessCwd:chat.cwd,boundAt:new Date().toISOString()});
    }
    return {...chat,project,projectKey:key,created:!last};
  }finally{await release();}
}
module.exports={ensure,verifyFolder,protect,isPrivateCaller};
