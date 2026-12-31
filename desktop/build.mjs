#!/usr/bin/env node
// Electron 桌面应用打包：macOS / Windows / Linux。
//
// 用法（仓库根目录，先 npm install）：
//   node userscript/build.mjs --dist        # 先产出要注入的 userscript
//   node desktop/build.mjs                  # 当前平台 + 当前架构
//   node desktop/build.mjs --platform win32 --arch x64
//   node desktop/build.mjs --platform darwin --arch arm64,x64
//
// 产物（desktop/dist/）：
//   darwin → SGBH-darwin-<arch>/SGBH.app（在本机 macOS 上才做 ad-hoc 签名）
//   win32  → SGBH-win32-<arch>/SGBH.exe
//   linux  → SGBH-linux-<arch>/SGBH
//
// Electron 支持跨平台打包（下载对应平台的 Electron 预编译包），不需要目标平台工具链。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';
import { extractFile } from '@electron/asar';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const DIST = path.join(HERE, 'dist');
const APP_DIR = path.join(HERE, 'electron');
const SCRIPT = path.join(ROOT, 'userscript', 'sgbh-helper.user.js');
const META = path.join(ROOT, 'userscript', 'src', '00-meta-head.js');
const ICON_DIR = path.join(HERE, 'icons');
const PRELOAD = path.join(APP_DIR, 'preload.generated.cjs');
const LINUX_ICON = path.join(APP_DIR, 'icon.png');

const PLATFORM_ICON = {
  darwin: path.join(ICON_DIR, 'sgbh.icns'),
  win32: path.join(ICON_DIR, 'sgbh.ico'),
  linux: path.join(ICON_DIR, 'sgbh.png')
};
const PLATFORMS = Object.keys(PLATFORM_ICON);
const ARCHS = ['x64', 'arm64', 'ia32', 'armv7l', 'universal'];

function fail(msg) {
  console.error('[desktop] FAIL: ' + msg);
  process.exit(1);
}

function versionOf() {
  const m = /@version\s+(\S+)/.exec(fs.readFileSync(META, 'utf8'));
  if (!m) fail('@version not found in ' + path.relative(ROOT, META));
  return m[1];
}

function sizeOf(p) {
  const st = fs.lstatSync(p);
  if (st.isSymbolicLink()) return 0;
  if (!st.isDirectory()) return st.size;
  return fs.readdirSync(p).reduce((sum, name) => sum + sizeOf(path.join(p, name)), 0);
}

function parseArgs(argv) {
  const out = { platform: process.platform, arch: [process.arch] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = () => {
      const eq = a.indexOf('=');
      if (eq !== -1) return a.slice(eq + 1);
      if (i + 1 >= argv.length) fail(a + ' 缺少参数');
      return argv[++i];
    };
    if (a === '--help' || a === '-h') {
      console.log('用法: node desktop/build.mjs [--platform darwin|win32|linux] [--arch x64,arm64]');
      process.exit(0);
    } else if (a === '--platform' || a.startsWith('--platform=')) out.platform = take();
    else if (a === '--arch' || a.startsWith('--arch=')) out.arch = take().split(',');
    else fail('未知参数 ' + a);
  }
  if (!PLATFORMS.includes(out.platform)) fail('不支持的 platform ' + out.platform);
  for (const a of out.arch) if (!ARCHS.includes(a)) fail('不支持的 arch ' + a);
  if (out.platform === 'darwin' && out.arch.includes('ia32')) fail('darwin 没有 ia32 产物');
  if (out.platform === 'win32' && out.arch.includes('armv7l')) fail('win32 没有 armv7l 产物');
  return out;
}

function bundledPreload(appPath) {
  const asarPath = path.join(appPath, 'Contents', 'Resources', 'app.asar');
  const flat = path.join(appPath, 'resources', 'app.asar');
  const archive = fs.existsSync(asarPath) ? asarPath : flat;
  if (!fs.existsSync(archive)) return null;
  return extractFile(archive, 'preload.generated.cjs');
}

