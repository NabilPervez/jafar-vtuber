import { HandPose, Vowel, type RigState } from '../rig/state';
import { smoothstep } from '../rig/faceMap';

/** Pixel coordinates of features in the art. New art = re-measure (see AGENTS.md). */
export interface PuppetRig {
  size: number;
  pivot: [number, number];               // neck pivot for head roll
  face: [number, number, number];        // face centre + radius (parallax weighting)
  headBottom: [number, number];          // head weight fades out between these y values
  eyes: { cx: number; cy: number; rx: number; ry: number }[]; // viewer-left, viewer-right
  mouth: { cx: number; cy: number; rx: number; ry0?: number; ryMax?: number }; // opening half-height = ry0 + jaw × ryMax (art px)
  chin: [number, number];                // jaw-drop centre
  faceBox: [number, number, number, number]; // x, y, w, h repainted each frame (eyes + mouth live inside)
  colors: { lid: string; lash: string; mouthDark: string; teeth: string };
  /** S2: where hands can appear. Camera frame 0..1 maps to art x ∈ handX, palm y ∈ handY. `handScale` = art px per sprite px. */
  hands?: { handX: [number, number]; handY: [number, number]; handScale: number; palm: [number, number] };
}

/** Drawn hand sprites by pose. `R` is the puppet's own right hand (shown on the viewer's left), `L` his left. */
export type HandSprites = Partial<Record<`${'open' | 'point' | 'fist' | 'thumbsup'}_${'L' | 'R'}`, HTMLImageElement>>;
const HAND_FILE: Record<number, string> = { [HandPose.Open]: 'open', [HandPose.Point]: 'point', [HandPose.Fist]: 'fist', [HandPose.ThumbsUp]: 'thumbsup' };

/** Mouth shape per vowel as multipliers on the mouth's width and opening; `teeth` is how much upper teeth show, `round` softens corners. */
export const VISEMES: Record<number, { w: number; h: number; teeth: number; minH: number }> = {
  [Vowel.None]: { w: 1, h: 1, teeth: 0.45, minH: 0 },
  [Vowel.A]: { w: 1, h: 1.15, teeth: 0.4, minH: 0.35 },
  [Vowel.I]: { w: 1.25, h: 0.5, teeth: 0.75, minH: 0.25 },
  [Vowel.U]: { w: 0.5, h: 0.75, teeth: 0, minH: 0.3 },
  [Vowel.E]: { w: 1.15, h: 0.75, teeth: 0.55, minH: 0.3 },
  [Vowel.O]: { w: 0.72, h: 1.05, teeth: 0.15, minH: 0.4 },
};

/** v1 art (art/jafar.png, 627×627). S2 replaces this with the face-sheet base and drawn frames. */
export const V1_RIG: PuppetRig = {
  size: 627, pivot: [307, 315], face: [305, 200, 75], headBottom: [280, 335],
  eyes: [{ cx: 264, cy: 181, rx: 19, ry: 9 }, { cx: 337, cy: 177, rx: 19, ry: 8 }],
  mouth: { cx: 307, cy: 246, rx: 19 }, chin: [307, 285], faceBox: [200, 120, 220, 180],
  colors: { lid: '#8d5c43', lash: '#140c09', mouthDark: '#2a0d0a', teeth: '#e9dccb' },
};

/** v2 base art (art/jafar-v2.png, 1254×1254, Dec 2026). Measured with e2e/measure.html + tools/rig_from_landmarks.py. */
export const V2_RIG: PuppetRig = {
  size: 1254, pivot: [628, 747], face: [625, 427, 166], headBottom: [626, 778],
  eyes: [{ cx: 539, cy: 369, rx: 45, ry: 18 }, { cx: 710, cy: 368, rx: 45, ry: 18 }],
  mouth: { cx: 625, cy: 551, rx: 58, ry0: 3, ryMax: 24 }, chin: [628, 626], faceBox: [363, 155, 521, 599],
  colors: { lid: '#ae775a', lash: '#140c09', mouthDark: '#2a0d0a', teeth: '#e9dccb' },
  // palm centre of a hand sprite sits ~38% down it; hands are drawn a touch larger than life so poses read on stream
  hands: { handX: [150, 1104], handY: [380, 1330], handScale: 1.15, palm: [0.5, 0.36] },
};

