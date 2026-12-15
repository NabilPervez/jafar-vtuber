import { describe, expect, it } from 'vitest';
import { isBrbScene, itemTrigger, keyTrigger, sceneTrigger } from './triggers';

describe('BRB scene', () => {
  it('matches BRB as a word, any case', () => {
    for (const n of ['BRB', 'brb', 'Jafar BRB', 'BRB - be right back', 'Scene (brb)']) expect(isBrbScene(n)).toBe(true);
    for (const n of ['Gameplay', 'Starting soon', 'Bribe', 'brbx']) expect(isBrbScene(n)).toBe(false);
  });
  it('fires once on entering and once on leaving', () => {
    expect(sceneTrigger('BRB', false)).toEqual({ trigger: 'brb', brb: true });
    expect(sceneTrigger('BRB 2', true)).toEqual({ trigger: null, brb: true });
    expect(sceneTrigger('Gameplay', true)).toEqual({ trigger: 'live', brb: false });
    expect(sceneTrigger('Chatting', false)).toEqual({ trigger: null, brb: false });
  });
});

describe('source toggles', () => {
  it('captions source hides and shows captions', () => {
    expect(itemTrigger('Jafar Captions', false)).toBe('hideCaptions');
    expect(itemTrigger('captions', true)).toBe('showCaptions');
  });
  it('recalibrate source fires either way', () => {
    expect(itemTrigger('Jafar Recalibrate', true)).toBe('calibrate');
    expect(itemTrigger('Jafar Recalibrate', false)).toBe('calibrate');
  });
  it('other sources do nothing', () => expect(itemTrigger('Webcam', false)).toBeNull());
});

describe('studio keys', () => {
  const k = (key: string, altKey = true) => ({ key, altKey, ctrlKey: false, metaKey: false });
  it('Alt + B / L / K', () => {
    expect(keyTrigger(k('b'), false)).toBe('brb'); expect(keyTrigger(k('L'), false)).toBe('live'); expect(keyTrigger(k('k'), false)).toBe('calibrate');
  });
  it('Alt + C toggles captions', () => {
    expect(keyTrigger(k('c'), false)).toBe('hideCaptions'); expect(keyTrigger(k('c'), true)).toBe('showCaptions');
  });
  it('plain letters (typing) and Ctrl combos do nothing', () => {
    expect(keyTrigger(k('b', false), false)).toBeNull();
    expect(keyTrigger({ key: 'b', altKey: true, ctrlKey: true, metaKey: false }, false)).toBeNull();
  });
});
