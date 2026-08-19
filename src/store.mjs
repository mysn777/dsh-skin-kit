/**
 * 本地仓库：配置、用户皮肤、壁纸文件。
 *
 * CLI 和 DSH host 半共用这一份实现，所以只允许用 node 内置模块——插件被放进
 * profile 的 node_modules 之后，第三方包（含 `@deepseek-ai/*`）不保证解析得到。
 *
 * 目录结构（默认 `~/.dsh/skin-kit/`）：
 *   config.json          当前皮肤 + 三个实时参数 + 当前壁纸
 *   skins/<id>.json      用户自己的皮肤配方
 *   wallpapers/<id>.<ext> 壁纸原始文件，由 /api/skin-kit/wallpaper/<id> 伺服
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PARAM_SPEC,
  isValidSkinId,
  normalizeParams,
  normalizeRecipe,
  normalizeWallpaperRef,
  resolveWallpaper,
} from './skin.mjs';

/** 支持的壁纸类型：扩展名 → MIME。 */
export const WALLPAPER_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

/** 视频扩展名，用来决定客户端插 <video> 还是 <img>。 */
const VIDEO_EXT = new Set(['mp4', 'webm']);

/** 单个壁纸的体积上限，超过就拒收（原始文件走 HTTP 路由，不进 JS，所以可以放宽）。 */
export const MAX_WALLPAPER_BYTES = 120 * 1024 * 1024;

export const CONFIG_VERSION = 2;

/**
 * 出厂配置。
 *
 * v2 起壁纸不再是全局单张：DIY 出来的皮肤把壁纸写在自己的配方里，
 * `wallpapers` 只存"给某套皮肤临时换的壁纸"（主要是给内置皮肤用，
 * 免得去改仓库里发出去的配方文件）。v1 的全局 wallpaper 会被迁移成
 * 当前皮肤的覆盖项。
 */
export function defaultConfig() {
  return {
    version: CONFIG_VERSION,
    skin: null,
    params: normalizeParams({}),
    wallpapers: {},
    updatedAt: null,
  };
}

/** 定位 DSH home：显式参数 > DSH_HOME 环境变量 > ~/.dsh。 */
export function resolveHome(explicit) {
  if (explicit) return explicit;
  if (process.env.DSH_HOME) return process.env.DSH_HOME;
  return join(homedir(), '.dsh');
}

export const kitDir = (home) => join(home, 'skin-kit');
export const configPath = (home) => join(kitDir(home), 'config.json');
export const userSkinsDir = (home) => join(kitDir(home), 'skins');
export const wallpapersDir = (home) => join(kitDir(home), 'wallpapers');

/** 本包自带的内置皮肤配方目录。 */
export function builtinSkinsDir() {
  return join(dirname(fileURLToPath(import.meta.url)), '..', 'skins');
}

