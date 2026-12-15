/// <reference lib="webworker" />
/** Speech-to-text worker (PRD R5): Moonshine Tiny on ONNX Runtime Web (wasm, CPU), off the main thread so tracking never waits.
 *  Decode loop follows Moonshine's own browser code (github.com/moonshine-ai/moonshine-js, MIT). Model files are self-hosted
 *  under models/moonshine-tiny by tools/fetch-models.mjs. */
import * as ort from 'onnxruntime-web/wasm';
import llamaTokenizer from 'llama-tokenizer-js';

export type ToWorker = { type: 'init'; base: string } | { type: 'run'; id: number; final: boolean; audio: Float32Array };
export type FromWorker =
  | { type: 'ready'; loadMs: number; warmMs: number }
  | { type: 'error'; message: string }
  | { type: 'text'; id: number; final: boolean; text: string; ms: number; audioMs: number };

const SHAPE = { layers: 6, kvHeads: 8, headDim: 36 }; // Moonshine Tiny
const START = 1, EOS = 2;
let enc: ort.InferenceSession | undefined, dec: ort.InferenceSession | undefined;

const post = (m: FromWorker) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

async function init(base: string) {
  const t0 = performance.now();
  ort.env.wasm.wasmPaths = `${base}ort/`;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  const opt: ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  [enc, dec] = await Promise.all([
    ort.InferenceSession.create(`${base}models/moonshine-tiny/encoder_model.onnx`, opt),
    ort.InferenceSession.create(`${base}models/moonshine-tiny/decoder_model_merged.onnx`, opt),
  ]);
  const loadMs = performance.now() - t0, t1 = performance.now();
  await transcribe(new Float32Array(16000)); // warm up so the first real line isn't slow
  post({ type: 'ready', loadMs: Math.round(loadMs), warmMs: Math.round(performance.now() - t1) });
}

function argMax(a: ArrayLike<number>) { let best = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[best]) best = i; return best; }

async function transcribe(audio: Float32Array): Promise<string> {
  if (!enc || !dec) throw new Error('model not loaded');
  const maxLen = Math.max(4, Math.trunc(audio.length / 16000 * 6));
  const encOut = await enc.run({ input_values: new ort.Tensor('float32', audio, [1, audio.length]) });
  const past: Record<string, ort.Tensor> = {};
  for (let i = 0; i < SHAPE.layers; i++) for (const a of ['decoder', 'encoder']) for (const b of ['key', 'value'])
    past[`past_key_values.${i}.${a}.${b}`] = new ort.Tensor('float32', new Float32Array(0), [0, SHAPE.kvHeads, 1, SHAPE.headDim]);
  const tokens = [START]; let ids = [START];
  for (let i = 0; i < maxLen; i++) {
    const out = await dec.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
      encoder_hidden_states: encOut.last_hidden_state,
      use_cache_branch: new ort.Tensor('bool', [i > 0], [1]),
      ...past,
    });
    const logits = out.logits.data as Float32Array, vocab = out.logits.dims[2];
    const next = argMax(logits.subarray(logits.length - vocab));
    tokens.push(next);
    if (next === EOS) break;
    ids = [next];
    // the encoder cache is computed once (first step); decoder cache grows every step
    const presents = Object.keys(out).filter(k => k.startsWith('present'));
    Object.keys(past).forEach((k, j) => { if (i === 0 || k.includes('decoder')) past[k] = out[presents[j]]; });
  }
  return llamaTokenizer.decode(tokens.filter(t => t !== START && t !== EOS)).trim();
}

let busy = Promise.resolve();
self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  busy = busy.then(async () => {
    try {
      if (m.type === 'init') await init(m.base);
      else if (m.type === 'run') {
        const t0 = performance.now(), text = await transcribe(m.audio);
        post({ type: 'text', id: m.id, final: m.final, text, ms: Math.round(performance.now() - t0), audioMs: Math.round(m.audio.length / 16) });
      }
    } catch (err) { post({ type: 'error', message: (err as Error)?.message ?? String(err) }); }
  });
};
