// 统一定时调度器：四级优先级 / 预算 / 失败退避 / 熔断 / 可见性 / 启停 / 移除
import { makeGameEnv, bootHelper, sleep } from './env.mjs';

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
  return { env, ctx, Sc, runtime: ctx.runtime };
}

console.log('\n=== S-A: 四级队列优先级与预算 ===');
{
  const { Sc } = boot();
  const calls = [];
  Sc.add({ id: 'L1', level: 'L', intervalMs: 1000, run: () => calls.push('L1') });
  Sc.add({ id: 'B1', level: 'B', intervalMs: 1000, run: () => calls.push('B1') });
  Sc.add({ id: 'M1', level: 'M', intervalMs: 1000, run: () => calls.push('M1') });
  Sc.add({ id: 'H1', level: 'H', intervalMs: 1000, run: () => calls.push('H1') });
  Sc.add({ id: 'H2', level: 'H', intervalMs: 1000, run: () => calls.push('H2') });
  Sc.stop();
  const now = Date.now();
  eq(Sc.tick(now).level, 'H', 'S-A1 首次 tick 服务最高优先级 H');
  eq(calls.join(','), 'H1,H2', 'S-A2 H 队列本拍到期的任务都执行');
  eq(Sc.tick(now).level, 'M', 'S-A3 H 清空后服务 M');
  eq(Sc.tick(now).level, 'L', 'S-A4 然后 L');
  eq(Sc.tick(now).level, 'B', 'S-A5 最后 B');
  eq(calls.join(','), 'H1,H2,M1,L1,B1', 'S-A6 执行顺序 H→M→L→B');
}

console.log('\n=== S-B: 间隔与预算 ===');
{
  const { Sc } = boot();
  let n = 0;
  const id = Sc.add({ id: 'Hrepeat', level: 'H', intervalMs: 500, run: () => { n++; } });
  Sc.stop();
  const t0 = Sc.get(id).nextDue;
  Sc.tick(t0);
  eq(n, 1, 'S-B1 到期执行一次');
  Sc.tick(t0 + 100);
  eq(n, 1, 'S-B2 未到下一间隔不执行');
  Sc.tick(t0 + 500);
  eq(n, 2, 'S-B3 到间隔再次执行');
  for (let i = 0; i < 5; i++) Sc.add({ id: 'Hb' + i, level: 'H', intervalMs: 1000, run: () => { n += 10; } });
  Sc.stop();
  const t1 = Date.now() + 1;
  Sc.tick(t1);
  eq(n, 2 + 10 * 3, 'S-B4 H 队列单拍预算 3 个任务');
}

console.log('\n=== S-C: 失败退避与熔断 ===');
{
  const { Sc, ctx } = boot();
  const logs = [];
  const origWarn = ctx.h.Logger.warn;
  ctx.h.Logger.warn = (tag, msg, fields) => { logs.push({ tag, msg, fields }); return origWarn(tag, msg, fields); };
  let n = 0;
  const id = Sc.add({ id: 'boom', level: 'M', intervalMs: 1000, run: () => { n++; throw new Error('boom-x'); } });
  Sc.stop();
  let now = Date.now();
  Sc.tick(now);
  const t = Sc.get(id);
  eq(t.failures, 1, 'S-C1 首次失败 failures=1');
  ok(t.nextDue > now, 'S-C2 失败后安排退避', { nextDue: t.nextDue, now });
  for (let i = 0; i < 4; i++) { t.nextDue = now; Sc.tick(now); }
  eq(t.breakerUntil > now, true, 'S-C3 连续 5 次失败 → 熔断');
  eq(t.breakerLevel, 1, 'S-C4 breakerLevel=1');
  ok(logs.some((l) => l.tag === 'sched/breaker'), 'S-C5 写 sched/breaker 日志');
  const before = n;
  t.nextDue = now;
  Sc.tick(now);
  eq(n, before, 'S-C6 熔断期内不再执行');
  ctx.h.Logger.warn = origWarn;
}

console.log('\n=== S-D: 页面隐藏 / 启用条件 / 一次性 / 移除 ===');
{
  const { Sc, ctx } = boot();
  let n = 0;
  const id = Sc.add({ id: 'hidden', level: 'M', intervalMs: 1000, run: () => { n++; } });
  Sc.stop();
  ctx.w.document.hidden = true;
  Sc.tick(Date.now());
  eq(n, 0, 'S-D1 页面隐藏时普通任务不执行');
  ctx.w.document.hidden = false;
  Sc.tick(Sc.get(id).nextDue);
  eq(n, 1, 'S-D2 恢复可见后执行');
  const id2 = Sc.add({ id: 'off', level: 'M', intervalMs: 1000, enabled: false, run: () => { n += 100; } });
  Sc.stop();
  Sc.tick(Sc.get(id2).nextDue);
  eq(n, 1, 'S-D3 enabled=false 不执行');
  Sc.setEnabled(id2, true);
  Sc.tick(Sc.get(id2).nextDue);
  eq(n, 101, 'S-D4 重新启用后执行');
  const id3 = Sc.add({ id: 'once', level: 'H', intervalMs: 1000, once: true, run: () => { n += 1000; } });
  Sc.stop();
  Sc.tick(Sc.get(id3).nextDue);
  eq([n, Sc.has(id3)].join('/'), '1101/false', 'S-D5 一次性任务执行后自动移除');
  Sc.add({ id: 'pre.a', level: 'L', intervalMs: 1000, run: () => { } });
  Sc.add({ id: 'pre.b', level: 'L', intervalMs: 1000, run: () => { } });
  Sc.stop();
  eq(Sc.removePrefix('pre.'), 2, 'S-D6 removePrefix 清掉一组任务');
  eq(Sc.has('pre.a') || Sc.has('pre.b'), false, 'S-D7 组内任务已移除');
}

console.log('\n=== S-F: 一次性任务在回调内重注册不被误删 ===');
{
  const { Sc } = boot();
  let n = 0;
  function arm() {
    Sc.add({
      id: 'chain', level: 'H', intervalMs: 1, once: true,
      run: function () { n++; if (n < 3) arm(); }
    });
  }
  arm();
  Sc.stop();
  for (let i = 0; i < 3; i++) {
    const t = Sc.get('chain');
    if (!t) break;
    Sc.tick(t.nextDue);
  }
  eq(n, 3, 'S-F1 回调内重注册的下一代替换任务正常执行 3 次');
  eq(Sc.has('chain'), false, 'S-F2 链结束后任务已移除');
}

