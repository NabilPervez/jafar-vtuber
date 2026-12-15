import { describe, expect, it } from 'vitest';
import { DEFAULT_REPLACE, cleanCaption, isJunk, parseBlocked, parseReplaceList } from './replace';
import { SR, Segmenter, type SegEvent } from './segmenter';

describe('replace list', () => {
  const rules = parseReplaceList(DEFAULT_REPLACE + '\nd i => DI\nbad line without arrow\n => empty from');
  it('fixes misheard FGC terms, case-insensitive, whole words only', () => {
    expect(cleanCaption('nice Drive Rash there', rules, null)).toBe('nice drive rush there');
    expect(cleanCaption('you can D I that', rules, null)).toBe('you can DI that');
    expect(cleanCaption('playing sf six with jamie', rules, null)).toBe('playing SF6 with Jamie');
    expect(cleanCaption('jamieson', rules, null)).toBe('jamieson');
  });
  it('prefers the longest phrase', () => {
    const r = parseReplaceList('drive => DRIVE\ndrive rushed => drive rush');
    expect(cleanCaption('he drive rushed in', r, null)).toBe('he drive rush in');
  });
  it('ignores malformed lines', () => {
    expect(parseReplaceList('no arrow\n=> x\n' + 'a'.repeat(90) + ' => b')).toHaveLength(0);
  });
  it('tolerates extra spaces in speech', () => expect(cleanCaption('drive   rash', rules, null)).toBe('drive rush'));
});

describe('word filter', () => {
  const blocked = parseBlocked('darn, heck\nfrick');
  it('masks blocked words, keeps the first letter', () => {
    expect(cleanCaption('Darn it, what the heck', [], blocked)).toBe('D*** it, what the h***');
  });
  it('does not mask words that only contain them', () => expect(cleanCaption('darnell checked in', [], blocked)).toBe('darnell checked in'));
  it('no list, no filter', () => expect(parseBlocked(' , \n')).toBeNull());
});

describe('junk lines', () => {
  it('drops empty, punctuation-only and looping output', () => {
    expect(isJunk('')).toBe(true); expect(isJunk(' ... ')).toBe(true);
    expect(isJunk('the the the the the the')).toBe(true);
    expect(isJunk('the combo works')).toBe(false);
  });
});

// ---------- segmenter: 100 ms chunks of tone (speech) or near-silence ----------
const chunk = (loud: boolean) => { const a = new Float32Array(SR / 10); for (let i = 0; i < a.length; i++) a[i] = loud ? 0.2 * Math.sin(i / 5) : 0.0005 * Math.sin(i); return a; };
function run(seg: Segmenter, pattern: string) { // 'x' = 100 ms speech, '.' = 100 ms quiet
  const ev: SegEvent[] = []; for (const c of pattern) ev.push(...seg.push(chunk(c === 'x'))); return ev;
}

describe('segmenter', () => {
  it('closes a line after the quiet hang time, with pre-roll included', () => {
    const ev = run(new Segmenter({ hangMs: 500, partialMs: 10_000 }), '.....xxxxxxxxxx......');
    const finals = ev.filter(e => e.type === 'final');
    expect(finals).toHaveLength(1);
    // 3 chunks pre-roll + 10 speech + 5 quiet to reach the hang
    expect(finals[0].audio.length / SR).toBeCloseTo(1.8, 1);
  });
  it('sends partials while talking, then one final with the same id', () => {
    const ev = run(new Segmenter({ hangMs: 500, partialMs: 700 }), 'xxxxxxxxxxxxxxxxxxxx......');
    const partials = ev.filter(e => e.type === 'partial'), finals = ev.filter(e => e.type === 'final');
    expect(partials.length).toBeGreaterThanOrEqual(2); expect(finals).toHaveLength(1);
    expect(new Set(ev.map(e => e.id)).size).toBe(1);
    expect(partials[1].audio.length).toBeGreaterThan(partials[0].audio.length);
  });
  it('ignores a click shorter than the minimum speech', () => {
    expect(run(new Segmenter({ minSpeechMs: 250 }), '.....x.........')).toHaveLength(0);
  });
  it('splits a long monologue at maxMs and keeps going', () => {
    const ev = run(new Segmenter({ maxMs: 2000, partialMs: 10_000, hangMs: 500 }), 'x'.repeat(50) + '......');
    const finals = ev.filter(e => e.type === 'final');
    expect(finals.length).toBe(3); expect(new Set(finals.map(f => f.id)).size).toBe(3);
  });
  it('short pauses inside a sentence do not split it', () => {
    const ev = run(new Segmenter({ hangMs: 500, partialMs: 10_000 }), 'xxxxx...xxxxx.......');
    expect(ev.filter(e => e.type === 'final')).toHaveLength(1);
  });
  it('the gate follows the setting', () => {
    expect(run(new Segmenter({ gateDb: -5 }), 'xxxxxxxxxx......')).toHaveLength(0);
  });
});
