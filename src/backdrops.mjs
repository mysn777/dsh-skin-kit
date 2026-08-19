/**
 * 背景层生成器。
 *
 * DSH 的插件宿主只对外提供 `/plugins/<id>/client.js` 一条静态路由，包目录里的
 * 图片、视频不会被单独伺服，所以一切素材必须内联进 client.js（data URI）。
 * 这里的程序化背景（mesh / aurora / grid / stars / gradient）全部用 CSS 或
 * 生成式 SVG，体积只有几 KB；只有 DIY 的 image / video 才会带上大 data URI。
 *
 * 每个生成器返回：
 *   css   —— 作用在 `.dsh-skin-kit-backdrop` 上的规则（含 @keyframes）
 *   media —— 需要客户端插入的媒体元素，或 null
 */

import { darken, lighten, mix, rgba } from './color.mjs';

/** mulberry32：固定种子的伪随机数，保证同一皮肤每次生成结果一致。 */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (n, digits = 2) => Number(n.toFixed(digits));

/** 取调色板里的一组衍生色，供各背景共用。 */
function derive(palette) {
  const { base, accent } = palette;
  return {
    deep: darken(base, 0.45),
    base,
    lift: lighten(base, 0.12),
    accent,
    accentSoft: mix(accent, base, 0.45),
    accentAlt: lighten(accent, 0.22),
  };
}

/** 柔和色团：几坨大范围径向渐变，缓慢呼吸。 */
function meshBackdrop(spec, palette, ns) {
  const c = derive(palette);
  const layers = [
    `radial-gradient(120% 90% at 18% 12%, ${rgba(c.accent, 0.32)} 0%, ${rgba(c.accent, 0)} 55%)`,
    `radial-gradient(100% 80% at 82% 20%, ${rgba(c.accentAlt, 0.24)} 0%, ${rgba(c.accentAlt, 0)} 60%)`,
    `radial-gradient(120% 100% at 70% 92%, ${rgba(c.accentSoft, 0.3)} 0%, ${rgba(c.accentSoft, 0)} 62%)`,
    `radial-gradient(140% 120% at 20% 88%, ${rgba(c.lift, 0.35)} 0%, ${rgba(c.lift, 0)} 58%)`,
    `linear-gradient(160deg, ${c.deep} 0%, ${c.base} 48%, ${darken(c.base, 0.18)} 100%)`,
  ];
  const duration = spec.duration ?? 26;
  return {
    css: [
      `.dsh-skin-kit-backdrop {`,
      `  background-image: ${layers.join(', ')};`,
      `  background-size: 160% 160%, 150% 150%, 170% 170%, 150% 150%, 100% 100%;`,
      `  background-position: 0% 0%, 100% 0%, 100% 100%, 0% 100%, center;`,
      `  animation: ${ns}-mesh ${duration}s ease-in-out infinite alternate;`,
      `}`,
      `@keyframes ${ns}-mesh {`,
      `  from { background-position: 0% 0%, 100% 0%, 100% 100%, 0% 100%, center; }`,
      `  to   { background-position: 12% 8%, 88% 10%, 86% 90%, 10% 92%, center; }`,
      `}`,
      `@media (prefers-reduced-motion: reduce) { .dsh-skin-kit-backdrop { animation: none; } }`,
    ].join('\n'),
    media: null,
  };
}