console.log('\n=== S-G: urgent 任务优先级 / 预算豁免 / 单拍封顶 ===');
{
  const { Sc } = boot();
  const calls = [];
  // 普通 H 任务先到，占满 H 的 3 个预算位；urgent 任务必须仍能执行。
  for (let i = 0; i < 4; i++) Sc.add({ id: 'hNorm' + i, level: 'H', intervalMs: 1000, run: () => calls.push('n' + i) });
  Sc.add({ id: 'hUrgent', level: 'H', urgent: true, deadlineAt: Date.now() - 1, intervalMs: 1000, run: () => calls.push('U') });
  Sc.stop();
  Sc.tick(Date.now());
  eq(calls[0], 'U', 'S-G1 urgent 任务排在同级最前（即便注册更晚、deadline 已过）');
  ok(Sc.get('hUrgent').stats.urgentRuns === 1, 'S-G2 urgent 执行被单独计数 urgentRuns=1');

  // 单拍封顶：普通任务慢到超过 TICK_MAX_MS 后，本拍其余普通任务顺延（计 deferred），urgent 不受限。
  // 用注入时钟代替忙等：真实墙钟下 50ms 的忙等会把 tick 拉到刚好 50ms，
  // 慢任务之后的普通任务有时仍被算进本拍（S-G3 原来 60 次里失败 6 次就是这个）。
  let fake = 1000000;
  Sc._setClock(() => fake);
  const idSlow = Sc.add({ id: 'hSlow', level: 'H', urgent: true, intervalMs: 1000, run: () => { fake += 50; } });
  Sc.get(idSlow).nextDue = fake - 1;
  const idTail = Sc.add({ id: 'hTail', level: 'H', intervalMs: 1000, run: () => calls.push('tail') });
  Sc.get(idTail).nextDue = fake - 1;
  const idUrg2 = Sc.add({ id: 'hUrgent2', level: 'H', urgent: true, intervalMs: 1000, run: () => calls.push('U2') });
  // 让 U2 排在慢任务之前：本项断言的是「慢任务吃掉封顶后」的后果，不是 urgent 之间的顺序。
  Sc.get(idUrg2).nextDue = fake - 2;
  Sc.stop();
  calls.length = 0;
  const capTick = Sc.tick(fake);
  eq(calls.join(','), 'U2', 'S-G3 慢任务吃掉封顶后，urgent 仍然执行、普通尾部任务被顺延');
  ok(Sc.get('hTail').stats.deferred >= 1, 'S-G4 被顺延的普通任务计 deferred');
  ok(capTick.spentMs >= Sc.TICK_MAX_MS, 'S-G4b 本拍实际耗时被如实回报（spentMs ≥ 封顶）', { spentMs: capTick.spentMs });
  // 已跑起来的任务无法被抢占：超限必须在事后留痕（capped + 熔断统计 + 退避），不能静默吃满整拍。
  eq(Sc.get('hSlow').stats.capped, 1, 'S-G4c 超过封顶的 urgent 记 capped');
  ok(Sc.stats().totals.capped >= 1, 'S-G4d totals.capped 汇总超限次数');
  ok(Sc.get('hSlow').nextDue >= fake + 250, 'S-G4e 超限任务被退避（nextDue ≥ now+250ms）', { nextDue: Sc.get('hSlow').nextDue, fake });
  Sc._setClock(null);

  // setUrgent 运行时可切换（时间敏感窗口内提升优先级）。
  Sc.setUrgent('hTail', true, Date.now() + 1000);
  ok(Sc.get('hTail').urgent === true && Sc.get('hTail').deadlineAt > 0, 'S-G5 setUrgent 打开并写入 deadline');
  Sc.setUrgent('hTail', false);
  ok(Sc.get('hTail').urgent === false && Sc.get('hTail').deadlineAt === 0, 'S-G6 setUrgent 关闭后清掉 deadline');

  // urgent 任务的软预算按 H 的 40ms 计（不是所在队列的 120ms）。
  const { Sc: Sc2, ctx: ctx2 } = boot();
  const warns = [];
  const origWarn2 = ctx2.h.Logger.warn;
  ctx2.h.Logger.warn = (tag, msg, fields) => { warns.push({ tag, fields }); return origWarn2(tag, msg, fields); };
  let fake2 = 2000000;
  Sc2._setClock(() => fake2);
  const idU3 = Sc2.add({ id: 'mUrg', level: 'M', urgent: true, intervalMs: 1000, run: () => { fake2 += 55; } });
  Sc2.stop();
  Sc2.tick(Sc2.get(idU3).nextDue);
  Sc2._setClock(null);
  ok(warns.some((w) => w.tag === 'sched/slow' && w.fields && w.fields.maxTaskMs === 40), 'S-G7 urgent 在 M 队列时软预算仍按 40ms 判定');
  ctx2.h.Logger.warn = origWarn2;
}

console.log('\n=== S-E: 统计与延迟标记 ===');
{
  const { Sc } = boot();
  Sc.add({ id: 'slow', level: 'L', intervalMs: 100, run: () => { } });
  Sc.stop();
  const t = Sc.get('slow');
  Sc.tick(t.nextDue + 1000);
  eq(t.stats.late, 1, 'S-E1 超过 3 倍间隔未执行计 late');
  const st = Sc.stats();
  eq(st.totals.runs, 1, 'S-E2 totals.runs=1');
  ok(st.tasks.slow && st.tasks.slow.late === 1, 'S-E3 任务级统计可见');
}

