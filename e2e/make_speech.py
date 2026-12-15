"""Test voice for caption E2E: synthesizes sentences with eSpeak NG (pip install espeakng-loader) into a 16 kHz mono WAV,
with silences between lines so the caption segmenter has real pauses. Robotic, but fine for checking the pipeline.
Usage: python3 e2e/make_speech.py out.wav [lines.txt]"""
import ctypes, sys, wave
import numpy as np
import espeakng_loader as E

LINES = [
    "Welcome back to the stream everyone.",
    "Today we are going to practice drive rush combos.",
    "Watch the timing on this one, it is really tight.",
    "Thanks for hanging out, see you next time.",
]
lib = ctypes.CDLL(E.get_library_path())
rate = lib.espeak_Initialize(2, 0, E.get_data_path().encode(), 0)  # AUDIO_OUTPUT_SYNCHRONOUS
chunks: list[np.ndarray] = []
CB = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.POINTER(ctypes.c_short), ctypes.c_int, ctypes.c_void_p)
@CB
def on_audio(wav, n, _events):
    if n > 0: chunks.append(np.ctypeslib.as_array(wav, shape=(n,)).copy())
    return 0
lib.espeak_SetSynthCallback(on_audio)
lib.espeak_SetVoiceByName(b"en-us")
lib.espeak_SetParameter(1, 150, 0)  # espeakRATE, words per minute

def say(text: str) -> np.ndarray:
    chunks.clear(); b = text.encode() + b"\0"
    lib.espeak_Synth(b, len(b), 0, 0, 0, 0, None, None); lib.espeak_Synchronize()
    x = np.concatenate(chunks).astype(np.float32) / 32768
    t = np.arange(0, len(x) / rate, 1 / 16000)
    return np.interp(t, np.arange(len(x)) / rate, x).astype(np.float32)

out, lines = sys.argv[1], LINES
if len(sys.argv) > 2: lines = [l.strip() for l in open(sys.argv[2]) if l.strip()]
gap = np.zeros(int(16000 * 1.2), np.float32)
audio = np.concatenate([gap] + [np.concatenate([say(l) * 0.8, gap]) for l in lines])
with wave.open(out, "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
    w.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
print(f"{out}: {len(audio) / 16000:.1f} s, {len(lines)} lines")
