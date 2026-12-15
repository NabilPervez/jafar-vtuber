// Stand-in for OBS's websocket server (obs-websocket protocol v5, JSON) for testing without OBS.
// Implements: Hello/Identify (with password auth), BroadcastCustomEvent → CustomEvent to General subscribers,
// SendStreamCaption (logged), scenes + scene items (S4 hotkeys), anything else → success.
// Test endpoints: GET /state (counters) · /scene?name=BRB (switch program scene) · /toggle?source=Jafar%20Captions&enabled=0
// (show/hide an item) · /restart (drop every client, like OBS closing).
// Usage: node tools/fake-obs.mjs [port=4455] [password]
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

const port = Number(process.argv[2] || 4455), password = process.argv[3] || '';
const sha = s => createHash('sha256').update(s).digest('base64');
const state = { clients: 0, identified: 0, authFailures: 0, customEvents: 0, captions: 0, lastCaption: '', requests: {}, restarts: 0 };
const items = () => [{ sceneItemId: 1, sourceName: 'Jafar Puppet' }, { sceneItemId: 2, sourceName: 'Jafar Captions' }, { sceneItemId: 3, sourceName: 'Jafar Recalibrate' }];
const scenes = { Gameplay: items(), BRB: items() }; let program = 'Gameplay';
const emit = (eventType, bit, eventData) => {
  const ev = JSON.stringify({ op: 5, d: { eventType, eventIntent: bit, eventData } });
  for (const c of wss.clients) if (c.ok && (c.subs & bit) && c.readyState === 1) c.send(ev);
};

const http = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/state') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(state)); return; }
  if (u.pathname === '/scene') {
    program = u.searchParams.get('name') || 'Gameplay'; scenes[program] ??= items();
    emit('CurrentProgramSceneChanged', 4, { sceneName: program, sceneUuid: program }); res.end('ok'); return;
  }
  if (u.pathname === '/toggle') {
    const it = scenes[program].find(i => i.sourceName === u.searchParams.get('source'));
    if (!it) { res.statusCode = 404; res.end('no such source'); return; }
    emit('SceneItemEnableStateChanged', 128, { sceneName: program, sceneUuid: program, sceneItemId: it.sceneItemId, sceneItemEnabled: u.searchParams.get('enabled') !== '0' });
    res.end('ok'); return;
  }
  if (u.pathname === '/restart') { state.restarts++; for (const c of wss.clients) c.terminate(); res.end('ok'); return; }
  res.statusCode = 404; res.end();
});
const wss = new WebSocketServer({ server: http, handleProtocols: p => (p.has('obswebsocket.json') ? 'obswebsocket.json' : false) });

wss.on('connection', ws => {
  state.clients++;
  const challenge = randomBytes(24).toString('base64'), salt = randomBytes(24).toString('base64');
  ws.subs = 0; ws.ok = false;
  ws.send(JSON.stringify({ op: 0, d: { obsWebSocketVersion: '5.5.0-fake', rpcVersion: 1, ...(password && { authentication: { challenge, salt } }) } }));
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return ws.close(4002, 'bad json'); }
    if (m.op === 1) { // Identify
      if (password && m.d?.authentication !== sha(sha(password + salt) + challenge)) { state.authFailures++; return ws.close(4009, 'Authentication failed.'); }
      ws.ok = true; ws.subs = m.d?.eventSubscriptions ?? 1023; state.identified++;
      return ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
    }
    if (m.op === 6 && ws.ok) { // Request
      const { requestType, requestId, requestData } = m.d;
      state.requests[requestType] = (state.requests[requestType] || 0) + 1;
      if (requestType === 'BroadcastCustomEvent') {
        state.customEvents++;
        const ev = JSON.stringify({ op: 5, d: { eventType: 'CustomEvent', eventIntent: 1, eventData: requestData?.eventData ?? {} } });
        for (const c of wss.clients) if (c.ok && (c.subs & 1) && c.readyState === 1) c.send(ev);
      }
      const reply = (responseData) => ws.send(JSON.stringify({ op: 7, d: { requestType, requestId, requestStatus: { result: true, code: 100 }, responseData } }));
      if (requestType === 'GetCurrentProgramScene') return reply({ sceneName: program, sceneUuid: program, currentProgramSceneName: program });
      if (requestType === 'GetSceneItemList') {
        const list = scenes[requestData?.sceneName];
        if (!list) return ws.send(JSON.stringify({ op: 7, d: { requestType, requestId, requestStatus: { result: false, code: 600, comment: 'No source was found' } } }));
        return reply({ sceneItems: list });
      }
      if (requestType === 'SendStreamCaption') { state.captions++; state.lastCaption = String(requestData?.captionText ?? ''); console.log('[CC]', state.lastCaption); }
      return ws.send(JSON.stringify({ op: 7, d: { requestType, requestId, requestStatus: { result: true, code: 100 }, responseData: {} } }));
    }
  });
  ws.on('close', () => { state.clients--; });
});
http.listen(port, '127.0.0.1', () => console.log(`fake obs-websocket on ws://127.0.0.1:${port}${password ? ' (password set)' : ''}`));
