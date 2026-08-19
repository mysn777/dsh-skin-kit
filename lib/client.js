// 本文件由 `npm run build`（src/build.mjs）生成，不要手改。
// 源码在 src/color.mjs · src/tokens.mjs · src/backdrops.mjs · src/skin.mjs · src/client/main.js
window.__ModuleLoader__.load({
	id: "dsh-skin-kit",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		// ===== src/color.mjs =====

		/**
		 * 颜色工具：只做皮肤生成需要的最小集合，无第三方依赖。
		 * 所有函数接受 `#rgb` / `#rrggbb` / `#rrggbbaa`，返回 `#rrggbb` 或 `#rrggbbaa`。
		 */

		/** 把十六进制颜色解析成 {r,g,b,a}，a 为 0–1。 */
		function parseHex(input) {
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
		function isHex(input) {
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
		function toHex({ r, g, b, a = 1 }) {
		  const base = `#${byte(r)}${byte(g)}${byte(b)}`;
		  return a >= 0.999 ? base : `${base}${byte(a * 255)}`;
		}

		/** 按 t（0–1）把颜色 a 混向颜色 b，alpha 取 a 的。 */
		function mix(a, b, t) {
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
		const lighten = (color, t) => mix(color, '#ffffff', t);

		/** 压暗：向黑色混。 */
		const darken = (color, t) => mix(color, '#000000', t);

		/** 覆盖 alpha（0–1），返回 8 位十六进制。 */
		function withAlpha(color, alpha) {
		  const c = parseHex(color);
		  return toHex({ ...c, a: clamp(alpha, 0, 1) });
		}

		/** CSS rgba() 形式，给需要在 gradient 里用的场合。 */
		function rgba(color, alpha) {
		  const c = parseHex(color);
		  const a = alpha === undefined ? c.a : clamp(alpha, 0, 1);
		  return `rgba(${c.r}, ${c.g}, ${c.b}, ${Number(a.toFixed(3))})`;
		}

		/** RGB → HSL，h 为 0–360，s/l 为 0–1。 */
		function toHsl(color) {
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
		function fromHsl({ h, s, l, a = 1 }) {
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
		function ensureVivid(color, { minSat = 0.45, minL = 0.42, maxL = 0.68 } = {}) {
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
		function rgbVar(color, alphaExpr) {
		  const { r, g, b } = parseHex(color);
		  return `rgb(${r} ${g} ${b} / ${alphaExpr})`;
		}

		/** WCAG 相对亮度。 */
		function luminance(color) {
		  const { r, g, b } = parseHex(color);
		  const channel = (v) => {
		    const s = v / 255;
		    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
		  };
		  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
		}

		/** WCAG 对比度，1–21。 */
		function contrast(a, b) {
		  const la = luminance(a);
		  const lb = luminance(b);
		  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
		}

		/** 在候选前景色里挑一个和背景对比度最高的（用于按钮上的文字）。 */
		function readableOn(background, candidates = ['#0b0d12', '#ffffff']) {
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
		const isDark = (color) => luminance(color) < 0.22;


		// ===== src/tokens.mjs =====

		/**
		 * 把一个调色板展开成 DSH Web UI 的 `--dsw-*` 设计令牌。
		 *
		 * DSH 前端的所有面板、按钮、气泡、侧边栏颜色都读这批 CSS 变量，所以覆盖它们
		 * 比去命中 `.pI_x6G_frame` 这类构建期哈希类名稳得多——哈希类名每次 DSH 升级
		 * 都会变，令牌名不会。
		 *
		 * 令牌清单对齐 DSH Web UI 当前暴露的 80 个变量；未来 DSH 新增令牌时，未覆盖的
		 * 部分会自动回落到 DSH 自带主题，不会出现空白色。
		 */


		/** 状态色（成功/警告/错误）在深浅两种模式下的基准值。 */
		const STATE = {
		  dark: { success: '#5ed6a0', warn: '#f3c469', error: '#ff7d8f' },
		  light: { success: '#1f9d63', warn: '#b8791a', error: '#d34459' },
		};

		/**
		 * 生成令牌表。
		 * @param {object} palette
		 * @param {string} palette.base   底色（面板的基准色，通常取壁纸的主色调）
		 * @param {string} palette.accent 强调色（按钮、链接、滚动条 hover）
		 * @param {string} palette.text   正文色
		 * @param {'dark'|'light'} palette.mode
		 * @param {number} palette.alpha  面板不透明度 0–1（作为 `--dsk-alpha` 的回落值；
		 *                                实际取值由滑杆写在 body 上，改一个变量即时生效）
		 * @returns {Record<string, string>} 令牌名（不含 `--`）到值
		 */
		function buildTokens({ base, accent, text, mode = 'dark', alpha = 0.72 }) {
		  const dark = mode === 'dark';
		  // 抬升：深色皮肤越抬越亮，浅色皮肤也向白抬，浅色底自然收敛到纯白。
		  const elevate = (t) => lighten(base, dark ? t : t * 0.8);
		  const s1 = elevate(0.05);
		  const s2 = elevate(0.1);
		  const s3 = elevate(0.16);
		  const s4 = elevate(0.22);
		  // 描边和悬浮反馈用的中性色：深色皮肤用白，浅色皮肤用黑。
		  const ink = dark ? '#ffffff' : '#0b0b0f';
		  const state = dark ? STATE.dark : STATE.light;
		  // 跟随滑杆的 alpha：写成 CSS 计算式，滑杆只改 --dsk-alpha 就能实时生效。
		  const live = (extra = 0) =>
		    extra === 0
		      ? `var(--dsk-alpha, ${alpha})`
		      : `min(0.98, calc(var(--dsk-alpha, ${alpha}) + ${extra}))`;
		  const panel = (color, extra = 0) => rgbVar(color, live(extra));
		  const onAccent = readableOn(accent);
		  const codeBg = dark ? darken(base, 0.35) : lighten(base, 0.55);

		  return {
		    // ---- 背景层（跟随透明度滑杆）----
		    'dsw-alias-bg-base': panel(base),
		    'dsw-alias-bg-layer-1': panel(s1),
		    'dsw-alias-bg-layer-2': panel(s2, 0.04),
		    'dsw-alias-bg-layer-3': panel(s3, 0.1),
		    'dsw-alias-bg-overlay': panel(s3, 0.2),
		    'dsw-alias-bg-module-platform': panel(s3, 0.1),
		    'dsw-alias-bg-multi-select': panel(s3, 0.1),
		    'dsw-alias-bg-skeleton': withAlpha(ink, 0.07),

		    // ---- 描边 ----
		    'dsw-alias-border-l1': withAlpha(ink, 0.08),
		    'dsw-alias-border-l2': withAlpha(ink, 0.13),
		    'dsw-alias-border-l3': withAlpha(ink, 0.18),
		    'dsw-alias-border-l4': withAlpha(ink, 0.24),

		    // ---- 品牌 ----
		    'dsw-alias-brand-primary': accent,
		    'dsw-alias-brand-primary-invert': base,
		    'dsw-alias-brand-text': text,
		    'dsw-alias-brand-primary-new-colorprimary-new-color': lighten(accent, 0.14),

		    // ---- 按钮 ----
		    'dsw-alias-button-contrast-fill': base,
		    'dsw-alias-button-elevated-fill': s3,
		    'dsw-alias-button-floating-fill': s1,
		    'dsw-alias-button-floating-hover': s2,
		    'dsw-alias-button-ghost-active-border': mix(accent, base, 0.5),
		    'dsw-alias-button-ghost-active-fill': withAlpha(accent, 0.18),
		    'dsw-alias-button-ghost-active-hover': withAlpha(accent, 0.26),
		    'dsw-alias-button-info-fill': lighten(accent, 0.1),
		    'dsw-alias-button-info-hover': accent,
		    'dsw-alias-button-primary-dimmed': withAlpha(accent, 0.24),
		    'dsw-alias-button-primary-fill': accent,
		    'dsw-alias-button-primary-hover': lighten(accent, 0.12),
		    'dsw-alias-button-tool-bar-fill': withAlpha(s4, 0.5),
		    'dsw-alias-button-tool-bar-fill-invisible': withAlpha(s3, 0.34),
		    'dsw-alias-button-tool-bar-hover': withAlpha(s4, 0.62),

		    // ---- 交互反馈 ----
		    'dsw-alias-interactive-bg-active': withAlpha(ink, 0.14),
		    'dsw-alias-interactive-bg-hover': withAlpha(ink, 0.08),
		    'dsw-alias-interactive-bg-hover-accent': withAlpha(accent, 0.18),
		    'dsw-alias-interactive-bg-hover-danger': withAlpha(state.error, 0.18),
		    'dsw-alias-interactive-bg-hover-solid': s2,

		    // ---- 文字 ----
		    'dsw-alias-label-primary': text,
		    'dsw-alias-label-secondary': mix(text, base, 0.26),
		    'dsw-alias-label-tertiary': accent,
		    'dsw-alias-label-caption': mix(text, base, 0.45),
		    'dsw-alias-label-dimmed': mix(text, base, 0.58),
		    'dsw-alias-label-primary-dimmed': mix(accent, text, 0.5),
		    'dsw-alias-label-primary-foreground': onAccent,
		    'dsw-alias-label-primary-inverted': dark ? base : '#ffffff',

		    // ---- Markdown ----
		    'dsw-alias-markdown-citation': withAlpha(s2, 0.9),
		    'dsw-alias-markdown-code-block': panel(codeBg, 0.14),
		    'dsw-alias-markdown-code-block-banner': panel(codeBg, 0.2),
		    'dsw-alias-markdown-code-segment-selected': withAlpha(accent, 0.24),
		    'dsw-alias-markdown-code-segment-unselected': panel(codeBg, 0.14),
		    'dsw-alias-markdown-inline-code': withAlpha(s2, 0.9),
		    'dsw-alias-markdown-placeholder': mix(text, base, 0.5),
		    'dsw-alias-markdown-tag': withAlpha(s3, 0.9),

		    // ---- 滚动条 ----
		    'dsw-alias-scrollbar-bg-l1': withAlpha(ink, 0.18),
		    'dsw-alias-scrollbar-bg-l2': withAlpha(ink, 0.18),
		    'dsw-alias-scrollbar-hover-l1': accent,
		    'dsw-alias-scrollbar-hover-l2': lighten(accent, 0.1),

		    // ---- 状态 ----
		    'dsw-alias-state-business-primary': accent,
		    'dsw-alias-state-business-tertiary': withAlpha(accent, 0.2),
		    'dsw-alias-state-error-primary': state.error,
		    'dsw-alias-state-error-secondary': lighten(state.error, 0.12),
		    'dsw-alias-state-success-primary': state.success,
		    'dsw-alias-state-success-secondary': darken(state.success, 0.1),
		    'dsw-alias-state-success-tertiary': withAlpha(state.success, 0.2),
		    'dsw-alias-state-warn-label': state.warn,
		    'dsw-alias-state-warn-primary': state.warn,
		    'dsw-alias-state-warn-secondary': darken(state.warn, 0.12),
		    'dsw-alias-state-warn-tertiary': withAlpha(state.warn, 0.2),

		    // ---- 浮层 ----
		    'dsw-alias-toast-bg': withAlpha(s3, 0.94),
		    'dsw-alias-tooltip-bg': withAlpha(s3, 0.94),

		    // ---- 具体组件 ----
		    'dsw-specific-bubble': panel(s2, 0.06),
		    'dsw-specific-bubble-highlight': panel(s3, 0.14),
		    'dsw-specific-input-major': panel(s1, 0.06),
		    'dsw-specific-login-input': panel(s1, 0.06),
		    'dsw-specific-menu': withAlpha(s2, 0.94),
		    'dsw-specific-selector': withAlpha(s2, 0.94),
		    'dsw-specific-sidebar-fill': panel(dark ? darken(base, 0.25) : lighten(base, 0.2), 0.08),
		    'dsw-specific-sidebar-nav-item-active': withAlpha(accent, 0.22),
		    'dsw-specific-sidebar-nav-item-active-accent': withAlpha(accent, 0.34),
		    'dsw-specific-sidebar-nav-item-hover': withAlpha(ink, 0.09),
		    'dsw-specific-tip': withAlpha(s2, 0.94),
		  };
		}

		/** 把令牌表渲染成 CSS 声明块内容（不含选择器和花括号）。 */
		function renderTokens(tokens) {
		  return Object.entries(tokens)
		    .map(([name, value]) => `  --${name}: ${value};`)
		    .join('\n');
		}


		// ===== src/backdrops.mjs =====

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
		const BACKDROP_KINDS = Object.keys(KINDS);

		/**
		 * 渲染背景层。
		 * @param {object} spec 背景描述，至少含 kind
		 * @param {object} palette 调色板
		 * @param {string} ns 动画命名空间（皮肤 id），避免多个皮肤 keyframes 撞名
		 */
		function renderBackdrop(spec, palette, ns) {
		  const kind = spec?.kind ?? 'mesh';
		  const render = KINDS[kind];
		  if (!render) throw new Error(`未知的背景类型 ${kind}，可用：${BACKDROP_KINDS.join(' / ')}`);
		  return render(spec, palette, ns);
		}


		// ===== src/skin.mjs =====

		/**
		 * 皮肤编译器：配方 + 实时参数 → 一段 CSS 和一个可选的媒体元素描述。
		 *
		 * 这个模块是纯函数、不碰任何 node API，因为它要同时跑在两个地方：
		 *   - Node（CLI 生成、测试）
		 *   - 浏览器（DSH 客户端里拖滑杆时实时重算）
		 * 所以这里不能出现 `node:` 引入，也不能用 fs / path。
		 */


		/** 皮肤挂在 body 上的属性名；值是当前皮肤 id。 */
		const SKIN_ATTR = 'data-dsh-skin-kit';

		/** 三个实时参数对应的 CSS 变量名。 */
		const LIVE_VARS = {
		  alpha: '--dsk-alpha',
		  blur: '--dsk-blur',
		  brightness: '--dsk-brightness',
		};

		/** 参数默认值与取值范围，CLI 和 GUI 滑杆共用同一份定义。 */
		const PARAM_SPEC = {
		  alpha: {
		    min: 0.15,
		    max: 1,
		    step: 0.01,
		    default: 0.15,
		    label: '主界面面板不透明度',
		    hint: '越小壁纸越清楚；设置界面固定为 70%',
		  },
		  blur: { min: 0, max: 40, step: 1, default: 0, label: '壁纸模糊', hint: '玻璃拟态的关键，单位 px' },
		  brightness: { min: 0.2, max: 1.6, step: 0.01, default: 1.6, label: '壁纸亮度', hint: '压暗壁纸可让文字更清楚' },
		};

		const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
		const ASSET_PATTERN = /^[a-z0-9-]+\.(?:webp|jpg|png)$/;

		/** 校验 id：只允许小写字母、数字和连字符，防止被当路径用。 */
		function isValidSkinId(id) {
		  return typeof id === 'string' && ID_PATTERN.test(id);
		}

		/**
		 * 校验随包壁纸文件名。
		 *
		 * asset 会被 host 半拿去 `skins/assets/` 里找文件，所以只允许一段小写 ASCII
		 * 文件名。这里不接受目录、`..`、大写扩展名或 jpeg，避免 URL 和磁盘两端各自
		 * 猜一套规则。
		 */
		function normalizeAssetName(asset) {
		  if (asset === undefined || asset === null) return null;
		  if (typeof asset !== 'string' || !ASSET_PATTERN.test(asset)) {
		    throw new Error(`皮肤 asset 不合法：${String(asset)}（只允许小写 webp / jpg / png 文件名）`);
		  }
		  return asset;
		}

		/**
		 * 校验壁纸引用 `{id, ext, type, name}`。
		 *
		 * 壁纸引用挂在皮肤上（而不是全局），所以这个校验在浏览器端也要用，
		 * 放在这个纯函数模块里。id 是内容哈希，必须是十六进制——它会被拼进
		 * URL 和文件名，绝不能出现路径分隔符。
		 */
		function normalizeWallpaperRef(ref) {
		  if (!ref || typeof ref !== 'object') return null;
		  const id = typeof ref.id === 'string' && /^[a-f0-9]{8,64}$/.test(ref.id) ? ref.id : null;
		  const ext = typeof ref.ext === 'string' && /^[a-z0-9]{2,5}$/.test(ref.ext.toLowerCase()) ? ref.ext.toLowerCase() : null;
		  if (!id || !ext) return null;
		  return {
		    id,
		    ext,
		    type: ref.type === 'video' ? 'video' : 'image',
		    name: typeof ref.name === 'string' ? ref.name.slice(0, 120) : '',
		  };
		}

		/** 校验配方，返回补齐默认值后的副本；不合法直接抛错。 */
		function normalizeRecipe(recipe) {
		  if (!recipe || typeof recipe !== 'object') throw new Error('皮肤配方必须是对象');
		  const { id, palette } = recipe;
		  if (!isValidSkinId(id)) throw new Error(`皮肤 id 不合法：${String(id)}（只允许小写字母、数字、连字符）`);
		  if (!palette || !isHex(palette.base) || !isHex(palette.accent)) {
		    throw new Error(`皮肤 ${id} 的 palette.base / palette.accent 必须是十六进制颜色`);
		  }
		  const mode = recipe.mode === 'light' ? 'light' : 'dark';
		  return {
		    id,
		    name: recipe.name || id,
		    nameEn: recipe.nameEn || id,
		    author: recipe.author || 'dsh-skin-kit',
		    tagline: recipe.tagline || '',
		    description: recipe.description || '',
		    tags: Array.isArray(recipe.tags) ? recipe.tags.slice(0, 12) : [],
		    mode,
		    palette: {
		      base: palette.base,
		      accent: palette.accent,
		      text: isHex(palette.text) ? palette.text : mode === 'dark' ? '#eaf0ff' : '#1a1a20',
		    },
		    backdrop: recipe.backdrop || { kind: 'mesh' },
		    asset: normalizeAssetName(recipe.asset),
		    // 壁纸属于皮肤本身：多张图做成多套皮肤时，切换皮肤要各自带回自己的壁纸，
		    // 而不是共用一张全局壁纸互相覆盖。
		    wallpaper: normalizeWallpaperRef(recipe.wallpaper),
		    defaults: {
		      alpha: clampParam('alpha', recipe.defaults?.alpha),
		      blur: clampParam('blur', recipe.defaults?.blur),
		      brightness: clampParam('brightness', recipe.defaults?.brightness),
		    },
		    font: recipe.font || null,
		    builtin: recipe.builtin === true,
		  };
		}

		/** 把参数夹到合法区间；给非数字时回落到默认值。 */
		function clampParam(name, value) {
		  const spec = PARAM_SPEC[name];
		  if (!spec) throw new Error(`未知参数 ${name}`);
		  const n = typeof value === 'number' ? value : Number(value);
		  if (!Number.isFinite(n)) return spec.default;
		  return Math.min(spec.max, Math.max(spec.min, n));
		}

		/** 补齐三个实时参数。 */
		function normalizeParams(params = {}, fallback = {}) {
		  const out = {};
		  for (const name of Object.keys(PARAM_SPEC)) {
		    const raw = params[name] ?? fallback[name];
		    out[name] = clampParam(name, raw);
		  }
		  return out;
		}

		/** 遮罩层：压在壁纸和 UI 之间的一层薄纱，保证文字在花哨壁纸上仍可读。 */
		function scrimCss(recipe) {
		  const { base } = recipe.palette;
		  if (recipe.mode === 'light') {
		    return `linear-gradient(180deg, ${rgba(lighten(base, 0.4), 0.1)} 0%, ${rgba(base, 0.18)} 100%)`;
		  }
		  return `linear-gradient(180deg, ${rgba(darken(base, 0.6), 0.18)} 0%, ${rgba(darken(base, 0.7), 0.34)} 100%)`;
		}

		/**
		 * 编译皮肤。
		 * @param {object} rawRecipe 皮肤配方
		 * @param {object} [params] 实时参数 {alpha, blur, brightness}
		 * @param {object} [options] { wallpaper: {type:'image'|'video', src, fit, position} } 用壁纸覆盖配方自带背景
		 * @returns {{id:string, css:string, media:object|null, params:object, meta:object}}
		 */
		function compileSkin(rawRecipe, params, options = {}) {
		  const recipe = normalizeRecipe(rawRecipe);
		  const live = normalizeParams(params, recipe.defaults);
		  const ns = `dsk-${recipe.id}`;

		  const backdropSpec = options.wallpaper
		    ? { kind: options.wallpaper.type === 'video' ? 'video' : 'image', ...options.wallpaper }
		    : recipe.backdrop;
		  const backdrop = renderBackdrop(backdropSpec, recipe.palette, ns);

		  const tokens = buildTokens({
		    base: recipe.palette.base,
		    accent: recipe.palette.accent,
		    text: recipe.palette.text,
		    mode: recipe.mode,
		    alpha: live.alpha,
		  });

		  const fontRules = recipe.font
		    ? [
		        `body[${SKIN_ATTR}] {`,
		        recipe.font.ui ? `  --dsw-font-family: ${recipe.font.ui};` : '',
		        recipe.font.code ? `  --ds-font-family-code: ${recipe.font.code};` : '',
		        `}`,
		      ].filter(Boolean)
		    : [];

		  const css = [
		    `/* dsh-skin-kit · ${recipe.name} (${recipe.id}) */`,
		    `body[${SKIN_ATTR}] {`,
		    `  ${LIVE_VARS.alpha}: ${live.alpha};`,
		    `  ${LIVE_VARS.blur}: ${live.blur};`,
		    `  ${LIVE_VARS.brightness}: ${live.brightness};`,
		    // 主界面仍可自由调透明度；只有点击“设置”打开的整个对话框固定为 70%。
		    `  --dsk-settings-bg: ${rgba(recipe.palette.base, 0.7)};`,
		    `  color-scheme: ${recipe.mode};`,
		    `  color: ${recipe.palette.text};`,
		    `  background-color: transparent !important;`,
		    renderTokens(tokens),
		    `}`,
		    // DSH 自己的根容器有实色底，不打穿就看不到壁纸
		    `body[${SKIN_ATTR}] [id="root"] { background: 0 0 !important; }`,
		    ...fontRules,
		    // 背景层：固定在视口，永远压在 UI 之下
		    `.dsh-skin-kit-backdrop {`,
		    `  position: fixed; inset: 0; z-index: -2;`,
		    `  pointer-events: none; overflow: hidden;`,
		    `  filter: blur(calc(var(${LIVE_VARS.blur}, 0) * 1px)) brightness(var(${LIVE_VARS.brightness}, 1));`,
		    // 模糊会让边缘发虚露出底色，稍微放大一点盖住
		    `  transform: scale(calc(1 + var(${LIVE_VARS.blur}, 0) * 0.004));`,
		    `  transition: filter .12s linear;`,
		    `}`,
		    `.dsh-skin-kit-scrim {`,
		    `  position: fixed; inset: 0; z-index: -1;`,
		    `  pointer-events: none;`,
		    `  background: ${scrimCss(recipe)};`,
		    `}`,
		    backdrop.css,
		  ].join('\n');

		  return {
		    id: recipe.id,
		    css,
		    media: backdrop.media,
		    params: live,
		    meta: metaOf(recipe),
		  };
		}

		/**
		 * 解析某套皮肤实际该用的壁纸。
		 *
		 * 优先级：配置里的按皮肤覆盖 > 配方 wallpaper > 随包 asset > 程序化背景。
		 * 覆盖表的存在是为了给内置皮肤换壁纸时不去改仓库里发出去的配方文件。
		 *
		 * @param {object|null} recipe 皮肤配方
		 * @param {object} config 全局配置（含 wallpapers 覆盖表）
		 */
		function resolveWallpaper(recipe, config) {
		  if (!recipe) return null;
		  const overrides = config && config.wallpapers ? config.wallpapers : {};
		  if (Object.prototype.hasOwnProperty.call(overrides, recipe.id)) {
		    // 显式存了 null 表示"这套皮肤不要壁纸"，要盖住配方自带的
		    return normalizeWallpaperRef(overrides[recipe.id]);
		  }
		  const wallpaper = normalizeWallpaperRef(recipe.wallpaper);
		  if (wallpaper) return wallpaper;
		  const asset = normalizeAssetName(recipe.asset);
		  return asset ? { asset, type: 'image' } : null;
		}

		/** 皮肤画廊卡片要用的元信息。 */
		function metaOf(rawRecipe) {
		  const recipe = normalizeRecipe(rawRecipe);
		  return {
		    id: recipe.id,
		    name: recipe.name,
		    nameEn: recipe.nameEn,
		    author: recipe.author,
		    tagline: recipe.tagline,
		    description: recipe.description,
		    tags: recipe.tags,
		    mode: recipe.mode,
		    accent: recipe.palette.accent,
		    base: recipe.palette.base,
		    builtin: recipe.builtin,
		    defaults: recipe.defaults,
		    swatch: [
		      darken(recipe.palette.base, 0.25),
		      recipe.palette.base,
		      lighten(recipe.palette.base, 0.14),
		      recipe.palette.accent,
		    ],
		  };
		}


		// ===== src/client/main.js =====

		/*
		 * dsh-skin-kit 客户端半。
		 *
		 * 这个文件不是 ESM，也不被 Node 直接执行：构建时它会和 color / tokens /
		 * backdrops / skin 四个纯函数模块拼成 `lib/client.js`，由 DSH 前端的
		 * `window.__ModuleLoader__` 加载。所以这里只能写浏览器跑得起来的语法。
		 *
		 * 两件事：
		 *   1. applySkin  —— 把当前皮肤贴到界面上（样式表 + 背景层 + 媒体元素）
		 *   2. 皮肤工坊    —— 在 DSH 设置里占一个分区，画廊 + 三个滑杆 + 壁纸 + 分享
		 *
		 * 关键设计：CSS 在浏览器里现算。皮肤编译器是纯函数，客户端自带一份，所以换皮肤
		 * 和拖滑杆都不用等服务端往返，点下去就变。服务端只负责持久化。
		 */

		/* eslint-disable no-var */

		var SKIN_KIT_API = '/api/skin-kit';

		// ---------------------------------------------------------------------------
		// 一、把皮肤贴到界面上
		// ---------------------------------------------------------------------------

		/** 当前挂载的皮肤，卸载时用。 */
		var mounted = null;

		function unmountSkin() {
		  if (!mounted) return;
		  try {
		    mounted.dispose();
		  } catch (error) {
		    console.warn('[dsh-skin-kit] 卸载皮肤失败', error);
		  }
		  mounted = null;
		}

		/**
		 * 贴皮肤。重复调用会先把上一套干净卸掉，所以换皮肤不会叠加。
		 * @param {{id:string, css:string, media:object|null}|null} compiled
		 */
		function mountSkin(compiled) {
		  unmountSkin();
		  if (!compiled || typeof document === 'undefined' || !document.body) return;

		  var doc = document;
		  var body = doc.body;
		  var html = doc.documentElement;
		  var prevHtmlBg = html.style.getPropertyValue('background-color');
		  var prevBodyBg = body.style.getPropertyValue('background-color');

		  body.setAttribute('data-dsh-skin-kit', compiled.id);
		  html.style.setProperty('background-color', 'transparent', 'important');
		  body.style.setProperty('background-color', 'transparent', 'important');

		  var style = doc.createElement('style');
		  style.setAttribute('data-dsh-skin-kit', 'style');
		  style.textContent = compiled.css;
		  doc.head.appendChild(style);

		  var backdrop = doc.createElement('div');
		  backdrop.className = 'dsh-skin-kit-backdrop';
		  backdrop.setAttribute('aria-hidden', 'true');

		  var scrim = doc.createElement('div');
		  scrim.className = 'dsh-skin-kit-scrim';
		  scrim.setAttribute('aria-hidden', 'true');

		  var video = null;
		  if (compiled.media && compiled.media.type === 'video') {
		    video = doc.createElement('video');
		    video.className = 'dsh-skin-kit-media';
		    video.setAttribute('playsinline', '');
		    video.setAttribute('aria-hidden', 'true');
		    video.muted = true;
		    video.loop = compiled.media.loop !== false;
		    video.autoplay = true;
		    video.preload = 'auto';
		    video.src = compiled.media.src;
		    backdrop.appendChild(video);
		  } else if (compiled.media && compiled.media.type === 'image') {
		    var img = doc.createElement('img');
		    img.className = 'dsh-skin-kit-media';
		    img.setAttribute('aria-hidden', 'true');
		    img.decoding = 'async';
		    img.src = compiled.media.src;
		    backdrop.appendChild(img);
		  }

		  body.insertBefore(scrim, body.firstChild);
		  body.insertBefore(backdrop, body.firstChild);

		  var onVisibility = null;
		  if (video) {
		    var play = function () {
		      var p = video.play();
		      if (p && typeof p.catch === 'function') p.catch(function () {});
		    };
		    video.addEventListener('canplay', play, { once: true });
		    play();
		    // 切到后台就暂停：动态壁纸最费电的就是没人看的时候还在解码
		    onVisibility = function () {
		      if (doc.hidden) video.pause();
		      else play();
		    };
		    doc.addEventListener('visibilitychange', onVisibility);
		  }

		  // 别的皮肤插件铺的背景画层，藏掉，免得两张壁纸叠在一起
		  var hidden = [];
		  var hideForeignArt = function () {
		    var layers = body.querySelectorAll('[data-skin-chrome="backdrop"]');
		    for (var i = 0; i < layers.length; i += 1) {
		      var layer = layers[i];
		      if (layer.__dshSkinKitHidden) continue;
		      layer.__dshSkinKitHidden = true;
		      hidden.push({ node: layer, display: layer.style.display });
		      layer.style.setProperty('display', 'none', 'important');
		    }
		  };
		  hideForeignArt();
		  var observer = new MutationObserver(hideForeignArt);
		  observer.observe(body, { childList: true });

		  mounted = {
		    id: compiled.id,
		    dispose: function () {
		      observer.disconnect();
		      for (var i = 0; i < hidden.length; i += 1) {
		        hidden[i].node.__dshSkinKitHidden = false;
		        hidden[i].node.style.display = hidden[i].display;
		      }
		      if (video && onVisibility) doc.removeEventListener('visibilitychange', onVisibility);
		      if (video) {
		        video.pause();
		        video.removeAttribute('src');
		        video.load();
		      }
		      backdrop.remove();
		      scrim.remove();
		      style.remove();
		      body.removeAttribute('data-dsh-skin-kit');
		      if (prevHtmlBg) html.style.setProperty('background-color', prevHtmlBg);
		      else html.style.removeProperty('background-color');
		      if (prevBodyBg) body.style.setProperty('background-color', prevBodyBg);
		      else body.style.removeProperty('background-color');
		    },
		  };
		}

		/** 只改一个实时参数：不重算样式表，直接写 CSS 变量，浏览器自己重绘。 */
		function pokeLiveVar(name, value) {
		  if (typeof document === 'undefined' || !document.body) return;
		  var map = { alpha: '--dsk-alpha', blur: '--dsk-blur', brightness: '--dsk-brightness' };
		  if (!map[name]) return;
		  document.body.style.setProperty(map[name], String(value));
		}

		/** 当前皮肤该用哪张壁纸：用户覆盖、配方壁纸、随包资产依次回落。 */
		function wallpaperOf(state, recipe) {
		  if (!recipe) return null;
		  var ref = resolveWallpaper(recipe, state.config);
		  if (!ref) return undefined;
		  var src = ref.asset
		    ? SKIN_KIT_API + '/asset/' + recipe.id
		    : SKIN_KIT_API + '/wallpaper/' + ref.id;
		  return { type: ref.type, src: src };
		}

		/** 壁纸区的人类可读名称；随包资产没有用户上传时才有的 name / id。 */
		function wallpaperLabel(ref) {
		  if (!ref) return '';
		  return ref.name || ref.asset || ref.id || '壁纸';
		}

		function compileFromState(state) {
		  if (!state || !state.config || !state.config.skin) return null;
		  var recipe = null;
		  for (var i = 0; i < state.skins.length; i += 1) {
		    if (state.skins[i].id === state.config.skin) recipe = state.skins[i];
		  }
		  if (!recipe) return null;
		  try {
		    return compileSkin(recipe, state.config.params, { wallpaper: wallpaperOf(state, recipe) });
		  } catch (error) {
		    console.error('[dsh-skin-kit] 皮肤编译失败', error);
		    return null;
		  }
		}

		// ---------------------------------------------------------------------------
		// 二、和 host 半通信
		// ---------------------------------------------------------------------------

		function apiGet(path) {
		  return fetch(SKIN_KIT_API + path, { credentials: 'same-origin' }).then(function (res) {
		    if (!res.ok) throw new Error('HTTP ' + res.status);
		    return res.json();
		  });
		}

		function apiPost(path, body) {
		  return fetch(SKIN_KIT_API + path, {
		    method: 'POST',
		    credentials: 'same-origin',
		    headers: { 'content-type': 'application/json' },
		    body: JSON.stringify(body || {}),
		  }).then(function (res) {
		    return res.json().then(function (value) {
		      if (!res.ok || value.ok === false) throw new Error(value.error || 'HTTP ' + res.status);
		      return value;
		    });
		  });
		}

		function apiUpload(bytes, ext, label, recolor) {
		  var query =
		    '?ext=' + encodeURIComponent(ext) +
		    '&name=' + encodeURIComponent(label || '') +
		    (recolor ? '&recolor=1' : '');
		  return fetch(SKIN_KIT_API + '/wallpaper' + query, {
		    method: 'POST',
		    credentials: 'same-origin',
		    headers: { 'content-type': 'application/octet-stream' },
		    body: bytes,
		  }).then(function (res) {
		    return res.json().then(function (value) {
		      if (!res.ok || value.ok === false) throw new Error(value.error || 'HTTP ' + res.status);
		      return value;
		    });
		  });
		}

		// ---------------------------------------------------------------------------
		// 三、状态仓库（给 React 面板订阅）
		// ---------------------------------------------------------------------------

		/** 字节数 → 人看得懂的 MB。 */
		function mb(n) {
		  return (n / 1024 / 1024).toFixed(2) + 'MB';
		}

		function createSkinStore() {
		  var state = { status: 'loading', version: null, config: null, skins: [], problems: [], error: null, busy: false, notice: null };
		  var listeners = [];
		  var paramTimer = null;

		  function emit() {
		    for (var i = 0; i < listeners.length; i += 1) listeners[i]();
		  }

		  function set(patch) {
		    state = Object.assign({}, state, patch);
		    emit();
		  }

		  function signatureOf(s) {
		    if (!s || !s.config) return '';
		    var recipe = null;
		    for (var i = 0; i < s.skins.length; i += 1) {
		      if (s.skins[i].id === s.config.skin) recipe = s.skins[i];
		    }
		    var ref = recipe ? resolveWallpaper(recipe, s.config) : null;
		    var p = s.config.params;
		    return [s.config.skin, ref ? ref.id || ref.asset : '-', p.alpha, p.blur, p.brightness, s.skins.length].join('|');
		  }

		  function adopt(next, remount) {
		    var changed = signatureOf(next) !== signatureOf(state);
		    set({
		      status: 'ready',
		      version: next.version || null,
		      config: next.config,
		      skins: next.skins,
		      problems: next.problems || [],
		      error: null,
		    });
		    if (remount || changed) mountSkin(compileFromState(next));
		  }

		  function refresh(remount) {
		    return apiGet('/state').then(
		      function (next) {
		        adopt(next, remount === true);
		        return next;
		      },
		      function (error) {
		        // host 半没起来（老版本 DSH、或路由被占）时不该白屏，保留上一次状态
		        set({ status: state.config ? 'ready' : 'error', error: String(error.message || error) });
		      },
		    );
		  }

		  return {
		    getState: function () {
		      return state;
		    },
		    subscribe: function (listener) {
		      listeners.push(listener);
		      return function () {
		        listeners = listeners.filter(function (item) {
		          return item !== listener;
		        });
		      };
		    },
		    refresh: refresh,

		    /** 拖滑杆：先本地即时生效，再防抖落盘。 */
		    setParam: function (name, value) {
		      if (!state.config) return;
		      var params = Object.assign({}, state.config.params);
		      params[name] = value;
		      set({ config: Object.assign({}, state.config, { params: params }) });
		      pokeLiveVar(name, value);
		      if (paramTimer) clearTimeout(paramTimer);
		      paramTimer = setTimeout(function () {
		        paramTimer = null;
		        apiPost('/config', { params: params }).then(
		          function (next) {
		            adopt(next, false);
		          },
		          function (error) {
		            set({ error: String(error.message || error) });
		          },
		        );
		      }, 260);
		    },

		    useSkin: function (id) {
		      set({ busy: true });
		      return apiPost('/config', { skin: id }).then(
		        function (next) {
		          set({ busy: false });
		          adopt(next, true);
		        },
		        function (error) {
		          set({ busy: false, error: String(error.message || error) });
		        },
		      );
		    },

		    resetParams: function () {
		      if (!state.config) return Promise.resolve();
		      var recipe = null;
		      for (var i = 0; i < state.skins.length; i += 1) {
		        if (state.skins[i].id === state.config.skin) recipe = state.skins[i];
		      }
		      var defaults = recipe ? recipe.defaults : { alpha: 0.72, blur: 0, brightness: 1 };
		      return apiPost('/config', { params: defaults }).then(function (next) {
		        adopt(next, true);
		      });
		    },

		    /**
		     * 选一个本地文件当壁纸。recolor=true 时顺便按画面重新配一套颜色，
		     * 生成一套新皮肤——这是命令行 `diy` 在界面里的等价物。
		     * 压缩和采样都在 host 那边跑（浏览器里没有 ffmpeg）。
		     */
		    setWallpaperFile: function (file, recolor) {
		      var ext = String(file.name || '').split('.').pop().toLowerCase();
		      set({ busy: true, error: null, notice: (recolor ? '正在生成皮肤' : '正在处理壁纸') + '：压缩和取色可能要几十秒…' });
		      return file
		        .arrayBuffer()
		        .then(function (buffer) {
		          return apiUpload(buffer, ext, file.name, recolor);
		        })
		        .then(
		          function (result) {
		            var report = result.report || {};
		            var notice = null;
		            if (report.optimized && report.originalBytes) {
		              notice = '已压缩：' + mb(report.originalBytes) + ' → ' + mb(report.optimizedBytes);
		            } else if (report.ffmpeg === false) {
		              notice = '没装 ffmpeg，用了原文件（大文件可能会卡）。装上 ffmpeg 可自动压缩和取色。';
		            }
		            set({ busy: false, notice: notice });
		            adopt(result.state, true);
		          },
		          function (error) {
		            set({ busy: false, notice: null, error: String(error.message || error) });
		          },
		        );
		    },

		    clearWallpaper: function () {
		      set({ busy: true });
		      return apiPost('/config', { wallpaper: null }).then(
		        function (next) {
		          set({ busy: false });
		          adopt(next, true);
		        },
		        function (error) {
		          set({ busy: false, error: String(error.message || error) });
		        },
		      );
		    },

		    exportCurrent: function () {
		      if (!state.config || !state.config.skin) return Promise.resolve();
		      return apiPost('/export', { id: state.config.skin }).then(function (value) {
		        var blob = new Blob([JSON.stringify(value.pack, null, 2)], { type: 'application/json' });
		        var url = URL.createObjectURL(blob);
		        var a = document.createElement('a');
		        a.href = url;
		        a.download = state.config.skin + '.dshskin';
		        document.body.appendChild(a);
		        a.click();
		        a.remove();
		        setTimeout(function () {
		          URL.revokeObjectURL(url);
		        }, 2000);
		      });
		    },

		    importPack: function (file) {
		      set({ busy: true, error: null });
		      return file
		        .text()
		        .then(function (text) {
		          return apiPost('/import', { pack: JSON.parse(text) });
		        })
		        .then(
		          function (value) {
		            set({ busy: false });
		            adopt(value.state, true);
		          },
		          function (error) {
		            set({ busy: false, error: String(error.message || error) });
		          },
		        );
		    },

		    deleteSkin: function (id) {
		      set({ busy: true });
		      return apiPost('/skins/delete', { id: id }).then(
		        function (value) {
		          set({ busy: false });
		          adopt(value.state, true);
		        },
		        function (error) {
		          set({ busy: false, error: String(error.message || error) });
		        },
		      );
		    },
		  };
		}

		// ---------------------------------------------------------------------------
		// 四、皮肤工坊面板
		// ---------------------------------------------------------------------------

		var PANEL_CSS = [
		  '.dsh-skin-kit-settings-shell{--dsk-alpha:.7;background:var(--dsk-settings-bg,var(--dsw-alias-bg-base))!important}',
		  '.dsk-panel{display:flex;flex-direction:column;gap:20px;padding:16px 16px 40px;max-width:760px}',
		  '.dsk-h{display:flex;flex-direction:column;gap:4px}',
		  '.dsk-h h2{margin:0;font-size:18px;font-weight:600;color:var(--dsw-alias-label-primary)}',
		  '.dsk-h p{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-caption)}',
		  '.dsk-sec{display:flex;flex-direction:column;gap:10px}',
		  '.dsk-sec>h3{margin:0;font-size:13px;font-weight:600;color:var(--dsw-alias-label-secondary)}',
		  '.dsk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:10px}',
		  '.dsk-card{position:relative;display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:10px;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);transition:border-color .12s,transform .12s}',
		  '.dsk-card:hover{border-color:var(--dsw-alias-border-l4);transform:translateY(-1px)}',
		  '.dsk-card[data-active=true]{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 1px var(--dsw-alias-brand-primary) inset}',
		  '.dsk-swatch{display:flex;height:38px;border-radius:6px;overflow:hidden}',
		  '.dsk-swatch i{flex:1}',
		  '.dsk-name{font-size:13px;font-weight:500;color:var(--dsw-alias-label-primary);display:flex;align-items:center;gap:6px}',
		  '.dsk-tag{font-size:10px;padding:1px 5px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-caption);font-weight:400}',
		  '.dsk-tagline{font-size:11px;line-height:16px;color:var(--dsw-alias-label-caption)}',
		  '.dsk-row{display:flex;align-items:center;gap:12px}',
		  '.dsk-row label{flex:0 0 96px;font-size:12px;color:var(--dsw-alias-label-secondary)}',
		  '.dsk-row input[type=range]{flex:1;accent-color:var(--dsw-alias-brand-primary);height:20px}',
		  '.dsk-val{flex:0 0 52px;text-align:right;font-size:12px;color:var(--dsw-alias-label-caption);font-variant-numeric:tabular-nums}',
		  '.dsk-hint{font-size:11px;color:var(--dsw-alias-label-dimmed);margin:-4px 0 0 108px}',
		  '.dsk-btns{display:flex;flex-wrap:wrap;gap:8px}',
		  '.dsk-btn{font-size:12px;padding:6px 12px;border-radius:6px;cursor:pointer;border:1px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-button-floating-fill);color:var(--dsw-alias-label-primary)}',
		  '.dsk-btn:hover{background:var(--dsw-alias-button-floating-hover)}',
		  '.dsk-btn[data-primary=true]{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);border-color:transparent}',
		  '.dsk-btn:disabled{opacity:.5;cursor:default}',
		  '.dsk-note{font-size:11px;line-height:17px;color:var(--dsw-alias-label-dimmed)}',
		  '.dsk-err{font-size:12px;padding:8px 10px;border-radius:6px;background:var(--dsw-alias-state-error-secondary);color:#fff}',
		  '.dsk-notice{font-size:12px;padding:8px 10px;border-radius:6px;background:var(--dsw-alias-interactive-bg-hover-accent);color:var(--dsw-alias-label-primary)}',
		  '.dsk-file{display:none}',
		].join('');

		function ensurePanelCss(doc) {
		  if (!doc || doc.querySelector('style[data-dsh-skin-kit="panel"]')) return;
		  var tag = doc.createElement('style');
		  tag.setAttribute('data-dsh-skin-kit', 'panel');
		  tag.textContent = PANEL_CSS;
		  doc.head.appendChild(tag);
		}

		/**
		 * 只标记包含皮肤工坊的设置对话框根节点。把固定透明度放在这里，左侧导航、
		 * 顶部和右侧内容会一起固定为 70%，设置之外的主界面仍继承用户滑杆值。
		 */
		function bindSettingsShell(panel) {
		  var dialog = panel && typeof panel.closest === 'function' ? panel.closest('[role="dialog"]') : null;
		  if (!dialog || !dialog.classList) return function () {};
		  dialog.classList.add('dsh-skin-kit-settings-shell');
		  return function () {
		    dialog.classList.remove('dsh-skin-kit-settings-shell');
		  };
		}

		function buildPanel(react, jsx, jsxs) {
		  var h = jsx;
		  var hs = jsxs;

		  function Slider(props) {
		    var spec = PARAM_SPEC[props.name];
		    return hs('div', {
		      children: [
		        hs('div', {
		          className: 'dsk-row',
		          children: [
		            h('label', { htmlFor: 'dsk-' + props.name, children: spec.label }),
		            h('input', {
		              id: 'dsk-' + props.name,
		              type: 'range',
		              min: spec.min,
		              max: spec.max,
		              step: spec.step,
		              value: props.value,
		              onChange: function (event) {
		                props.onChange(props.name, Number(event.target.value));
		              },
		            }),
		            h('span', { className: 'dsk-val', children: props.format(props.value) }),
		          ],
		        }),
		        h('div', { className: 'dsk-hint', children: spec.hint }),
		      ],
		    });
		  }

		  function SkinCard(props) {
		    var skin = props.skin;
		    return hs('div', {
		      className: 'dsk-card',
		      'data-active': props.active,
		      role: 'button',
		      tabIndex: 0,
		      title: skin.description || skin.tagline,
		      onClick: function () {
		        props.onPick(skin.id);
		      },
		      onKeyDown: function (event) {
		        if (event.key === 'Enter' || event.key === ' ') props.onPick(skin.id);
		      },
		      children: [
		        h('div', {
		          className: 'dsk-swatch',
		          children: skin.swatch.map(function (color, index) {
		            return h('i', { style: { background: color } }, 'sw' + index);
		          }),
		        }),
		        hs('div', {
		          className: 'dsk-name',
		          children: [
		            skin.name,
		            skin.builtin ? null : h('span', { className: 'dsk-tag', children: '自建' }),
		            props.active ? h('span', { className: 'dsk-tag', children: '使用中' }) : null,
		          ],
		        }),
		        h('div', { className: 'dsk-tagline', children: skin.tagline }),
		      ],
		    });
		  }

		  return function SkinKitPanel(props) {
		    var store = props.store;
		    var state = react.useSyncExternalStore(store.subscribe, store.getState);
		    var wallpaperInput = react.useRef(null);
		    var packInput = react.useRef(null);
		    var panelRef = react.useRef(null);
		    // 两个按钮共用一个 file input，用它记住点的是哪个
		    var recolorRef = react.useRef(true);

		    react.useEffect(function () {
		      ensurePanelCss(document);
		      var releaseSettingsShell = bindSettingsShell(panelRef.current);
		      store.refresh(false);
		      // 面板开着时轮询，让命令行改的配置也能在界面上反映出来
		      var timer = setInterval(function () {
		        if (!document.hidden) store.refresh(false);
		      }, 6000);
		      return function () {
		        clearInterval(timer);
		        releaseSettingsShell();
		      };
		    }, []);

		    if (state.status === 'loading') {
		      return h('div', {
		        ref: panelRef,
		        className: 'dsk-panel',
		        children: h('div', { className: 'dsk-note', children: '正在读取皮肤配置…' }),
		      });
		    }

		    var config = state.config || { skin: null, params: { alpha: 0.72, blur: 0, brightness: 1 }, wallpaper: null };
		    var activeId = config.skin;
		    var activeSkin = null;
		    for (var i = 0; i < state.skins.length; i += 1) {
		      if (state.skins[i].id === activeId) activeSkin = state.skins[i];
		    }

		    var activeWallpaper = activeSkin ? resolveWallpaper(activeSkin, config) : null;

		    var onParam = function (name, value) {
		      store.setParam(name, value);
		    };

		    var children = [
		      hs('div', {
		        className: 'dsk-h',
		        children: [
		          h('h2', { children: '皮肤工坊' }),
		          h('p', {
		            children:
		              '点一下换皮肤，拖滑杆调参数，全部即时生效，不用重启 DSH。也可以把自己的图片或视频设成壁纸。',
		          }),
		        ],
		      }),
		    ];

		    if (state.error) {
		      children.push(h('div', { className: 'dsk-err', children: '出错了：' + state.error }));
		    }
		    if (state.notice) {
		      children.push(h('div', { className: 'dsk-notice', children: state.notice }));
		    }

		    children.push(
		      hs('div', {
		        className: 'dsk-sec',
		        children: [
		          h('h3', { children: '皮肤（' + state.skins.length + '）' }),
		          h('div', {
		            className: 'dsk-grid',
		            children: state.skins.map(function (skin) {
		              return h(
		                SkinCard,
		                {
		                  skin: skin,
		                  active: skin.id === activeId,
		                  onPick: function (id) {
		                    store.useSkin(id === activeId ? null : id);
		                  },
		                },
		                skin.id,
		              );
		            }),
		          }),
		          h('div', {
		            className: 'dsk-note',
		            children: activeId ? '再点一次使用中的皮肤可以关掉皮肤，恢复 DSH 原样。' : '当前没有启用皮肤，界面是 DSH 原样。',
		          }),
		        ],
		      }),
		    );

		    children.push(
		      hs('div', {
		        className: 'dsk-sec',
		        children: [
		          h('h3', { children: '实时参数' }),
		          h(Slider, {
		            name: 'alpha',
		            value: config.params.alpha,
		            onChange: onParam,
		            format: function (v) {
		              return Math.round(v * 100) + '%';
		            },
		          }),
		          h(Slider, {
		            name: 'blur',
		            value: config.params.blur,
		            onChange: onParam,
		            format: function (v) {
		              return Math.round(v) + 'px';
		            },
		          }),
		          h(Slider, {
		            name: 'brightness',
		            value: config.params.brightness,
		            onChange: onParam,
		            format: function (v) {
		              return Math.round(v * 100) + '%';
		            },
		          }),
		          h('div', {
		            className: 'dsk-btns',
		            children: h('button', {
		              className: 'dsk-btn',
		              type: 'button',
		              disabled: !activeId,
		              onClick: function () {
		                store.resetParams();
		              },
		              children: '恢复这套皮肤的默认参数',
		            }),
		          }),
		        ],
		      }),
		    );

		    children.push(
		      hs('div', {
		        className: 'dsk-sec',
		        children: [
		          h('h3', { children: '壁纸' }),
		          h('div', {
		            className: 'dsk-note',
		            children: activeWallpaper
		              ? '这套皮肤的壁纸：' + wallpaperLabel(activeWallpaper) + '（' + activeWallpaper.type + '）'
		              : '这套皮肤没有壁纸，用的是它自带的程序化背景。',
		          }),
		          hs('div', {
		            className: 'dsk-btns',
		            children: [
		              h('button', {
		                className: 'dsk-btn',
		                type: 'button',
		                'data-primary': true,
		                disabled: state.busy,
		                onClick: function () {
		                  recolorRef.current = true;
		                  if (wallpaperInput.current) wallpaperInput.current.click();
		                },
		                children: '选图片/视频，生成整套皮肤',
		              }),
		              h('button', {
		                className: 'dsk-btn',
		                type: 'button',
		                disabled: state.busy,
		                onClick: function () {
		                  recolorRef.current = false;
		                  if (wallpaperInput.current) wallpaperInput.current.click();
		                },
		                children: '只换壁纸，保留现在的配色',
		              }),
		              activeWallpaper
		                ? h('button', {
		                    className: 'dsk-btn',
		                    type: 'button',
		                    disabled: state.busy,
		                    onClick: function () {
		                      store.clearWallpaper();
		                    },
		                    children: '清除壁纸',
		                  })
		                : null,
		              h('input', {
		                ref: wallpaperInput,
		                className: 'dsk-file',
		                type: 'file',
		                accept: 'image/*,video/mp4,video/webm',
		                onChange: function (event) {
		                  var file = event.target.files && event.target.files[0];
		                  event.target.value = '';
		                  if (file) store.setWallpaperFile(file, recolorRef.current);
		                },
		              }),
		            ],
		          }),
		          h('div', {
		            className: 'dsk-note',
		            children:
		              '「生成整套皮肤」会从画面里采样主色，连按钮、气泡、侧栏一起换掉；大图和 4K 视频会自动压到合适体积（需要 ffmpeg）。' +
		              '壁纸原文件存在本机 ~/.dsh/skin-kit/wallpapers，不会打进插件代码。',
		          }),
		        ],
		      }),
		    );

		    children.push(
		      hs('div', {
		        className: 'dsk-sec',
		        children: [
		          h('h3', { children: '分享' }),
		          hs('div', {
		            className: 'dsk-btns',
		            children: [
		              h('button', {
		                className: 'dsk-btn',
		                type: 'button',
		                disabled: !activeId || state.busy,
		                onClick: function () {
		                  store.exportCurrent();
		                },
		                children: '导出当前皮肤 .dshskin',
		              }),
		              h('button', {
		                className: 'dsk-btn',
		                type: 'button',
		                disabled: state.busy,
		                onClick: function () {
		                  if (packInput.current) packInput.current.click();
		                },
		                children: '导入 .dshskin',
		              }),
		              activeSkin && !activeSkin.builtin
		                ? h('button', {
		                    className: 'dsk-btn',
		                    type: 'button',
		                    disabled: state.busy,
		                    onClick: function () {
		                      store.deleteSkin(activeSkin.id);
		                    },
		                    children: '删除这套自建皮肤',
		                  })
		                : null,
		              h('input', {
		                ref: packInput,
		                className: 'dsk-file',
		                type: 'file',
		                accept: '.dshskin,application/json',
		                onChange: function (event) {
		                  var file = event.target.files && event.target.files[0];
		                  event.target.value = '';
		                  if (file) store.importPack(file);
		                },
		              }),
		            ],
		          }),
		          h('div', {
		            className: 'dsk-note',
		            children: '导出的 .dshskin 是单个文件，配色、参数和壁纸都在里面，别人导入就能得到一模一样的效果。',
		          }),
		        ],
		      }),
		    );

		    if (state.problems && state.problems.length > 0) {
		      children.push(
		        hs('div', {
		          className: 'dsk-sec',
		          children: [
		            h('h3', { children: '有问题的皮肤文件' }),
		            h('div', {
		              className: 'dsk-note',
		              children: state.problems
		                .map(function (p) {
		                  return p.file + '：' + p.error;
		                })
		                .join('；'),
		            }),
		          ],
		        }),
		      );
		    }

		    children.push(
		      h('div', {
		        className: 'dsk-note',
		        children:
		          'dsh-skin-kit ' + (state.version ? 'v' + state.version : '版本未知') +
		          '　·　界面和皮肤都变了却看不到更新，多半是插件副本没换：重跑一次 install 再完全退出 DSH 重开。',
		      }),
		    );

		    return h('div', { ref: panelRef, className: 'dsk-panel', children: children });
		  };
		}

		// ---------------------------------------------------------------------------
		// 五、插件入口
		// ---------------------------------------------------------------------------

		function apply(ctx) {
		  var store = createSkinStore();

		  // 先把皮肤贴上：这一步和面板无关，用户没打开设置也要生效
		  store.refresh(true);

		  var react;
		  var jsxRuntime;
		  try {
		    react = require('react');
		    jsxRuntime = require('react/jsx-runtime');
		  } catch (error) {
		    console.warn('[dsh-skin-kit] 拿不到 react，皮肤仍生效但设置面板不可用', error);
		    return;
		  }

		  var Panel = buildPanel(react, jsxRuntime.jsx, jsxRuntime.jsxs);

		  ctx.slots.inject(
		    'settings.section',
		    function () {
		      return ctx.slots.register(
		        {
		          name: 'settings.section',
		          id: 'dsh-skin-kit',
		          order: 55,
		          label: function () {
		            return '皮肤工坊';
		          },
		          inject: function () {
		            return { store: store };
		          },
		        },
		        Panel,
		      );
		    },
		    'dsh-skin-kit: settings section',
		  );

		  ctx.effect(function () {
		    return function () {
		      unmountSkin();
		    };
		  }, 'dsh-skin-kit: skin teardown');
		}


		exports.apply = apply;
		exports.inject = ["slots"];
		// 内部把手，只给 test/client.test.mjs 用；DSH 运行时不读这个字段。
		exports.__test = { mountSkin, unmountSkin, pokeLiveVar, compileFromState, compileSkin, createSkinStore, wallpaperLabel, bindSettingsShell };
		return module.exports;
	},
});
