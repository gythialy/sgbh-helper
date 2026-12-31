// 空 catch 门禁：try 体超过 3 行的空 catch 必须留痕，否则失败。
//
// 规则（来自现状分析）：
//   - try 体 ≤3 行、只做读/探测、有 fallback 或 via 记录 → 允许空 catch；
//   - try 体 ≥4 行 → 一整块业务逻辑被异常吞掉，排障时只剩「没结果」，必须至少记一条日志
//     （用 warnSwallowed(site, err) 节流 WARN）。
//
// 第二条规则「静默吞异常」（USER.md 编码规范 #5：不允许吞异常）覆盖另外两类：
//   S1 catch 体是空的（try 体 ≤3 行那批，历史上放过）：异常无声无息消失；
//   S2 catch 体只有一条 `return <默认值>`：静默降级到默认值，排障时看不出走过异常分支。
// 两类的存量都记在 tools/silent-catch-swallow-baseline.json（key = 片段::catch 文本指纹#同名序数），
// 新增一处即 FAIL；要留痕就写 warnSwallowed(site, err)，要传播就 throw。
//
// 解析用 acorn（拼装产物是完整脚本，能给出准确的 try 行跨度）。存量违规记在 baseline 里，
// 门禁只拦新增；用 --update-baseline 重写 baseline，--report 看当前分布。
// 行号映射到 userscript/src/ 的片段坐标（与 build.mjs 的拼接规则一致：每片段补 LF 后顺序拼接）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'userscript', 'src');
const OUT_FILE = path.join(ROOT, 'userscript', 'sgbh-helper.src.user.js');
const BASELINE_FILE = path.join(ROOT, 'tools', 'silent-catch-baseline.json');
const SWALLOW_BASELINE_FILE = path.join(ROOT, 'tools', 'silent-catch-swallow-baseline.json');
const TRACE_RE = /warnSwallowed|logThrottleOk|Logger\s*\.|console\s*\.|\bthrow\b/;
const MAX_TRY_LINES = 3;

function fragmentIndex() {
  const names = fs.readdirSync(SRC_DIR).filter((f) => f.endsWith('.js')).sort();
  const acc = [];
  let line = 1;
  for (const n of names) {
    let t = fs.readFileSync(path.join(SRC_DIR, n), 'utf8').replace(/\r\n/g, '\n');
    if (!t.endsWith('\n')) t += '\n';
    const lines = t.split('\n').length - 1;
    acc.push({ n, from: line, to: line + lines - 1 });
    line += lines;
  }
  return acc;
}

function locate(acc, globalLine) {
  const hit = acc.find((f) => globalLine >= f.from && globalLine <= f.to);
  return hit ? hit.n + ':' + (globalLine - hit.from + 1) : '?:?';
}

function enclosingFn(src, node) {
  // 用节点文本回溯最近的 function 名，够定位即可（不依赖完整作用域树）。
  const before = src.slice(0, node.start);
  const m = [...before.matchAll(/function\s+([A-Za-z0-9_$]+)\s*\(/g)].pop();
  return m ? m[1] : '?';
}

export function scan() {
  const src = fs.readFileSync(OUT_FILE, 'utf8');
  const fragments = fragmentIndex();
  const ast = parse(src, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowReturnOutsideFunction: true });
  const violations = [];
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const c of node) walk(c); return; }
    if (node.type === 'TryStatement' && node.handler && node.handler.body.body.length === 0) {
      const span = node.block.loc.end.line - node.block.loc.start.line + 1;
      if (span > MAX_TRY_LINES) {
        const tryText = src.slice(node.block.start, node.block.end).replace(/\s+/g, ' ').trim();
        violations.push({
          fragment: locate(fragments, node.loc.start.line),
          span,
          fn: enclosingFn(src, node),
          hash: crypto.createHash('sha1').update(fragmentHashSource(node, fragments, tryText)).digest('hex').slice(0, 12),
          line: node.loc.start.line
        });
      }
    }
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'start' || k === 'end' || k === 'type') continue;
      walk(node[k]);
    }
  }
  walk(ast);
  return violations;
}

function fragmentHashSource(node, fragments, tryText) {
  return locate(fragments, node.loc.start.line).split(':')[0] + '::' + tryText;
}

// 静默吞异常扫描（S1 空 catch / S2 只有 return 默认值）。key 带「同指纹序数」：
// 在同一个片段里再写一处一模一样的 catch 会多出一个序数 → 新增即被检出。
export function scanSwallow() {
  const src = fs.readFileSync(OUT_FILE, 'utf8');
  const fragments = fragmentIndex();
  const ast = parse(src, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowReturnOutsideFunction: true });
  const rows = [];
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const c of node) walk(c); return; }
    if (node.type === 'TryStatement' && node.handler) {
      const body = node.handler.body.body;
      const span = node.block.loc.end.line - node.block.loc.start.line + 1;
      let kind = '';
      if (body.length === 0) { if (span <= MAX_TRY_LINES) kind = 'S1'; }
      else if (node.handler.param && body.length === 1 && body[0].type === 'ReturnStatement'
        && !TRACE_RE.test(src.slice(node.handler.start, node.handler.end))) kind = 'S2';
      if (kind) {
        rows.push({ kind, line: node.loc.start.line, start: node.handler.start, text: src.slice(node.handler.start, node.handler.end).replace(/\s+/g, ' ').trim() });
      }
    }
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'start' || k === 'end' || k === 'type') continue;
      walk(node[k]);
    }
  }
  walk(ast);
  rows.sort((a, b) => a.start - b.start);
  const ord = new Map();
  for (const r of rows) {
    const loc = locate(fragments, r.line);
    const base = crypto.createHash('sha1').update(loc.split(':')[0] + '::' + r.text).digest('hex').slice(0, 12);
    const n = (ord.get(base) || 0) + 1;
    ord.set(base, n);
    r.fragment = loc;
    r.fn = enclosingFn(src, { start: r.start });
    r.hash = base + '#' + n;
  }
  return rows;
}

