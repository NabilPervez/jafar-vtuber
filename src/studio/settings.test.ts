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
  it('defaults to Holistic with hands on, and accepts Face only', () => {
    expect(sanitize({}).tracker).toBe('holistic'); expect(sanitize({ tracker: 'face' }).tracker).toBe('face');
    expect(sanitize({ tracker: 'pose' }).tracker).toBe('holistic'); expect(sanitize({}).hands).toBe(true);
  });
  it('upgrades an S0 settings file: body calibration starts empty', () => {
    const s = sanitize({ calibration: { yaw: 0.1, pitch: 0, roll: 0, jaw: 0.05 } });
    expect(s.calibration).toEqual({ yaw: 0.1, pitch: 0, roll: 0, jaw: 0.05, tilt: 0, cx: 0, width: 0 });
  });
  it('round-trips body calibration through export and import', () => {
    const cal = { ...DEFAULTS.calibration, tilt: -0.04, cx: 0.66, width: 0.42 };
    expect(sanitize(JSON.parse(exportSettings({ ...DEFAULTS, body: 1.4, calibration: cal })))).toEqual({ ...DEFAULTS, body: 1.4, calibration: cal });
  });
  it('mic defaults and limits', () => {
    const d = sanitize({}); expect([d.micId, d.micGate, d.micMouth]).toEqual(['', -45, true]);
    expect(sanitize({ micGate: -200 }).micGate).toBe(-80); expect(sanitize({ micGate: 5 }).micGate).toBe(-5);
  });
  it('never exports the OBS password', () => {
    expect(JSON.parse(exportSettings({ ...DEFAULTS, obsPassword: 'secret' })).obsPassword).toBe('');
  });
});
