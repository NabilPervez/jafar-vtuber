import { describe, expect, it } from 'vitest';
import { LinkStats, MAX_CAPTION, capMsg, cmdMsg, parseEnvelope, rigMsg, statMsg } from './protocol';
import { neutralRig } from '../rig/state';

describe('bridge protocol', () => {
  it('round-trips a rig message', () => {
    const s = neutralRig(); s.jaw = 0.7;
    const m = parseEnvelope(JSON.parse(JSON.stringify(rigMsg(s, 5, 1000))));
    expect(m?.k).toBe('rig'); expect(m?.rig?.jaw).toBe(0.7);
  });
  it('ignores other apps, bad versions and unknown commands', () => {
    expect(parseEnvelope({ app: 'other', k: 'rig', n: 1, ts: 1 })).toBeNull();
    expect(parseEnvelope({ ...rigMsg(neutralRig(), 1), v: 99 })).toBeNull();
    expect(parseEnvelope({ app: 'jafar', k: 'cmd', n: 1, ts: 1, c: 'rm -rf' })).toBeNull();
    expect(parseEnvelope(null)).toBeNull();
  });
  it('caps caption length on both sides', () => {
    const long = 'x'.repeat(1000);
    expect((capMsg(long, true, 1) as { text: string }).text).toHaveLength(MAX_CAPTION);
    const p = parseEnvelope({ app: 'jafar', k: 'cap', n: 1, ts: 1, text: long, final: false }) as { text: string };
    expect(p.text).toHaveLength(MAX_CAPTION);
  });
  it('accepts commands and stats', () => {
    expect(parseEnvelope(cmdMsg('brb', 2))?.k).toBe('cmd');
    const st = new LinkStats(); st.note(0, 0, 5);
    expect(parseEnvelope(statMsg('output', st, 3))?.k).toBe('stat');
  });
  it('counts drops from sequence gaps and measures latency', () => {
    const st = new LinkStats();
    st.note(0, 1000, 1004); st.note(1, 1033, 1036); st.note(4, 1133, 1140);
    expect(st.dropped).toBe(2); expect(st.received).toBe(3); expect(st.latencyP95).toBe(7);
  });
});