console.log('\n=== S-H: 自重注册不漏跑 / urgent 跨级 / 低优不饿死 / 统计 ===');
{
  const { Sc } = boot();
  const calls = [];
  ['A', 'B', 'C'].forEach((id) => Sc.add({ id, level: 'H', intervalMs: 1000, once: true, run: () => { calls.push(id); if (id === 'A') Sc.add({ id: 'A2', level: 'H', intervalMs: 1000, once: true, run: () => calls.push('A2') }); } }));
  Sc.stop();
  Sc.tick(Date.now() + 1);
  eq(calls.join(','), 'A,B,C', 'S-H1 run 内同 id 重注册不会越过同队列后续到期任务');

  // urgent 数量（6）大于任何一级的单拍预算（H=3 / M=2 / L=1 / B=1）：跨级抢占且不扣预算，
  // 所以 6 个必须全部在本拍执行；否则就是被预算/单级顺序截断了。
  const { Sc: Sc3 } = boot();
  const urgentCalls = [];
  ['H', 'M', 'L', 'B', 'H', 'M'].forEach((lv, i) => Sc3.add({ id: 'U' + i, level: lv, urgent: true, intervalMs: 1000, run: () => urgentCalls.push('U' + i) }));
  Sc3.stop();
  Sc3.tick(Date.now() + 1);
  eq(urgentCalls.length, 6, 'S-H2 urgent 跨级全部出队、不占各级预算（6 > 单拍预算仍全跑）');
  const urgT = Sc3.stats().tasks.U5;
  eq(urgT && urgT.urgentRuns, 1, 'S-H2b 每个 urgent 任务的 urgentRuns 单独计数');

  const { Sc: Sc4 } = boot();
  let lowRuns = 0;
  Sc4.add({ id: 'Hbusy', level: 'H', intervalMs: 1, run: () => { } });
  Sc4.add({ id: 'Bidle', level: 'B', intervalMs: 1, run: () => { lowRuns++; } });
  Sc4.stop();
  const now4 = Date.now();
  for (let i = 0; i < 60; i++) Sc4.tick(now4 + i * 10);
  ok(lowRuns > 0, 'S-H3 H 持续有活时 B 仍被轮转服务（不饿死）', { lowRuns });

  const { Sc: Sc5 } = boot();
  for (let i = 0; i < 6; i++) Sc5.add({ id: 'Hd' + i, level: 'H', intervalMs: 1000, run: () => { } });
  Sc5.stop();
  Sc5.tick(Date.now() + 1);
  const st5 = Sc5.stats();
  eq(st5.totals.deferred, 3, 'S-H4 预算耗尽的任务计 deferred');
  // 全局 totals 必须也能查到 urgentRuns（面板/日志只读 totals，缺了就看不出 urgent 跑了多少）。
  eq(typeof st5.totals.urgentRuns, 'number', 'S-H4b totals.urgentRuns 是可读数字');
  const { Sc: Sc7 } = boot();
  ['H', 'M', 'L', 'B'].forEach((lv) => Sc7.add({ id: 'UR' + lv, level: lv, urgent: true, intervalMs: 1000, run: () => { } }));
  Sc7.stop();
  Sc7.tick(Date.now() + 1);
  eq(Sc7.stats().totals.urgentRuns, 4, 'S-H4c totals.urgentRuns 汇总所有 urgent 执行次数');
}

console.log('\n=== S-J: 跨级 deadline 排序 / 移除后统计可追溯（A5/A6）===');
{
  const { Sc } = boot();
  const calls = [];
  const now = Date.now();
  // H 里 deadline 更晚，M 里更早：必须按 deadline 跨级排，而不是 H 级先跑完。
  Sc.add({ id: 'hLate', level: 'H', urgent: true, deadlineAt: now + 500, intervalMs: 1000, run: () => calls.push('hLate') });
  Sc.add({ id: 'mEarly', level: 'M', urgent: true, deadlineAt: now + 100, intervalMs: 1000, run: () => calls.push('mEarly') });
  Sc.stop();
  Sc.tick(now + 1);
  eq(calls.join(','), 'mEarly,hLate', 'S-J1 urgent 跨级按 deadline 排序（不按级别顺序）');

  const { Sc: Sc8 } = boot();
  Sc8.stop();
  let n = 0;
  // once 任务跑完即被移除：统计必须留在 retired 档案里，否则 urgentRuns 永远查不到。
  Sc8.add({ id: 'urgOnce', level: 'M', urgent: true, once: true, intervalMs: 1, run: () => { n++; } });
  Sc8.tick(Date.now() + 1);
  eq(n, 1, 'S-J2 once urgent 执行一次');
  eq(Sc8.has('urgOnce'), false, 'S-J3 once 任务已从活动表移除');
  const ret = Sc8.stats().retired.filter((r) => r.id === 'urgOnce')[0];
  ok(!!ret && ret.urgentRuns === 1, 'S-J4 移除后 urgentRuns 仍可从 stats().retired 追溯', ret);
  ok(Sc8._retired().length >= 1, 'S-J5 _retired() 暴露同一份档案');
}

console.log('\n=== S-I: urgent 时长封顶 / 过期 deadline 不热循环 ===');
{
  const { Sc, ctx } = boot();
  const warns = [];
  const origWarn = ctx.h.Logger.warn;
  ctx.h.Logger.warn = (tag, msg, fields) => { warns.push({ tag, fields }); return origWarn(tag, msg, fields); };
  const calls = [];
  let fake = 3000000;
  Sc._setClock(() => fake);
  // 两个 urgent 同时到期：第一个跑 60ms（超过 40ms 封顶），第二个必须被顺延到下一拍。
  Sc.add({ id: 'urgSlow', level: 'M', urgent: true, intervalMs: 1000, run: () => { fake += 60; } });
  Sc.add({ id: 'urgNext', level: 'M', urgent: true, intervalMs: 1000, run: () => calls.push('next') });
  Sc.stop();
  Sc.tick(fake + 1);
  eq(calls.length, 0, 'S-I1 urgent 超过单拍封顶后让位下一拍');
  const capLog = warns.filter((w) => w.tag === 'sched/urgent-cap')[0];
  ok(!!capLog && typeof capLog.fields.spentMs === 'number' && capLog.fields.spentMs >= 60, 'S-I2 封顶写 sched/urgent-cap 并带真实 spentMs', capLog && capLog.fields);
  ok(Sc.get('urgSlow').stats.capped === 1, 'S-I2b 超限任务记 capped（不静默）');
  ok(Sc.get('urgNext').stats.deferred >= 1, 'S-I2c 让位的 urgent 计 deferred');
  // 熔断 + 退避：同一任务连续超限时，退避翻倍，且下一拍不会立刻再被拉起。
  Sc.get('urgSlow').nextDue = fake;
  Sc.tick(fake);
  ok(Sc.get('urgSlow').nextDue - fake >= 500, 'S-I4 连续超限退避翻倍（≥500ms）', { nextDueInMs: Sc.get('urgSlow').nextDue - fake });
  const runsBefore = Sc.get('urgSlow').stats.runs;
  Sc.tick(fake);
  eq(Sc.get('urgSlow').stats.runs, runsBefore, 'S-I5 退避期内不再执行');
  Sc._setClock(null);
  ctx.h.Logger.warn = origWarn;

  const { Sc: Sc6 } = boot();
  Sc6.add({ id: 'deadPast', level: 'M', urgent: true, deadlineAt: Date.now() - 5000, intervalMs: 1000, run: () => { } });
  Sc6.stop();
  Sc6.get('deadPast').nextDue = Date.now() + 10000;
  // 必须让调度循环真的跑起来：任务本身不可执行（页面隐藏）、nextDue 在未来、deadline 已过期。
  // 若唤醒时间把 deadline 算进去，就会每 16ms 空转一次。
  ctx.w.document.hidden = true;
  Sc6.stop();
  Sc6.start();
  const ticks0 = Sc6.stats().totals.ticks;
  await sleep(300);
  Sc6.stop();
  ctx.w.document.hidden = false;
  eq(Sc6.stats().totals.ticks, ticks0, 'S-I3 过期 deadline 不参与唤醒时间（不可执行任务不会 16ms 空转）');
}

