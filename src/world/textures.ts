import * as THREE from 'three';

/** Procedural canvas textures. Nothing is loaded from disk or network. */

export type G2D = CanvasRenderingContext2D;

export function mk(w: number, h: number): [HTMLCanvasElement, G2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  return [c, g];
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const FONT_MONO = '"SF Mono","Menlo","Consolas","DejaVu Sans Mono","Liberation Mono",monospace';
export const FONT_STENCIL = '"Arial Narrow","Helvetica Neue","Liberation Sans Narrow",Arial,sans-serif';

function finish(c: HTMLCanvasElement, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  t.anisotropy = 4;
  return t;
}

function mottle(g: G2D, r: () => number, w: number, h: number, n: number, amt = 0.035): void {
  for (let i = 0; i < n; i++) {
    const s = 2 + r() * 12;
    g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.01 + r() * amt})`;
    g.fillRect(r() * w, r() * h, s, s * (0.3 + r()));
  }
}

function grime(g: G2D, r: () => number, w: number, h: number, n: number, a = 0.25): void {
  for (let k = 0; k < n; k++) {
    const x = r() * w;
    const y = r() * h;
    const sw = 3 + r() * 14;
    const sh = 30 + r() * 150;
    const gr = g.createLinearGradient(0, y, 0, y + sh);
    gr.addColorStop(0, `rgba(0,0,0,${a * (0.5 + r() * 0.5)})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x, y, sw, sh);
  }
}

function rivet(g: G2D, x: number, y: number, rad = 3): void {
  g.fillStyle = 'rgba(0,0,0,0.5)';
  g.beginPath();
  g.arc(x + 1, y + 1, rad, 0, 6.3);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.16)';
  g.beginPath();
  g.arc(x, y, rad - 0.6, 0, 6.3);
  g.fill();
}