/** 极光：三条斜向光带缓慢横移。 */
function auroraBackdrop(spec, palette, ns) {
  const c = derive(palette);
  const duration = spec.duration ?? 34;
  return {
    css: [
      `.dsh-skin-kit-backdrop {`,
      `  background-color: ${c.deep};`,
      `}`,
      `.dsh-skin-kit-backdrop::before,`,
      `.dsh-skin-kit-backdrop::after {`,
      `  content: ""; position: absolute; inset: -20%;`,
      `  background-repeat: no-repeat;`,
      `  will-change: transform;`,
      `}`,
      `.dsh-skin-kit-backdrop::before {`,
      `  background-image:`,
      `    radial-gradient(60% 40% at 30% 30%, ${rgba(c.accent, 0.55)} 0%, ${rgba(c.accent, 0)} 70%),`,
      `    radial-gradient(50% 35% at 70% 45%, ${rgba(c.accentAlt, 0.45)} 0%, ${rgba(c.accentAlt, 0)} 72%);`,
      `  filter: blur(40px);`,
      `  animation: ${ns}-aurora-a ${duration}s ease-in-out infinite alternate;`,
      `}`,
      `.dsh-skin-kit-backdrop::after {`,
      `  background-image:`,
      `    radial-gradient(55% 30% at 55% 78%, ${rgba(c.accentSoft, 0.5)} 0%, ${rgba(c.accentSoft, 0)} 70%),`,
      `    radial-gradient(45% 30% at 20% 70%, ${rgba(c.lift, 0.4)} 0%, ${rgba(c.lift, 0)} 72%);`,
      `  filter: blur(52px);`,
      `  animation: ${ns}-aurora-b ${Math.round(duration * 1.35)}s ease-in-out infinite alternate;`,
      `}`,
      `@keyframes ${ns}-aurora-a {`,
      `  from { transform: translate3d(-4%, -2%, 0) scale(1.05); }`,
      `  to   { transform: translate3d(6%, 4%, 0) scale(1.18); }`,
      `}`,
      `@keyframes ${ns}-aurora-b {`,
      `  from { transform: translate3d(5%, 3%, 0) scale(1.12); }`,
      `  to   { transform: translate3d(-6%, -3%, 0) scale(1.02); }`,
      `}`,
      `@media (prefers-reduced-motion: reduce) {`,
      `  .dsh-skin-kit-backdrop::before, .dsh-skin-kit-backdrop::after { animation: none; }`,
      `}`,
    ].join('\n'),
    media: null,
  };
}

/** 霓虹网格：地平线光晕 + 透视网格，网格向前滚动。 */
function gridBackdrop(spec, palette, ns) {
  const c = derive(palette);
  const line = rgba(c.accent, 0.5);
  const duration = spec.duration ?? 12;
  const horizon = spec.horizon ?? 62;
  return {
    css: [
      `.dsh-skin-kit-backdrop {`,
      `  background-image:`,
      `    radial-gradient(80% 45% at 50% ${horizon}%, ${rgba(c.accentAlt, 0.42)} 0%, ${rgba(c.accentAlt, 0)} 70%),`,
      `    linear-gradient(180deg, ${c.deep} 0%, ${c.base} ${horizon}%, ${darken(c.base, 0.3)} 100%);`,
      `}`,
      `.dsh-skin-kit-backdrop::after {`,
      `  content: ""; position: absolute;`,
      `  left: -50%; right: -50%; bottom: 0; top: ${horizon}%;`,
      `  background-image:`,
      `    repeating-linear-gradient(90deg, ${line} 0 1px, transparent 1px 84px),`,
      `    repeating-linear-gradient(0deg, ${line} 0 1px, transparent 1px 64px);`,
      `  transform: perspective(340px) rotateX(68deg);`,
      `  transform-origin: 50% 0;`,
      `  mask-image: linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 28%, rgba(0,0,0,1) 100%);`,
      `  -webkit-mask-image: linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 28%, rgba(0,0,0,1) 100%);`,
      `  animation: ${ns}-grid ${duration}s linear infinite;`,
      `}`,
      `@keyframes ${ns}-grid {`,
      `  from { background-position: 0 0, 0 0; }`,
      `  to   { background-position: 0 0, 0 64px; }`,
      `}`,
      `@media (prefers-reduced-motion: reduce) { .dsh-skin-kit-backdrop::after { animation: none; } }`,
    ].join('\n'),
    media: null,
  };
}

/** 星空：生成式 SVG 星点 + 慢速闪烁，整张图 10KB 上下。 */
function starsBackdrop(spec, palette, ns) {
  const c = derive(palette);
  const count = spec.density ?? 160;
  const random = prng(spec.seed ?? 20260819);
  const parts = [];
  for (let i = 0; i < count; i += 1) {
    const x = round(random() * 1600, 1);
    const y = round(random() * 900, 1);
    const r = round(0.4 + random() * 1.5, 2);
    const o = round(0.25 + random() * 0.6, 2);
    parts.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${o}"/>`);
  }
  // 少量彩色亮星，呼应强调色
  for (let i = 0; i < Math.round(count / 12); i += 1) {
    const x = round(random() * 1600, 1);
    const y = round(random() * 900, 1);
    const r = round(1.2 + random() * 1.4, 2);
    parts.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${c.accentAlt}" opacity="0.8"/>`);
  }
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">`,
    parts.join(''),
    `</svg>`,
  ].join('');
  const dataUri = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  const duration = spec.duration ?? 9;
  return {
    css: [
      `.dsh-skin-kit-backdrop {`,
      `  background-image:`,
      `    radial-gradient(70% 55% at 50% 8%, ${rgba(c.accent, 0.28)} 0%, ${rgba(c.accent, 0)} 70%),`,
      `    radial-gradient(90% 70% at 20% 100%, ${rgba(c.accentSoft, 0.26)} 0%, ${rgba(c.accentSoft, 0)} 65%),`,
      `    linear-gradient(180deg, ${c.deep} 0%, ${c.base} 60%, ${darken(c.base, 0.25)} 100%);`,
      `}`,
      `.dsh-skin-kit-backdrop::before {`,
      `  content: ""; position: absolute; inset: 0;`,
      `  background-image: url("${dataUri}");`,
      `  background-size: cover; background-position: center;`,
      `  animation: ${ns}-twinkle ${duration}s ease-in-out infinite alternate;`,
      `}`,
      `@keyframes ${ns}-twinkle { from { opacity: 0.55; } to { opacity: 1; } }`,
      `@media (prefers-reduced-motion: reduce) { .dsh-skin-kit-backdrop::before { animation: none; } }`,
    ].join('\n'),
    media: null,
  };
}

