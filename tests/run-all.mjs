import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const TEST_DIR = fileURLToPath(new URL('.', import.meta.url));
const files = [
  'test-core-ui.mjs',
  'test-rally.mjs',
  'test-caravan.mjs',
  'test-sweep-bounds.mjs',
  'test-mobcamp.mjs',
  'test-scheduler.mjs',
  'test-scheduler-perf.mjs',
  'test-msgbus.mjs',
  'test-chat-at.mjs',
  'test-lvbu-plan.mjs',
  'test-summon-rally.mjs',
  'test-config-io.mjs',
  'test-net-latency.mjs',
  'test-quick-gather.mjs',
  'test-treasure-wheel.mjs',
  'test-server-compare.mjs',
  'test-swallow-log.mjs',
  'test-disclaimer.mjs'
];

// 从子测试输出里取最后一行汇总；没有汇总行就是 NO RESULT。
// 判定单独成函数：没有结果行 = 没跑出结论，绝不能当通过。
export function summarize(out) {
  const line = String(out || '').split('\n').filter((l) => /部分结果/.test(l)).pop() || 'NO RESULT';
  return { line: line.trim(), bad: (line === 'NO RESULT' || /FAIL [1-9]/.test(line)) };
}

// 各测试在独立进程里跑、互不共享状态，并行执行；输出按 files 顺序打印，结果可复现。
function runOne(f) {
  return new Promise((resolve) => {
    execFile(process.execPath, [f], { cwd: TEST_DIR, encoding: 'utf8' }, (err, stdout, stderr) => {
      resolve({ f, out: (stdout || '') + (stderr || '') });
    });
  });
}

async function main() {
  const results = await Promise.all(files.map(runOne));
  let bad = 0;
  for (const { f, out } of results) {
    const r = summarize(out);
    console.log(f.padEnd(24) + ' ' + r.line);
    if (r.bad) { bad++; console.log(out.split('\n').filter((l) => /FAIL|错误|Error/.test(l)).slice(0, 20).join('\n')); }
  }
  process.exit(bad ? 1 : 0);
}

// 被 import 时只导出 summarize，不跑全量。
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