/** Metal wall / ceiling panels. */
function panelTex(base: string, seed: number, grid: number, accent: string): THREE.CanvasTexture {
  const S = 512;
  const [c, g] = mk(S, S);
  const r = rng(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  mottle(g, r, S, S, 2600);
  const s = S / grid;
  for (let j = 0; j < grid; j++) {
    for (let i = 0; i < grid; i++) {
      const x = i * s;
      const y = j * s;
      g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${r() * 0.06})`;
      g.fillRect(x, y, s, s);
      // bevel
      g.fillStyle = 'rgba(255,255,255,0.09)';
      g.fillRect(x + 4, y + 4, s - 8, 2);
      g.fillRect(x + 4, y + 4, 2, s - 8);
      g.fillStyle = 'rgba(0,0,0,0.38)';
      g.fillRect(x + 4, y + s - 6, s - 8, 2);
      g.fillRect(x + s - 6, y + 4, 2, s - 8);
      // seam
      g.fillStyle = 'rgba(0,0,0,0.7)';
      g.fillRect(x, y, s, 3);
      g.fillRect(x, y, 3, s);
      const m = 16;
      rivet(g, x + m, y + m);
      rivet(g, x + s - m, y + m);
      rivet(g, x + m, y + s - m);
      rivet(g, x + s - m, y + s - m);
      const k = r();
      if (k < 0.3) {
        // vent slots
        const vw = s * 0.42;
        const vx = x + s * 0.29;
        const vy = y + s * (0.25 + r() * 0.3);
        g.fillStyle = 'rgba(0,0,0,0.3)';
        g.fillRect(vx - 6, vy - 6, vw + 12, 56);
        for (let q = 0; q < 6; q++) {
          g.fillStyle = 'rgba(0,0,0,0.75)';
          g.fillRect(vx, vy + q * 8, vw, 4);
          g.fillStyle = 'rgba(255,255,255,0.07)';
          g.fillRect(vx, vy + q * 8 + 4, vw, 1);
        }
      } else if (k < 0.55) {
        // inset plate
        g.strokeStyle = 'rgba(0,0,0,0.45)';
        g.lineWidth = 2;
        g.strokeRect(x + s * 0.2, y + s * 0.22, s * 0.6, s * 0.5);
        g.strokeStyle = 'rgba(255,255,255,0.06)';
        g.strokeRect(x + s * 0.2 + 2, y + s * 0.22 + 2, s * 0.6, s * 0.5);
      } else if (k < 0.7) {
        // small warning label
        g.fillStyle = accent;
        g.globalAlpha = 0.75;
        g.fillRect(x + s * 0.62, y + s * 0.7, s * 0.2, s * 0.09);
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillRect(x + s * 0.64, y + s * 0.725, s * 0.16, 3);
        g.fillRect(x + s * 0.64, y + s * 0.755, s * 0.1, 3);
      }
    }
  }
  grime(g, r, S, S, 16);
  return finish(c);
}

/** Deck plates with tread pattern. */
function floorTex(base: string, seed: number): THREE.CanvasTexture {
  const S = 512;
  const [c, g] = mk(S, S);
  const r = rng(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  mottle(g, r, S, S, 3200, 0.05);
  const s = S / 2;
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 2; i++) {
      const x = i * s;
      const y = j * s;
      const tread = (i + j) % 2 === 0;
      if (tread) {
        for (let v = 20; v < s - 12; v += 16) {
          for (let u = 20; u < s - 12; u += 16) {
            const flip = ((u + v) / 16) % 2 < 1;
            g.strokeStyle = 'rgba(255,255,255,0.075)';
            g.lineWidth = 2;
            g.beginPath();
            g.moveTo(x + u - 4, y + v + (flip ? -4 : 4));
            g.lineTo(x + u + 4, y + v + (flip ? 4 : -4));
            g.stroke();
          }
        }
      } else {
        g.fillStyle = 'rgba(0,0,0,0.12)';
        g.fillRect(x, y, s, s);
        for (let v = 18; v < s - 10; v += 12) {
          g.fillStyle = 'rgba(0,0,0,0.42)';
          g.fillRect(x + 16, y + v, s - 32, 5);
          g.fillStyle = 'rgba(255,255,255,0.06)';
          g.fillRect(x + 16, y + v + 5, s - 32, 1);
        }
      }
      g.fillStyle = 'rgba(0,0,0,0.7)';
      g.fillRect(x, y, s, 3);
      g.fillRect(x, y, 3, s);
      g.fillStyle = 'rgba(255,255,255,0.08)';
      g.fillRect(x + 3, y + 3, s - 3, 2);
      g.fillRect(x + 3, y + 3, 2, s - 3);
      rivet(g, x + 10, y + 10, 2.5);
      rivet(g, x + s - 8, y + 10, 2.5);
      rivet(g, x + 10, y + s - 8, 2.5);
      rivet(g, x + s - 8, y + s - 8, 2.5);
    }
  }
  // scuffs / stains
  for (let k = 0; k < 14; k++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 16 + r() * 50;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, `rgba(0,0,0,${0.1 + r() * 0.16})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  return finish(c);
}

function hazardTex(): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = mk(S, S);
  const r = rng(77);
  g.fillStyle = '#e2ae12';
  g.fillRect(0, 0, S, S);
  g.fillStyle = '#16171a';
  for (let k = -1; k < 10; k++) {
    const x = k * 64;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 32, 0);
    g.lineTo(x + 32 - S, S);
    g.lineTo(x - S, S);
    g.closePath();
    g.fill();
  }
  mottle(g, r, S, S, 500, 0.08);
  grime(g, r, S, S, 8, 0.3);
  return finish(c);
}

function crateTex(base: string, seed: number, mark: string): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = mk(S, S);
  const r = rng(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  mottle(g, r, S, S, 700, 0.06);
  g.strokeStyle = 'rgba(0,0,0,0.55)';
  g.lineWidth = 14;
  g.strokeRect(7, 7, S - 14, S - 14);
  g.strokeStyle = 'rgba(255,255,255,0.1)';
  g.lineWidth = 2;
  g.strokeRect(16, 16, S - 32, S - 32);
  g.strokeStyle = 'rgba(0,0,0,0.3)';
  g.lineWidth = 8;
  g.beginPath();
  g.moveTo(20, 20);
  g.lineTo(S - 20, S - 20);
  g.stroke();
  g.fillStyle = 'rgba(240,235,215,0.8)';
  g.font = `bold 44px ${FONT_STENCIL}`;
  g.textBaseline = 'middle';
  g.fillText(mark, 30, 70);
  // barcode
  for (let x = 150; x < 226; x += 3 + Math.floor(r() * 5)) {
    g.fillRect(x, 180, 1 + Math.floor(r() * 3), 40);
  }
  rivet(g, 24, 24, 4);
  rivet(g, S - 24, 24, 4);
  rivet(g, 24, S - 24, 4);
  rivet(g, S - 24, S - 24, 4);
  grime(g, r, S, S, 6, 0.3);
  return finish(c);
}

