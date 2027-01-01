const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const stateDir = path.join(os.homedir(), '.codex', 'deepseek-harness');

function safeError(error) {
  return String(error?.message || error)
    .replace(/([?&]token=)[^\s&"']+/gi, '$1REDACTED')
    .replace(/\b(cookie|set-cookie|authorization)\s*:[^\r\n]*/gi, '$1: REDACTED');
}
function validateRedirect(origin, location) {
  if (!location) throw new Error('Missing redirect from the local host.');
  const url = new URL(location, origin);
  if (url.origin !== origin.origin || url.pathname !== '/api/remote.mux' || url.username || url.password) {
    throw new Error('Unexpected redirect from the local host.');
  }
  url.protocol = 'ws:';
  return url;
}
async function connect() {
  let info;
  try { info = JSON.parse(await fs.readFile(path.join(stateDir, 'connection.json'), 'utf8')); }
  catch { throw new Error('Нет данных подключения. Откройте установленный DeepSeek Harness с модулем codex-harness-discovery.'); }
  if (!info.active || !info.url) throw new Error('Harness не запущен или модуль подключения не активен.');
  let origin;
  try { origin = new URL(info.url); } catch { throw new Error('Invalid local connection data.'); }
  if (origin.hostname !== '127.0.0.1' || origin.protocol !== 'http:' || origin.username || origin.password) {
    throw new Error('Разрешён только локальный Host Harness на 127.0.0.1.');
  }
  if (!origin.searchParams.get('token')) throw new Error('Host не предоставил данные авторизации.');
  const url = new URL('/connect', origin);
  url.searchParams.set('token', origin.searchParams.get('token'));
  url.searchParams.set('interactions', 'none');
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  if (response.status !== 302) throw new Error(`Авторизация локального Host: HTTP ${response.status}. Переподключение не выполнено.`);
  const cookie = response.headers.getSetCookie().map(s => s.split(';')[0]).join('; ');
  if (!cookie) throw new Error('No session cookie from the local host.');
  const destination = validateRedirect(origin, response.headers.get('location'));
  const WS = require(path.join(process.env.LOCALAPPDATA, 'Programs/DeepSeek Harness/resources/app.asar/node_modules/ws'));
  const socket = new WS(destination, { headers: { Cookie: cookie }, handshakeTimeout: 10000 });
  socket.on('error', () => {});
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', () => reject(new Error('Не удалось открыть локальный канал событий Harness.')));
  });
  return {
    hostPid: info.pid,
    async visibility() {
      const streamId=randomUUID();
      return new Promise((resolve,reject)=>{
        const stop=()=>{
          clearTimeout(timer);
          socket.off('message',onFrame);
          if(socket.readyState===WS.OPEN)socket.send(JSON.stringify({type:'cancel',streamId}));
        };
        function onFrame(raw){
          let frame;
          try {frame=JSON.parse(raw.toString());} catch {return;}
          if(frame.streamId!==streamId)return;
          stop();
          const v=frame.value?.value;
          if(frame.type!=='item' || frame.value?.type!=='baseline' ||
              !Array.isArray(v?.archivedSessionIds) || !Array.isArray(v?.pinnedSessionIds)){
            reject(Error('Workspace status unavailable.'));return;
          }
          resolve({archived:new Set(v.archivedSessionIds),pinned:new Set(v.pinnedSessionIds)});
        }
        const timer=setTimeout(()=>{stop();reject(Error('Workspace status timeout.'));},4500);
        socket.on('message',onFrame);
        socket.send(JSON.stringify({type:'open',streamId,endpoint:'workspace/follow',payload:{args:{}}}));
      });
    },
    async rpc(method, args, timeoutMs = 40000) {
      if (!/^(session\/(create|rename|list|prompt|state|wait|events|projections)|models\/catalog|workspace\/(list|archiveSession|unarchiveSession))$/.test(method)) {
        throw new Error('Операция не разрешена адаптером.');
      }
      if(method.endsWith('archiveSession') && (!/^session-[a-f0-9-]{36}$/.test(args?.request?.sessionId) ||
        Object.keys(args.request).length!==1))throw Error('Only one session ID is allowed.');
      if (socket.readyState !== WS.OPEN) throw new Error('Канал Harness закрыт. Запрос не повторён автоматически.');
      const rpcId = randomUUID();
      const r = await fetch(new URL('/api/' + method, origin), {
        method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args } }),
        signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
      });
      if (!r.ok) throw new Error(`API Harness: HTTP ${r.status}`);
      const value = await r.json();
      if (value.rpcId !== rpcId || value.type !== 'server-response') throw new Error('Неверный ответ RPC Harness.');
      if (!value.result?.ok) {
        throw new Error('Harness rejected the request. Check the selected chat and its status.');
      }
      return value.result.value;
    },
    async close() {
      if (socket.readyState === WS.CLOSED) return;
      await new Promise(resolve => {
        const timer = setTimeout(() => { socket.terminate(); resolve(); }, 1000);
        socket.once('close', () => { clearTimeout(timer); resolve(); });
        socket.close();
      });
    },
  };
}
module.exports = { connect, stateDir, safeError, validateRedirect };