function ensureDir(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

/** 原子写：先写临时文件再改名，避免半截文件被 DSH 读到。 */
function writeJsonAtomic(file, value) {
  ensureDir(dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  renameSync(tmp, file);
}

function readJsonSafe(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** 只保留扩展名认识的壁纸引用（MIME 表在 store 这一层）。 */
function knownWallpaper(ref) {
  const normalized = normalizeWallpaperRef(ref);
  if (!normalized || !WALLPAPER_TYPES[normalized.ext]) return null;
  return { ...normalized, type: VIDEO_EXT.has(normalized.ext) ? 'video' : 'image' };
}

/** 读配置；文件缺失或损坏时回落到出厂配置，绝不抛错（host 半不能因此起不来）。 */
export function readConfig(home) {
  const stored = readJsonSafe(configPath(home), null);
  if (!stored || typeof stored !== 'object') return defaultConfig();

  const skin = isValidSkinId(stored.skin) ? stored.skin : null;
  const wallpapers = {};
  if (stored.wallpapers && typeof stored.wallpapers === 'object') {
    for (const [id, ref] of Object.entries(stored.wallpapers)) {
      if (!isValidSkinId(id)) continue;
      wallpapers[id] = ref === null ? null : knownWallpaper(ref);
    }
  }
  // v1 迁移：那时壁纸是全局一张，落到当前皮肤头上
  const legacy = knownWallpaper(stored.wallpaper);
  if (legacy && skin && !(skin in wallpapers)) wallpapers[skin] = legacy;

  return {
    version: CONFIG_VERSION,
    skin,
    params: normalizeParams(stored.params ?? {}),
    wallpapers,
    updatedAt: typeof stored.updatedAt === 'string' ? stored.updatedAt : null,
  };
}

/**
 * 合并写入配置，返回写入后的完整配置。
 *
 * `wallpaper` 这个补丁键是便利写法：表示"给当前皮肤换/清壁纸"，
 * 内部落到 `wallpapers[当前皮肤]` 上。
 */
export function writeConfig(home, patch) {
  const current = readConfig(home);
  const skin = 'skin' in patch
    ? patch.skin === null
      ? null
      : isValidSkinId(patch.skin)
        ? patch.skin
        : current.skin
    : current.skin;

  const wallpapers = { ...current.wallpapers };
  if ('wallpapers' in patch && patch.wallpapers && typeof patch.wallpapers === 'object') {
    for (const [id, ref] of Object.entries(patch.wallpapers)) {
      if (!isValidSkinId(id)) continue;
      wallpapers[id] = ref === null ? null : knownWallpaper(ref);
    }
  }
  if ('wallpaper' in patch) {
    const target = patch.forSkin ?? skin;
    if (isValidSkinId(target)) wallpapers[target] = patch.wallpaper === null ? null : knownWallpaper(patch.wallpaper);
  }

  const next = {
    version: CONFIG_VERSION,
    skin,
    params: 'params' in patch ? normalizeParams(patch.params ?? {}, current.params) : current.params,
    wallpapers,
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(configPath(home), next);
  return next;
}

/** 当前皮肤实际生效的壁纸。 */
export function activeWallpaper(home) {
  const config = readConfig(home);
  if (!config.skin) return null;
  return resolveWallpaper(getSkin(home, config.skin), config);
}

/** 读一个目录里的所有皮肤配方，坏文件跳过并计入 problems。 */
function readRecipeDir(dir, builtin, problems) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (!entry.endsWith('.json')) continue;
    const file = join(dir, entry);
    try {
      const recipe = normalizeRecipe({ ...JSON.parse(readFileSync(file, 'utf8')), builtin });
      out.push(recipe);
    } catch (error) {
      problems.push({ file, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return out;
}

/**
 * 列出所有可用皮肤：内置在前，用户自建在后；同 id 时用户的覆盖内置的。
 * @returns {{skins: object[], problems: object[]}}
 */
export function listSkins(home) {
  const problems = [];
  const builtin = readRecipeDir(builtinSkinsDir(), true, problems);
  const user = readRecipeDir(userSkinsDir(home), false, problems);
  const byId = new Map();
  for (const recipe of builtin) byId.set(recipe.id, recipe);
  for (const recipe of user) byId.set(recipe.id, recipe);
  return { skins: [...byId.values()], problems };
}

/** 按 id 取一份配方；找不到返回 null。 */
export function getSkin(home, id) {
  if (!isValidSkinId(id)) return null;
  return listSkins(home).skins.find((recipe) => recipe.id === id) ?? null;
}

/** 保存用户皮肤（会先过一遍校验）。 */
export function saveUserSkin(home, rawRecipe) {
  const recipe = normalizeRecipe({ ...rawRecipe, builtin: false });
  ensureDir(userSkinsDir(home));
  writeJsonAtomic(join(userSkinsDir(home), `${recipe.id}.json`), recipe);
  return recipe;
}

/** 删除用户皮肤；内置皮肤删不掉（返回 false）。 */
export function deleteUserSkin(home, id) {
  if (!isValidSkinId(id)) return false;
  const file = join(userSkinsDir(home), `${id}.json`);
  if (!existsSync(file)) return false;
  rmSync(file);
  const config = readConfig(home);
  if (config.skin === id) writeConfig(home, { skin: null });
  return true;
}

/** 内容哈希做壁纸 id：同一张图重复导入不会占两份空间。 */
export function saveWallpaper(home, bytes, ext, name = '') {
  const clean = String(ext).toLowerCase().replace(/^\./, '');
  if (!WALLPAPER_TYPES[clean]) {
    throw new Error(`不支持的壁纸格式 .${clean}，支持：${Object.keys(WALLPAPER_TYPES).join(' / ')}`);
  }
  if (!bytes || bytes.length === 0) throw new Error('壁纸内容为空');
  if (bytes.length > MAX_WALLPAPER_BYTES) {
    throw new Error(`壁纸超过 ${Math.round(MAX_WALLPAPER_BYTES / 1024 / 1024)}MB 上限`);
  }
  const id = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  ensureDir(wallpapersDir(home));
  const file = join(wallpapersDir(home), `${id}.${clean}`);
  if (!existsSync(file)) writeFileSync(file, bytes);
  return { id, ext: clean, type: VIDEO_EXT.has(clean) ? 'video' : 'image', name: String(name).slice(0, 120) };
}

/** 按 id 找壁纸文件（id 是十六进制哈希，不可能带路径分隔符）。 */
export function findWallpaper(home, id) {
  if (!/^[a-f0-9]{8,64}$/.test(String(id))) return null;
  const dir = wallpapersDir(home);
  if (!existsSync(dir)) return null;
  for (const entry of readdirSync(dir)) {
    const [stem, ext] = [entry.slice(0, entry.lastIndexOf('.')), entry.slice(entry.lastIndexOf('.') + 1)];
    if (stem === id && WALLPAPER_TYPES[ext]) {
      return { file: join(dir, entry), ext, mime: WALLPAPER_TYPES[ext], type: VIDEO_EXT.has(ext) ? 'video' : 'image' };
    }
  }
  return null;
}

/** `.dshskin` 分享包：单个 JSON 文件，壁纸以 base64 内嵌。 */
export function exportSkin(home, id) {
  const recipe = getSkin(home, id);
  if (!recipe) throw new Error(`没有找到皮肤 ${id}`);
  const config = readConfig(home);
  const wallpaperRef = resolveWallpaper(recipe, config);
  const pack = {
    format: 'dshskin',
    version: 2,
    exportedAt: new Date().toISOString(),
    recipe: { ...recipe, builtin: false },
    params: config.skin === id ? config.params : recipe.defaults,
    wallpaper: null,
  };
  if (wallpaperRef) {
    const found = findWallpaper(home, wallpaperRef.id);
    if (found) {
      pack.wallpaper = {
        ext: found.ext,
        name: wallpaperRef.name,
        base64: readFileSync(found.file).toString('base64'),
      };
    }
  }
  return pack;
}

/** 导入 `.dshskin`：写入用户皮肤，壁纸落盘并挂到这套皮肤上。 */
export function importSkin(home, pack, { rename } = {}) {
  if (!pack || pack.format !== 'dshskin') throw new Error('不是合法的 .dshskin 分享包');
  const raw = { ...pack.recipe };
  if (rename) raw.id = rename;
  let wallpaper = null;
  if (pack.wallpaper && typeof pack.wallpaper.base64 === 'string') {
    wallpaper = saveWallpaper(
      home,
      Buffer.from(pack.wallpaper.base64, 'base64'),
      pack.wallpaper.ext,
      pack.wallpaper.name ?? '',
    );
  }
  raw.wallpaper = wallpaper;
  const recipe = saveUserSkin(home, raw);
  return { recipe, wallpaper, params: normalizeParams(pack.params ?? {}, recipe.defaults) };
}

/**
 * 删掉没有被任何皮肤引用的壁纸文件。
 *
 * "任何皮肤"包括每套配方自带的壁纸和配置里的按皮肤覆盖——只看当前生效的那张
 * 会把其他五套 DIY 皮肤的壁纸全删掉，那是把用户素材删了。
 */
export function pruneWallpapers(home) {
  const dir = wallpapersDir(home);
  if (!existsSync(dir)) return [];
  const keep = new Set();
  const config = readConfig(home);
  for (const ref of Object.values(config.wallpapers)) {
    if (ref && ref.id) keep.add(ref.id);
  }
  for (const recipe of listSkins(home).skins) {
    if (recipe.wallpaper && recipe.wallpaper.id) keep.add(recipe.wallpaper.id);
  }
  const removed = [];
  for (const entry of readdirSync(dir)) {
    const stem = entry.slice(0, entry.lastIndexOf('.'));
    if (keep.has(stem)) continue;
    rmSync(join(dir, entry));
    removed.push(entry);
  }
  return removed;
}

export { resolveWallpaper };

export { PARAM_SPEC };
