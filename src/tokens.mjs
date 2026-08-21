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

import { darken, lighten, mix, readableOn, rgbVar, withAlpha } from './color.mjs';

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
export function buildTokens({ base, accent, text, mode = 'dark', alpha = 0.72 }) {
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
export function renderTokens(tokens) {
  return Object.entries(tokens)
    .map(([name, value]) => `  --${name}: ${value} !important;`) // +!important：官方 ThemePresenter 以 body 内联样式写同名单牌，内联恒胜过普通样式表声明
    .join('\n');
}