console.log('\n=== S-K: 逐任务耗时检查 / 停止本拍 ===');
{
  const { Sc } = boot();
  let fake = 4000000;
  Sc._setClock(() => fake);
  const calls = [];
  // 同发任务里最高优先级的是 P0 普通任务，它先跑但很快；随后 urgent 长任务吃满整拍，
  // 之后的 urgent 与普通任务都不得在本拍启动。
  Sc.add({ id: 'kUrg', level: 'M', urgent: true, intervalMs: 1000, run: () => calls.push('urg') });
  Sc.add({ id: 'kSlow', level: 'M', urgent: true, intervalMs: 1000, run: () => { calls.push('slow'); fake += 400; } });
  Sc.add({ id: 'kHigh', level: 'H', priority: 'P0', intervalMs: 1000, run: () => calls.push('high') });
  Sc.add({ id: 'kTail', level: 'H', intervalMs: 1000, run: () => calls.push('tail') });
  Sc.stop();
  // 让慢任务先于另一个 urgent 出队：它注册更早（seq 更小）。
  Sc.get('kUrg').seq = Sc.get('kSlow').seq + 1;
  const t = Sc.tick(fake + 1);
  eq(calls.join(','), 'high,slow', 'S-K1 长 urgent 任务之后本拍不再启动新任务（urgent 也一样）');
  ok(Sc.get('kUrg').stats.deferred >= 1, 'S-K2 剩余 urgent 计 deferred', { d: Sc.get('kUrg').stats.deferred });
  ok(Sc.get('kTail').stats.deferred >= 1, 'S-K3 剩余普通任务计 deferred', { d: Sc.get('kTail').stats.deferred });
  ok(t.spentMs >= Sc.TICK_MAX_MS, 'S-K4 本拍耗时如实回报', { spentMs: t.spentMs });
  ok(Sc.stats().totals.deferred >= 2, 'S-K5 totals.deferred 汇总顺延数');
  Sc._setClock(null);
}

console.log('\n=== S-L: 超限退避不被 interval 覆盖 ===');
{
  const { Sc } = boot();
  let fake = 5000000;
  Sc._setClock(() => fake);
  // interval 远小于退避（1ms vs 250ms+）：正常完成路径会先写 nextDue = now + interval，
  // 若退避只在「更大时才覆盖」的写法下被绕过，nextDue 会停在 now+1。
  const id = Sc.add({ id: 'lCap', level: 'M', urgent: true, intervalMs: 1, run: () => { fake += 100; } });
  Sc.stop();
  Sc.tick(fake + 1);
  const t1 = Sc.get(id);
  eq(t1.stats.capped, 1, 'S-L1 超限记 capped');
  const dueAfterFirst = t1.nextDue - fake;
  ok(dueAfterFirst >= 250, 'S-L2 首次超限退避 ≥ 250ms（且未被 10000ms interval 之外的路径清掉）', { dueAfterFirst });
  // 第二次：退避必须翻倍（≥500ms），而不是回到 250 或变成 10000。
  t1.nextDue = fake;
  Sc.tick(fake);
  const dueAfterSecond = Sc.get(id).nextDue - fake;
  ok(dueAfterSecond >= 500, 'S-L3 连续超限退避翻倍（≥500ms）', { dueAfterSecond });
  // 退避期内即便 nextDue 被外部提前，也不该在执行窗口内被拉起。
  const runsBefore = Sc.get(id).stats.runs;
  Sc.get(id).nextDue = fake + 1;
  Sc.tick(fake + 1);
  ok(Sc.get(id).stats.runs === runsBefore || Sc.get(id).nextDue - fake >= 500, 'S-L4 退避期内的下一次到期不早于退避值', { nextDueIn: Sc.get(id).nextDue - fake });
  Sc._setClock(null);
}

console.log('\n=== S-M: 优先级模型与兼容映射 ===');
{
  const { Sc } = boot();
  const calls = [];
  // 未声明 priority 的旧任务：按 level 映射 H/M→P1、L→P3、B→P4 保存在任务上（行为不变）。
  Sc.add({ id: 'mH', level: 'H', intervalMs: 1000, run: () => calls.push('mH') });
  Sc.add({ id: 'mL', level: 'L', intervalMs: 1000, run: () => calls.push('mL') });
  Sc.add({ id: 'mB', level: 'B', intervalMs: 1000, run: () => calls.push('mB') });
  Sc.add({ id: 'mM', level: 'M', intervalMs: 1000, run: () => calls.push('mM') });
  Sc.stop();
  eq(Sc.get('mH').priority, 'P1', 'S-M1 未声明 priority 的 H 映射为 P1');
  eq(Sc.get('mM').priority, 'P1', 'S-M2 未声明 priority 的 M 映射为 P1');
  eq(Sc.get('mL').priority, 'P3', 'S-M3 未声明 priority 的 L 映射为 P3');
  eq(Sc.get('mB').priority, 'P4', 'S-M4 未声明 priority 的 B 映射为 P4');
  Sc.tick(Date.now() + 1);
  eq(calls.join(','), 'mH', 'S-M5 旧调用方行为不变：H/M 同为 P1 时仍先服务 H 队列（一拍一个级别）');
  Sc.tick(Date.now() + 2);
  eq(calls.join(','), 'mH,mM', 'S-M5b 下一拍才轮到 M，节拍与旧实现一致');

  // 显式 priority：P0 的 M 任务必须排在 J1 的 H urgent 之前（urgent 不能绕过优先级）。
  const { Sc: Sc9 } = boot();
  const order = [];
  Sc9.add({ id: 'p1u', level: 'H', urgent: true, intervalMs: 1000, run: () => order.push('p1u') });
  Sc9.add({ id: 'p0n', level: 'M', priority: 'P0', intervalMs: 1000, run: () => order.push('p0n') });
  Sc9.stop();
  Sc9.tick(Date.now() + 1);
  eq(order[0], 'p0n', 'S-M6 P0 普通任务排在同发 P1 urgent 之前（出队按优先级）');
}

