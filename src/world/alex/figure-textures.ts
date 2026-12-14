import * as THREE from 'three';
import { brandTex } from '../brand';
import { mk, rng } from '../textures';
import { EYE_X, FACE, FPX, FPY, hairline } from './figure-geometry';
import { bell, clamp, lerp, ss } from './math';

// Painted canvas textures of the procedural stand-in figure: face, hair, hoodie, denim.

export const SKIN = [203, 148, 116] as const;
export const HAIR = [44, 33, 26] as const;
export const HOODIE = [82, 79, 77] as const;
export const DENIM = [70, 99, 142] as const;

export function finish(c: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Adds per-pixel grain; `fn` may return an extra brightness offset for a pixel. */
export function grain(g: CanvasRenderingContext2D, w: number, h: number, amp: number, seed: number, fn?: (x: number, y: number) => number): void {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const r = rng(seed);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const o = (r() - 0.5) * amp + (fn ? fn(x, y) : 0);
      d[i] = clamp(d[i] + o, 0, 255);
      d[i + 1] = clamp(d[i + 1] + o, 0, 255);
      d[i + 2] = clamp(d[i + 2] + o, 0, 255);
    }
  }
  g.putImageData(img, 0, 0);
}

export function faceTex(): THREE.CanvasTexture {
  const [c, g] = mk(FACE, FACE);
  const r = rng(907);
  g.fillStyle = `rgb(${SKIN.join(',')})`;
  g.fillRect(0, 0, FACE, FACE);
  grain(g, FACE, FACE, 9, 11);
  g.setTransform(FPX, 0, 0, -FPY, FACE / 2, FACE / 2); // draw in face meters, y up

  const glow = (x: number, y: number, rad: number, col: string, a: number): void => {
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, `rgba(${col},${a})`);
    gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  };
  // jaw and neck fall into shade, forehead and nose bridge catch light
  const jaw = g.createLinearGradient(0, -0.07, 0, -0.125);
  jaw.addColorStop(0, 'rgba(72,50,42,0)');
  jaw.addColorStop(1, 'rgba(72,50,42,0.42)');
  g.fillStyle = jaw;
  g.fillRect(-0.3, -0.2, 0.6, 0.13);
  glow(0, 0.04, 0.045, '238,190,160', 0.22);
  for (const s of [-1, 1]) {
    glow(s * 0.046, -0.03, 0.03, '196,104,84', 0.2); // cheeks
    glow(s * EYE_X, 0.003, 0.024, '110,64,48', 0.3); // sockets
    glow(s * 0.016, -0.03, 0.01, '120,70,52', 0.12); // beside the nose
    glow(s * 0.118, -0.004, 0.03, '120,72,54', 0.25); // around the ears
  }
  glow(0, -0.0405, 0.012, '92,54,42', 0.42); // under the nose
  glow(0, -0.071, 0.014, '110,66,50', 0.22); // under the lower lip

  // stubble: soft shadow, then individual hairs
  const beardTop = (ax: number): number => {
    if (ax < 0.03) return -0.0385;
    if (ax < 0.075) return lerp(-0.046, -0.03, (ax - 0.03) / 0.045);
    return lerp(-0.03, -0.006, clamp((ax - 0.075) / 0.036, 0, 1));
  };
  const beard = (x: number, y: number): number => {
    const ax = Math.abs(x);
    if (ax > 0.118) return 0;
    if (ax < 0.027 && y > -0.066 && y < -0.047) return 0; // lips
    if (ax < 0.006 && y > -0.047) return y < -0.04 ? 0.3 : 0; // philtrum
    const edge = ss(beardTop(ax), beardTop(ax) - 0.016, y);
    return edge * (1 - 0.55 * ss(-0.1, -0.13, y)) * (1 - 0.4 * ss(0.085, 0.118, ax));
  };
  for (let i = 0; i < 2600; i++) {
    const x = (r() - 0.5) * 0.24;
    const y = -0.135 + r() * 0.15;
    const b = beard(x, y);
    if (b > 0.05) glow(x, y, 0.0055, '58,46,40', 0.028 * b);
  }
  for (let i = 0; i < 52000; i++) {
    const x = (r() - 0.5) * 0.24;
    const y = -0.135 + r() * 0.15;
    const b = beard(x, y);
    if (r() > b * 0.5) continue;
    g.fillStyle = `rgba(${36 + r() * 18},${29 + r() * 12},${24 + r() * 10},${0.25 + r() * 0.35})`;
    g.fillRect(x, y, 0.00055 + r() * 0.0004, 0.0005 + r() * 0.0006);
  }

  // mouth: closed, with a slight smile
  g.beginPath();
  g.moveTo(-0.0255, -0.0548);
  g.bezierCurveTo(-0.014, -0.0515, -0.007, -0.0492, -0.0035, -0.0496);
  g.quadraticCurveTo(0, -0.0512, 0.0035, -0.0496);
  g.bezierCurveTo(0.007, -0.0492, 0.014, -0.0515, 0.0255, -0.0548);
  g.bezierCurveTo(0.012, -0.0572, -0.012, -0.0572, -0.0255, -0.0548);
  g.fillStyle = 'rgba(150,84,72,0.8)';
  g.fill();
  g.beginPath();
  g.moveTo(-0.0255, -0.0548);
  g.bezierCurveTo(-0.012, -0.0572, 0.012, -0.0572, 0.0255, -0.0548);
  g.bezierCurveTo(0.014, -0.0668, -0.014, -0.0668, -0.0255, -0.0548);
  g.fillStyle = 'rgba(172,100,86,0.7)';
  g.fill();
  glow(0, -0.0615, 0.008, '226,160,140', 0.3);
  g.beginPath();
  g.moveTo(-0.0275, -0.0538);
  g.bezierCurveTo(-0.013, -0.0576, 0.013, -0.0576, 0.0275, -0.0538);
  g.strokeStyle = 'rgba(66,32,28,0.9)';
  g.lineWidth = 0.0011;
  g.lineCap = 'round';
  g.stroke();

  for (const s of [-1, 1]) {
    const cx = s * EYE_X;
    const inner = cx - s * 0.0148;
    const outer = cx + s * 0.0148;
    const lidTop = (): void => {
      g.moveTo(inner, -0.0012);
      g.bezierCurveTo(inner + s * 0.006, 0.0072, outer - s * 0.009, 0.0078, outer, 0.0006);
    };
    g.save();
    g.beginPath();
    lidTop();
    g.bezierCurveTo(outer - s * 0.008, -0.0058, inner + s * 0.007, -0.0056, inner, -0.0012);
    g.fillStyle = '#e7e0d6';
    g.fill();
    g.clip();
    const iris = g.createRadialGradient(cx, 0.001, 0.001, cx, 0.001, 0.0058);
    iris.addColorStop(0, '#6f5a42');
    iris.addColorStop(0.75, '#4d3c2b');
    iris.addColorStop(1, '#231a12');
    g.fillStyle = iris;
    g.beginPath();
    g.arc(cx, 0.001, 0.0058, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#0b0807';
    g.beginPath();
    g.arc(cx, 0.001, 0.0024, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath();
    g.arc(cx + 0.002, 0.003, 0.001, 0, Math.PI * 2);
    g.fill();
    const lidShade = g.createLinearGradient(0, 0.008, 0, 0.001);
    lidShade.addColorStop(0, 'rgba(40,24,18,0.55)');
    lidShade.addColorStop(1, 'rgba(40,24,18,0)');
    g.fillStyle = lidShade;
    g.fillRect(cx - 0.02, -0.01, 0.04, 0.02);
    g.restore();
    g.beginPath();
    lidTop();
    g.strokeStyle = 'rgba(30,19,14,0.95)';
    g.lineWidth = 0.0015;
    g.stroke();
    g.beginPath();
    g.moveTo(outer, 0.0006);
    g.bezierCurveTo(outer - s * 0.008, -0.0058, inner + s * 0.007, -0.0056, inner, -0.0012);
    g.strokeStyle = 'rgba(90,52,40,0.55)';
    g.lineWidth = 0.0007;
    g.stroke();
    g.beginPath(); // lid crease
    g.moveTo(inner + s * 0.002, 0.004);
    g.bezierCurveTo(inner + s * 0.008, 0.0112, outer - s * 0.008, 0.0112, outer + s * 0.001, 0.0048);
    g.strokeStyle = 'rgba(96,56,42,0.5)';
    g.lineWidth = 0.0008;
    g.stroke();
    // brow: many short hairs along an arch that thins towards the temple
    for (let i = 0; i < 260; i++) {
      const k = r();
      const x = s * (0.013 + k * 0.045);
      const y = 0.0165 + 0.0058 * Math.sin(k * 2.3) - 0.0035 * k * k * k + (r() - 0.5) * lerp(0.005, 0.0018, k);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + s * (0.0035 + r() * 0.002), y + lerp(0.0022, -0.0012, k) + (r() - 0.5) * 0.001);
      g.strokeStyle = `rgba(${36 + r() * 14},${26 + r() * 10},${20 + r() * 8},${0.45 + r() * 0.4})`;
      g.lineWidth = 0.0006;
      g.stroke();
    }
  }

  // hair: crisp at the forehead, fading into the skin on the sides and the nape
  g.setTransform(1, 0, 0, 1, 0, 0);
  const img = g.getImageData(0, 0, FACE, FACE);
  const d = img.data;
  for (let py = 0; py < FACE; py++) {
    const ym = (FACE / 2 - py) / FPY;
    for (let px = 0; px < FACE; px++) {
      const [h, f] = hairline(Math.abs((px - FACE / 2) / FPX));
      if (ym < h) continue;
      const a = ss(h, h + f, ym) * (0.92 + r() * 0.08);
      const n = (r() - 0.5) * 14;
      const i = (py * FACE + px) * 4;
      d[i] = lerp(d[i], HAIR[0] + n, a);
      d[i + 1] = lerp(d[i + 1], HAIR[1] + n, a);
      d[i + 2] = lerp(d[i + 2], HAIR[2] + n, a);
    }
  }
  g.putImageData(img, 0, 0);
  return finish(c);
}

