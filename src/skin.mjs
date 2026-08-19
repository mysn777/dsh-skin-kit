/**
 * 皮肤编译器：配方 + 实时参数 → 一段 CSS 和一个可选的媒体元素描述。
 *
 * 这个模块是纯函数、不碰任何 node API，因为它要同时跑在两个地方：
 *   - Node（CLI 生成、测试）
 *   - 浏览器（DSH 客户端里拖滑杆时实时重算）
 * 所以这里不能出现 `node:` 引入，也不能用 fs / path。
 */

import { renderBackdrop } from './backdrops.mjs';
import { darken, isHex, lighten, rgba } from './color.mjs';
import { buildTokens, renderTokens } from './tokens.mjs';

/** 皮肤挂在 body 上的属性名；值是当前皮肤 id。 */
export const SKIN_ATTR = 'data-dsh-skin-kit';

/** 三个实时参数对应的 CSS 变量名。 */
export const LIVE_VARS = {
  alpha: '--dsk-alpha',
  blur: '--dsk-blur',
  brightness: '--dsk-brightness',
};

/** 参数默认值与取值范围，CLI 和 GUI 滑杆共用同一份定义。 */
export const PARAM_SPEC = {
  alpha: {
    min: 0.15,
    max: 1,
    step: 0.01,
    default: 0.15,
    label: '主界面面板不透明度',
    hint: '越小壁纸越清楚；设置界面固定为 70%',
  },
  blur: { min: 0, max: 40, step: 1, default: 0, label: '壁纸模糊', hint: '玻璃拟态的关键，单位 px' },
  brightness: { min: 0.2, max: 1.6, step: 0.01, default: 1, label: '壁纸亮度', hint: '100% 保留原片亮度；压暗可让文字更清楚' },
};

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
const ASSET_PATTERN = /^[a-z0-9-]+\.(?:webp|jpg|png)$/;

/** 校验 id：只允许小写字母、数字和连字符，防止被当路径用。 */
export function isValidSkinId(id) {
  return typeof id === 'string' && ID_PATTERN.test(id);
}

/**
 * 校验随包壁纸文件名。
 *
 * asset 会被 host 半拿去 `skins/assets/` 里找文件，所以只允许一段小写 ASCII
 * 文件名。这里不接受目录、`..`、大写扩展名或 jpeg，避免 URL 和磁盘两端各自
 * 猜一套规则。
 */
export function normalizeAssetName(asset) {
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
export function normalizeWallpaperRef(ref) {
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
export function normalizeRecipe(recipe) {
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
export function clampParam(name, value) {
  const spec = PARAM_SPEC[name];
  if (!spec) throw new Error(`未知参数 ${name}`);
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return spec.default;
  return Math.min(spec.max, Math.max(spec.min, n));
}

/** 补齐三个实时参数。 */
export function normalizeParams(params = {}, fallback = {}) {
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
export function compileSkin(rawRecipe, params, options = {}) {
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
export function resolveWallpaper(recipe, config) {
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
export function metaOf(rawRecipe) {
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
