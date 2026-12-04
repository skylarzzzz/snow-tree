import { mulberry32 } from './util.js';

/* Tree styles. Each is just a set of LightTree params; anything left out
   falls back to TREE_DEFAULTS (the original ice-blue tree). */
export const PRESETS = [
  {
    id: 'ice', name: '冰蓝螺旋', swatch: ['#5b9bff', '#dcecff'],
    params: {},
  },
  {
    id: 'champagne', name: '香槟金', swatch: ['#e8a93c', '#fff1cf'],
    params: {
      ribbons: [
        { phase: 0, count: 9000, gain: 1.0, glow: 0xe0a040, core: 0xfff0cc },
        { phase: Math.PI, count: 3600, gain: 0.45, glow: 0xf3c675, core: 0xfff6e0 },
      ],
      dustColor: 0xffe6b8, sparkleColor: 0xfff8e8, floaterColor: 0xffe0a8,
      hazeColor: 0xc98a30, haloColor: 0xffd28a, starColor: 0xfff4dc, accent: 0xffc96e,
    },
  },
  {
    id: 'duo', name: '粉蓝双生', swatch: ['#ff7fb0', '#5b9bff'],
    params: {
      turns: 4.6,
      ribbons: [
        { phase: 0, count: 6800, gain: 1.0, glow: 0xff6fa8, core: 0xffd9e8 },
        { phase: Math.PI, count: 6800, gain: 1.0, glow: 0x5b9bff, core: 0xcfe3ff },
      ],
      dustColor: 0xf1e4ff, sparkleColor: 0xfff5fb, floaterColor: 0xffd6ea,
      hazeColor: 0xa77fd6, haloColor: 0xf4c4ff, accent: 0xe9a8ff,
    },
  },
  {
    id: 'aurora', name: '极光', swatch: ['#3fe0b0', '#9a7bff'],
    params: {
      turns: 4.2,
      ribbons: [
        { phase: 0, count: 5200, gain: 1.0, glow: 0x34d8a8, core: 0xd2fff0 },
        { phase: (Math.PI * 2) / 3, count: 4400, gain: 0.85, glow: 0x9a7bff, core: 0xe6ddff },
        { phase: (Math.PI * 4) / 3, count: 4000, gain: 0.8, glow: 0x37b6ff, core: 0xd6f0ff },
      ],
      dustColor: 0xd6f5ff, sparkleColor: 0xf0fffb, floaterColor: 0xbff5e6,
      hazeColor: 0x3fa7b8, haloColor: 0xb8fff0, accent: 0x7ff0d0,
    },
  },
  {
    id: 'cedar', name: '银白雪松', swatch: ['#a9c4e8', '#ffffff'],
    params: {
      height: 4.9, radius: 1.12, turns: 8.5, flare: 0.22,
      ribbons: [{ phase: 0, count: 10500, gain: 0.85, glow: 0x9fbde6, core: 0xffffff }],
      dust: 10000, dustColor: 0xeaf2ff, sparkles: 240,
      hazeColor: 0x8fa8d8, haloColor: 0xe6efff, accent: 0xdfeaff,
    },
  },
  {
    id: 'plump', name: '蓬蓬薰衣草', swatch: ['#b28cff', '#f0e6ff'],
    params: {
      height: 3.7, radius: 2.0, turns: 3.4, flare: 0.5,
      ribbons: [
        { phase: 0, count: 10000, gain: 1.0, glow: 0x9b74ff, core: 0xf0e6ff },
        { phase: Math.PI, count: 3000, gain: 0.4, glow: 0xc9a8ff, core: 0xf6efff },
      ],
      dust: 11000, dustColor: 0xeadfff, sparkles: 210, floaterColor: 0xdcc8ff,
      hazeColor: 0x8a68e0, haloColor: 0xe0ccff, accent: 0xc6a6ff,
    },
  },
  {
    id: 'classic', name: '红绿经典', swatch: ['#ff5a6e', '#4fd68a'],
    params: {
      turns: 5.0,
      ribbons: [
        { phase: 0, count: 7000, gain: 1.0, glow: 0xff4d64, core: 0xffd6dc },
        { phase: Math.PI, count: 6000, gain: 0.9, glow: 0x3fcf7e, core: 0xd9ffe6 },
      ],
      dustColor: 0xfff0d6, sparkleColor: 0xfff3d0, floaterColor: 0xffe2a0,
      hazeColor: 0xb0604a, haloColor: 0xffe2a0, starColor: 0xfff2cc, accent: 0xffd27a,
    },
  },
];

const hsl = (h, s, l) => {
  h = ((h % 360) + 360) % 360;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return (f(0) << 16) | (f(8) << 8) | f(4);
};

/** A random but always-harmonious tree from a seed (same seed = same tree). */
export function randomTree(seed) {
  const r = mulberry32(seed);
  const pick = (a, b) => a + (b - a) * r();
  const base = r() * 360;
  // colour schemes: single hue, analogous, complementary, triad
  const scheme = Math.floor(r() * 4);
  const offsets = [[0], [0, 35], [0, 180], [0, 120, 240]][scheme];
  const nRib = scheme === 0 ? (r() < 0.5 ? 1 : 2) : offsets.length;
  const total = 12500;
  const ribbons = [];
  for (let i = 0; i < nRib; i++) {
    const hue = base + offsets[i % offsets.length];
    const main = i === 0;
    const gain = main ? 1 : nRib === 2 && scheme === 0 ? 0.42 : pick(0.75, 1);
    ribbons.push({
      phase: (i * Math.PI * 2) / nRib,
      count: Math.round((total * (main ? 1.3 : 1)) / (nRib + 0.3)),
      gain,
      glow: hsl(hue, pick(0.7, 0.95), pick(0.55, 0.66)),
      core: hsl(hue, 0.9, pick(0.88, 0.94)),
    });
  }
  const height = pick(3.5, 5.0);
  return {
    seed: Math.floor(r() * 1e6),
    height,
    radius: pick(1.15, 2.0) * (height > 4.6 ? 0.85 : 1),
    turns: pick(3.4, 8.0),
    flare: pick(0.15, 0.6),
    ribbons,
    dust: Math.round(pick(6000, 11000)),
    dustColor: hsl(base, 0.6, 0.92),
    sparkles: Math.round(pick(120, 260)),
    sparkleColor: hsl(base, 0.5, 0.97),
    floaterColor: hsl(base + 20, 0.7, 0.85),
    hazeColor: hsl(base, 0.6, 0.55),
    haloColor: hsl(base, 0.8, 0.82),
    starColor: r() < 0.3 ? hsl(base, 0.9, 0.93) : 0xffffff,
    accent: hsl(base, 0.85, 0.78),
  };
}