function signDarwin(appPath) {
  const sign = spawnSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { encoding: 'utf8' });
  if (sign.status !== 0) fail('codesign 失败：' + (sign.stderr || sign.stdout).trim());
  const verify = spawnSync('codesign', ['--verify', '--deep', '--strict', appPath], { encoding: 'utf8' });
  if (verify.status !== 0) fail('codesign 校验失败：' + (verify.stderr || '').trim());
}

async function buildOne(target, version, preloadBytes) {
  const { platform, arch } = target;
  const icon = PLATFORM_ICON[platform];
  if (!fs.existsSync(icon)) fail('缺少图标 ' + path.relative(ROOT, icon));

  const dirs = await packager({
    dir: APP_DIR,
    name: 'SGBH',
    platform,
    arch,
    out: DIST,
    overwrite: true,
    asar: true,
    icon,
    appVersion: version,
    appBundleId: 'com.sgbh.desktop',
    appCategoryType: 'public.app-category.utilities',
    win32metadata: {
      CompanyName: 'SGBH',
      FileDescription: 'SGBH',
      ProductName: 'SGBH',
      InternalName: 'SGBH',
      OriginalFilename: 'SGBH.exe'
    },
    ignore: [/^\/node_modules($|\/)/, /^\/package-lock\.json$/],
    prune: false
  });
  const outDir = dirs[0];
  if (!outDir || !fs.existsSync(outDir)) fail('packager 没有产出 ' + platform + '/' + arch);

  const appPath = path.join(outDir, platform === 'darwin' ? 'SGBH.app' : platform === 'win32' ? 'SGBH.exe' : 'SGBH');
  if (!fs.existsSync(appPath)) fail('产物里找不到 ' + path.basename(appPath) + '（' + path.relative(ROOT, outDir) + '）');

  const packed = bundledPreload(platform === 'darwin' ? appPath : outDir);
  if (!packed) fail('产物里找不到 app.asar / preload.generated.cjs');
  if (Buffer.compare(Buffer.from(packed), preloadBytes) !== 0) fail('产物里的 preload 与 userscript 源不一致');

  if (platform === 'darwin') {
    if (process.platform === 'darwin') signDarwin(appPath);
    else console.log('[desktop] warn: 非 macOS 主机，跳过 ad-hoc 签名（' + path.relative(ROOT, appPath) + '）');
  }

  const kb = (sizeOf(outDir) / 1024).toFixed(0);
  console.log(`[desktop] OK: ${path.relative(ROOT, outDir)}（${kb} KB）· version ${version} · ${platform}/${arch}`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(SCRIPT)) fail('缺少 ' + path.relative(ROOT, SCRIPT) + '，先跑 node userscript/build.mjs --dist');
  if (!fs.existsSync(path.join(ROOT, 'node_modules', 'electron', 'path.txt'))) {
    fail('Electron 二进制未下载：在仓库根 npm install（根 postinstall 会跑 node node_modules/electron/install.js）；已 install 过则补跑该命令');
  }
  const version = versionOf();

  // preload 与页面同世界执行：直接拼 userscript 原文，避开页面 CSP 对 eval 的限制。
  const preloadBytes = Buffer.from('// generated by desktop/build.mjs — do not edit\n' + fs.readFileSync(SCRIPT, 'utf8'));
  fs.writeFileSync(PRELOAD, preloadBytes);
  // Linux 的 BrowserWindow 图标（Windows 用 exe 内嵌图标，macOS 用 .icns）。
  fs.copyFileSync(path.join(ICON_DIR, 'sgbh.png'), LINUX_ICON);

  for (const arch of opts.arch) await buildOne({ platform: opts.platform, arch }, version, preloadBytes);
}

main().catch((err) => fail(String((err && err.stack) || err)));
