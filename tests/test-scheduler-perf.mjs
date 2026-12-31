// 调度器真实计时冒烟：不用假时钟，直接量单拍调度开销与耗时记账。
//
// 阈值按「容纳并发抖动」定：200 个任务下实测单拍约 0.04ms，最慢约 0.6ms；
// run-all 会并行跑 18 个套件，实测并发时最慢单拍能到 ~12ms，所以平均放到 5ms、最慢放到 50ms。
// 这里只挡回退（每拍多出几百毫秒的同步开销），不做微基准。
import { performance } from 'node:perf_hooks';
import { makeGameEnv, bootHelper } from './env.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

function boot() {
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const Sc = ctx.h.Scheduler;
  Sc.stop();
  Sc.removePrefix('');
  return { Sc };
}

const LEVELS = ['H', 'M', 'L', 'B'];
const PER_LEVEL = 50;
const TICKS = 300;

console.log('\n=== P-A: 200 任务下每拍调度开销 ===');
{
  const { Sc } = boot();
  let ran = 0;
  LEVELS.forEach((lv) => {
    for (let i = 0; i < PER_LEVEL; i++) {
      Sc.add({ id: lv + '-' + i, level: lv, intervalMs: 1000, run: () => { ran++; } });
    }
  });
  let now = Date.now();
  Sc.tick(now);
  let total = 0, maxDt = 0, totalRan = 0;
  ran = 0;
  for (let i = 0; i < TICKS; i++) {
    now += 1000;
    const t0 = performance.now();
    const r = Sc.tick(now);
    const dt = performance.now() - t0;
    total += dt;
    if (dt > maxDt) maxDt = dt;
    totalRan += r.ran;
  }
  const avg = total / TICKS;
  ok(ran >= TICKS, 'P-A1 每拍至少跑到一个任务（预算内累计 ' + ran + ' 次）', { ran, totalRan });
  ok(avg < 5, 'P-A2 平均单拍调度开销 < 5ms（实测 ' + avg.toFixed(3) + 'ms）', { avg });
  ok(maxDt < 50, 'P-A3 最慢单拍 < 50ms（实测 ' + maxDt.toFixed(3) + 'ms）', { maxDt });
  Sc.stop();
}

console.log('\n=== P-B: 无到期任务时的空转成本 ===');
{
  const { Sc } = boot();
  let ran = 0;
  LEVELS.forEach((lv) => {
    for (let i = 0; i < PER_LEVEL; i++) {
      Sc.add({ id: 'idle-' + lv + '-' + i, level: lv, intervalMs: 60000, run: () => { ran++; } });
    }
  });
  const now = Date.now();
  // 先在同一 now 下把 add 的初始到期任务跑完（预算限制下要好几拍），之后全部未到期。
  let guard = 0;
  while (Sc.tick(now).ran !== 0 && guard++ < 500) { }
  ran = 0;
  let total = 0;
  for (let i = 0; i < TICKS; i++) {
    const t0 = performance.now();
    const r = Sc.tick(now);
    total += performance.now() - t0;
    if (r.ran !== 0) ran++;
  }
  const avg = total / TICKS;
  eq(ran, 0, 'P-B1 未到期任务一次都不跑');
  ok(avg < 1, 'P-B2 空转平均单拍 < 1ms（实测 ' + avg.toFixed(3) + 'ms）', { avg });
  Sc.stop();
}

console.log('\n=== P-C: 耗时记账与外部计时一致 ===');
{
  const { Sc } = boot();
  Sc.add({ id: 'acct', level: 'H', intervalMs: 1000, run: () => { const t = Date.now(); while (Date.now() - t < 3) { } } });
  let now = Date.now();
  let sum = 0;
  for (let i = 0; i < 5; i++) {
    now += 1000;
    const t0 = performance.now();
    Sc.tick(now);
    sum += performance.now() - t0;
  }
  const totals = Sc.stats().totals;
  eq(totals.ticks, 5, 'P-C1 ticks 计数 = 5');
  ok(totals.runs >= 5, 'P-C2 每拍都记到任务运行（runs=' + totals.runs + '）', totals.runs);
  ok(totals.maxTickMs >= 3, 'P-C3 maxTickMs 记到 3ms 忙等（' + totals.maxTickMs + 'ms）', totals.maxTickMs);
  ok(totals.maxTickMs <= sum + 5, 'P-C4 maxTickMs 不超过外部实测总和 + 5ms（' + totals.maxTickMs + 'ms <= ' + sum.toFixed(2) + 'ms）');
  ok(totals.avgTickMs <= Math.ceil(sum / 5) + 1, 'P-C5 avgTickMs 与外部平均一致（' + totals.avgTickMs + 'ms <= ' + Math.ceil(sum / 5) + 'ms）');
  Sc.stop();
}

console.log('\n=== P-D: 无窗口时不存在常驻 urgent 任务（内置任务全量在场） ===');
{
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const Sc = ctx.h.Scheduler;
  Sc.stop();                                   // 只停定时器，不摘内置任务
  const rows = Sc.list();
  eq(Sc.stats().urgentCount, 0, 'P-D1 启动后内置任务里没有常驻 urgent（窗口型任务的空闲态）');
  const urgents = rows.filter((r) => r.urgent).map((r) => r.id);
  eq(urgents.length, 0, 'P-D2 list() 里没有 urgent 任务', urgents);
  ok(rows.length > 0 && rows.every((r) => typeof r.scenario === 'string' && r.scenario !== ''),
    'P-D3 内置任务都带 scenario 标签（诊断可用）', rows.length);
  const scSet = rows.map((r) => r.scenario).filter((v, i, a) => a.indexOf(v) === i);
  const unknownSc = scSet.filter((v) => Sc.SCENARIOS.indexOf(v) === -1);
  eq(unknownSc.length, 0, 'P-D4 所有内置任务的 scenario 都在固定次序表内', unknownSc);
  ok(scSet.indexOf('ui') !== -1, 'P-D4b 界面类内置任务已打 ui 场景标签（其余按需扩展）', scSet);
  const flush = rows.filter((r) => r.id === 'ui.list-flush')[0];
  ok(!flush || flush.level === 'L', 'P-D5 ui.list-flush 已从 H 降到 L（纯 UI 不占 H 预算位）', flush && flush.level);
  Sc.stop();
}

console.log('\n----------------------------------------');
console.log('调度器性能部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