console.log('\n=== S-N: 低优配额（高压下 P3/P4 仍被服务）===');
{
  // 拍号由测试自己数：命中记录的是「第几拍」，直接量服务间隔，不看总次数。
  function quotaRun(opts) {
    const { Sc } = boot();
    let fake = 6000000;
    Sc._setClock(() => fake);
    const hits = { P3: [], P4: [] };
    let tickNo = 0;
    // 高优任务每拍都到期、且都很慢（30ms，接近 40ms 单拍封顶）：
    // 低优若只靠「轮转级别顺序」或共享预算就永远轮不到。
    Sc.add({ id: 'nBusy', level: 'H', priority: 'P0', intervalMs: 1, run: () => { fake += 30; } });
    for (let i = 0; i < (opts.p3 || 0); i++) Sc.add({ id: 'nP3_' + i, level: 'L', intervalMs: 1, run: () => { hits.P3.push(tickNo); } });
    for (let i = 0; i < (opts.p4 || 0); i++) Sc.add({ id: 'nP4_' + i, level: 'B', intervalMs: 1, run: () => { hits.P4.push(tickNo); } });
    Sc.stop();
    for (let i = 0; i < (opts.ticks || 40); i++) { tickNo++; Sc.tick(fake + 1); fake += 1; }
    Sc._setClock(null);
    const gaps = (a) => a.slice(1).map((v, i) => v - a[i]);
    const maxGap = (a) => gaps(a).reduce((m, g) => Math.max(m, g), 0);
    return { hits, gaps, maxGap };
  }

  const a = quotaRun({ p3: 1, p4: 1, ticks: 40 });
  ok(a.hits.P3.length >= 9 && a.maxGap(a.hits.P3) <= 4, 'S-N1 P3 服务间隔 ≤ 4 拍（40 拍最低 9 次）', { hits: a.hits.P3, gaps: a.gaps(a.hits.P3) });
  ok(a.hits.P4.length >= 4 && a.maxGap(a.hits.P4) <= 8, 'S-N2 P4 服务间隔 ≤ 8 拍（40 拍最低 4 次）', { hits: a.hits.P4, gaps: a.gaps(a.hits.P4) });

  // 同拍叠加：P4 的配额拍（第 8/16/24… 拍）恰好也是 P3 的配额拍。
  // 配额名额必须各自预留 —— 共享单拍封顶时 P4 跑完就停手，P3 整拍作废，间隔会变成 8。
  const sameTick = a.hits.P4.every((p4At) => a.hits.P3.indexOf(p4At) !== -1);
  ok(sameTick && a.hits.P4.length > 0, 'S-N3 P4 配额拍上 P3 也被服务（两档同拍各自拿到名额）', { P3: a.hits.P3, P4: a.hits.P4 });
  const p4GapsInP3 = a.hits.P4.every((p4At, i) => {
    const before = a.hits.P3.filter((x) => x < p4At).pop();
    return before !== undefined && p4At - before <= 4;
  });
  ok(p4GapsInP3, 'S-N4 P4 配额拍前后 P3 的间隔仍 ≤ 4（没有被 P4 挤掉一次）', { P3: a.hits.P3, P4: a.hits.P4 });

  // 同档位多个到期任务必须轮转：只有一个 P3 时队首永远抢先，多个时每个都要拿到配额。
  {
    const { Sc } = boot();
    let fake = 6000000;
    Sc._setClock(() => fake);
    const byId = {};
    Sc.add({ id: 'rBusy', level: 'H', priority: 'P0', intervalMs: 1, run: () => { fake += 30; } });
    for (let i = 0; i < 3; i++) Sc.add({ id: 'rP3_' + i, level: 'L', intervalMs: 1, run: () => { byId['rP3_' + i] = (byId['rP3_' + i] || 0) + 1; } });
    Sc.stop();
    for (let i = 0; i < 40; i++) { Sc.tick(fake + 1); fake += 1; }
    Sc._setClock(null);
    const counts = ['rP3_0', 'rP3_1', 'rP3_2'].map((id) => byId[id] || 0);
    ok(Math.min(...counts) >= 2 && Math.max(...counts) - Math.min(...counts) <= 1, 'S-N5 同档位多个到期任务轮转拿配额（不总是队首）', { counts });
  }

  // 真实内置任务（ui.panel-refresh / ui.log-render 等 L 级任务）在场时同样成立：
  // 这里不能 boot()（它会 removePrefix('') 把内置任务全摘掉），只停定时器。
  {
    const env = makeGameEnv();
    const ctx = bootHelper(env);
    const Sc = ctx.h.Scheduler;
    Sc.stop();
    let fake = 6000000;
    Sc._setClock(() => fake);
    const hits = {};
    Sc.list().forEach((t) => {
      if (Sc.get(t.id).priority === 'P3') hits[t.id] = [];
      if (Sc.get(t.id).priority === 'P4') hits[t.id] = [];
    });
    Object.keys(hits).forEach((id) => {
      const task = Sc.get(id);
      const orig = task.run;
      task.run = function () { hits[id].push(fake); return orig.apply(this, arguments); };
    });
    // 补一个 P4 任务，让 P4 的配额拍（第 8/16/24… 拍）真的与 P3 撞车。
    hits.realP4 = [];
    Sc.add({ id: 'realP4', level: 'B', intervalMs: 1, run: () => { hits.realP4.push(fake); } });
    const p3Ids = Object.keys(hits).filter((id) => Sc.get(id) && Sc.get(id).priority === 'P3');
    Sc.add({ id: 'realBusy', level: 'H', priority: 'P0', intervalMs: 1, run: () => { fake += 30; } });
    Sc.stop();
    for (let i = 1; i <= 40; i++) {
      fake = 6000000 + i;
      // 内置 P3 任务间隔动辄 250ms/2000ms，40 拍（40ms）里几乎不会再到期；
      // 每拍把它们置为到期，才是「低优一直被高优压着」的真实压力场景。
      p3Ids.forEach((id) => { const t = Sc.get(id); if (t) t.nextDue = fake; });
      Sc.tick(fake);
    }
    Sc._setClock(null);
    const gapsOf = (at) => at.slice(1).map((v, i) => v - at[i]);
    // 把所有 P3 任务的命中并成一个时间序列：内置任务多个、间隔长短不一时，看的是
    // 「P3 这一档多久没被服务过」，这才是配额要保证的量。
    const p3All = p3Ids.reduce((acc, id) => acc.concat(hits[id]), []).sort((x, y) => x - y);
    const worst = Math.max(0, ...gapsOf(p3All));
    ok(p3Ids.length >= 1 && worst <= 4, 'S-N6 接上真实内置 P3 任务后 P3 档服务间隔仍 ≤ 4 拍', { p3Ids, worst, p3All });
    ok(hits.realP4.length >= 4 && Math.max(...gapsOf(hits.realP4)) <= 8, 'S-N7 同一场景下 P4 间隔 ≤ 8 拍', { p4: hits.realP4 });
    // 最关键的一条：P4 配额拍上 P3 也必须在同一拍被服务（两档配额名额互相独立）。
    const p4Set = new Set(hits.realP4);
    const p3OnP4Ticks = hits.realP4.filter((at) => p3All.indexOf(at) !== -1);
    ok(p4Set.size > 0 && p3OnP4Ticks.length === hits.realP4.length, 'S-N8 P4 配额拍上 P3 同样被服务（真实任务在场）', { p4: hits.realP4, p3OnP4: p3OnP4Ticks });
  }
}