const VS = `attribute vec2 aPos; attribute vec2 aUV; uniform vec2 uView; uniform vec3 uXform; varying vec2 vUV;
void main(){ vec2 p = aPos * uXform.z + uXform.xy; vec2 c = p / uView * 2.0 - 1.0; gl_Position = vec4(c.x, -c.y, 0, 1); vUV = aUV; }`;
const FS = `precision mediump float; uniform sampler2D uTex; varying vec2 vUV; void main(){ gl_FragColor = texture2D(uTex, vUV); }`;
const GRID = 48;
/** Hand sprites are 2 triangles each, plus a stretched forearm strip down to the frame edge. */
const QUAD_UV = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);

/** 2.5D mesh-warp puppet (ported from v1): one image, warped on a 48×48 grid, eyelids and mouth painted per frame. */
export class Puppet2D {
  private gl: WebGLRenderingContext;
  private paint = document.createElement('canvas');
  private k: number;
  private pctx: CanvasRenderingContext2D;
  private base: number[] = []; private warped: Float32Array; private nIdx: number;
  private posBuf: WebGLBuffer; private aPos: number; private uView: WebGLUniformLocation; private uXform: WebGLUniformLocation; private tex: WebGLTexture;
  private uvBuf: WebGLBuffer; private aUV: number; private idxBuf: WebGLBuffer;
  private quadPos: WebGLBuffer; private quadUV: WebGLBuffer; private handTex = new Map<string, { tex: WebGLTexture; w: number; h: number }>();

