// 热路径片段禁用同步布局 / DOM 解析 API 的文本扫描。
//
// 这些 API（整棵 DOM 解析、选择器查询、强制布局读取、样式计算）单次开销不大，但每拍都会跑一次的
// 片段里累积起来会占满 TICK_MAX_MS，把整个调度拍拖过预算。oxlint 没有 no-restricted-syntax，
// 且片段不完整（如 53-session-launch-sweep.js 结尾是 `return {`，无法单独解析），
// 因此这里按片段文本扫描，只覆盖当前 0 命中的热路径片段。
//
// 例外：50-session-core.js 的 diagSnapshot 要读布局尺寸做签名缓存，是有意的布局读取，
// 由 diagSnapshotLight 挡在 tick 外，不在本名单内。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'userscript', 'src');

export const HOT_PREFIX_FILES = [
  '14-scheduler.js',
  '41-mobcamp-reply-peek.js',
  '41b-mobcamp-camp-peek-camera.js',
  '42-mobcamp-confirm.js',
  '42-mobcamp-peek-session.js',
  '43-mobcamp-attack.js',
  '52-session-join.js',
  '52b-session-treasure-auto.js',
  '52c-session-lvbu-weak.js',
  '52d-session-setout-reply.js',
  '52e-session-summon-rally.js',
  '52f-session-summon-proto.js',
  '53-session-launch-sweep.js'
];

export const BANNED = [
  { re: /\binnerHTML\b/, label: 'innerHTML 赋值会整棵解析 DOM' },
  { re: /\bquerySelector(All)?\s*\(/, label: 'querySelector/querySelectorAll 同步查询 DOM' },
  { re: /\bgetBoundingClientRect\s*\(/, label: 'getBoundingClientRect 强制同步布局' },
  { re: /\bgetComputedStyle\s*\(/, label: 'getComputedStyle 强制样式计算' },
  {
    re: /\b(offsetHeight|offsetWidth|clientHeight|clientWidth|scrollHeight|scrollTop|scrollLeft)\b/,
    label: '布局属性读取强制同步布局'
  }
];

function isCommentLine(text) {
  const t = text.trim();
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*');
}

export function scanHotPath() {
  const hits = [];
  for (const file of HOT_PREFIX_FILES) {
    const full = path.join(SRC_DIR, file);
    if (!fs.existsSync(full)) {
      hits.push({ file, line: 0, text: '', label: '片段不存在（名单已过期）' });
      continue;
    }
    const lines = fs.readFileSync(full, 'utf8').split('\n');
    lines.forEach((text, i) => {
      if (isCommentLine(text)) return;
      for (const b of BANNED) {
        if (b.re.test(text)) hits.push({ file, line: i + 1, text: text.trim(), label: b.label });
      }
    });
  }
  return hits;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const hits = scanHotPath();
  if (hits.length) {
    console.error('[lint-hotpath] FAIL: 热路径片段出现禁用 API（' + hits.length + ' 处）');
    for (const h of hits) console.error('  ' + h.file + ':' + h.line + '  ' + h.label + '\n    ' + h.text);
    process.exit(1);
  }
  console.log('[lint-hotpath] OK: ' + HOT_PREFIX_FILES.length + ' 个热路径片段无禁用 API');
}