console.log('\n=== S-O: deadline 生命周期 / urgent 不占各级预算（M10/M11/M12）===');
{
  // M11：正常完成后必须清 deadlineAt（否则已用掉的 deadline 会让任务下一拍立刻又被拉起）。
  const { Sc } = boot();
  let fake = 7000000;
  Sc._setClock(() => fake);
  const dl = fake + 60000;
  const idOk = Sc.add({ id: 'oOk', level: 'M', urgent: true, deadlineAt: dl, intervalMs: 1000, run: () => { fake += 1; } });
  Sc.stop();
  Sc.tick(fake + 1);
  eq(Sc.get(idOk).stats.runs, 1, 'S-O1 带 deadline 的 urgent 正常执行一次');
  eq(Sc.get(idOk).deadlineAt, 0, 'S-O2 正常完成后清掉 deadlineAt（M11）');
  Sc._setClock(null);

  // M10：超限封顶后也必须清 deadlineAt。用「跑超时 + 抛错」把任务停在封顶分支上：
  // 抛错时不会走正常完成分支，deadline 只能由封顶分支清掉，变异因此可被单独杀死。
  const { Sc: Sc2, ctx: ctx2 } = boot();
  const origWarn = ctx2.h.Logger.warn;
  ctx2.h.Logger.warn = () => { };
  let fake2 = 8000000;
  Sc2._setClock(() => fake2);
  const idCap = Sc2.add({ id: 'oCap', level: 'M', urgent: true, deadlineAt: fake2 + 60000, intervalMs: 1000, run: () => { fake2 += 60; throw new Error('oCap-boom'); } });
  Sc2.stop();
  Sc2.tick(fake2 + 1);
  const tCap = Sc2.get(idCap);
  eq(tCap.stats.capped, 1, 'S-O3 超限任务记 capped');
  eq(tCap.deadlineAt, 0, 'S-O4 封顶后清掉 deadlineAt（M10）');
  ctx2.h.Logger.warn = origWarn;
  Sc2._setClock(null);

  // M12：urgent 不占各级预算。H 的单拍预算是 3：3 个普通 H + 1 个 urgent H 同拍全部要跑。
  // 若 urgent 扣了 H 的预算，就只有 2 个普通 H 能跑（共 3 个），第三个被 deferred。
  const { Sc: Sc3 } = boot();
  const ran = [];
  ['h1', 'h2', 'h3'].forEach((id) => Sc3.add({ id, level: 'H', intervalMs: 1000, run: () => ran.push(id) }));
  Sc3.add({ id: 'hU', level: 'H', urgent: true, intervalMs: 1000, run: () => ran.push('hU') });
  Sc3.stop();
  Sc3.tick(Date.now() + 1);
  eq(ran.filter((x) => x !== 'hU').length, 3, 'S-O5 urgent 不占 H 的 3 个预算（3 个普通 H 全部执行）（M12）');
  eq(ran.length, 4, 'S-O6 同拍共 4 个任务（1 urgent + 3 普通）全部执行');
  eq(Sc3.get('h1').stats.deferred + Sc3.get('h2').stats.deferred + Sc3.get('h3').stats.deferred, 0, 'S-O7 没有任何普通 H 因 urgent 被顺延');
}

console.log('\n=== S-P: once 任务抛错只执行一次（必须修-4）===');
{
  const { Sc, ctx } = boot();
  let n = 0;
  Sc.after({ id: 'once.boom', level: 'H', delayMs: 1, run: () => { n++; throw new Error('once-boom'); } });
  Sc.stop();
  const t = Sc.get('once.boom');
  const errs0 = Sc.stats().totals.errors;
  ctx.clearLogs();
  Sc.tick(t.nextDue);
  eq(n, 1, 'S-P1 once 任务抛错后只执行 1 次');
  eq(Sc.has('once.boom'), false, 'S-P2 抛错后任务从调度器移除（has=false）');
  eq(Sc.stats().totals.errors - errs0, 1, 'S-P3 errors 计数 +1');
  const onceWarn = ctx.findLogs('sched/once-error').pop();
  ok(!!onceWarn && onceWarn.level === 'warn', 'S-P4 写 sched/once-error WARN');
  eq((onceWarn.fields || {}).task, 'once.boom', 'S-P4b WARN 带 task=once.boom');
  eq((onceWarn.fields || {}).err, 'once-boom', 'S-P4c WARN 带 err=once-boom');
  // 退避窗口内 / 之后的多次 tick 都不能再拉起它
  for (let i = 1; i <= 6; i++) Sc.tick(t.nextDue + i * 1000);
  eq(n, 1, 'S-P5 后续多拍 tick 不再重试（没有变成退避重试链）');
  eq(Sc.stats().totals.errors - errs0, 1, 'S-P6 errors 只记一次');
  ok(!Sc.stats().tasks['once.boom'], 'S-P7 stats.tasks 里没有残留任务');

  // 对照组：非 once 任务抛错仍按退避重试（这条不能被一起改掉）
  let m = 0;
  const idN = Sc.add({ id: 'rep.boom', level: 'H', intervalMs: 1000, run: () => { m++; throw new Error('rep-boom'); } });
  Sc.stop();
  const tn = Sc.get(idN);
  Sc.tick(tn.nextDue);
  eq(m, 1, 'S-P8 非 once 任务首次抛错');
  eq(Sc.has('rep.boom'), true, 'S-P9 非 once 任务不被移除（保留退避重试）');
  ok(tn.nextDue > tn.stats.lastRunAt, 'S-P10 非 once 任务安排了退避');
  Sc.tick(tn.nextDue);
  eq(m, 2, 'S-P11 非 once 任务退避后重试');
  eq(tn.failures, 2, 'S-P12 failures 累加到 2');
}

