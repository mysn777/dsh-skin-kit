/**
 * DIY 生成器：拿一张图或一段视频，变成一套完整皮肤。
 *
 * 两件麻烦事都在这里解决：
 *  1. **体积与保真**：图片会优化尺寸；浏览器可直接播放的 mp4/webm 保留原始字节，
 *     避免桌面壁纸因转码丢色和掉帧；其他视频格式才转成 mp4。
 *  2. **配色**：只换壁纸不换配色，界面还是原来的蓝，很违和。这里从壁纸里采样出
 *     主色和最鲜艳的色，配成整套面板配色，让 UI 和壁纸是一家人。
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';

import { darken, ensureVivid, isDark, lighten, luminance, mix, readableOn, toHex } from './color.mjs';
import { PARAM_SPEC } from './skin.mjs';

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'tif', 'tiff']);
const VIDEO_EXT = new Set(['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v']);
const BROWSER_VIDEO_EXT = new Set(['mp4', 'webm']);

/** ffmpeg 在不在 PATH 上。 */
export function hasFfmpeg() {
  try {
    const probe = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return probe.status === 0;
  } catch {
    return false;
  }
}

// 不开 shell：参数直接传给 ffmpeg.exe，文件名里的空格、引号、&号都不会被解释
function runFfmpeg(args) {
  const result = spawnSync('ffmpeg', args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new Error(`ffmpeg 起不来：${result.error.message}`);
  if (result.status !== 0) {
    const stderr = result.stderr ? result.stderr.toString().split('\n').slice(-6).join('\n') : '';
    throw new Error(`ffmpeg 执行失败：\n${stderr}`);
  }
  return result.stdout;
}

/** 判断素材类型。 */
export function classify(file) {
  const ext = extname(file).slice(1).toLowerCase();
  if (IMAGE_EXT.has(ext)) return { type: 'image', ext };
  if (VIDEO_EXT.has(ext)) return { type: 'video', ext };
  throw new Error(`认不出的素材类型 .${ext}；图片支持 ${[...IMAGE_EXT].join('/')}，视频支持 ${[...VIDEO_EXT].join('/')}`);
}

/**
 * 从素材里采样像素，算出主色和最鲜艳的色。
 * 用 ffmpeg 缩到 48×48 再读原始 RGB，不需要任何图像解码库。
 *
 * 视频取多帧：只看第 1 秒那一帧很容易撞上一个灰暗的镜头，取到的强调色就是灰的。
 * 每 2 秒取一帧、最多 6 帧，横跨十几秒，鲜艳的镜头就不会被漏掉。
 */
export function samplePalette(file, kind) {
  const args = kind === 'video'
    ? ['-i', file, '-vf', 'fps=1/2,scale=48:48', '-frames:v', '6', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']
    : ['-i', file, '-vf', 'scale=48:48', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'];
  const raw = runFfmpeg(args);
  if (!raw || raw.length < 3) throw new Error('采样失败：ffmpeg 没有输出像素');

  let sum = { r: 0, g: 0, b: 0 };
  let count = 0;
  let best = null;
  let bestScore = -1;
  for (let i = 0; i + 2 < raw.length; i += 3) {
    const r = raw[i];
    const g = raw[i + 1];
    const b = raw[i + 2];
    sum.r += r;
    sum.g += g;
    sum.b += b;
    count += 1;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    // 鲜艳度 = 饱和度 × 明度，偏暗或偏灰的像素得分低
    const score = ((max - min) / 255) * (max / 255);
    if (score > bestScore) {
      bestScore = score;
      best = { r, g, b };
    }
  }
  const average = toHex({ r: sum.r / count, g: sum.g / count, b: sum.b / count });
  const vibrant = bestScore > 0.08 && best ? toHex(best) : lighten(average, 0.45);
  return { average, vibrant, vibrancy: bestScore };
}

/** 优化图片或转码浏览器不能直放的视频；返回临时文件路径。 */
export function optimize(file, kind, { maxWidth, crf = 30, quality = 3 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-skin-kit-'));
  if (kind === 'video') {
    const out = join(dir, 'wallpaper.mp4');
    runFfmpeg([
      '-y',
      '-i', file,
      '-an',
      '-vf', `scale='min(${maxWidth ?? 1280},iw)':-2,fps=24`,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', String(crf),
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      out,
    ]);
    return { file: out, ext: 'mp4', dir };
  }
  const out = join(dir, 'wallpaper.jpg');
  runFfmpeg([
    '-y',
    '-i', file,
    '-vf', `scale='min(${maxWidth ?? 2560},iw)':-2`,
    '-q:v', String(quality),
    out,
  ]);
  return { file: out, ext: 'jpg', dir };
}

/** 从采样结果推一套调色板。 */
export function derivePalette({ average, vibrant }, forcedMode) {
  const mode = forcedMode ?? (isDark(average) || luminance(average) < 0.45 ? 'dark' : 'light');
  const base = mode === 'dark' ? darken(average, 0.62) : lighten(average, 0.68);
  // 强调色是按钮和链接的颜色，必须看得见：保留采样到的色相，但给饱和度和亮度兜底，
  // 免得从一段灰蒙蒙的素材里采出一个灰色强调色，整个界面失去重点。
  const accent = ensureVivid(
    vibrant,
    mode === 'dark' ? { minSat: 0.5, minL: 0.48, maxL: 0.7 } : { minSat: 0.45, minL: 0.34, maxL: 0.5 },
  );
  const text = readableOn(base, mode === 'dark' ? ['#eef3ff', '#c9d3e6'] : ['#1b1f27', '#2f3540']);
  return { mode, base, accent, text };
}

/**
 * 文件名 → 合法皮肤 id。
 *
 * 皮肤 id 只能是小写 ASCII（它会进 URL 和文件名），但中文用户的壁纸文件名里
 * 常常一个 ASCII 字母都没有——`【哲风壁纸】云朵-傍晚-剪影.mp4` 榨不出任何字符。
 * 这时候拿原名的哈希兜底，保证每个文件拿到的 id 都不一样，不会互相覆盖。
 */
export function slugify(input) {
  const stem = basename(String(input), extname(String(input)));
  const slug = stem
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/^-+|-+$/g, '');
  if (slug.length >= 2) return slug;
  const digest = createHash('sha256').update(stem).digest('hex').slice(0, 6);
  return slug.length === 1 ? `${slug}-${digest}` : `skin-${digest}`;
}

/**
 * 主流程：素材 → { recipe, bytes, ext, report }。
 * 不写盘、不改配置，交给调用方决定，方便测试。
 */
export function buildFromMedia(file, options = {}) {
  if (!existsSync(file)) throw new Error(`找不到素材文件：${file}`);
  const { type, ext } = classify(file);
  const originalBytes = statSync(file).size;
  const preserveVideo = type === 'video' && BROWSER_VIDEO_EXT.has(ext) && options.optimizeVideo !== true;
  const report = {
    source: file,
    type,
    originalBytes,
    optimized: false,
    preserved: preserveVideo,
    ffmpeg: hasFfmpeg(),
    sampled: false,
  };

  let payloadPath = file;
  let payloadExt = ext;
  let tempDir = null;

  if (report.ffmpeg && options.optimize !== false && !preserveVideo) {
    try {
      const out = optimize(file, type, options);
      payloadPath = out.file;
      payloadExt = out.ext;
      tempDir = out.dir;
      report.optimized = true;
      report.optimizedBytes = statSync(out.file).size;
    } catch (error) {
      report.optimizeError = error.message;
    }
  }

  let palette;
  if (report.ffmpeg) {
    try {
      const sample = samplePalette(payloadPath, type);
      palette = derivePalette(sample, options.mode);
      report.sampled = true;
      report.sample = sample;
    } catch (error) {
      report.sampleError = error.message;
    }
  }
  if (!palette) {
    // 没有 ffmpeg：给一套中性深色，用户可以用 --accent 覆盖
    palette = { mode: options.mode ?? 'dark', base: '#101319', accent: '#6aa8ff', text: '#e8eefc' };
  }
  if (options.accent) palette.accent = options.accent;
  if (options.base) palette.base = options.base;

  const bytes = readFileSync(payloadPath);
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });

  const id = options.id ?? slugify(file);
  const recipe = {
    id,
    name: options.name ?? basename(file, extname(file)).slice(0, 40),
    nameEn: id,
    author: options.author ?? '本机 DIY',
    tagline: type === 'video' ? '自建 · 动态壁纸' : '自建 · 图片壁纸',
    description: `由 ${basename(file)} 生成：壁纸取自素材本身，面板配色从画面里采样得到。`,
    tags: ['diy', type],
    mode: palette.mode,
    palette: { base: palette.base, accent: palette.accent, text: palette.text },
    // 壁纸没设时的兜底背景：用同一套配色画个渐变，不至于变成纯黑
    backdrop: { kind: 'mesh', duration: 30 },
    defaults: {
      alpha: options.alpha ?? PARAM_SPEC.alpha.default,
      blur: options.blur ?? PARAM_SPEC.blur.default,
      brightness: options.brightness ?? PARAM_SPEC.brightness.default,
    },
    builtin: false,
  };

  return { recipe, bytes, ext: payloadExt, type, report };
}

/**
 * 和 buildFromMedia 同一条管线，但输入是字节而不是路径。
 *
 * GUI 上传走的是这一条：浏览器把文件 POST 上来，host 落到临时文件再跑同样的
 * 取色和必要的格式转换。mp4/webm 保留原始字节，图片和其他视频格式按同一规则处理。
 *
 * @param {Buffer} bytes 上传的原始字节
 * @param {string} ext 扩展名（不带点）
 * @param {object} options 同 buildFromMedia，另加 filename 用于取名
 */
export function buildFromBytes(bytes, ext, options = {}) {
  const clean = String(ext).toLowerCase().replace(/^\./, '');
  const dir = mkdtempSync(join(tmpdir(), 'dsh-skin-kit-in-'));
  const temp = join(dir, `source.${clean}`);
  const label = String(options.filename ?? '');
  const stem = label ? basename(label, extname(label)) : '';
  try {
    writeFileSync(temp, bytes);
    const built = buildFromMedia(temp, {
      ...options,
      id: options.id ?? slugify(label || `source.${clean}`),
      name: options.name ?? (stem === '' ? undefined : stem.slice(0, 40)),
    });
    // 报告里带上临时路径没有意义，换回用户看得懂的原始文件名
    built.report.source = options.filename ?? `source.${clean}`;
    built.recipe.description = `由 ${built.report.source} 生成：壁纸取自素材本身，面板配色从画面里采样得到。`;
    return built;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export { mix };
