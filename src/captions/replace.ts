/** Caption clean-up (PRD R9 + the FGC-terms risk): a replace list for words the model mishears, and a word filter.
 *  Pure and tested. Rules come from the studio's settings text, one per line: `heard => wanted`. */
export interface ReplaceRule { from: RegExp; to: string }

export const DEFAULT_REPLACE = [
  'drive rash => drive rush',
  'drive rushed => drive rush',
  's f six => SF6',
  'sf six => SF6',
  'street fighter six => Street Fighter 6',
  'jamie => Jamie',
].join('\n');

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Word-bounded, case-insensitive, whitespace-tolerant match for a phrase. */
const phrase = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])${s.trim().split(/\s+/).map(esc).join('\\s+')}(?![\\p{L}\\p{N}])`, 'giu');

export function parseReplaceList(text: string): ReplaceRule[] {
  const rules: { from: string; to: string }[] = [];
  for (const line of text.split('\n')) {
    const i = line.indexOf('=>'); if (i < 0) continue;
    const from = line.slice(0, i).trim(), to = line.slice(i + 2).trim();
    if (from && from.length <= 80 && to.length <= 80) rules.push({ from, to });
    if (rules.length >= 200) break;
  }
  // longest phrase first, so "drive rushed" wins over "drive"
  return rules.sort((a, b) => b.from.length - a.from.length).map(r => ({ from: phrase(r.from), to: r.to }));
}

export function parseBlocked(text: string): RegExp | null {
  const words = text.split(/[\n,]/).map(w => w.trim()).filter(w => w && w.length <= 40).slice(0, 300);
  return words.length ? new RegExp(words.map(w => phrase(w).source).join('|'), 'giu') : null;
}

/** Apply replacements, then mask blocked words as their first letter + asterisks. Also tidies spacing. */
export function cleanCaption(text: string, rules: ReplaceRule[], blocked: RegExp | null): string {
  let out = text.replace(/\s+/g, ' ').trim();
  // swap each match for a placeholder first, so a later (shorter) rule can't rewrite an earlier rule's output
  const done: string[] = [];
  for (const r of rules) out = out.replace(r.from, () => `\u0000${done.push(r.to) - 1}\u0000`);
  out = out.replace(/\u0000(\d+)\u0000/g, (_, i) => done[+i]);
  if (blocked) out = out.replace(blocked, w => w[0] + '*'.repeat(Math.max(2, w.length - 1)));
  return out;
}

/** Moonshine Tiny sometimes emits filler on silence or loops a phrase; drop those lines. */
export function isJunk(text: string): boolean {
  const t = text.trim();
  if (!t || !/[\p{L}\p{N}]/u.test(t)) return true;
  const words = t.toLowerCase().split(/\s+/);
  if (words.length >= 6 && new Set(words).size <= 2) return true; // "the the the the the the"
  return false;
}