function rackTex(): THREE.CanvasTexture {
  const [c, g] = mk(128, 256);
  const r = rng(5);
  g.fillStyle = '#14171c';
  g.fillRect(0, 0, 128, 256);
  for (let y = 6; y < 250; y += 20) {
    g.fillStyle = '#23272f';
    g.fillRect(6, y, 116, 17);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(6, y, 116, 1);
    g.fillStyle = 'rgba(0,0,0,0.6)';
    for (let x = 52; x < 112; x += 5) g.fillRect(x, y + 4, 3, 9);
    g.fillStyle = '#3a404a';
    g.fillRect(114, y + 5, 5, 7);
    if (r() < 0.3) {
      g.fillStyle = '#0c0e11';
      g.fillRect(8, y + 2, 38, 13);
    }
  }
  return finish(c, false);
}

function doorTex(num: string): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  const [c, g] = mk(W, H);
  const r = rng(31);
  g.fillStyle = '#4b535e';
  g.fillRect(0, 0, W, H);
  mottle(g, r, W, H, 1500, 0.05);
  for (let y = 0; y < H; y += 64) {
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.fillRect(0, y, W, 4);
    g.fillStyle = 'rgba(255,255,255,0.1)';
    g.fillRect(0, y + 4, W, 2);
  }
  // hazard band
  g.save();
  g.beginPath();
  g.rect(0, H - 150, W, 54);
  g.clip();
  g.fillStyle = '#e2ae12';
  g.fillRect(0, H - 150, W, 54);
  g.fillStyle = '#16171a';
  for (let k = -2; k < 10; k++) {
    g.beginPath();
    g.moveTo(k * 48, H - 150);
    g.lineTo(k * 48 + 24, H - 150);
    g.lineTo(k * 48 + 24 - 54, H - 96);
    g.lineTo(k * 48 - 54, H - 96);
    g.fill();
  }
  g.restore();
  // inset window plate
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(40, 60, W - 80, 150);
  g.strokeStyle = 'rgba(255,255,255,0.12)';
  g.lineWidth = 3;
  g.strokeRect(40, 60, W - 80, 150);
  g.fillStyle = 'rgba(236,230,210,0.85)';
  g.font = `bold 120px ${FONT_STENCIL}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(num, W / 2, 140);
  for (let y = 20; y < H; y += 40) {
    rivet(g, 12, y, 4);
    rivet(g, W - 12, y, 4);
  }
  grime(g, r, W, H, 12, 0.3);
  return finish(c, false);
}

function shutterTex(): THREE.CanvasTexture {
  const W = 512;
  const H = 128;
  const [c, g] = mk(W, H);
  const r = rng(41);
  g.fillStyle = '#525862';
  g.fillRect(0, 0, W, H);
  mottle(g, r, W, H, 900, 0.05);
  for (let y = 0; y < 96; y += 24) {
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(0, y, W, 5);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(0, y + 5, W, 2);
  }
  g.save();
  g.beginPath();
  g.rect(0, 98, W, 30);
  g.clip();
  g.fillStyle = '#e2ae12';
  g.fillRect(0, 98, W, 30);
  g.fillStyle = '#16171a';
  for (let k = -1; k < 14; k++) {
    g.beginPath();
    g.moveTo(k * 44, 98);
    g.lineTo(k * 44 + 22, 98);
    g.lineTo(k * 44 + 22 - 30, 128);
    g.lineTo(k * 44 - 30, 128);
    g.fill();
  }
  g.restore();
  for (let x = 16; x < W; x += 60) rivet(g, x, 14, 4);
  grime(g, r, W, H, 10, 0.25);
  return finish(c, false);
}

function lockerTex(): THREE.CanvasTexture {
  const [c, g] = mk(128, 256);
  const r = rng(9);
  g.fillStyle = '#4a515c';
  g.fillRect(0, 0, 128, 256);
  mottle(g, r, 128, 256, 400, 0.05);
  g.strokeStyle = 'rgba(0,0,0,0.65)';
  g.lineWidth = 5;
  g.strokeRect(3, 3, 122, 250);
  g.strokeStyle = 'rgba(255,255,255,0.1)';
  g.lineWidth = 1.5;
  g.strokeRect(8, 8, 112, 240);
  for (let y = 26; y < 70; y += 8) {
    g.fillStyle = 'rgba(0,0,0,0.7)';
    g.fillRect(28, y, 72, 4);
  }
  g.fillStyle = '#1b1e23';
  g.fillRect(94, 120, 14, 40);
  g.fillStyle = '#8a929e';
  g.fillRect(97, 124, 8, 32);
  g.fillStyle = 'rgba(226,174,18,0.85)';
  g.fillRect(24, 86, 34, 14);
  grime(g, r, 128, 256, 5, 0.3);
  return finish(c, false);
}

function glowTex(): THREE.CanvasTexture {
  const [c, g] = mk(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.6, 'rgba(255,255,255,0.13)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function keysTex(): THREE.CanvasTexture {
  const [c, g] = mk(256, 64);
  const r = rng(3);
  g.fillStyle = '#0c1114';
  g.fillRect(0, 0, 256, 64);
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 18; i++) {
      const k = r();
      g.fillStyle = k < 0.08 ? '#ffb347' : k < 0.2 ? '#7ff4ff' : '#27626c';
      g.fillRect(6 + i * 13.6 + (j % 2) * 4, 6 + j * 14, 10, 9);
    }
  }
  return finish(c, false);
}

export interface LabelOpts {
  color?: string;
  size?: number;
  font?: string;
  bg?: string;
  border?: string;
  wear?: number;
  weight?: string;
}

/** Text label on a transparent canvas; returns the texture and its aspect ratio (w/h). */
export function labelTex(text: string, o: LabelOpts = {}): { tex: THREE.CanvasTexture; aspect: number } {
  const size = o.size ?? 96;
  const font = `${o.weight ?? 'bold'} ${size}px ${o.font ?? FONT_STENCIL}`;
  const [m, mg] = mk(4, 4);
  void m;
  mg.font = font;
  const tw = Math.ceil(mg.measureText(text).width);
  const pad = Math.round(size * 0.3);
  const W = tw + pad * 2;
  const H = Math.round(size * 1.35);
  const [c, g] = mk(W, H);
  if (o.bg) {
    g.fillStyle = o.bg;
    g.fillRect(0, 0, W, H);
  }
  if (o.border) {
    g.strokeStyle = o.border;
    g.lineWidth = Math.max(3, size * 0.07);
    g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, W - g.lineWidth, H - g.lineWidth);
  }
  g.font = font;
  g.fillStyle = o.color ?? '#e6e0cc';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillText(text, W / 2, H / 2 + size * 0.04);
  const wear = o.wear ?? 0.5;
  if (wear > 0) {
    const r = rng(text.length * 131 + size);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < (W * H) / 900; i++) {
      g.fillStyle = `rgba(0,0,0,${wear * r()})`;
      const s = 1 + r() * size * 0.07;
      g.fillRect(r() * W, r() * H, s * (1 + r() * 3), s);
    }
    g.globalCompositeOperation = 'source-over';
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: W / H };
}

export interface Tex {
  wall1: THREE.Texture;
  wall2: THREE.Texture;
  wall3: THREE.Texture;
  ceil: THREE.Texture;
  floor1: THREE.Texture;
  floor2: THREE.Texture;
  floor3: THREE.Texture;
  hazard: THREE.Texture;
  crateA: THREE.Texture;
  crateB: THREE.Texture;
  crateC: THREE.Texture;
  rack: THREE.Texture;
  door: THREE.Texture;
  shutter: THREE.Texture;
  locker: THREE.Texture;
  glow: THREE.Texture;
  keys: THREE.Texture;
}

export function makeTextures(): Tex {
  return {
    wall1: panelTex('#56616f', 11, 2, '#e2ae12'),
    wall2: panelTex('#4b4d60', 12, 2, '#d04bd0'),
    wall3: panelTex('#625c59', 13, 2, '#e2ae12'),
    ceil: panelTex('#3c424b', 14, 4, '#e2ae12'),
    floor1: floorTex('#4a5058', 21),
    floor2: floorTex('#474a56', 22),
    floor3: floorTex('#4d4a49', 23),
    hazard: hazardTex(),
    crateA: crateTex('#6d7a52', 31, 'F09'),
    crateB: crateTex('#7b6a48', 32, 'DATA'),
    crateC: crateTex('#566a7c', 33, 'K-12'),
    rack: rackTex(),
    door: doorTex('02'),
    shutter: shutterTex(),
    locker: lockerTex(),
    glow: glowTex(),
    keys: keysTex(),
  };
}
