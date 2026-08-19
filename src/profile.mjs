/**
 * DSH profile 接线：把插件装进 / 卸出 `<DSH_HOME>/profiles/<profile>`。
 *
 * 为什么不调 `dsh plugin add`（官方路径）：那条命令会转发给 pnpm，而绝大多数
 * DSH 桌面端用户机器上根本没有 pnpm（本机就没有）。DSH 解析 bundle 用的是
 * 从 profile 目录出发的标准 node 解析（`dsh-app-boot` 的 resolveBundleDir），
 * 所以只要 `<profile>/node_modules/<包名>/package.json` 存在就能加载。我们直接
 * 把这两件事做掉：写 profile 清单 + 物化 node_modules 目录。
 *
 * 一条硬性纪律：profile 清单里列了却解析不到的 bundle 会让 **DSH 直接启动失败**
 * （loadProfile 是 fail-loud 的）。所以写入前必备份，卸载必须两处都清干净，
 * 并且提供 doctor 把别人留下的悬空依赖也检出来。
 */

import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 本包根目录。 */
export function packageRoot() {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..');
}

/** 插件包名，和 package.json 保持一致。 */
export const PLUGIN_NAME = 'dsh-skin-kit';

/** 插件在 DSH home 里的落脚点：装一份稳定副本，避免 link 到 npx 缓存目录。 */
export const pluginDir = (home) => join(home, 'skin-kit', 'plugin');

const profilesDir = (home) => join(home, 'profiles');
export const profileDir = (home, profile) => join(profilesDir(home), profile);

/** link: 依赖写成正斜杠，和 pnpm 在 Windows 上写出来的形式一致。 */
const posix = (p) => p.replace(/\\/g, '/');

/** 列出所有已初始化的 profile（有 package.json 的目录）。 */
export function listProfiles(home) {
  const dir = profilesDir(home);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((entry) => existsSync(join(dir, entry, 'package.json')));
}

/**
 * 选默认 profile：桌面端优先（用户说"桌面皮肤"多半指它），其次 web。
 */
export function defaultProfile(home) {
  const profiles = listProfiles(home);
  for (const preferred of ['desktop', 'web']) {
    if (profiles.includes(preferred)) return preferred;
  }
  return profiles[0] ?? null;
}

