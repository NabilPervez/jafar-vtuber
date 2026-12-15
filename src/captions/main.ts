import { LinkStats, statMsg } from '../bridge/protocol';
import { transportFromParams } from '../bridge/transport';

/** OBS Browser Source for on-screen captions (PRD R5 display). Shows the last final line plus the live partial line.
 *  URL params: ?obs=…&pw=… | ?bridge=local · &size=36 (px) · &hold=6 (seconds before fading) */
const q = new URLSearchParams(location.search);
const size = Math.min(96, Math.max(16, Number(q.get('size')) || 36));
const holdMs = Math.min(30, Math.max(2, Number(q.get('hold')) || 6)) * 1000;

const style = document.createElement('style');
style.textContent = `
.cap{position:fixed;left:50%;bottom:6vh;transform:translateX(-50%);max-width:88vw;font:600 ${size}px/1.25 "Space Grotesk","Inter",system-ui,sans-serif;
  color:#eef0ff;background:rgba(7,11,31,.82);border-left:6px solid #ff3ea5;border-radius:14px;padding:.35em .7em;
  text-shadow:0 2px 6px #000a;transition:opacity .4s;opacity:0}
.cap.on{opacity:1}.cap .partial{color:#9aa3cc}.cap .line{display:block}`;
document.head.appendChild(style);

const el = document.getElementById('cap')!;
const link = transportFromParams(q);
const stats = new LinkStats();
let finalLine = '', partial = '', hidden = false, lastAt = 0, seq = 0;

function render() {
  el.replaceChildren();
  for (const [text, cls] of [[finalLine, 'line'], [partial, 'line partial']] as const) {
    if (!text) continue;
    const s = document.createElement('span'); s.className = cls; s.textContent = text; el.appendChild(s); // textContent: never HTML
  }
  el.classList.toggle('on', !hidden && !!(finalLine || partial) && Date.now() - lastAt < holdMs);
}
link.onMessage(m => {
  if (m.k === 'cap') {
    stats.note(m.n, m.ts); lastAt = Date.now();
    if (m.final) { finalLine = m.text; partial = ''; } else partial = m.text;
    render();
  } else if (m.k === 'cmd') {
    if (m.c === 'hideCaptions') hidden = true;
    if (m.c === 'showCaptions') hidden = false;
    render();
  }
});
setInterval(render, 500);
setInterval(() => { if (stats.received) link.send(statMsg('captions', stats, seq++)); }, 2000);
