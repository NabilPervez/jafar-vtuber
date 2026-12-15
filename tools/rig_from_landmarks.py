"""Derive a PuppetRig from Face Landmarker landmarks (from e2e/measure.html) + the art for colour sampling.
Usage: python3 tools/rig_from_landmarks.py landmarks.json art.png"""
import json, sys, cv2, numpy as np

def rig(lm_path, art_path):
    d = json.load(open(lm_path)); L = np.array(d['landmarks']); size = d['w']
    art = cv2.imread(art_path, cv2.IMREAD_UNCHANGED)
    P = lambda i: L[i]
    def eye(outer, inner, up, low):
        cx = (P(outer)[0] + P(inner)[0]) / 2; cy = (P(up)[1] + P(low)[1]) / 2
        rx = abs(P(outer)[0] - P(inner)[0]) / 2 * 1.08; ry = max(abs(P(low)[1] - P(up)[1]) / 2 * 1.25, rx * 0.35)
        return dict(cx=round(cx), cy=round(cy), rx=round(rx), ry=round(ry))
    eyes = [eye(33, 133, 159, 145), eye(263, 362, 386, 374)]   # viewer-left = subject's right
    eyes.sort(key=lambda e: e['cx'])
    mcx = (P(61)[0] + P(291)[0]) / 2; mcy = (P(13)[1] + P(14)[1]) / 2; mrx = abs(P(291)[0] - P(61)[0]) / 2 * 0.8
    chin = P(152); top = P(10); fh = chin[1] - top[1]
    face = [round(P(1)[0]), round((P(1)[1] + (eyes[0]['cy'])) / 2), round(abs(P(454)[0] - P(234)[0]) / 2 * 0.9)]
    xs, ys = L[:, 0], L[:, 1]
    pad = 0.06 * size
    bx, by = max(0, xs.min() - pad), max(0, ys.min() - pad)
    bw, bh = min(size, xs.max() + pad) - bx, min(size, ys.max() + pad) - by
    def sample(x, y, r=3):
        x, y = int(x), int(y); patch = art[y - r:y + r + 1, x - r:x + r + 1, :3].reshape(-1, 3)
        b, g, rr = np.median(patch, 0).astype(int); return f'#{rr:02x}{g:02x}{b:02x}'
    # eyelid = under-eye skin, slightly shadowed (sampling above the eye hits the brow)
    c = [int(int(lid_hex[i:i + 2], 16) * 0.88) for lid_hex in [sample(eyes[0]['cx'], eyes[0]['cy'] + eyes[0]['ry'] * 2.6)[1:]] for i in (0, 2, 4)]
    lid = '#' + ''.join(f'{v:02x}' for v in c)
    return {
        'size': size, 'pivot': [round(chin[0]), round(chin[1] + 0.15 * fh)], 'face': face,
        'headBottom': [round(chin[1] - 0.12 * fh), round(chin[1] + 0.22 * fh)],
        'eyes': eyes, 'mouth': dict(cx=round(mcx), cy=round(mcy), rx=round(mrx)), 'chin': [round(chin[0]), round(chin[1] - 0.12 * fh)],
        'faceBox': [int(bx), int(by), int(np.ceil(bw)), int(np.ceil(bh))],
        'colors': {'lid': lid, 'lash': '#140c09', 'mouthDark': '#2a0d0a', 'teeth': '#e9dccb'},
    }

if __name__ == '__main__':
    print(json.dumps(rig(sys.argv[1], sys.argv[2])))