function loadBaseline() {
  if (!fs.existsSync(BASELINE_FILE)) return [];
  return JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'));
}

function loadSwallowBaseline() {
  if (!fs.existsSync(SWALLOW_BASELINE_FILE)) return [];
  return JSON.parse(fs.readFileSync(SWALLOW_BASELINE_FILE, 'utf8'));
}

function main() {
  const mode = process.argv[2] || '';
  const violations = scan();
  const swallow = scanSwallow();
  if (mode === '--report') {
    const rows = violations.slice().sort((a, b) => b.span - a.span);
    console.log('空 catch（try 体 > ' + MAX_TRY_LINES + ' 行）共 ' + rows.length + ' 处');
    for (const r of rows) console.log(String(r.span).padStart(3) + ' 行  ' + r.fragment + '  ' + r.fn + '  [' + r.hash + ']');
    const s1 = swallow.filter((r) => r.kind === 'S1').length;
    console.log('静默吞异常共 ' + swallow.length + ' 处（S1 空 catch ' + s1 + ' / S2 只有 return ' + (swallow.length - s1) + '）');
    const byFrag = new Map();
    for (const r of swallow) byFrag.set(r.fragment.split(':')[0], (byFrag.get(r.fragment.split(':')[0]) || 0) + 1);
    for (const [f, n] of [...byFrag].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(String(n).padStart(4) + '  ' + f);
    return;
  }
  if (mode === '--update-baseline') {
    const list = violations.map((v) => v.hash).sort();
    fs.writeFileSync(BASELINE_FILE, JSON.stringify(list, null, 2) + '\n');
    console.log('[lint-silent-catch] baseline 已更新：' + list.length + ' 条 -> ' + path.relative(ROOT, BASELINE_FILE));
    return;
  }
  if (mode === '--update-swallow-baseline') {
    const list = swallow.map((v) => v.hash).sort();
    fs.writeFileSync(SWALLOW_BASELINE_FILE, JSON.stringify(list) + '\n');
    console.log('[lint-silent-catch] 静默吞异常 baseline 已更新：' + list.length + ' 条 -> ' + path.relative(ROOT, SWALLOW_BASELINE_FILE));
    return;
  }
  const base = new Set(loadBaseline());
  const current = new Set(violations.map((v) => v.hash));
  const fresh = violations.filter((v) => !base.has(v.hash));
  const stale = [...base].filter((h) => !current.has(h));
  const swallowBase = new Set(loadSwallowBaseline());
  const swallowFresh = swallow.filter((v) => !swallowBase.has(v.hash));
  let bad = false;
  if (fresh.length) {
    bad = true;
    console.error('[lint-silent-catch] FAIL: 新增 ' + fresh.length + ' 处 try 体 > ' + MAX_TRY_LINES + ' 行的空 catch（必须留日志）');
    for (const v of fresh) console.error('  ' + v.fragment + '  ' + v.fn + '  try 体 ' + v.span + ' 行  [' + v.hash + ']');
    console.error('  处理方式：catch 里加 warnSwallowed(\'<site>\', err) 或去掉整块 try；确认属存量则跑 node tools/lint-silent-catch.mjs --update-baseline');
  }
  if (swallowFresh.length) {
    bad = true;
    console.error('[lint-silent-catch] FAIL: 新增 ' + swallowFresh.length + ' 处静默吞异常（USER.md 规范 #5：不允许吞异常）');
    for (const v of swallowFresh) console.error('  ' + v.kind + '  ' + v.fragment + '  ' + v.fn + '  ' + v.text.slice(0, 100) + '  [' + v.hash + ']');
    console.error('  处理方式：catch 里写 warnSwallowed(\'<site>\', err) 留痕，或 throw 向上抛；');
    console.error('  S1 = 空 catch，S2 = catch 只有 return 默认值（静默降级）。确认属存量则跑 node tools/lint-silent-catch.mjs --update-swallow-baseline');
  }
  if (bad) process.exit(1);
  if (stale.length) {
    console.log('[lint-silent-catch] baseline 有 ' + stale.length + ' 条已消失（可 --update-baseline 更新）');
  }
  console.log('[lint-silent-catch] OK: 无新增空 catch 违规（存量 ' + violations.length + ' 处）；无新增静默吞异常（S1 空 catch / S2 return 默认值 存量 ' + swallow.length + ' 处，baseline 未扩）');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
