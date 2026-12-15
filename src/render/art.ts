import v1Url from '../../art/jafar.png';
import v2Url from '../../art/jafar-v2.png';
import { V1_RIG, V2_RIG, type PuppetRig } from './puppet2d';

/** Art + rig pairs. Default v2 (Dec 2026 base); `?art=v1` keeps the October art available. */
export const ARTS: Record<'v1' | 'v2', { url: string; rig: PuppetRig }> = {
  v1: { url: v1Url, rig: V1_RIG },
  v2: { url: v2Url, rig: V2_RIG },
};
export function pickArt(q: URLSearchParams) { return ARTS[q.get('art') === 'v1' ? 'v1' : 'v2']; }
