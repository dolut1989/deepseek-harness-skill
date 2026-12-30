const path = require('node:path');
const { createHash } = require('node:crypto');
function normalizedTitle(title) { return String(title).trim().normalize('NFC').toLocaleLowerCase('ru'); }
function projectKey(project) { return path.resolve(project).replace(/\\/g,'/').replace(/\/$/,'').toLowerCase(); }
function hash(text) { return createHash('sha256').update(text).digest('hex'); }
function chooseChat(chats, title, id) {
  const found = chats.filter(c => !c.subagent && (id ? c.sessionId === id && (!title || normalizedTitle(c.title) === normalizedTitle(title)) : normalizedTitle(c.title) === normalizedTitle(title)));
  if (found.length !== 1) {
    const error = new Error(found.length ? 'Название неоднозначно. Укажите точный --session-id из списка.' : 'Чат не найден. Создайте и назовите его в Harness, затем повторите bind.');
    error.candidates = found;
    throw error;
  }
  return found[0];
}
function ensureBinding(bindings, key, chat) {
  const other = Object.values(bindings).find(b => b.projectKey !== key && b.sessionId === chat.sessionId);
  if (other) throw new Error(`Этот чат уже привязан к другому проекту: ${other.project}. Создайте отдельный чат Harness.`);
}
function ensureIdle(state) {
  if (!state || state.running || state.queue?.length || state.pendingInput?.length) {
    throw new Error('В чате уже идёт работа, есть очередь или ожидается ответ пользователя. Сообщение не отправлено.');
  }
}
function textParts(parts) { return (parts || []).filter(p=>p.type === 'text').map(p=>p.text).join('\n'); }
// Match the durable request ID first, then its turn. Never take another chat/turn's latest answer.
function analyzeEvents(records, requestId, baseline = 0) {
  const events = records.map(r=>r.event).filter(Boolean).sort((a,b)=>a.seq-b.seq);
  let turn;
  let ownTurn;
  let ownUser;
  for (const e of events) {
    if (e.type === 'turn/start') turn = e.data.turn;
    if (e.type === 'user/message' && e.seq > baseline && e.data?.source?.rpcId === requestId) {
      if (ownUser) throw new Error('Один requestId обнаружен в нескольких сообщениях.');
      ownUser=e; ownTurn=turn;
    }
  }
  if (!ownUser) return { admitted:false, complete:false };
  if (ownTurn === undefined) throw new Error('История не содержит начало нашего хода. Нужна полная страница событий.');
  const answers=events.filter(e=>e.type === 'assistant/message' && e.data.turn===ownTurn && e.seq>ownUser.seq);
  const end=events.find(e=>e.type === 'turn/end' && e.data.turn===ownTurn && e.seq>ownUser.seq);
  return {
    admitted:true, complete:!!end, turn:ownTurn, userSeq:ownUser.seq,
    answerSeqs:answers.map(e=>e.seq), endSeq:end?.seq,
    completion:end?.data?.reason?.kind,
    text:answers.map(e=>textParts(e.data.message?.content)).filter(Boolean).join('\n\n'),
    usage:answers.map(e=>e.data.usage).filter(Boolean),
    toolsObserved:events.filter(e=>e.seq>ownUser.seq && (!end||e.seq<end.seq) && e.type.startsWith('tool/')).map(e=>e.type),
  };
}
module.exports={normalizedTitle,projectKey,hash,chooseChat,ensureBinding,ensureIdle,textParts,analyzeEvents};
