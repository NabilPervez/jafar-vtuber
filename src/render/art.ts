import v1Url from '../../art/jafar.png';
import v2Url from '../../art/jafar-v2.png';
import { V1_RIG, V2_RIG, loadImage, type HandSprites, type PuppetRig } from './puppet2d';

const handUrls = import.meta.glob('../../art/hands/*.png', { eager: true, import: 'default', query: '?url' }) as Record<string, string>;
/** Loads the 8 hand sprites (S2). Missing files just mean that hand pose isn't drawn. */
export async function loadHands(): Promise<HandSprites> {
  const out: HandSprites = {};
  await Promise.all(Object.entries(handUrls).map(async ([path, url]) => {
    const name = path.split('/').pop()!.replace('.png', '') as keyof HandSprites;
    try { out[name] = await loadImage(url); } catch { /* skip a bad file */ }
  }));
  return out;
}

/** Art + rig pairs. Default v2 (Dec 2026 base); `?art=v1` keeps the October art available. */
export const ARTS: Record<'v1' | 'v2', { url: string; rig: PuppetRig }> = {
  v1: { url: v1Url, rig: V1_RIG },
  v2: { url: v2Url, rig: V2_RIG },
};
export function pickArt(q: URLSearchParams) { return ARTS[q.get('art') === 'v1' ? 'v1' : 'v2']; }
