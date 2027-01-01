'use strict';
// A retention decision is scoped to an old managed session and its direct successor.
const fs=require('node:fs/promises');
const path=require('node:path');
const {stateDir}=require('./api.cjs');
const {hash,projectKey,ensureIdle}=require('./core.cjs');
const {records,verifyFolder,isPrivateCaller}=require('./routes.cjs');
const DAY=86400000;
const log=path.join(stateDir,'retention-v4.jsonl');
async function events(){
  try{return (await fs.readFile(log,'utf8')).split('\n').filter(Boolean).map(s=>JSON.parse(s));}
  catch(e){if(e.code==='ENOENT')return [];throw e;}
}
async function record(data){
  await fs.appendFile(log,JSON.stringify({...data,at:Date.now()})+'\n',{mode:0o600,flush:true});
}
async function confirm(run,evidence,history){
  if(!run.briefHash || !run.checkFact || evidence.completion!=='completed' || evidence.toolsObserved.length)return;
  const message=history.find(r=>r.event.seq===evidence.userSeq)?.event.data;
  const text=message?.content?.filter(x=>x.type==='text').map(x=>x.text).join('\n');
  if(!text || hash(text)!==run.wireHash || !text.includes(run.checkFact) ||
     !evidence.text.toLowerCase().includes(run.checkFact.toLowerCase()))return;
  const item=(await records()).findLast(r=>r.sessionId===run.sessionId && r.status==='bound');
  if(!item?.previous || item.role!=='chat' || item.projectKey!==run.projectKey)return;
  if((await events()).some(e=>e.kind==='confirmed' && e.id===item.previous && e.next===item.sessionId))return;
  await record({kind:'confirmed',id:item.previous,next:item.sessionId,briefHash:run.briefHash,turn:evidence.turn});
}
async function docProof(id){
  if(!/^session-[a-f0-9-]{36}$/.test(id))return false;
  try{return (await fs.readFile(path.join(stateDir,'checked-'+id+'.txt'),'utf8'))===id;}
  catch(e){if(e.code==='ENOENT')return false;throw e;}
}
async function maintain(api,project,{lock,bindings,apply=false,restore='',now=Date.now()}){
  const key=projectKey(project);
  if(await isPrivateCaller(project,process.env.CODEX_THREAD_ID))return [];
  const all=(await records()).filter(r=>r.status==='bound' && r.projectKey===key && ['chat','editor','analyst'].includes(r.role));
  const links=all.filter(r=>r.previous && r.retiredAt && Number.isSafeInteger(r.oldCursor) && r.oldUpdatedAt);
  if(!links.length && !restore)return [];
  const release=await lock('bindings');
  try{
    const prior=await bindings();
    const seen=await events();
    const results=[];
    const visible=(await api.rpc('session/list',{_request:{}})).items;
    for(const next of links){
      const id=next.previous;
      if(restore && id!==restore)continue;
      const source=all.find(r=>r.sessionId===id && r.routeKey===next.routeKey && r.role===next.role);
      if(!source || id===next.sessionId)continue;
      const row=visible.find(x=>x.sessionId===id);
      const later=visible.find(x=>x.sessionId===next.sessionId);
      const marked=seen.findLast(x=>x.id===id && ['archived','restored'].includes(x.kind));
      const info={title:source.title,sessionId:id,successor:next.title,role:source.role};
      if(restore){
        if(marked?.kind!=='archived' || !row)throw Error('Unknown or already restored session.');
        await verifyFolder(row,project);
        const status=await api.visibility();
        if(status.archived.has(id)){
          const result=await api.rpc('workspace/unarchiveSession',{request:{sessionId:id}});
          if(!Array.isArray(result.archivedSessionIds) || result.archivedSessionIds.includes(id))throw Error('Restore unconfirmed.');
        }
        await record({kind:'restored',id});
        return [{...info,status:'restored'}];
      }
      if(marked){if(!apply)results.push({...info,status:marked.kind});continue;}
      if(!row || !later || row.running!==false || row.parentSessionId || row.origin==='subagent' ||
          row.formatStatus!=='current' || visible.some(c=>c.parentSessionId===id) ||
          Object.values(prior).some(b=>b.sessionId===id))continue;
      if(row.updatedAt!==next.oldUpdatedAt){if(!apply)results.push({...info,status:'changed'});continue;}
      const due=Math.max(row.updatedAt,next.retiredAt)+90*DAY;
      if(!Number.isSafeInteger(due) || due>now){if(!apply)results.push({...info,status:'retained',due});continue;}
      const verified=next.role==='chat' ?
        seen.some(x=>x.kind==='confirmed' && x.id===id && x.next===next.sessionId && x.briefHash) :
        await docProof(next.sessionId);
      if(!verified || later.blank!==false){if(!apply)results.push({...info,status:'needs-review'});continue;}
      const unlock=await lock(id);
      try{
        const flags=await api.visibility();
        if(flags.archived.has(id) || flags.pinned.has(id))continue;
        const request={sessionId:id};
        const old=(await api.rpc('session/projections',{request})).values;
        const newer=(await api.rpc('session/projections',{request:{sessionId:next.sessionId}})).values;
        if(!old || !newer || old.title!==source.title || newer.title!==next.title)continue;
        await verifyFolder({cwd:old.workingDirectory},project);
        await verifyFolder({cwd:newer.workingDirectory},project);
        const state=await api.rpc('session/state',{request});
        if(state.cursor!==next.oldCursor || state.running!==false || !Array.isArray(state.queue) ||
          !Array.isArray(state.pendingInput) || state.pendingInput.length || state.queue.length)continue;
        ensureIdle(state);
        if(!apply){results.push({...info,status:'eligible'});continue;}
        // No force, no stop option, never archive an entire workspace.
        const result=await api.rpc('workspace/archiveSession',{request});
        if(!result.archivedSessionIds?.includes(id))throw Error('Archive unconfirmed.');
        await record({kind:'archived',id});
        results.push({...info,status:'archived'});
      }finally{await unlock();}
    }
    if(restore)throw Error('Original managed chat not found.');
    return results;
  }finally{await release();}
}
module.exports={maintain,confirm};
