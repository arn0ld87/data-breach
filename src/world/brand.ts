import * as THREE from 'three';
import domainSvg from '../assets/brand/as-logo-domain-on-dark.svg?raw';
import markSvg from '../assets/brand/as-mark.svg?raw';

/** alex-schneider.dev brand assets, rasterised from the original SVG paths. */
export const BRAND_ORANGE = '#E8552F';
export const BRAND_URL = 'https://alex-schneider.dev';

export type BrandKind = 'mark' | 'domain';

export interface BrandOpts {
  /** Colour for everything that is not the orange accent. */
  fg?: string;
  /** Dark sign plate behind the logo (with a thin accent border). */
  plate?: boolean;
  opacity?: number;
  rx?: number;
}

interface Shape {
  fill: string;
  rule: CanvasFillRule;
  path: Path2D;
}

function parse(svg: string): { w: number; h: number; shapes: Shape[] } {
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  const shapes: Shape[] = [];
  for (const m of svg.matchAll(/<path\s+fill="(#[0-9a-fA-F]+)"(\s+fill-rule="evenodd")?\s+d="([^"]+)"/g)) {
    shapes.push({ fill: m[1]!.toUpperCase(), rule: m[2] ? 'evenodd' : 'nonzero', path: new Path2D(m[3]!) });
  }
  return { w: Number(vb?.[1] ?? 256), h: Number(vb?.[2] ?? 256), shapes };
}

const cache = new Map<string, { tex: THREE.CanvasTexture; aspect: number }>();

export function brandTex(kind: BrandKind, o: BrandOpts = {}): { tex: THREE.CanvasTexture; aspect: number } {
  const fg = o.fg ?? '#ece7da';
  const key = `${kind}|${fg}|${o.plate ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const src = parse(kind === 'mark' ? markSvg : domainSvg);
  const H = kind === 'mark' ? 512 : 256;
  const pad = o.plate ? H * 0.22 : H * 0.04;
  const scale = (H - pad * 2) / src.h;
  const W = Math.ceil(src.w * scale + pad * 2);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  if (o.plate) {
    g.fillStyle = '#10151a';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = BRAND_ORANGE;
    g.lineWidth = H * 0.025;
    g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, W - g.lineWidth, H - g.lineWidth);
  }
  g.translate(pad, pad);
  g.scale(scale, scale);
  for (const s of src.shapes) {
    g.fillStyle = s.fill === BRAND_ORANGE ? BRAND_ORANGE : fg;
    g.fill(s.path, s.rule);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const res = { tex, aspect: W / H };
  cache.set(key, res);
  return res;
}

/** Logo plane. ry = 0 faces +Z, h = height in meters (same convention as `label`). */
export function brandSign(parent: THREE.Object3D, kind: BrandKind, x: number, y: number, z: number, ry: number, h: number, o: BrandOpts = {}): THREE.Mesh {
  const { tex, aspect } = brandTex(kind, o);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: o.opacity ?? 0.92, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(h * aspect, h), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(o.rx ?? 0, ry, 0, 'YXZ');
  mesh.renderOrder = 2;
  parent.add(mesh);
  return mesh;
}
