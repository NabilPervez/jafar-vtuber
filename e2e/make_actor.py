"""Fake webcam for E2E: animates the face-sheet frames as a stand-in 'performer' and writes a y4m Chrome can use as a camera.
Usage: python3 e2e/make_actor.py out.y4m [seconds=18]"""
import cv2, numpy as np, subprocess, sys, math, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
W, H, FPS = 640, 480, 30
out, secs = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 18
F = {n: cv2.imread(str(root / f'art/face/{n}.png'), cv2.IMREAD_UNCHANGED) for n in ['neutral','blink','smile','angry','surprised','A','I','U','E','O']}
# room-ish background: warm wall gradient + shelf blocks, blurred, drawn once
yy, xx = np.mgrid[:H, :W]
bg = np.dstack([60 + 30 * yy / H, 70 + 35 * yy / H, 85 + 40 * (1 - xx / W)]).astype(np.uint8)
cv2.rectangle(bg, (20, 60), (150, 300), (40, 50, 70), -1); cv2.rectangle(bg, (490, 90), (620, 250), (90, 110, 120), -1)
bg = cv2.GaussianBlur(bg, (0, 0), 9)
SCALE = 1.25
def frame_at(t):
    # timeline: idle → talk → blink → turns → tilt → smile → surprised → talk → idle
    talk = ['A', 'E', 'neutral', 'O', 'U', 'I', 'neutral', 'A', 'O', 'E', 'neutral', 'neutral']
    face, yaw, roll, dx, dy = 'neutral', 0.0, 0.0, 0.0, 0.0
    if 2 <= t < 5.5 or 12.5 <= t < 15.5: face = talk[int(t * 8) % len(talk)]
    if 5.5 <= t < 5.75 or 15.6 <= t < 15.85 or 1.0 <= t < 1.2: face = 'blink'
    if 6 <= t < 9: yaw = math.sin((t - 6) / 3 * 2 * math.pi) * 0.9
    if 9 <= t < 11: roll = math.sin((t - 9) / 2 * 2 * math.pi) * 12
    if 11 <= t < 11.8: face = 'smile'
    if 11.8 <= t < 12.5: face = 'surprised'
    dx = math.sin(t * 0.7) * 6; dy = math.sin(t * 1.1) * 3
    img = F[face]
    h, w = img.shape[:2]
    sw, sh = int(w * SCALE), int(h * SCALE)
    img = cv2.resize(img, (sw, sh), interpolation=cv2.INTER_CUBIC)
    # yaw as a perspective squeeze (near side bigger), roll as rotation, both about the face centre
    cx, cy = W / 2 + dx + yaw * 40, 40 + sh * 0.33 + dy
    x0, y0 = cx - sw / 2, cy - sh * 0.33
    k = 0.18 * yaw
    src = np.float32([[0, 0], [sw, 0], [sw, sh], [0, sh]])
    dst = np.float32([[0, sh * k], [sw * (1 - abs(yaw) * 0.12), -sh * k], [sw * (1 - abs(yaw) * 0.12), sh + sh * k], [0, sh - sh * k]])
    dst[:, 0] += x0 + sw * abs(yaw) * 0.06; dst[:, 1] += y0
    M = cv2.getPerspectiveTransform(src, dst)
    R = np.vstack([cv2.getRotationMatrix2D((cx, cy), roll, 1.0), [0, 0, 1]])
    warped = cv2.warpPerspective(img, R @ M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
    a = warped[..., 3:4].astype(np.uint16)
    comp = ((warped[..., :3].astype(np.uint16) * a + bg.astype(np.uint16) * (255 - a)) // 255).astype(np.uint8)
    # light sensor noise so it reads like a webcam
    noise = np.random.default_rng(int(t * FPS)).integers(0, 6, comp.shape, dtype=np.uint8)
    return cv2.add(comp, noise)
ff = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-pix_fmt', 'yuv420p', out], stdin=subprocess.PIPE)
for i in range(int(secs * FPS)):
    ff.stdin.write(frame_at(i / FPS).tobytes())
    if i in (0, 90, 200, 300, 370): cv2.imwrite(f'/tmp/e2e/actor_{i}.jpg', frame_at(i / FPS))
ff.stdin.close(); ff.wait(); print('wrote', out)
