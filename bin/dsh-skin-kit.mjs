#!/usr/bin/env node
/**
 * dsh-skin-kit 命令行。
 *
 * 一条命令装好，之后基本都在 DSH 设置里的「皮肤工坊」点；命令行留给
 * 不想开界面、要脚本化、或者要排故障的场合。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { buildFromMedia, hasFfmpeg } from '../src/diy.mjs';
import { PARAM_SPEC, clampParam, normalizeParams, resolveWallpaper } from '../src/skin.mjs';
import {
  PLUGIN_NAME,
  defaultProfile,
  doctorProfile,
  fixProfile,
  installPlugin,
  listProfiles,
  resolvable,
  uninstallPlugin,
} from '../src/profile.mjs';
import {
  exportSkin,
  getSkin,
  importSkin,
  listSkins,
  pruneWallpapers,
  readConfig,
  resolveHome,
  saveUserSkin,
  saveWallpaper,
  writeConfig,
} from '../src/store.mjs';

// ---------------------------------------------------------------------------
// 输出
// ---------------------------------------------------------------------------

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, text) => (useColor ? `[${code}m${text}[0m` : text);
const bold = (t) => paint('1', t);
const dim = (t) => paint('2', t);
const green = (t) => paint('32', t);
const yellow = (t) => paint('33', t);
const red = (t) => paint('31', t);
const cyan = (t) => paint('36', t);

const say = (...args) => console.log(...args);
const ok = (text) => say(`${green('✓')} ${text}`);
const warn = (text) => say(`${yellow('!')} ${text}`);

class CliError extends Error {}

// ---------------------------------------------------------------------------
// 参数解析（不依赖任何库）
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq > 0) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) flags[key] = true;
        else {
          flags[key] = next;
          i += 1;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { positional, flags };
}

const HELP = `
${bold('dsh-skin-kit')} — DeepSeek Harness 皮肤工具箱

${bold('用法')}
  dsh-skin-kit <命令> [参数]

${bold('装/卸')}
  install [--profile <名>]        把插件装进 DSH profile（默认 desktop，其次 web）
  uninstall [--profile <名>] [--purge]
                                 卸掉插件；--purge 连皮肤和壁纸数据一起删
  doctor [--fix]                 体检所有 profile，找出会让 DSH 起不来的悬空依赖

${bold('用')}
  list                           列出所有皮肤和当前状态
  use <皮肤id|none>              换皮肤（none = 关掉皮肤，恢复 DSH 原样）
  set <参数>=<值> ...            调参数：alpha / blur / brightness
  show                           打印当前配置

${bold('DIY')}
  diy <图片或视频> [选项]         把自己的素材变成一套皮肤
      --name <中文名>  --id <英文id>  --accent #RRGGBB  --base #RRGGBB
      --mode dark|light  --no-optimize  --no-activate
      --alpha <0-1>  --blur <0-40>  --brightness <0.2-1.6>

${bold('分享')}
  export [<皮肤id>] [--out <文件>]   导出 .dshskin（默认导出当前皮肤）
  import <文件.dshskin> [--no-activate] [--rename <新id>]
  prune                              删掉没人引用的壁纸文件

${bold('通用')}
  --home <路径>                  指定 DSH home（默认 $DSH_HOME 或 ~/.dsh）
  --json                         机器可读输出

${dim('装完需要重启一次 DSH；之后换皮肤、调参数都在设置 →「皮肤工坊」里点，不用再重启。')}
`;

// ---------------------------------------------------------------------------
// 命令
// ---------------------------------------------------------------------------

function pickProfile(home, flags) {
  const profiles = listProfiles(home);
  if (profiles.length === 0) {
    throw new CliError(`${home} 下没有找到任何 DSH profile。确认 DSH 至少启动过一次，或用 --home 指定正确路径。`);
  }
  if (flags.profile) {
    if (!profiles.includes(flags.profile)) {
      throw new CliError(`profile ${flags.profile} 不存在。可用：${profiles.join(' / ')}`);
    }
    return flags.profile;
  }
  return defaultProfile(home);
}

function cmdInstall(home, flags) {
  const profile = pickProfile(home, flags);
  const result = installPlugin(home, profile, { dryRun: flags['dry-run'] === true });
  if (result.dryRun) {
    say(`将把 ${PLUGIN_NAME} 装进 profile ${bold(profile)}（${result.alreadyInstalled ? '已装过，会覆盖' : '新装'}）`);
    return result;
  }
  ok(`已装进 profile ${bold(profile)}`);
  say(`  插件副本：${dim(result.dir)}`);
  say(`  node_modules 入口：${dim(`${result.link.kind === 'link' ? '软链' : '复制'} → ${result.link.path}`)}`);
  say('');
  say(`${cyan('下一步')}：重启一次 DSH，然后打开 设置 →「皮肤工坊」。`);
  say(dim('也可以直接命令行选一套：dsh-skin-kit use fuji-night'));
  return result;
}

function cmdUninstall(home, flags) {
  const profile = pickProfile(home, flags);
  const result = uninstallPlugin(home, profile, { keepData: flags.purge !== true });
  ok(`已从 profile ${bold(profile)} 卸载${flags.purge === true ? '（皮肤和壁纸数据一并删除）' : '（皮肤和壁纸数据保留）'}`);
  if (!result.changed) warn('profile 清单里本来就没有这个插件');
  say(dim('重启 DSH 后界面恢复原样。'));
  return result;
}

function cmdDoctor(home, flags) {
  const profiles = listProfiles(home);
  if (profiles.length === 0) throw new CliError(`${home} 下没有找到任何 DSH profile`);
  const reports = profiles.map((profile) => doctorProfile(home, profile));
  let fatal = 0;
  for (const report of reports) {
    const bad = report.issues;
    if (bad.length === 0) {
      ok(`profile ${bold(report.profile)}：${report.bundles.length} 个 bundle，全部正常`);
      continue;
    }
    say(`${red('✗')} profile ${bold(report.profile)}：${bad.length} 处问题`);
    for (const issue of bad) {
      fatal += issue.fatal ? 1 : 0;
      say(`   ${issue.fatal ? red('[会导致启动失败]') : yellow('[warning]')} ${issue.name} — ${issue.detail}`);
    }
  }
  if (flags.fix === true) {
    for (const report of reports) {
      const fixed = fixProfile(home, report.profile, report);
      if (fixed.changed) ok(`已修复 profile ${bold(report.profile)}：移除 ${fixed.removed.join(' / ')}`);
    }
    say(dim('修复前的 profile 清单已备份为 package.json.skin-kit-<时间>.bak'));
  } else if (fatal > 0) {
    say('');
    warn(`有 ${fatal} 处会让 DSH 启动失败。加 --fix 自动摘掉这些条目。`);
  }
  return reports;
}

function cmdList(home, flags) {
  const config = readConfig(home);
  const { skins, problems } = listSkins(home);
  if (flags.json) return { config, skins, problems };
  say(bold('可用皮肤'));
  for (const skin of skins) {
    const active = skin.id === config.skin;
    const mark = active ? green('●') : dim('○');
    const kind = skin.builtin ? dim('内置') : cyan('自建');
    say(`  ${mark} ${bold(skin.id.padEnd(16))} ${skin.name.padEnd(8)} ${kind}  ${dim(skin.tagline)}`);
  }
  say('');
  say(`${bold('当前')}：${config.skin ? green(config.skin) : dim('未启用皮肤')}`);
  say(
    `${bold('参数')}：透明度 ${Math.round(config.params.alpha * 100)}% · 模糊 ${config.params.blur}px · 亮度 ${Math.round(
      config.params.brightness * 100,
    )}%`,
  );
  const withWallpaper = skins.filter((skin) => resolveWallpaper(skin, config));
  if (withWallpaper.length > 0) {
    say(`${bold('带壁纸')}：${withWallpaper.map((skin) => skin.id).join(' / ')}`);
  }
  for (const problem of problems) warn(`${problem.file}：${problem.error}`);
  const profiles = listProfiles(home);
  const wired = profiles.filter((profile) => resolvable(home, profile, PLUGIN_NAME));
  say(
    `${bold('接线')}：${wired.length > 0 ? green(wired.join(' / ')) : red('还没装进任何 profile，先跑 dsh-skin-kit install')}`,
  );
  return { config, skins };
}

function cmdUse(home, flags, args) {
  const id = args[0];
  if (!id) throw new CliError('用法：dsh-skin-kit use <皮肤id|none>');
  if (id === 'none' || id === 'off') {
    const config = writeConfig(home, { skin: null });
    ok('已关闭皮肤，DSH 恢复原样');
    return config;
  }
  const recipe = getSkin(home, id);
  if (!recipe) {
    const { skins } = listSkins(home);
    throw new CliError(`没有找到皮肤 ${id}。可用：${skins.map((s) => s.id).join(' / ')}`);
  }
  const config = writeConfig(home, { skin: id, params: recipe.defaults });
  ok(`已切换到 ${bold(recipe.name)}（${id}）`);
  say(dim('DSH 里几秒内生效；如果开着设置面板会立刻刷新。'));
  return config;
}

function cmdSet(home, flags, args) {
  if (args.length === 0) {
    throw new CliError(`用法：dsh-skin-kit set alpha=0.6 blur=12 brightness=0.9\n可调：${Object.keys(PARAM_SPEC).join(' / ')}`);
  }
  const current = readConfig(home);
  const patch = {};
  for (const pair of args) {
    const [key, raw] = pair.split('=');
    if (!PARAM_SPEC[key]) throw new CliError(`未知参数 ${key}，可调：${Object.keys(PARAM_SPEC).join(' / ')}`);
    patch[key] = clampParam(key, Number(raw));
  }
  const params = normalizeParams(patch, current.params);
  const config = writeConfig(home, { params });
  ok(
    `参数已更新：透明度 ${Math.round(config.params.alpha * 100)}% · 模糊 ${config.params.blur}px · 亮度 ${Math.round(
      config.params.brightness * 100,
    )}%`,
  );
  return config;
}

function cmdShow(home, flags) {
  const config = readConfig(home);
  if (flags.json) return config;
  say(JSON.stringify(config, null, 2));
  return config;
}

function cmdDiy(home, flags, args) {
  const file = args[0];
  if (!file) throw new CliError('用法：dsh-skin-kit diy <图片或视频> [--name 名字] [--accent #RRGGBB]');
  const source = resolve(process.cwd(), file);
  if (!hasFfmpeg()) {
    warn('没有检测到 ffmpeg：跳过图片优化和取色，配色会用一套中性深色（可以用 --accent 指定强调色）。');
  }
  const built = buildFromMedia(source, {
    id: typeof flags.id === 'string' ? flags.id : undefined,
    name: typeof flags.name === 'string' ? flags.name : undefined,
    accent: typeof flags.accent === 'string' ? flags.accent : undefined,
    base: typeof flags.base === 'string' ? flags.base : undefined,
    mode: flags.mode === 'light' || flags.mode === 'dark' ? flags.mode : undefined,
    optimize: flags.optimize !== false && flags['no-optimize'] !== true,
    alpha: flags.alpha === undefined ? undefined : Number(flags.alpha),
    blur: flags.blur === undefined ? undefined : Number(flags.blur),
    brightness: flags.brightness === undefined ? undefined : Number(flags.brightness),
  });

  const wallpaper = saveWallpaper(home, built.bytes, built.ext, built.report.source.split(/[\\/]/).pop());
  // 壁纸挂在这套皮肤自己身上：再 diy 一个别的素材不会把这张顶掉，
  // 皮肤库里两张卡各自带各自的壁纸，切来切去都对。
  const recipe = saveUserSkin(home, { ...built.recipe, wallpaper });
  const activate = flags['no-activate'] !== true;
  const config = activate ? writeConfig(home, { skin: recipe.id, params: recipe.defaults }) : readConfig(home);

  const mb = (n) => `${(n / 1024 / 1024).toFixed(2)}MB`;
  ok(`已生成皮肤 ${bold(recipe.name)}（${recipe.id}）`);
  if (built.report.preserved && built.report.type === 'video') {
    say(`  视频：${green('保留原始画质')}（未转码，仅取色）`);
  } else if (built.report.optimized) {
    say(`  压缩：${mb(built.report.originalBytes)} → ${green(mb(built.report.optimizedBytes))}`);
  } else if (built.report.optimizeError) {
    warn(`  压缩失败，用了原文件：${built.report.optimizeError}`);
  }
  if (built.report.sampled) {
    say(`  取色：底色 ${built.recipe.palette.base} · 强调色 ${built.recipe.palette.accent} · ${built.recipe.mode === 'dark' ? '深色' : '浅色'}模式`);
  }
  say(`  壁纸：${dim(wallpaper.id)}.${wallpaper.ext}`);
  if (activate) say(`  ${cyan('已设为当前皮肤')}，DSH 里几秒内生效`);
  return { recipe, wallpaper, config };
}

function cmdExport(home, flags, args) {
  const config = readConfig(home);
  const id = args[0] ?? config.skin;
  if (!id) throw new CliError('当前没有启用皮肤，请指定要导出的皮肤 id');
  const pack = exportSkin(home, id);
  const out = typeof flags.out === 'string' ? resolve(process.cwd(), flags.out) : resolve(process.cwd(), `${id}.dshskin`);
  writeFileSync(out, `${JSON.stringify(pack, null, 2)}\n`, 'utf8');
  const size = Buffer.byteLength(JSON.stringify(pack));
  ok(`已导出 ${bold(out)}（${(size / 1024).toFixed(0)}KB${pack.wallpaper ? '，含壁纸' : ''}）`);
  return { out, pack };
}

function cmdImport(home, flags, args) {
  const file = args[0];
  if (!file) throw new CliError('用法：dsh-skin-kit import <文件.dshskin>');
  const pack = JSON.parse(readFileSync(resolve(process.cwd(), file), 'utf8'));
  const result = importSkin(home, pack, { rename: typeof flags.rename === 'string' ? flags.rename : undefined });
  if (flags['no-activate'] !== true) {
    writeConfig(home, { skin: result.recipe.id, params: result.params, wallpaper: result.wallpaper ?? null });
  }
  ok(`已导入 ${bold(result.recipe.name)}（${result.recipe.id}）${result.wallpaper ? '，壁纸已落盘' : ''}`);
  return result;
}

function cmdPrune(home) {
  const removed = pruneWallpapers(home);
  ok(removed.length === 0 ? '没有需要清理的壁纸' : `已清理 ${removed.length} 个壁纸文件`);
  return removed;
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

const COMMANDS = {
  install: cmdInstall,
  uninstall: cmdUninstall,
  doctor: cmdDoctor,
  list: cmdList,
  ls: cmdList,
  use: cmdUse,
  set: cmdSet,
  show: cmdShow,
  diy: cmdDiy,
  export: cmdExport,
  import: cmdImport,
  prune: cmdPrune,
};

function main(argv) {
  const { positional, flags } = parseArgs(argv);
  const command = positional[0];
  if (!command || flags.help === true || command === 'help') {
    say(HELP);
    return 0;
  }
  const run = COMMANDS[command];
  if (!run) {
    say(`${red('未知命令')} ${command}`);
    say(HELP);
    return 1;
  }
  const home = resolveHome(typeof flags.home === 'string' ? resolve(flags.home) : undefined);
  const result = run(home, flags, positional.slice(1));
  if (flags.json === true && result !== undefined) say(JSON.stringify(result, null, 2));
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  if (error instanceof CliError) {
    console.error(`${red('✗')} ${error.message}`);
  } else {
    console.error(`${red('✗')} ${error && error.stack ? error.stack : error}`);
  }
  process.exitCode = 1;
}