  constructor(private canvas: HTMLCanvasElement, private art: HTMLImageElement, private rig: PuppetRig = V1_RIG, hands: HandSprites = {}) {
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL is not available in this browser');
    this.gl = gl;
    this.paint.width = rig.faceBox[2]; this.paint.height = rig.faceBox[3];
    this.k = rig.size / 627; // motion constants were tuned on the 627 px v1 art
    this.pctx = this.paint.getContext('2d')!;
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); gl.useProgram(prog);
    const uvs: number[] = [], idx: number[] = [];
    for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) { this.base.push(i / GRID * rig.size, j / GRID * rig.size); uvs.push(i / GRID, j / GRID); }
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) { const a = j * (GRID + 1) + i, b = a + 1, c = a + GRID + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    this.nIdx = idx.length; this.warped = new Float32Array(this.base.length);
    this.uvBuf = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvs), gl.STATIC_DRAW);
    this.aUV = gl.getAttribLocation(prog, 'aUV'); gl.enableVertexAttribArray(this.aUV);
    this.idxBuf = gl.createBuffer()!; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    this.quadPos = gl.createBuffer()!; this.quadUV = gl.createBuffer()!;
    this.posBuf = gl.createBuffer()!;
    this.aPos = gl.getAttribLocation(prog, 'aPos'); gl.enableVertexAttribArray(this.aPos);
    this.tex = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(p => gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR));
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(p => gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE));
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art); // whole image once; only faceBox is repainted per frame
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.uView = gl.getUniformLocation(prog, 'uView')!; this.uXform = gl.getUniformLocation(prog, 'uXform')!;
    for (const [name, img] of Object.entries(hands)) if (img) this.handTex.set(name, { tex: this.texture(img), w: img.naturalWidth, h: img.naturalHeight });
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
  }

  private texture(img: HTMLImageElement) {
    const gl = this.gl, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
    [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(p => gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR));
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(p => gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE));
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    return t;
  }

  resize(cssW: number, cssH: number, dpr = Math.min(2, devicePixelRatio || 1)) {
    this.canvas.width = Math.round(cssW * dpr); this.canvas.height = Math.round(cssH * dpr);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  private warp(p: RigState, t: number) {
    const R = this.rig, [px, py] = R.pivot, [fx, fy, fr] = R.face, [hb0, hb1] = R.headBottom, [cx, cy] = R.chin;
    const k = this.k, roll = p.roll + p.shoulderTilt * 0.35, cosR = Math.cos(roll), sinR = Math.sin(roll); // the head rides the shoulders a little
    const lean = p.lean * 42 * k, shear = Math.tan(p.shoulderTilt);
    const breath = Math.sin(t * 1.6) * 1.6 * k;
    const b = this.base;
    for (let v = 0; v < b.length; v += 2) {
      let x = b[v], y = b[v + 1];
      const wH = 1 - smoothstep(hb0, hb1, y);
      const dF = Math.hypot(x - fx, y - fy) / fr, face = Math.exp(-dF * dF);
      x += wH * p.yaw * (14 + 22 * face) * k;      // parallax: features slide further than the outline
      y += wH * p.pitch * (10 + 16 * face) * k;
      if (wH > 0) { const rx = x - px, ry = y - py; x += (px + rx * cosR - ry * sinR - x) * wH; y += (py + rx * sinR + ry * cosR - y) * wH; }
      const jw = Math.exp(-(((x - cx) / (55 * k)) ** 2) - (((y - cy) / (32 * k)) ** 2)) * smoothstep(R.mouth.cy - 4 * k, R.mouth.cy + 12 * k, b[v + 1]);
      y += p.jaw * 12 * k * jw;
      x += p.yaw * 4 * k * (1 - wH);
      // S2 body: lean sways the upper body sideways (none at the frame's bottom edge, so no gap opens);
      // shoulder tilt shears the torso around the neck and fades out toward the bottom edge
      const y0 = b[v + 1], up = 1 - y0 / R.size;
      x += lean * Math.pow(Math.max(0, up), 0.8);
      y += shear * (b[v] - px) * (1 - smoothstep(R.size * 0.82, R.size, y0)) * (1 - wH * 0.75);
      y -= breath * smoothstep(R.size * 0.4, R.size, b[v + 1]) * (1 - wH) + breath * 0.6 * wH;
      this.warped[v] = x; this.warped[v + 1] = y;
    }
  }

  private paintFace(p: RigState) {
    const c = this.pctx, R = this.rig, art = this.art, k = this.k, [bx, by, bw, bh] = R.faceBox;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, bw, bh);
    c.setTransform(1, 0, 0, 1, -bx, -by); // draw in art coordinates
    c.drawImage(art, bx, by, bw, bh, bx, by, bw, bh);
    R.eyes.forEach((e, i) => {
      const closed = i === 0 ? p.blinkL : p.blinkR;
      c.save(); c.beginPath(); c.ellipse(e.cx, e.cy, e.rx, e.ry, 0, 0, Math.PI * 2); c.clip();
      const gx = p.gazeX * 3.5 * k, gy = p.gazeY * 2 * k;
      if (Math.abs(gx) + Math.abs(gy) > 0.05) c.drawImage(art, e.cx - e.rx, e.cy - e.ry, e.rx * 2, e.ry * 2, e.cx - e.rx + gx, e.cy - e.ry + gy, e.rx * 2, e.ry * 2);
      const top = e.cy - e.ry - 1, lidY = top + e.ry * 2 * 0.85 * closed;
      if (closed > 0.02) { c.fillStyle = R.colors.lid; c.fillRect(e.cx - e.rx - 2, top, e.rx * 2 + 4, lidY - top); }
      c.restore();
      if (closed > 0.35) {
        c.strokeStyle = R.colors.lash; c.lineWidth = 2.4 * k; c.lineCap = 'round'; c.globalAlpha = Math.min(1, (closed - 0.35) * 3);
        c.beginPath(); c.moveTo(e.cx - e.rx * 0.95, lidY - 2 * k); c.quadraticCurveTo(e.cx, lidY + 3 * k, e.cx + e.rx * 0.95, lidY - 2 * k); c.stroke(); c.globalAlpha = 1;
      }
    });
    const vis = VISEMES[p.vowel] ?? VISEMES[0];
    // a vowel with the mouth nearly shut still shows its shape a little (lip-sync reads better than a closed line)
    const open = p.vowel ? Math.max(p.jaw, vis.minH * 0.5) : p.jaw;
    if (open > 0.03) {
      const m = R.mouth, ry0 = m.ry0 !== undefined ? m.ry0 + open * (m.ryMax ?? 7) : (1.5 + open * 7) * k;
      const ry = ry0 * vis.h, rx = m.rx * vis.w * (0.9 + p.smile * 0.25 * vis.w);
      c.save(); c.fillStyle = R.colors.mouthDark;
      c.beginPath(); c.ellipse(m.cx, m.cy + ry * 0.55, rx, ry, 0, 0, Math.PI * 2); c.fill(); c.clip();
      if (vis.teeth > 0) { c.fillStyle = R.colors.teeth; c.fillRect(m.cx - rx, m.cy - ry * 0.45, rx * 2, Math.max(1.5 * k, ry * vis.teeth)); }
      c.restore();
    }
  }

  draw(p: RigState, tSec: number) {
    const gl = this.gl, R = this.rig;
    this.paintFace(p);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, R.faceBox[0], R.faceBox[1], gl.RGBA, gl.UNSIGNED_BYTE, this.paint);
    this.warp(p, tSec);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf); gl.vertexAttribPointer(this.aUV, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf); gl.bufferData(gl.ARRAY_BUFFER, this.warped, gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(this.aPos, 2, gl.FLOAT, false, 0, 0);
    const W = this.canvas.width, H = this.canvas.height;
    const scale = Math.min(W, H) / R.size * 0.98, ox = (W - R.size * scale) / 2, oy = H - R.size * scale; // fill height, anchored bottom
    gl.uniform2f(this.uView, W, H); gl.uniform3f(this.uXform, ox, oy, scale);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.drawElements(gl.TRIANGLES, this.nIdx, gl.UNSIGNED_SHORT, 0);
    // hands in front of the body: viewer-left slot is the puppet's right hand, and the reverse
    this.drawHand(p.handL, p.handLx, p.handLy, 'R');
    this.drawHand(p.handR, p.handRx, p.handRy, 'L');
  }

  /** Where a hand sprite goes, in art pixels: top-left, size, and the y where its forearm leaves the sprite. Exported for tests via handBox. */
  handBox(pose: number, hx: number, hy: number, side: 'L' | 'R') {
    const H = this.rig.hands, t = this.handTex.get(`${HAND_FILE[pose]}_${side}`);
    if (!H || !t || pose === HandPose.Hidden) return null;
    return handBox(H, t.w, t.h, hx, hy);
  }

  private drawHand(pose: number, hx: number, hy: number, side: 'L' | 'R') {
    const box = this.handBox(pose, hx, hy, side); if (!box) return;
    const gl = this.gl, t = this.handTex.get(`${HAND_FILE[pose]}_${side}`)!;
    if (box.y >= this.rig.size) return; // hand below the frame
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    const quad = (x0: number, y0: number, x1: number, y1: number, v0: number, v1: number) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadPos); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x0, y0, x1, y0, x0, y1, x1, y1]), gl.DYNAMIC_DRAW);
      gl.vertexAttribPointer(this.aPos, 2, gl.FLOAT, false, 0, 0);
      const uv = QUAD_UV.slice(); uv[1] = uv[3] = v0; uv[5] = uv[7] = v1;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadUV); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.DYNAMIC_DRAW);
      gl.vertexAttribPointer(this.aUV, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    // forearm: stretch a thin strip from just above the sprite's bottom edge down to the frame edge, so a raised hand never floats
    if (box.y + box.h < this.rig.size) {
      const v0 = 1 - 30 / t.h, v1 = 1 - 14 / t.h;
      quad(box.x, box.y + box.h * v0 - 1, box.x + box.w, this.rig.size + 2, v0, v1);
    }
    quad(box.x, box.y, box.x + box.w, box.y + box.h, 0, 1);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
  }
}

/** Pure placement maths for a hand sprite (art pixels). Camera x/y 0..1 → palm centre inside the rig's hand area. */
export function handBox(H: NonNullable<PuppetRig['hands']>, spriteW: number, spriteH: number, hx: number, hy: number) {
  const w = spriteW * H.handScale, h = spriteH * H.handScale;
  const px = H.handX[0] + (H.handX[1] - H.handX[0]) * hx, py = H.handY[0] + (H.handY[1] - H.handY[0]) * hy;
  return { x: px - w * H.palm[0], y: py - h * H.palm[1], w, h };
}

export async function loadImage(src: string) { const img = new Image(); img.src = src; await img.decode(); return img; }