export function readManifest(home, profile) {
  const file = join(profileDir(home, profile), 'package.json');
  if (!existsSync(file)) throw new Error(`profile ${profile} 不存在（找不到 ${file}）`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** 备份并原子写回 profile 清单；只保留最近 3 份备份。 */
export function writeManifest(home, profile, manifest) {
  const dir = profileDir(home, profile);
  const file = join(dir, 'package.json');
  if (existsSync(file)) {
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const backup = join(dir, `package.json.skin-kit-${stamp}.bak`);
    if (!existsSync(backup)) writeFileSync(backup, readFileSync(file));
    pruneBackups(dir);
  }
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  renameSync(tmp, file);
  return file;
}

function pruneBackups(dir, keep = 3) {
  const backups = readdirSync(dir)
    .filter((entry) => /^package\.json\.skin-kit-\d+\.bak$/.test(entry))
    .sort();
  while (backups.length > keep) {
    const victim = backups.shift();
    try {
      rmSync(join(dir, victim));
    } catch {
      /* 备份删不掉不影响主流程 */
    }
  }
}

/** 复制一份插件到 DSH home（排除 node_modules / .git / 测试）。 */
export function stagePlugin(home, sourceRoot = packageRoot()) {
  const target = pluginDir(home);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(dirname(target), { recursive: true });
  cpSync(sourceRoot, target, {
    recursive: true,
    filter: (src) => {
      const name = src.slice(sourceRoot.length + 1).split(/[\\/]/)[0];
      if (name === '') return true;
      return !['node_modules', '.git', 'test', '.github', 'tmp'].includes(name);
    },
  });
  return target;
}

/**
 * 在 `<profile>/node_modules/<name>` 放一个指向真实目录的入口。
 * 优先 junction / symlink（Windows 上 junction 不需要管理员权限），
 * 失败就整目录复制——宁可多占几百 KB，也不能让接线失败。
 */
export function materialize(home, profile, name, targetDir) {
  const nm = join(profileDir(home, profile), 'node_modules');
  mkdirSync(nm, { recursive: true });
  const link = join(nm, name);
  rmSync(link, { recursive: true, force: true });
  try {
    symlinkSync(targetDir, link, process.platform === 'win32' ? 'junction' : 'dir');
    return { kind: 'link', path: link };
  } catch {
    cpSync(targetDir, link, { recursive: true });
    return { kind: 'copy', path: link };
  }
}

/** 判断一个包能否从 profile 解析到（DSH 加载 bundle 用的就是这个语义）。 */
export function resolvable(home, profile, name) {
  const file = join(profileDir(home, profile), 'node_modules', ...name.split('/'), 'package.json');
  return existsSync(file);
}

/**
 * 装插件：写清单（dependencies + dsh.profile.bundles）+ 物化 node_modules。
 * @returns {{profile:string, manifestPath:string, dir:string, link:object, alreadyInstalled:boolean}}
 */
export function installPlugin(home, profile, { sourceRoot, dryRun = false } = {}) {
  const manifest = readManifest(home, profile);
  const already =
    Boolean(manifest.dependencies?.[PLUGIN_NAME]) && (manifest.dsh?.profile?.bundles ?? []).includes(PLUGIN_NAME);

  if (dryRun) return { profile, manifestPath: null, dir: pluginDir(home), link: null, alreadyInstalled: already, dryRun: true };

  const dir = stagePlugin(home, sourceRoot);
  const next = structuredClone(manifest);
  next.dependencies = { ...(next.dependencies ?? {}), [PLUGIN_NAME]: `link:${posix(dir)}` };
  const bundles = [...(next.dsh?.profile?.bundles ?? [])];
  if (!bundles.includes(PLUGIN_NAME)) bundles.push(PLUGIN_NAME);
  next.dsh = { ...(next.dsh ?? {}), profile: { ...(next.dsh?.profile ?? {}), bundles } };
  const manifestPath = writeManifest(home, profile, next);
  const link = materialize(home, profile, PLUGIN_NAME, dir);
  return { profile, manifestPath, dir, link, alreadyInstalled: already };
}

/** 卸插件：清单两处都删干净，再删 node_modules 入口。 */
export function uninstallPlugin(home, profile, { keepData = true } = {}) {
  const manifest = readManifest(home, profile);
  const next = structuredClone(manifest);
  let changed = false;
  if (next.dependencies && PLUGIN_NAME in next.dependencies) {
    delete next.dependencies[PLUGIN_NAME];
    changed = true;
  }
  const bundles = next.dsh?.profile?.bundles ?? [];
  if (bundles.includes(PLUGIN_NAME)) {
    next.dsh.profile.bundles = bundles.filter((entry) => entry !== PLUGIN_NAME);
    changed = true;
  }
  if (changed) writeManifest(home, profile, next);
  const link = join(profileDir(home, profile), 'node_modules', PLUGIN_NAME);
  const removedLink = existsSync(link) || isDangling(link);
  rmSync(link, { recursive: true, force: true });
  if (!keepData) rmSync(join(home, 'skin-kit'), { recursive: true, force: true });
  else rmSync(pluginDir(home), { recursive: true, force: true });
  return { profile, changed, removedLink };
}

/** 悬空软链：lstat 有、stat 没有。这正是 A10 那次让 DSH 起不来的形态。 */
function isDangling(path) {
  try {
    lstatSync(path);
    return !existsSync(path);
  } catch {
    return false;
  }
}

/**
 * 体检一个 profile：找出会让 DSH 启动失败的条目。
 *
 * `@deepseek-ai/*` 是 DSH 自带的 in-box bundle，从安装目录解析而不是 profile，
 * 所以不参与判定。
 */
export function doctorProfile(home, profile) {
  const dir = profileDir(home, profile);
  const manifest = readManifest(home, profile);
  const bundles = manifest.dsh?.profile?.bundles ?? [];
  const dependencies = manifest.dependencies ?? {};
  const issues = [];

  for (const name of bundles) {
    if (name.startsWith('@deepseek-ai/')) continue;
    if (!resolvable(home, profile, name)) {
      issues.push({
        kind: 'unresolvable-bundle',
        name,
        fatal: true,
        detail: `profile 里列了 bundle ${name}，但 ${join(dir, 'node_modules', name)} 解析不到；DSH 启动时会直接失败`,
      });
    }
  }

  for (const [name, spec] of Object.entries(dependencies)) {
    if (typeof spec === 'string' && spec.startsWith('link:')) {
      const target = spec.slice('link:'.length);
      if (!existsSync(target)) {
        issues.push({
          kind: 'dangling-link',
          name,
          fatal: bundles.includes(name),
          detail: `依赖 ${name} 指向 ${target}，该路径已不存在`,
        });
      }
    }
    const link = join(dir, 'node_modules', name);
    if (isDangling(link)) {
      issues.push({
        kind: 'dangling-symlink',
        name,
        fatal: bundles.includes(name),
        detail: `${link} 是断掉的软链`,
      });
    }
  }

  return { profile, dir, bundles, issues };
}

/** 按体检结果修复：把出问题的名字从 bundles 和 dependencies 里摘掉。 */
export function fixProfile(home, profile, report = doctorProfile(home, profile)) {
  const broken = [...new Set(report.issues.map((issue) => issue.name))];
  if (broken.length === 0) return { profile, removed: [], changed: false };
  const manifest = readManifest(home, profile);
  const next = structuredClone(manifest);
  const removed = [];
  for (const name of broken) {
    if (next.dependencies && name in next.dependencies) {
      delete next.dependencies[name];
      removed.push(name);
    }
    const bundles = next.dsh?.profile?.bundles ?? [];
    if (bundles.includes(name)) {
      next.dsh.profile.bundles = bundles.filter((entry) => entry !== name);
      if (!removed.includes(name)) removed.push(name);
    }
    const link = join(profileDir(home, profile), 'node_modules', name);
    if (isDangling(link)) rmSync(link, { recursive: true, force: true });
  }
  if (removed.length > 0) writeManifest(home, profile, next);
  return { profile, removed, changed: removed.length > 0 };
}
