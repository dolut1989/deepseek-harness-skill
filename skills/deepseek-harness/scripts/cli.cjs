const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const { randomUUID } = require('node:crypto');
const { connect, stateDir, safeError } = require('./api.cjs');
const { normalizedTitle, projectKey, hash, chooseChat, ensureBinding, ensureIdle, analyzeEvents } = require('./core.cjs');

const routes=require('./routes.cjs');
const retention=require('./retention.cjs');
async function ensureRoute(api,project,role='chat',who,rotate=false){
  const root=await canonicalProject(project);
  const target=await routes.ensure(api,root,role,who,{lock,bindings,chats,rotate});
  if(rotate && role!=='reviewer'){
    try{await retention.maintain(api,root,{lock,bindings,apply:true});}
    catch{process.stderr.write('Retention deferred. Use archive-preview to inspect.\n');}
  }
  return target;
}
function args(argv) {
  const out={command:argv[0]||'help'};
  const valued=new Set(['chat','session-id','project','prompt-file','handoff-file','request-id','wait-seconds','run']);
  for(let i=1;i<argv.length;i++) {
    const k=argv[i].replace(/^--/,'');
    if(!argv[i].startsWith('--')||!valued.has(k)||!argv[i+1]||argv[i+1].startsWith('--')) throw new Error('Неизвестный или неполный аргумент: '+argv[i]);
    if (Object.hasOwn(out, k)) throw new Error('Duplicate argument: --' + k);
    out[k]=argv[++i];
  }
  const allowed={'archive-preview':['project'],restore:['project','session-id'],ensure:['project'],list:['chat','project'],bind:['chat','session-id','project'],status:['project'],
    send:['project','prompt-file','handoff-file','request-id','wait-seconds'],wait:['project','run','wait-seconds'],help:[],'--help':[]}[out.command];
  if (!Array.isArray(allowed)) throw new Error("Unknown command. Use help.");
  for(const k of Object.keys(out))if(k!=='command'&&!allowed.includes(k))throw new Error(`Параметр --${k} не применяется к ${out.command}. Сначала выберите чат через bind.`);
  return out;
}
function print(v) { console.log(JSON.stringify(v)); }
async function json(file) { return JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,'')); }
async function writeNew(file,data) { await fs.writeFile(file,typeof data==='string'?data:JSON.stringify(data,null,2)+'\n',{encoding:'utf8',flag:'wx',mode:0o600}); }
async function bindings() {
  let contents;
  try { contents=await fs.readFile(path.join(stateDir,'bindings.jsonl'),'utf8'); }
  catch(e) { if(e.code==='ENOENT') return {};throw e; }
  const result={};
  for(const line of contents.split('\n').filter(Boolean)) { const r=JSON.parse(line);result[r.projectKey]=r; }
  return result;
}
async function lock(name) {
  // Different Windows profiles need separate locks. Briefly queue simultaneous route requests.
  const key=hash(stateDir+'|'+name).slice(0,32);
  for(let i=0;;i++){
    try{return await takeLock(key);}
    catch(e){
      if(name!=='bindings' || i>=50)throw e;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
  }
}
async function takeLock(key) {
  const pipe='\\\\.\\pipe\\codex-harness-'+key;
  const server=net.createServer(s=>s.end());
  await new Promise((resolve,reject)=>{
    server.once('error',()=>reject(new Error('Другой вызов уже работает с этой привязкой или чатом. Дождитесь его завершения.')));
    server.listen(pipe,resolve);
  });
  return ()=>new Promise(resolve=>server.close(resolve));
}
async function chats(api) {
  const value=await api.rpc('session/list',{_request:{}});
  const result=[];
  for(const row of value.items) {
    let projections=row.projections?.values;
    if(!projections?.title && row.formatStatus==='current') {
      projections=(await api.rpc('session/projections',{request:{sessionId:row.sessionId}}))?.values;
    }
    result.push({sessionId:row.sessionId,title:projections?.title||'',cwd:projections?.workingDirectory||row.cwd||null,
      updatedAt:row.updatedAt,running:row.running,subagent:row.origin==='subagent',model:projections?.modelSelection?.next||null});
  }
  return result;
}
async function canonicalProject(input) {
  const value=await fs.realpath(path.resolve(input||process.cwd()));
  if(!(await fs.stat(value)).isDirectory())throw new Error('Путь проекта должен быть каталогом.');
  return value;
}
async function chooseBound(api,project) {
  const b=(await bindings())[projectKey(project)];
  if(!b) throw new Error('Для этого проекта ещё не выбран чат. Выполните bind --chat "Название" --project "Путь проекта".');
  const available=await chats(api);
  const selected=available.find(c=>c.sessionId===b.sessionId&&!c.subagent);
  if(!selected) throw new Error('Привязанный чат недоступен. Автоматический выбор другого чата запрещён.');
  return {...selected,project,projectKey:projectKey(project)};
}
async function history(api,sessionId,baseline,maxPages=20) {
  let beforeSeq;let cut;const all=[];
  for(let i=0;i<maxPages;i++) {
    const request={address:{kind:'session',sessionId},maxMessages:100,turnWindow:{minMessages:1,minTurns:2}};
    if(beforeSeq!==undefined)request.beforeSeq=beforeSeq;
    if(cut!==undefined)request.throughSeq=cut;
    const page=await api.rpc('session/events',{request});
    cut??=page.cursor;
    all.unshift(...page.records);
    const min=Math.min(...page.records.map(r=>r.event.seq));
    if(!page.hasMore||min<=baseline||page.records.length===0) return {records:all,cursor:cut};
    if(beforeSeq!==undefined&&min>=beforeSeq) throw new Error('Чтение истории не продвигается.');
    beforeSeq=min;
  }
  throw new Error('Для корреляции ответа требуется больше истории. Автоматически чужой ответ не выбирается.');
}
async function saveResult(runDir,result) {
  const file=path.join(runDir,`result-${Date.now()}-${randomUUID().slice(0,8)}.json`);
  await writeNew(file,result);return file;
}
async function waitRun(api,run,runDir,seconds) {
  const deadline=Date.now()+seconds*1000;
  let recheckedIdle=false;
  for(;;) {
    const h=await history(api,run.sessionId,run.baseline);
    const evidence=analyzeEvents(h.records,run.requestId,run.baseline);
    if(evidence.complete) {
      const result={status:evidence.completion==='completed'?'completed':'ended',project:run.project,chat:run.chat,
        sessionId:run.sessionId,requestId:run.requestId,runDir,...evidence};
      result.resultFile=await saveResult(runDir,result);
      const answerPath=path.join(runDir,'answer.md');
      try { await writeNew(answerPath,evidence.text+'\n'); }
      catch(e) { if(e.code!=='EEXIST')throw e;if((await fs.readFile(answerPath,'utf8'))!==evidence.text+'\n') throw new Error('Сохранённый ответ изменился; исходная копия не перезаписана.'); }
      result.answerFile=answerPath;
      try{await retention.confirm(run,evidence,h.records);}
      catch{result.handoff='verification-unavailable';}
      return result;
    }
    const state=await api.rpc('session/state',{request:{sessionId:run.sessionId}});
    if(!state?.running&&!state?.queue?.length&&!state?.pendingInput?.length&&!recheckedIdle) {
      recheckedIdle=true;continue; // Completion can commit between the history and state reads.
    }
    if(state?.pendingInput?.length || Date.now()>=deadline || (!state?.running&&!state?.queue?.length)) {
      const status=state?.pendingInput?.length?'input-required':(!state?.running&&!state?.queue?.length?'not-confirmed':'pending');
      const result={status,sessionId:run.sessionId,chat:run.chat,requestId:run.requestId,runDir,...evidence};
      result.resultFile=await saveResult(runDir,result);return result;
    }
    await api.rpc('session/wait',{request:{sessionId:run.sessionId,afterSeq:h.cursor,
      timeoutMs:Math.min(30000,Math.max(1,deadline-Date.now())),maxMessages:20}},40000);
  }
}
function runDirectory(id) {
  if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,100}$/.test(id) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(id))throw new Error('request-id должен содержать только буквы, цифры, дефис или подчёркивание.');
  return path.join(stateDir,'runs',id);
}
async function main(argv=process.argv.slice(2), open=connect) {
  const options=args(argv);
  if(options.command==='help'||options.command==='--help') {
    console.log('harness-chat archive-preview [--project ПУТЬ]\nharness-chat restore --session-id ID [--project ПУТЬ]\nharness-chat ensure [--project ПУТЬ]\nharness-chat list [--chat "Название"]\nharness-chat bind --chat "Название" [--session-id ID] [--project ПУТЬ]\nharness-chat status [--project ПУТЬ]\nharness-chat send --prompt-file ФАЙЛ [--handoff-file approved.json] [--project ПУТЬ] [--request-id ID] [--wait-seconds 90]\nharness-chat wait --run ID [--project ПУТЬ] [--wait-seconds 90]\nТекст отправляется модели через аккаунт Harness.');return;
  }
  if(!['archive-preview','restore','ensure','list','bind','status','send','wait'].includes(options.command))throw new Error('Неизвестная команда. Используйте help.');
  const seconds=Number(options['wait-seconds']||90);
  if(!Number.isFinite(seconds)||seconds<0||seconds>600)throw new Error('wait-seconds: от 0 до 600.');
  const project=await canonicalProject(options.project);
  const api=await open();
  let release;
  try {
    if(['archive-preview','restore'].includes(options.command)){
      const restore=options.command==='restore'?options['session-id']:'';
      if(restore===undefined)throw Error('Session ID required.');
      const items=await retention.maintain(api,project,{lock,bindings,restore});
      print({status:restore?'restored':'preview',items});return;
    }
    if(options.command==='ensure'){
      const chat=await ensureRoute(api,project);
      print({status:'bound',...chat});return;
    }
    if(options.command==='list') {
      const all=await chats(api); print({chats:all.filter(c=>!c.subagent&&(!options.chat||normalizedTitle(c.title)===normalizedTitle(options.chat)))});return;
    }
    if(options.command==='bind') {
      if(!options.chat&&!options['session-id'])throw new Error('Нужно название чата или точный session-id.');
      const chosen=chooseChat(await chats(api),options.chat,options['session-id']);
      await routes.verifyFolder(chosen,project);
      await routes.protect(chosen.sessionId,'chat');
      release=await lock('bindings');
      const prior=await bindings();
      const key=projectKey(project);ensureBinding(prior,key,chosen);
      const record={manual:true,projectKey:key,project,sessionId:chosen.sessionId,chat:chosen.title,harnessCwd:chosen.cwd,boundAt:new Date().toISOString()};
      await fs.appendFile(path.join(stateDir,'bindings.jsonl'),JSON.stringify(record)+'\n',{mode:0o600});
      print({status:'bound',...record,cwdMatches:chosen.cwd?projectKey(chosen.cwd)===key:false});return;
    }
    let prompt;
    if(options.command==='send'){
      if(!options['prompt-file'])throw new Error('Нужен --prompt-file с согласованным текстом.');
      prompt=await fs.readFile(path.resolve(options['prompt-file']),'utf8');
      if(!prompt.trim() || Buffer.byteLength(prompt,'utf8')>1024*1024)throw new Error('Empty or oversized prompt.');
    }
    const requestId=options.command==='wait' ? options.run : (options['request-id']||randomUUID());
    if(!requestId)throw Error('Missing request ID.');
    const runDir=runDirectory(requestId);
    let existing;
    try { existing=await json(path.join(runDir,'request.json')); } catch(e) { if(e.code!=='ENOENT')throw e; }
    if(options.command==='wait' && !existing)throw Error('Unknown run.');
    const bound=existing ? await routes.resume(api,project,existing,chats) : options.command==='send' ?
      await ensureRoute(api,project,'chat',process.env.CODEX_THREAD_ID,true) : await chooseBound(api,project);
    if(options.command==='status') {
      const state=await api.rpc('session/state',{request:{sessionId:bound.sessionId}});
      print({binding:bound,state:{running:state.running,queued:state.queue?.length,pendingInput:state.pendingInput?.length}});return;
    }
    release=await lock(bound.sessionId);
    if(options.command==='wait') {
      if(!options.run)throw new Error('Нужен --run ID из результата send.');
      const runDir=runDirectory(options.run);const run=await json(path.join(runDir,'request.json'));
      if(run.requestId!==options.run||run.projectKey!==bound.projectKey||run.sessionId!==bound.sessionId)throw new Error('Запуск относится к другому проекту или чату.');
      print(await waitRun(api,run,runDir,seconds));return;
    }
    if(existing) {
      if(existing.requestId!==requestId||existing.projectKey!==bound.projectKey||existing.sessionId!==bound.sessionId||existing.promptHash!==hash(prompt))throw new Error('request-id уже связан с другим текстом, проектом или чатом. Ничего не отправлено.');
      const result=await waitRun(api,existing,runDir,seconds);print({...result,resent:false,reusedRequest:true});return;
    }
    const before=await api.rpc('session/state',{request:{sessionId:bound.sessionId}});ensureIdle(before);
    const current=(await api.rpc('session/projections',{request:{sessionId:bound.sessionId}})).values;
    await routes.verifyFolder({cwd:current.workingDirectory},project);
    const model=current.modelSelection?.next ?? (await api.rpc('models/catalog',{})).default;
    if(current.title!==bound.title || !model?.provider?.startsWith('deepseek-') || !model?.model?.startsWith('deepseek-'))
      throw Error('Confirm the destination and select a direct DeepSeek model before sending.');
    const brief=await routes.handoff(bound,process.env.CODEX_THREAD_ID,options['handoff-file']);
    if(Buffer.byteLength(brief+prompt)>1048576)throw Error('Oversized prompt with handoff.');
    const checkFact=brief ? JSON.parse(brief.split('\n')[1]).keyFact : undefined;
    const wireText=`Codex → DeepSeek\nЗапрос: ${requestId}\n\nРежим обсуждения: отвечай по переданному материалу, без инструментов и изменений файлов. Не считай это подтверждением чтения всей папки проекта.\n\n${brief}${prompt.trim()}`;
    const run={requestId,sessionId:bound.sessionId,chat:bound.title,project,projectKey:bound.projectKey,
      briefIncluded:!!brief,briefHash:brief?hash(brief):undefined,checkFact,baseline:before.cursor,promptHash:hash(prompt),wireHash:hash(wireText),createdAt:new Date().toISOString()};
    await fs.mkdir(path.join(stateDir,'runs'),{recursive:true});
    await fs.mkdir(runDir);
    await writeNew(path.join(runDir,'request.json'),run);
    await writeNew(path.join(runDir,'prompt.txt'),wireText);
    try {
      const receipt=await api.rpc('session/prompt',{request:{requestId,sessionId:bound.sessionId,mode:'queue',
        content:[{type:'text',text:wireText}],clientTimeZone:Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'}});
      await writeNew(path.join(runDir,'receipt.json'),receipt);
      try{await routes.remember(bound,process.env.CODEX_THREAD_ID,brief);}
      catch{process.stderr.write('Brief persistence failed. Confirm the next handoff.\n');}
      print({status:'accepted',briefIncluded:!!brief,sessionId:bound.sessionId,chat:bound.title,requestId,runDir});
    } catch(e) {
      await writeNew(path.join(runDir,'delivery-error.json'),{error:safeError(e),time:new Date().toISOString(),automaticRetry:false});
      throw new Error(`Отправка не подтверждена; автоматического повтора нет. Проверьте wait --run ${requestId}. ${safeError(e)}`);
    }
    print(await waitRun(api,run,runDir,seconds));
  } finally { if(release)await release();await api.close(); }
}
if(require.main===module)main().catch(e=>{print({status:'error',error:safeError(e),...(e.candidates?{candidates:e.candidates}:{})});process.exitCode=1;});
module.exports={bindings,args,history,lock,main,ensureRoute};