/** Hair volume: strands on top, alpha fading out along the same hairline that is painted on the skin. */
export function hairTex(): THREE.CanvasTexture {
  const S = 512;
  const [c, g] = mk(S, S);
  const r = rng(77);
  const img = g.createImageData(S, S);
  const d = img.data;
  const streak = new Float32Array(S);
  for (let x = 0; x < S; x++) streak[x] = (r() - 0.5) * 22;
  for (let py = 0; py < S; py++) {
    const ym = (S / 2 - py) / (FPY / 2);
    for (let px = 0; px < S; px++) {
      const ax = Math.abs((px - S / 2) / (FPX / 2));
      const [h, f] = hairline(ax);
      const a = ax < 0.07 ? ss(h, h + 0.01, ym) : ss(h + f * 0.55, h + f * 1.5, ym);
      const n = streak[(px + ((py * 3) >> 3)) % S] + (r() - 0.5) * 12;
      const i = (py * S + px) * 4;
      d[i] = HAIR[0] + n;
      d[i + 1] = HAIR[1] + n * 0.9;
      d[i + 2] = HAIR[2] + n * 0.8;
      d[i + 3] = a * 255;
    }
  }
  g.putImageData(img, 0, 0);
  return finish(c);
}

/** Small tiling cloth swatch. */
export function clothTex(rgb: readonly number[], amp: number, seed: number): THREE.CanvasTexture {
  const [c, g] = mk(256, 256);
  g.fillStyle = `rgb(${rgb.join(',')})`;
  g.fillRect(0, 0, 256, 256);
  grain(g, 256, 256, amp, seed);
  const tex = finish(c, true);
  tex.repeat.set(3, 3);
  return tex;
}

