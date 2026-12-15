import { describe, expect, it } from 'vitest';
import { DEFAULTS, exportSettings, sanitize } from './settings';

describe('settings', () => {
  it('falls back to defaults for junk', () => {
    expect(sanitize(null)).toEqual(DEFAULTS);
    expect(sanitize({ head: 'x', obsUrl: 'http://evil' }).obsUrl).toBe(DEFAULTS.obsUrl);
  });
  it('clamps numbers into slider ranges', () => {
    const s = sanitize({ head: 9, blink: -1 });
    expect(s.head).toBe(2); expect(s.blink).toBe(0.2);
  });
  it('keeps the preview toggle and defaults it on', () => {
    expect(sanitize({}).preview).toBe(true); expect(sanitize({ preview: false }).preview).toBe(false);
  });
  it('never exports the OBS password', () => {
    expect(JSON.parse(exportSettings({ ...DEFAULTS, obsPassword: 'secret' })).obsPassword).toBe('');
  });
});