console.log('\n=== S-Q: setEnabled 恢复停摆 + schedulerTimer 句柄（0.2.118 清理轮）===');
{
  // 用注入的伪计时器：定时器回调可以手动触发，「全部任务停用 → 停摆 → setEnabled(true)」不靠真等 16ms。
  function bootTimers() {
    const timers = [];
    let seq = 0;
    const fakeSetTimeout = (fn, ms) => { const id = ++seq; timers.push({ id, fn, ms, cleared: false, fired: false }); return id; };
    const fakeClearTimeout = (id) => { const t = timers.find((x) => x.id === id); if (t) t.cleared = true; };
    const env = makeGameEnv();
    const ctx = bootHelper(env, null, { setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout });
    const Sc = ctx.h.Scheduler;
    Sc.stop();
    Sc.removePrefix('');
    return { Sc, ctx, runtime: ctx.runtime, timers, liveCount: () => timers.filter((t) => !t.cleared && !t.fired).length };
  }
  // ① 只有「enabled:()=>false」的任务 → start() 停摆 → setEnabled(true) 必须自己把调度环接上
  const a = bootTimers();
  eq(a.runtime.schedulerTimer, null, 'S-Q0 stop 后 runtime.schedulerTimer=null');
  let runs = 0;
  a.Sc.add({ id: 'gated', level: 'H', intervalMs: 1000, enabled: () => false, run: () => { runs++; } });
  a.Sc.stop();                                     // 清掉 add 排下的那一拍
  eq(a.runtime.schedulerTimer, null, 'S-Q1 add 后 stop：句柄清空');
  a.Sc.start();                                    // 没有可用任务 → 不排程（停摆）
  eq(a.runtime.schedulerTimer, null, 'S-Q2 全部停用时 start() 停摆（不排定时器）');
  const liveBefore = a.liveCount();
  eq(a.Sc.setEnabled('gated', true), true, 'S-Q3 setEnabled(true) 返回 true');
  ok(a.runtime.schedulerTimer !== null, 'S-Q4 setEnabled(true) 后重新排程（schedulerTimer 非空）', a.runtime.schedulerTimer);
  eq(a.liveCount(), liveBefore + 1, 'S-Q4b 真的多了一个活着的定时器');
  const h = a.timers.find((t) => t.id === a.runtime.schedulerTimer);
  ok(!!h && !h.cleared && !h.fired, 'S-Q5 schedulerTimer 指向活着的那个定时器', h);
  h.fired = true;
  h.fn();                                          // 手动触发定时器
  eq(runs, 1, 'S-Q6 触发后 tick 跑到任务（停摆后自行恢复，旧实现永远不跑）');
  // 触发后句柄要么是 null，要么是下一拍的新定时器 —— 绝不能还是刚触发的那个失效句柄
  const after = a.runtime.schedulerTimer;
  ok(after === null || a.timers.some((t) => t.id === after && !t.fired && !t.cleared),
    'S-Q7 触发后 schedulerTimer 不是失效句柄', after);
  ok(after !== h.id, 'S-Q7b 触发后 schedulerTimer 不再等于刚触发的那个句柄', after);
  a.Sc.stop();
  eq(a.runtime.schedulerTimer, null, 'S-Q8 stop 清掉句柄');

  // ② 跑完不再排下一拍时（once 任务）：触发后句柄必须是 null，不留失效句柄
  const b = bootTimers();
  let once = 0;
  b.Sc.add({ id: 'once-q', level: 'H', intervalMs: 1000, once: true, run: () => { once++; } });
  const hb = b.timers.find((t) => t.id === b.runtime.schedulerTimer);
  ok(!!hb, 'S-Q9 add 后排了一个定时器（句柄可见）', b.runtime.schedulerTimer);
  hb.fired = true;
  hb.fn();
  eq(once, 1, 'S-Q10 once 任务执行');
  eq(b.runtime.schedulerTimer, null, 'S-Q11 once 任务跑完不再排下一拍 → 句柄为 null（不长期指失效句柄）');
  b.Sc.stop();
}