export const TORSO_Y0 = 0.885;
export const TORSO_Y1 = 1.555;

/** Hoodie body: heather knit, ribbed hem, kangaroo pocket, printed brand mark on chest and back. */
export function torsoTex(): THREE.CanvasTexture {
  const S = 1024;
  const [c, g] = mk(S, S);
  const py = (worldY: number): number => S * (1 - (worldY - TORSO_Y0) / (TORSO_Y1 - TORSO_Y0));
  const mx = 1045; // px per meter around the chest
  g.fillStyle = `rgb(${HOODIE.join(',')})`;
  g.fillRect(0, 0, S, S);
  const hem = py(0.945);
  grain(g, S, S, 15, 23, (x, y) => (y > hem && x % 7 < 2 ? -13 : 0) + (y > hem ? -5 : 0));
  // shade under the arms and at the side seams
  for (const x of [0, 512, 1024]) {
    const gr = g.createLinearGradient(x - 90, 0, x + 90, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(0.5, 'rgba(0,0,0,0.3)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - 90, 0, 180, S);
  }
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(0, hem - 2, S, 3);
  // pocket
  const fx = 768;
  const top = py(1.125);
  const mid = py(1.04);
  const bot = py(0.965);
  g.beginPath();
  g.moveTo(fx - 100, top);
  g.lineTo(fx + 100, top);
  g.lineTo(fx + 158, mid);
  g.lineTo(fx + 158, bot);
  g.lineTo(fx - 158, bot);
  g.lineTo(fx - 158, mid);
  g.closePath();
  g.fillStyle = 'rgba(255,255,255,0.035)';
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.5)';
  g.lineWidth = 3;
  g.stroke();
  g.lineWidth = 9;
  g.strokeStyle = 'rgba(0,0,0,0.42)';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(fx + s * 104, top + 4);
    g.lineTo(fx + s * 156, mid);
    g.stroke();
  }
  // folds
  g.strokeStyle = 'rgba(0,0,0,0.16)';
  g.lineWidth = 14;
  for (const [x0, y0, x1, y1] of [
    [fx - 170, py(1.2), fx - 60, py(1.16)],
    [fx + 175, py(1.22), fx + 70, py(1.17)],
    [256 - 120, py(1.02), 256 + 110, py(1.0)],
  ]) {
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo((x0 + x1) / 2, y0 + 14, x1, y1);
    g.stroke();
  }
  // brand mark: small on the chest, large on the back
  const mark = brandTex('mark').tex.image as CanvasImageSource;
  const stamp = (cx: number, worldY: number, size: number, alpha: number): void => {
    const w = size * mx;
    const h = (size / (TORSO_Y1 - TORSO_Y0)) * S;
    g.globalAlpha = alpha;
    g.drawImage(mark, cx - w / 2, py(worldY) - h / 2, w, h);
    g.globalAlpha = 1;
  };
  stamp(fx + 0.092 * mx, 1.335, 0.08, 0.95);
  stamp(256, 1.22, 0.23, 0.95);
  return finish(c);
}

/** Denim for one leg section: twill grain, washed-out front, darker side seams. */
export function denimTex(): THREE.CanvasTexture {
  const [c, g] = mk(256, 256);
  g.fillStyle = `rgb(${DENIM.join(',')})`;
  g.fillRect(0, 0, 256, 256);
  grain(g, 256, 256, 16, 31, (x, y) => {
    const front = 34 * bell(x, 192, 46) + 12 * bell(x, 64, 50);
    const seam = -26 * (bell(x, 0, 3) + bell(x, 256, 3) + bell(x, 128, 3));
    return front + seam + ((x + y) % 4 === 0 ? -7 : 0);
  });
  return finish(c, true);
}
