/**
 * 颜色工具：只做皮肤生成需要的最小集合，无第三方依赖。
 * 所有函数接受 `#rgb` / `#rrggbb` / `#rrggbbaa`，返回 `#rrggbb` 或 `#rrggbbaa`。
 */

/** 把十六进制颜色解析成 {r,g,b,a}，a 为 0–1。 */
export function parseHex(input) {
  if (typeof input !== 'string') throw new TypeError(`颜色必须是字符串，收到 ${typeof input}`);
  const hex = input.trim().replace(/^#/, '');
  const expand = (s) => s.split('').map((c) => c + c).join('');
  let full;
  if (hex.length === 3 || hex.length === 4) full = expand(hex);
  else if (hex.length === 6 || hex.length === 8) full = hex;
  else throw new Error(`不是合法的十六进制颜色：${input}`);
  if (!/^[0-9a-fA-F]+$/.test(full)) throw new Error(`不是合法的十六进制颜色：${input}`);
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
    a: full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1,
  };
}

/** 判断一个字符串是否是可解析的颜色。 */
export function isHex(input) {
  try {
    parseHex(input);
    return true;
  } catch {
    return false;
  }
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const byte = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');

/** {r,g,b,a} → `#rrggbb`（a≈1 时）或 `#rrggbbaa`。 */
export function toHex({ r, g, b, a = 1 }) {
  const base = `#${byte(r)}${byte(g)}${byte(b)}`;
  return a >= 0.999 ? base : `${base}${byte(a * 255)}`;
}

/** 按 t（0–1）把颜色 a 混向颜色 b，alpha 取 a 的。 */
export function mix(a, b, t) {
  const x = parseHex(a);
  const y = parseHex(b);
  const k = clamp(t, 0, 1);
  return toHex({
    r: x.r + (y.r - x.r) * k,
    g: x.g + (y.g - x.g) * k,
    b: x.b + (y.b - x.b) * k,
    a: x.a,
  });
}

/** 提亮：向白色混。 */
export const lighten = (color, t) => mix(color, '#ffffff', t);

/** 压暗：向黑色混。 */
export const darken = (color, t) => mix(color, '#000000', t);

/** 覆盖 alpha（0–1），返回 8 位十六进制。 */
export function withAlpha(color, alpha) {
  const c = parseHex(color);
  return toHex({ ...c, a: clamp(alpha, 0, 1) });
}

/** CSS rgba() 形式，给需要在 gradient 里用的场合。 */
export function rgba(color, alpha) {
  const c = parseHex(color);
  const a = alpha === undefined ? c.a : clamp(alpha, 0, 1);
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${Number(a.toFixed(3))})`;
}

/** RGB → HSL，h 为 0–360，s/l 为 0–1。 */
export function toHsl(color) {
  const { r, g, b, a } = parseHex(color);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l, a };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return { h, s, l, a };
}

/** HSL → `#rrggbb`。 */
export function fromHsl({ h, s, l, a = 1 }) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r1, g1, b1] =
    hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return toHex({ r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255, a });
}

/**
 * 保证颜色够鲜艳、够亮：强调色是按钮和链接的颜色，采样到一坨灰的时候
 * 直接用会让整套界面看不出重点，所以给饱和度和亮度设下限。
 */
export function ensureVivid(color, { minSat = 0.45, minL = 0.42, maxL = 0.68 } = {}) {
  const hsl = toHsl(color);
  return fromHsl({
    h: hsl.h,
    s: Math.max(hsl.s, minSat),
    l: Math.min(maxL, Math.max(minL, hsl.l)),
    a: hsl.a,
  });
}

/**
 * `rgb(r g b / <alpha 表达式>)`：alpha 位置可以塞 CSS 变量或计算式。
 * 这是"拖滑杆即时生效"的关键——面板透明度不写死成 8 位十六进制，而是引用
 * `var(--dsk-alpha)`，滑杆只改一个变量，浏览器自己重绘，不用重新生成样式表。
 */
export function rgbVar(color, alphaExpr) {
  const { r, g, b } = parseHex(color);
  return `rgb(${r} ${g} ${b} / ${alphaExpr})`;
}

/** WCAG 相对亮度。 */
export function luminance(color) {
  const { r, g, b } = parseHex(color);
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 对比度，1–21。 */
export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** 在候选前景色里挑一个和背景对比度最高的（用于按钮上的文字）。 */
export function readableOn(background, candidates = ['#0b0d12', '#ffffff']) {
  let best = candidates[0];
  let bestRatio = -1;
  for (const candidate of candidates) {
    const ratio = contrast(background, candidate);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      best = candidate;
    }
  }
  return best;
}

/** 颜色是否偏暗（用来自动决定 mode）。 */
export const isDark = (color) => luminance(color) < 0.22;
