/** Stream hotkeys (PRD R10). The studio watches OBS, so OBS's own hotkeys (or a Stream Deck's OBS actions) drive Jafar
 *  while SF6 has focus:
 *  - switch to a scene with "BRB" in its name → BRB freeze; switch away → back live
 *  - hide/show a source with "caption" in its name → hide/show captions (and pause Twitch CC while hidden)
 *  - toggle a source with "recalibrate" in its name (an empty Color Source works) → recalibrate
 *  Plus Alt+B / Alt+L / Alt+C / Alt+K in the studio tab itself. Pure, tested. */
export type Trigger = 'brb' | 'live' | 'hideCaptions' | 'showCaptions' | 'calibrate';

export const isBrbScene = (name: string) => /(^|[^a-z])brb([^a-z]|$)/i.test(name);

/** Program scene changed. Returns the trigger (if any) and the new BRB state. */
export function sceneTrigger(scene: string, wasBrb: boolean): { trigger: Trigger | null; brb: boolean } {
  const brb = isBrbScene(scene);
  return { brb, trigger: brb === wasBrb ? null : brb ? 'brb' : 'live' };
}

/** A scene item was shown or hidden. */
export function itemTrigger(sourceName: string, enabled: boolean): Trigger | null {
  if (/recalibrate/i.test(sourceName)) return 'calibrate'; // either direction: one hotkey press = one recalibration
  if (/caption/i.test(sourceName)) return enabled ? 'showCaptions' : 'hideCaptions';
  return null;
}

/** Studio-tab shortcuts (only while the studio has focus). Alt avoids clashing with typing in fields. */
export function keyTrigger(e: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean }, captionsHidden: boolean): Trigger | null {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null;
  switch (e.key.toLowerCase()) {
    case 'b': return 'brb';
    case 'l': return 'live';
    case 'c': return captionsHidden ? 'showCaptions' : 'hideCaptions';
    case 'k': return 'calibrate';
    default: return null;
  }
}
