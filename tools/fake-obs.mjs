// Stand-in for OBS's websocket server (obs-websocket protocol v5, JSON) for testing without OBS.
// Implements: Hello/Identify (with password auth), BroadcastCustomEvent → CustomEvent to General subscribers,
// SendStreamCaption (logged), anything else → success. GET /state returns counters for test harnesses.
// Usage: node tools/fake-obs.mjs [port=4455] [password]
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

const port = Number(process.argv[2] || 4455), password = process.argv[3] || '';
const sha = s => createHash('sha256').update(s).digest('base64');
const state = { clients: 0, identified: 0, authFailures: 0, customEvents: 0, captions: 0, lastCaption: '', requests: {} };

const http = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.url === '/state') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(state)); return; }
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
      if (requestType === 'SendStreamCaption') { state.captions++; state.lastCaption = String(requestData?.captionText ?? ''); console.log('[CC]', state.lastCaption); }
      return ws.send(JSON.stringify({ op: 7, d: { requestType, requestId, requestStatus: { result: true, code: 100 }, responseData: {} } }));
    }
  });
  ws.on('close', () => { state.clients--; });
});
http.listen(port, '127.0.0.1', () => console.log(`fake obs-websocket on ws://127.0.0.1:${port}${password ? ' (password set)' : ''}`));
