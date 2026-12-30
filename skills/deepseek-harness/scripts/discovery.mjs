import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';

export const name = 'codex-harness-discovery';
export const inject = ['connection', 'webServer'];

// Publish the Host's own authenticated loopback URL to its owner's private directory.
// No new server, authentication bypass, model invocation or session-file writer.
export function loopbackEntry(ctx) {
  const web = ctx.webServer;
  if (!web.port || web.protocol !== 'http:') return;
  const base = `http://127.0.0.1:${web.port}`;
  if (typeof web.getOrigin === 'function' && new URL(web.getOrigin()).origin !== base) {
    throw new Error('Loopback Host required');
  }
  let candidate;
  if (typeof ctx.connection.authenticatedUrl === 'function') {
    // Harness 0.2.x.
    candidate = ctx.connection.authenticatedUrl(base);
  } else {
    // Harness 0.3: the Token plugin contributes the API login URL.
    const entries = [];
    ctx.emit(web, 'webserver/entry-url', base + '/', entries);
    candidate = entries.find(entry => entry.label === 'dsh web' && entry.open)?.url;
  }
  if (!candidate) return;
  const url = new URL(candidate);
  if (url.origin !== base || url.username || url.password || !url.searchParams.get('token')) {
    throw new Error('Invalid loopback entry');
  }
  return url.href;
}

export function apply(ctx) {
  const directory = path.join(os.homedir(), '.codex', 'deepseek-harness');
  const filename = path.join(directory, 'connection.json');
  const generation = randomUUID();
  let lastState;
  function report(state) {
    if (state !== lastState) {
      lastState = state;
      void fs.writeFile(path.join(directory, 'adapter-status.json'), JSON.stringify({ state, pid: process.pid, updatedAt: new Date().toISOString() }), {mode:0o600}).catch(()=>{});
    }
  }
  report('activated');
  let published = false;
  let disposed = false;
  let busy = false;
  async function publish() {
    if (published || disposed || busy || !ctx.webServer.port) return;
    busy = true;
    try {
      const url = loopbackEntry(ctx);
      if (!url) { report('waiting-for-token-provider'); return; }
      // The Windows installer creates the directory with a private ACL.
      const folder = await fs.lstat(directory);
      if (!folder.isDirectory() || folder.isSymbolicLink()) throw new Error('Private directory required');
      await fs.writeFile(filename, JSON.stringify({
        version: 1, active: true, pid: process.pid, generation, url,
        createdAt: new Date().toISOString(),
      }), { mode: 0o600 });
      report('published');
      published = true;
      clearInterval(timer);
    } catch {
      // Do not log authenticated URLs or credentials.
      report('invalid-entry-or-write-error');
    } finally { busy = false; }
  }
  const timer = setInterval(publish, 1000);
  timer.unref();
  void publish();
  ctx.on('dispose', async () => {
    disposed = true;
    clearInterval(timer);
    try {
      const current = JSON.parse(await fs.readFile(filename, 'utf8'));
      if (current.generation === generation) {
        await fs.writeFile(filename, JSON.stringify({
          version: 1, active: false, pid: process.pid, generation,
          stoppedAt: new Date().toISOString(),
        }), { mode: 0o600 });
      }
    } catch { /* Missing or replaced metadata is not ours to change. */ }
  });
}