/** 纯渐变：最省电的一种，适合浅色皮肤。 */
function gradientBackdrop(spec, palette, ns) {
  const c = derive(palette);
  const layers = spec.layers ?? [
    `radial-gradient(110% 80% at 15% 10%, ${rgba(c.accentAlt, 0.22)} 0%, ${rgba(c.accentAlt, 0)} 60%)`,
    `radial-gradient(120% 90% at 85% 90%, ${rgba(c.accentSoft, 0.2)} 0%, ${rgba(c.accentSoft, 0)} 62%)`,
    `linear-gradient(155deg, ${lighten(c.base, 0.06)} 0%, ${c.base} 55%, ${darken(c.base, 0.08)} 100%)`,
  ];
  return {
    css: [`.dsh-skin-kit-backdrop {`, `  background-image: ${layers.join(', ')};`, `}`].join('\n'),
    media: null,
  };
}

/** 图片壁纸：内联 data URI，客户端插入 <img> 用 object-fit: cover。 */
function imageBackdrop(spec, palette, ns) {
  if (!spec.src) throw new Error('image 背景缺少 src（data URI）');
  return {
    css: [
      `.dsh-skin-kit-backdrop { background-color: ${darken(palette.base, 0.35)}; }`,
      `.dsh-skin-kit-media {`,
      `  position: absolute; inset: 0; width: 100%; height: 100%;`,
      `  object-fit: ${spec.fit ?? 'cover'}; object-position: ${spec.position ?? 'center'};`,
      `  ${spec.filter ? `filter: ${spec.filter};` : ''}`,
      `}`,
    ].join('\n'),
    media: { type: 'image', src: spec.src },
  };
}

/** 视频壁纸：内联 data URI，静音循环播放，页面隐藏时自动暂停。 */
function videoBackdrop(spec, palette, ns) {
  if (!spec.src) throw new Error('video 背景缺少 src（data URI）');
  return {
    css: [
      `.dsh-skin-kit-backdrop { background-color: ${darken(palette.base, 0.35)}; }`,
      `.dsh-skin-kit-media {`,
      `  position: absolute; inset: 0; width: 100%; height: 100%;`,
      `  object-fit: ${spec.fit ?? 'cover'}; object-position: ${spec.position ?? 'center'};`,
      `  ${spec.filter ? `filter: ${spec.filter};` : ''}`,
      `}`,
    ].join('\n'),
    media: { type: 'video', src: spec.src, muted: true, loop: spec.loop !== false },
  };
}

const KINDS = {
  mesh: meshBackdrop,
  aurora: auroraBackdrop,
  grid: gridBackdrop,
  stars: starsBackdrop,
  gradient: gradientBackdrop,
  image: imageBackdrop,
  video: videoBackdrop,
};

/** 可用的背景类型名，供 CLI 校验和帮助文本使用。 */
export const BACKDROP_KINDS = Object.keys(KINDS);

/**
 * 渲染背景层。
 * @param {object} spec 背景描述，至少含 kind
 * @param {object} palette 调色板
 * @param {string} ns 动画命名空间（皮肤 id），避免多个皮肤 keyframes 撞名
 */
export function renderBackdrop(spec, palette, ns) {
  const kind = spec?.kind ?? 'mesh';
  const render = KINDS[kind];
  if (!render) throw new Error(`未知的背景类型 ${kind}，可用：${BACKDROP_KINDS.join(' / ')}`);
  return render(spec, palette, ns);
}