console.log('\n=== S-R: 场景标签（scenario）/ urgent 内 EDF+场景排序 / 详细 list() 与 byScenario ===');
{
  // 场景标签：缺省 'other'，显式声明按值保存（大小写归一），不认识的值归 'other'。
  const { Sc } = boot();
  Sc.add({ id: 'scNone', level: 'M', intervalMs: 1000, run: () => { } });
  Sc.add({ id: 'scTreasure', level: 'H', scenario: 'treasure', intervalMs: 1000, run: () => { } });
  Sc.add({ id: 'scRally', level: 'M', scenario: 'RALLY', intervalMs: 1000, run: () => { } });
  Sc.add({ id: 'scBad', level: 'L', scenario: 'nope', intervalMs: 1000, run: () => { } });
  Sc.stop();
  eq(Sc.get('scNone').scenario, 'other', 'S-R1 未声明 scenario 的旧任务缺省 other（旧调用方不用改）');
  eq(Sc.get('scTreasure').scenario, 'treasure', 'S-R2 显式 scenario 保存在任务对象上');
  eq(Sc.get('scRally').scenario, 'rally', 'S-R3 scenario 大小写归一（RALLY → rally）');
  eq(Sc.get('scBad').scenario, 'other', 'S-R4 不认识的 scenario 归到 other');
  eq((Sc.stats().tasks.scTreasure || {}).scenario, 'treasure', 'S-R5 stats().tasks 输出 scenario');
  const bySc = Sc.stats().byScenario;
  eq([bySc.treasure, bySc.rally, bySc.other].join('/'), '1/1/2', 'S-R6 stats().byScenario 按场景计数');
  eq(Sc.stats().urgentCount, 0, 'S-R7 无 urgent 任务时 urgentCount=0');
  eq([Sc.SCENARIOS.indexOf('rally'), Sc.SCENARIOS.indexOf('treasure'),
    Sc.SCENARIOS.indexOf('maintenance') < Sc.SCENARIOS.indexOf('other')].join('/'), '0/1/true',
    'S-R8 场景固定次序 rally 在 treasure 之前、maintenance 在 other 之前');

  // urgent 之间：有 deadline 的先 → deadline 升序 → scenario 次序 → 级别/nextDue/seq。
  // 旧实现把 deadlineAt 与 nextDue 混比（`deadlineAt || nextDue`），无 deadline 的 urgent 会拿
  // 早已过期的 nextDue 抢到有 deadline 的宝藏任务前面 —— 下面几条锁住这次修正。
  const { Sc: Sc2 } = boot();
  const order = [];
  Sc2.add({ id: 'tNoDl', level: 'H', scenario: 'treasure', urgent: true, intervalMs: 1000, run: () => order.push('tNoDl') });
  Sc2.add({ id: 'tDl', level: 'M', scenario: 'treasure', urgent: true, deadlineAt: Date.now() + 1000, intervalMs: 1000, run: () => order.push('tDl') });
  Sc2.stop();
  Sc2.tick(Date.now() + 1);
  eq(order.join(','), 'tDl,tNoDl', 'S-R9 有 deadline 的 urgent 先于无 deadline 的 urgent（后者 nextDue 更早也不行）');

  const { Sc: Sc3 } = boot();
  const order3 = [];
  Sc3.add({ id: 'dl500', level: 'H', scenario: 'treasure', urgent: true, deadlineAt: Date.now() + 500, intervalMs: 1000, run: () => order3.push('dl500') });
  Sc3.add({ id: 'dl100', level: 'M', scenario: 'other', urgent: true, deadlineAt: Date.now() + 100, intervalMs: 1000, run: () => order3.push('dl100') });
  Sc3.stop();
  Sc3.tick(Date.now() + 1);
  eq(order3.join(','), 'dl100,dl500', 'S-R10 两个都有 deadline 时按 deadline 升序（EDF，级别不参与）');

  const { Sc: Sc4 } = boot();
  const order4 = [];
  const dlSame = Date.now() + 1000;
  Sc4.add({ id: 'sTr', level: 'H', scenario: 'treasure', urgent: true, deadlineAt: dlSame, intervalMs: 1000, run: () => order4.push('treasure') });
  Sc4.add({ id: 'sRl', level: 'M', scenario: 'rally', urgent: true, deadlineAt: dlSame, intervalMs: 1000, run: () => order4.push('rally') });
  Sc4.stop();
  Sc4.tick(Date.now() + 1);
  eq(order4.join(','), 'rally,treasure', 'S-R11 deadline 相同 → 按 scenario 固定次序（rally 先于 treasure）');

  const { Sc: Sc5 } = boot();
  const order5 = [];
  // 无 deadline 的宝藏（H）与集结（M）同拍 urgent：集结先（scenario），不按 level/nextDue。
  Sc5.add({ id: 'nTr', level: 'H', scenario: 'treasure', urgent: true, intervalMs: 1000, run: () => order5.push('treasure') });
  Sc5.add({ id: 'nRl', level: 'M', scenario: 'rally', urgent: true, intervalMs: 1000, run: () => order5.push('rally') });
  Sc5.get('nTr').nextDue = Date.now() - 500;
  Sc5.stop();
  Sc5.tick(Date.now() + 1);
  eq(order5.join(','), 'rally,treasure', 'S-R12 无 deadline 的 urgent 也按 scenario 排（rally 先于 treasure，不按 level/nextDue）');

  const { Sc: Sc6 } = boot();
  const order6 = [];
  ['other', 'maintenance', 'ui', 'session', 'quickgather', 'mobcamp', 'treasure', 'rally'].forEach((sc, i) => {
    Sc6.add({ id: 'sc' + i, level: 'M', scenario: sc, urgent: true, intervalMs: 1000, run: () => order6.push(sc) });
  });
  Sc6.stop();
  Sc6.tick(Date.now() + 1);
  eq(order6.join(','), 'rally,treasure,mobcamp,quickgather,session,ui,maintenance,other',
    'S-R13 urgent 场景固定次序 rally→treasure→mobcamp→quickgather→session→ui→maintenance→other');

  // 调试 UI 用的一行详情：字段齐全、空值是 0/空串、跑过后统计可读。
  const { Sc: Sc7 } = boot();
  Sc7.add({ id: 'detail', level: 'M', scenario: 'session', intervalMs: 2000, run: () => { } });
  Sc7.stop();
  const wantKeys = ['id', 'scenario', 'level', 'priority', 'urgent', 'deadlineAt', 'intervalMs', 'nextDue',
    'enabled', 'once', 'runs', 'errors', 'lastRunAt', 'lastError', 'avgMs', 'maxMs', 'slow', 'deferred',
    'capped', 'urgentRuns', 'skipped', 'late', 'breakerUntil'];
  const row = Sc7.list().filter((x) => x.id === 'detail')[0] || {};
  const missing = wantKeys.filter((k) => !Object.prototype.hasOwnProperty.call(row, k));
  eq(missing.length, 0, 'S-R14 list() 一行含调试 UI 需要的全部字段', missing);
  eq([row.scenario, row.level, row.priority, row.urgent, row.once, row.runs, row.errors, String(row.lastError)].join('/'),
    'session/M/P1/false/false/0/0/', 'S-R15 list() 未跑过时字段默认值正确（0 / 空串 / false）');
  eq([Array.isArray(Sc7.list()), Sc7.list()[0].id].join('/'), 'true/detail', 'S-R16 list() 仍是数组（顺序=注册顺序）');
  Sc7.tick(Date.now() + 1);
  const row2 = Sc7.list().filter((x) => x.id === 'detail')[0];
  ok(!!row2 && row2.runs === 1 && row2.lastRunAt > 0, 'S-R17 list() 反映真实运行计数与 lastRunAt', row2);
  Sc7.setUrgent('detail', true, Date.now() + 500);
  eq([Sc7.stats().urgentCount, Sc7.list()[0].urgent, Sc7.list()[0].deadlineAt > 0].join('/'), '1/true/true',
    'S-R18 urgentCount / list() 反映 setUrgent(true, deadlineAt)');
  Sc7.setUrgent('detail', false);
  eq([Sc7.stats().urgentCount, Sc7.list()[0].deadlineAt].join('/'), '0/0', 'S-R19 setUrgent(false) 清 deadline 且 urgentCount 归零');
  eq([Sc7.TICK_MAX_MS, Sc7.LEVEL_CFG.H.budget, Sc7.LEVEL_CFG.H.maxTaskMs, Sc7.LEVEL_CFG.M.budget].join('/'), '40/3/40/2',
    'S-R20 单拍封顶与各级预算未被本轮改动削弱（40 / 3 / 40 / 2）');
}

console.log('\n=== S-T: 一次性任务不计 overdue / 单任务 maxTaskMs 覆盖 ===');
{
  const { Sc, ctx } = boot();
  const warns = [];
  const origWarn = ctx.h.Logger.warn;
  ctx.h.Logger.warn = (tag, msg, fields) => { warns.push({ tag, fields }); return origWarn(tag, msg, fields); };
  let fake = 3000000;
  Sc._setClock(() => fake);
  Sc.after({ id: 'onceLate', level: 'M', delayMs: 5, run: () => { } });
  Sc.tick(Sc.get('onceLate').nextDue + 26);
  ok(!warns.some((w) => w.tag === 'sched/overdue' && w.fields && w.fields.task === 'onceLate'),
    'S-T1 once 任务（after，intervalMs=delay）晚到 26ms 不报 sched/overdue');
  Sc.add({ id: 'periodLate', level: 'L', intervalMs: 100, run: () => { } });
  Sc.tick(Sc.get('periodLate').nextDue + 1000);
  ok(warns.some((w) => w.tag === 'sched/overdue' && w.fields && w.fields.task === 'periodLate'),
    'S-T2 周期任务超过 3 倍间隔仍报 sched/overdue');
  Sc.add({ id: 'longTick', level: 'M', maxTaskMs: 200, intervalMs: 1000, run: () => { fake += 150; } });
  Sc.get('longTick').nextDue = fake - 1;
  Sc.tick(fake);
  ok(!warns.some((w) => w.tag === 'sched/slow' && w.fields && w.fields.task === 'longTick'),
    'S-T3 maxTaskMs=200 的 M 任务跑 150ms 不报 sched/slow（覆盖 M 默认 120ms）');
  ok(!warns.some((w) => w.tag === 'sched/cap' && w.fields && w.fields.task === 'longTick'),
    'S-T4 同上不触发 sched/cap 退避');
  eq(Sc.get('longTick').stats.capped, 0, 'S-T5 没有记录 capped');
  Sc._setClock(null);
  ctx.h.Logger.warn = origWarn;
}

console.log('\n----------------------------------------');
console.log('调度器部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
