// 地图边界与遍历越界：地图边界读取来源 / treasure sweep 越界跳过（不跳镜头）/ mapJump 越界拒绝 / 全越界结束
import { makeGameEnv, bootHelper, sleep } from './env.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

// 虚拟计时器：sweep 每步真实等 500ms，注入后按虚拟时间顺序立即执行。
function makeVirtualTimers(startMs) {
  let t = startMs;
  let seq = 0;
  const queue = new Map();
  class FakeDate extends Date {
    constructor(...args) { if (args.length === 0) super(t); else super(...args); }
    static now() { return t; }
  }
  function setTimeout(fn, ms) {
    const id = ++seq;
    queue.set(id, { at: t + Math.max(0, Number(ms) || 0), fn, id });
    return id;
  }
  function clearTimeout(id) { queue.delete(id); }
  function runNext() {
    let best = null;
    for (const item of queue.values()) if (!best || item.at < best.at || (item.at === best.at && item.id < best.id)) best = item;
    if (!best) return false;
    queue.delete(best.id);
    t = Math.max(t, best.at);
    best.fn();
    return true;
  }
  return { FakeDate, setTimeout, clearTimeout, runNext, now: () => t };
}

// =====================================================================
console.log('\n=== S-A: 地图边界读取来源（WorldMap 静态 / singleton / 读不到保守） ===');
{
  // ① WorldMap 静态 getter
  const env = makeGameEnv();
  env.win.cc.WorldMap = class WorldMap { static get mapWidth() { return 1200; } static get mapHeight() { return 1200; } };
  const ctx = bootHelper(env);
  const b = ctx.h.mapBounds.read();
  eq(b.width, 1200, 'A1 WorldMap 静态 getter → width=1200');
  eq(b.height, 1200, 'A1 WorldMap 静态 getter → height=1200');
  eq(b.known, true, 'A1 bounds known=true');
  ok(/WorldMap/.test(String(b.via)), 'A1 via 记 WorldMap（' + b.via + '）');
  eq(ctx.h.mapBounds.outOfBounds(-1, 0, b), true, 'A1 x<0 越界');
  eq(ctx.h.mapBounds.outOfBounds(0, -1, b), true, 'A1 y<0 越界');
  eq(ctx.h.mapBounds.outOfBounds(1199, 1199, b), false, 'A1 1199,1199 合法（有效格 0..width-1）');
  eq(ctx.h.mapBounds.outOfBounds(1200, 10, b), true, 'A1 x=width 越界');
  eq(ctx.h.mapBounds.outOfBounds(10, 1200, b), true, 'A1 y=height 越界');
}
{
  // ② UserPlayerInfo singleton
  const env = makeGameEnv();
  env.win.cc.UserPlayerInfo = { mapWidth: 900, mapHeight: 800 };
  const ctx = bootHelper(env);
  const b = ctx.h.mapBounds.read();
  eq(b.width, 900, 'A2 singleton → width=900');
  eq(b.height, 800, 'A2 singleton → height=800');
  eq(b.known, true, 'A2 singleton bounds known=true');
  ok(/UserPlayerInfo/.test(String(b.via)), 'A2 via 记 UserPlayerInfo（' + b.via + '）');
  eq(ctx.h.mapBounds.outOfBounds(905, 10, b), true, 'A2 超出 singleton 宽度 → 越界');
}
{
  // ③ 读不到 → via=unknown，只拒负坐标（不写死宽高）
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const b = ctx.h.mapBounds.read();
  eq(b.known, false, 'A3 读不到 bounds → known=false');
  eq(b.via, 'unknown', 'A3 读不到 bounds → via=unknown');
  eq(b.width, null, 'A3 读不到 bounds → width=null（不写死）');
  eq(b.height, null, 'A3 读不到 bounds → height=null');
  eq(ctx.h.mapBounds.outOfBounds(-1, 671, b), true, 'A3 bounds 未知 → 负坐标保守拒');
  eq(ctx.h.mapBounds.outOfBounds(157, 671, b), false, 'A3 bounds 未知 → 正坐标放行');
}

// =====================================================================
console.log('\n=== S-B: treasure sweep 越界格跳过（不跳镜头），合法格照跳 ===');
{
  const env = makeGameEnv();
  env.win.cc.WorldMap = { mapWidth: 1200, mapHeight: 1200 };
  env.camMgr.currentCamera = null;   // 无相机 → centerGrid 用 session city（(43,471)）
  const vt = makeVirtualTimers(Date.now());
  const ctx = bootHelper(env, null, { Date: vt.FakeDate, setTimeout: vt.setTimeout, clearTimeout: vt.clearTimeout });
  const S = ctx.h.SearchSession;
  const runtime = ctx.runtime;
  runtime.searchSession = { mode: 'all', treasureKinds: new Set(['rob']), cityX: 43, cityY: 471, startedAt: Date.now(), visitedCells: new Set(), attempt: 0 };
  runtime.sessionTargets = { caravan: false, treasure: true, robSweep: true };
  runtime.lastSceneName = 'slg_worldmap_kvk_1006';
  ctx.clearLogs();
  env.calls.jump.length = 0;

  const st = S._treasureSweepStart('test-oob');
  eq(st.ok, true, 'B1 sweep 启动 ok');
  eq(st.centerGrid && st.centerGrid.x, 43, 'B1 centerGrid.x=43（session city）');
  eq(st.centerGrid && st.centerGrid.y, 471, 'B1 centerGrid.y=471');
  eq(st.stepCells, 200, 'B1 stepCells=200');
  const startLog = ctx.findLogs('treasure/sweep-start').pop();
  ok(!!startLog, 'B1 写 treasure/sweep-start');
  eq(startLog.fields.mapBounds && startLog.fields.mapBounds.width, 1200, 'B1 sweep-start 记 mapBounds.width=1200');
  eq(startLog.fields.mapBounds && startLog.fields.mapBounds.height, 1200, 'B1 sweep-start 记 mapBounds.height=1200');
  ok(/WorldMap/.test(String(startLog.fields.boundsVia)), 'B1 sweep-start 记 boundsVia=WorldMap…（' + startLog.fields.boundsVia + '）');

  let guard = 0;
  while (S._treasureSweepState().active && guard++ < 10000) { if (!vt.runNext()) break; await sleep(0); }
  eq(S._treasureSweepState().active, false, 'B1 整轮跑完（inactive）');

  const stopLog = ctx.findLogs('treasure/sweep-stop').pop();
  ok(!!stopLog, 'B1 写 treasure/sweep-stop');
  eq(stopLog.fields.reason, 'exhausted', 'B1 全 offset 走完 → reason=exhausted');
  eq(stopLog.fields.skippedCount, 3, 'B1 skippedCount=3（dx=-1 的三个越界格）');
  eq(stopLog.fields.mapBounds && stopLog.fields.mapBounds.width, 1200, 'B1 sweep-stop 也记 mapBounds');
  eq(stopLog.fields.emptyStreak, 1, 'B1 空扫一次 → emptyStreak=1');
  eq(stopLog.fields.cooldownMs, 120000, 'B1 空扫后冷却翻倍到 120s（下一次扫图退避）');
  eq(ctx.h.SearchSession._SWEEP.EMPTY_MAX_COOLDOWN_MS, 300000, 'B1 空扫最大冷却 300s');

  const skips = ctx.findLogs('treasure/sweep-skip');
  eq(skips.length, 3, 'B1 写 3 条 treasure/sweep-skip');
  eq(skips.map((l) => l.fields.gridX + ',' + l.fields.gridY).sort().join(' '), '-157,271 -157,471 -157,671', 'B1 越界格就是 -157,271 / -157,471 / -157,671');
  ok(skips.every((l) => l.fields.outOfBounds === true), 'B1 sweep-skip 都标 outOfBounds');
  ok(skips.every((l) => l.fields.jumped === false), 'B1 sweep-skip 都不跳转（越界格不跳镜头）');
  ok(skips.every((l) => l.fields.mapBounds && l.fields.mapBounds.width === 1200), 'B1 sweep-skip 带 mapBounds');
  ok(skips.every((l) => /WorldMap/.test(String(l.fields.boundsVia))), 'B1 sweep-skip 带 boundsVia');

  const steps = ctx.findLogs('treasure/sweep-step');
  eq(steps.length, 6, 'B1 6 个合法步（9 - 3 越界）');
  ok(steps.every((l) => l.fields.outOfBounds === false), 'B1 sweep-step 标 outOfBounds=false');
  eq(steps[0].fields.moved, false, 'B1 中心步不动相机（已可见）');
  ok(steps.slice(1).every((l) => l.fields.moved === true), 'B1 其余 5 个合法点都平滑移动了');
  ok(steps.slice(1).every((l) => l.fields.jumped === false), 'B1 遍历步不再用 0.2s 瞬跳（jumped=false）');
  ok(steps.slice(1).every((l) => /cameraMoveToPos/.test(String(l.fields.panVia))), 'B1 走 cameraMoveToPos 平滑移动');
  eq(steps.slice(1).map((l) => l.fields.gridX + ',' + l.fields.gridY).join(' '), '43,271 243,471 43,671 243,271 243,671', 'B1 移动坐标顺序 = offsets 顺序（跳过越界）');

  eq(env.calls.jump.length, 0, 'B1 遍历一次 jumpToMapPos 都不调（不瞬移）');
  eq(env.calls.cameraMove.length, 5, 'B1 5 个合法步各 1 次 cameraMoveToPos（越界 3 次没动相机）');
  ok(env.calls.cameraMove.every((c) => c.dur >= 0.6 && c.dur <= 1.8), 'B1 每次平滑时长 0.6–1.8s', env.calls.cameraMove.map((c) => c.dur));
  ok(env.calls.cameraMove.every((c) => c.bl === false), 'B1 平移不瞬移（bl=false）');
  ok(env.calls.cameraMove.every((c) => c.worldPos.x >= 0 && c.worldPos.z <= 0 && c.worldPos.x < 1200 && -c.worldPos.z < 1200), 'B1 相机只移动到地图内坐标', env.calls.cameraMove);
  ok(ctx.findLogs('map/jump').every((l) => !/skipped/.test(String(l.msg))), 'B1 没有 map/jump skipped（越界在 sweep 层就被拦掉）');
}

// =====================================================================
console.log('\n=== S-C: 全越界 → 直接 finish exhausted ===');
{
  const env = makeGameEnv();
  env.win.cc.WorldMap = { mapWidth: 100, mapHeight: 100 };
  env.camMgr.currentCamera = null;
  const ctx = bootHelper(env);
  const S = ctx.h.SearchSession;
  const runtime = ctx.runtime;
  runtime.searchSession = { mode: 'all', treasureKinds: new Set(['rob']), cityX: 43, cityY: 471, startedAt: Date.now(), visitedCells: new Set(), attempt: 0 };
  runtime.sessionTargets = { caravan: false, treasure: true, robSweep: true };
  runtime.lastSceneName = 'slg_worldmap_kvk_1006';
  ctx.clearLogs();
  env.calls.jump.length = 0;
  S._treasureSweepStart('test-all-oob');
  eq(S._treasureSweepState().active, false, 'C1 全越界 → 立刻结束（不再排定时器）');
  const stopLog = ctx.findLogs('treasure/sweep-stop').pop();
  eq(stopLog && stopLog.fields.reason, 'exhausted', 'C1 全越界 finish reason=exhausted');
  eq(stopLog && stopLog.fields.skippedCount, 9, 'C1 skippedCount=9（全部 offset 越界）');
  eq(ctx.findLogs('treasure/sweep-step').length, 0, 'C1 一步都没跳');
  eq(env.calls.jump.length, 0, 'C1 jumpToMapPos 一次都没调用');
}

// =====================================================================
console.log('\n=== S-D: mapJump 越界拒绝（写 map/jump skipped 日志，不发游戏跳转） ===');
{
  const env = makeGameEnv();
  env.win.cc.WorldMap = { mapWidth: 100, mapHeight: 100 };
  const ctx = bootHelper(env);
  ctx.clearLogs();
  env.calls.jump.length = 0;

  eq(ctx.h.mapJump.toGrid(-157, 671), false, 'D1 mapJumpToGridTop(-157,671)=false');
  const jr1 = ctx.h.mapJump.lastResult();
  eq(jr1.err, 'out-of-bounds', 'D1 lastResult.err=out-of-bounds');
  eq(jr1.jumped, false, 'D1 lastResult.jumped=false');
  eq(env.calls.jump.length, 0, 'D1 越界不发游戏跳转');
  const skipLog = ctx.findLogs('map/jump').pop();
  ok(!!skipLog && /skipped/.test(String(skipLog.msg)), 'D1 写 map/jump skipped 日志');
  eq(skipLog.fields.skipped, 'out-of-bounds', 'D1 map/jump 日志 skipped=out-of-bounds');
  eq(skipLog.fields.mapBounds && skipLog.fields.mapBounds.width, 100, 'D1 map/jump 日志带 mapBounds');

  eq(ctx.h.mapJump.toGrid(43, 471), false, 'D1 (43,471) 也越界（bounds 100x100）');
  eq(ctx.h.mapJump.toGrid(43, 71), true, 'D1 合法点仍可跳');
  eq(env.calls.jump.length, 1, 'D1 合法点发了 1 次跳转');
}

// =====================================================================
console.log('\n=== S-E: 边界读不到时保守 —— 负坐标不跳，正坐标放行 ===');
{
  const env = makeGameEnv();   // 没有任何 map 边界来源 → via=unknown
  const ctx = bootHelper(env);
  ctx.clearLogs();
  env.calls.jump.length = 0;
  eq(ctx.h.mapJump.toGrid(-157, 271), false, 'E1 bounds 未知 → 负坐标被拒');
  eq(env.calls.jump.length, 0, 'E1 被拒不跳');
  eq(ctx.h.mapJump.toGrid(43, 271), true, 'E1 bounds 未知 → 正坐标仍可跳');
  eq(env.calls.jump.length, 1, 'E1 正坐标跳了 1 次');
}

// =====================================================================
console.log('\n=== S-F: 相机 origin 回退到节点坐标时不启动扫图（不空扫/不退避） ===');
{
  const env = makeGameEnv();
  env.win.cc.WorldMap = { mapWidth: 1200, mapHeight: 1200 };
  env.camMgr.currentCamera = { node: { position: { x: -44.03, y: 73.65, z: 52.7 } }, orthoHeight: 10 };
  const ctx = bootHelper(env);
  const S = ctx.h.SearchSession;
  const runtime = ctx.runtime;
  runtime.searchSession = { mode: 'all', treasureKinds: new Set(['protect', 'rob']), cityX: 43, cityY: 471, startedAt: Date.now(), visitedCells: new Set(), attempt: 0 };
  runtime.sessionTargets = { caravan: false, treasure: true, robSweep: true };
  runtime.lastSceneName = 'slg_worldmap_kvk_1006';
  ctx.clearLogs();
  env.calls.jump.length = 0;
  const st = S._treasureSweepStart('test-bad-origin');
  eq(st.ok, false, 'F1 回退相机 origin 时扫图不启动');
  eq(st.reason, 'invalid-camera-origin', 'F1 reason=invalid-camera-origin');
  eq(S._treasureSweepState().active, false, 'F1 不进入 active');
  eq(S._treasureSweepState().emptyStreak || 0, 0, 'F1 不增加 emptyStreak');
  eq(ctx.findLogs('treasure/sweep-start').length, 0, 'F1 不写 sweep-start');
  eq(ctx.findLogs('treasure/sweep-skip').length, 0, 'F1 不产生越界跳过');
  ok(env.calls.jump.length === 0, 'F1 不调用地图跳转');
  const ab = ctx.findLogs('treasure/sweep-abort').pop();
  ok(!!ab && ab.fields.reason === 'invalid-camera-origin', 'F1 写 sweep-abort invalid-camera-origin');
  ok(!!ab && ab.fields.originScreen === null, 'F1b sweep-abort 带 originScreen（无 touch 相机时为 null）');
  ok(!!ab && !!ab.fields.originGrid, 'F1c sweep-abort 带 originGrid（定位用）');
}

// =====================================================================
console.log('\n=== S-F2: 已有 rob 候选时不启动扫图（有可处理候选就不扫，避免相机反复巡航） ===');
{
  const env = makeGameEnv();
  env.win.cc.WorldMap = { mapWidth: 1200, mapHeight: 1200 };
  env.camMgr.currentCamera = null;
  const vt = makeVirtualTimers(Date.now());
  const ctx = bootHelper(env, null, { Date: vt.FakeDate, setTimeout: vt.setTimeout, clearTimeout: vt.clearTimeout });
  const S = ctx.h.SearchSession;
  const runtime = ctx.runtime;
  runtime.searchSession = { mode: 'all', treasureKinds: new Set(['rob']), cityX: 43, cityY: 471, startedAt: Date.now(), visitedCells: new Set(), attempt: 0 };
  runtime.sessionTargets = { caravan: false, treasure: true, robSweep: true };
  runtime.lastSceneName = 'slg_worldmap_kvk_1006';
  ctx.clearLogs();
  const started = S._treasureSweepMaybeStart(3, 'test-rob-present');
  eq(started, false, 'F2-1 robCount=3 时不启动 sweep（已有可处理候选，不再反复巡航）');
  eq(!!(S._treasureSweepState() && S._treasureSweepState().active), false, 'F2-2 sweep 不进入 active');
  const started0 = S._treasureSweepMaybeStart(0, 'test-no-rob');
  eq(started0, true, 'F2-3 robCount=0 时正常启动 sweep');
  eq(S._treasureSweepState().active, true, 'F2-4 sweep 进入 active');
  S._treasureSweepAbort('test-cleanup');
}

// =====================================================================
console.log('\n=== S-X: 非世界地图场景不扫格（scene 门禁）；途中切场景 abort scene-changed ===');
{
  const env = makeGameEnv();
  env.win.cc.WorldMap = { mapWidth: 1200, mapHeight: 1200 };
  env.camMgr.currentCamera = null;
  const vt = makeVirtualTimers(Date.now());
  const ctx = bootHelper(env, null, { Date: vt.FakeDate, setTimeout: vt.setTimeout, clearTimeout: vt.clearTimeout });
  const S = ctx.h.SearchSession;
  const runtime = ctx.runtime;
  runtime.searchSession = { mode: 'all', treasureKinds: new Set(['rob']), cityX: 43, cityY: 471, startedAt: Date.now(), visitedCells: new Set(), attempt: 0 };
  runtime.sessionTargets = { caravan: false, treasure: true, robSweep: true };
  runtime.lastSceneName = 'HrGameSceneEnter';
  ctx.clearLogs();
  eq(S._treasureSweepMaybeStart(0, 'test-town'), false, 'X1 城镇场景（HrGameSceneEnter）不启动 sweep');
  eq(S._treasureSweepStart('test-town-direct').ok, false, 'X2 城镇场景直接 Start 被拒');
  eq(ctx.findLogs('treasure/sweep-start').length, 0, 'X2 不写 sweep-start');
  runtime.lastSceneName = 'slg_worldmap_kvk_1006';
  const st = S._treasureSweepStart('test-world');
  eq(st.ok, true, 'X3 世界地图场景可启动');
  const startLog = ctx.findLogs('treasure/sweep-start').pop();
  eq(startLog.fields.scene, 'slg_worldmap_kvk_1006', 'X3 sweep-start 记 scene');
  eq(startLog.fields.stepCells, 200, 'X3 sweep-start 记 stepCells=200');
  runtime.lastSceneName = 'HrGameSceneEnter';
  let g = 0;
  while (S._treasureSweepState().active && g++ < 50) { if (!vt.runNext()) break; await sleep(0); }
  eq(S._treasureSweepState().active, false, 'X4 途中切场景后 sweep 停止');
  const ab = ctx.findLogs('treasure/sweep-abort').pop();
  ok(!!ab && ab.fields.reason === 'scene-changed', 'X4 abort reason=scene-changed');
  eq(S._treasureSweepState().emptyStreak, 1, 'X5 abort 也累加 emptyStreak（退避）→ 1');
}

// =====================================================================
console.log('\n=== S-P: mapPan 平滑移动（cameraMoveToPos、带当前 ortho、越界拒绝） ===');
{
  const env = makeGameEnv();
  env.win.cc.WorldMap = { mapWidth: 1200, mapHeight: 1200 };
  env.camMgr.currentCamera = { node: { position: { x: 0, y: 0, z: 0 } }, orthoHeight: 2.2 };
  const ctx = bootHelper(env);
  env.calls.cameraMove.length = 0;
  env.calls.jump.length = 0;
  const p = ctx.h.mapPan.toGrid(10, 20, 0.3);
  eq(p.ok, true, 'P1 mapPan 小 duration 也能移动');
  eq(p.via, 'cameraMoveToPos', 'P1 走 cameraMoveToPos');
  eq(env.calls.cameraMove.length, 1, 'P1 调 1 次 cameraMoveToPos');
  eq(env.calls.jump.length, 0, 'P1 不调 jumpToMapPos（不瞬移）');
  eq(env.calls.cameraMove[0].dur, 0.6, 'P1 duration 下限 0.6s');
  eq(env.calls.cameraMove[0].zoom, 2.2, 'P1 带当前 ortho=2.2（不落默认 2.6）');
  eq(env.calls.cameraMove[0].bl, false, 'P1 bl=false（平移，不瞬移）');
  const g = ctx.h.mapPan.cameraGrid();
  eq(g && g.x, 10, 'P2 cameraGrid 读回相机格 x=10');
  eq(g && g.y, 20, 'P2 cameraGrid 读回相机格 y=20');
  const p2 = ctx.h.mapPan.toGrid(10, 400, 5);
  eq(p2.dur, 1.8, 'P3 duration 上限 1.8s');
  const oob = ctx.h.mapPan.toGrid(1200, 10, 1);
  eq(oob.ok, false, 'P4 越界不移动相机');
  eq(oob.err, 'out-of-bounds', 'P4 err=out-of-bounds');
  eq(env.calls.cameraMove.length, 2, 'P4 越界不多发 cameraMoveToPos');
  const env2 = makeGameEnv();
  env2.camMgr.cameraMoveToPos = null;
  const ctx2 = bootHelper(env2);
  const noApi = ctx2.h.mapPan.toGrid(5, 5, 1);
  eq(noApi.ok, false, 'P5 无 cameraMoveToPos → 不移动');
  eq(noApi.err, 'no-camera-api', 'P5 err=no-camera-api');
}

// =====================================================================
console.log('\n=== S-U: 扫描中用户移动相机 → 立即让路 abort（user-moved-camera） ===');
{
  const env = makeGameEnv();
  env.win.cc.WorldMap = { mapWidth: 1200, mapHeight: 1200 };
  env.camMgr.currentCamera = null;
  const vt = makeVirtualTimers(Date.now());
  const ctx = bootHelper(env, null, { Date: vt.FakeDate, setTimeout: vt.setTimeout, clearTimeout: vt.clearTimeout });
  const S = ctx.h.SearchSession;
  const runtime = ctx.runtime;
  runtime.searchSession = { mode: 'all', treasureKinds: new Set(['rob']), cityX: 43, cityY: 471, startedAt: Date.now(), visitedCells: new Set(), attempt: 0 };
  runtime.sessionTargets = { caravan: false, treasure: true, robSweep: true };
  runtime.lastSceneName = 'slg_worldmap_kvk_1006';
  ctx.clearLogs();
  env.calls.cameraMove.length = 0;
  env.calls.jump.length = 0;
  const st = S._treasureSweepStart('test-user-move');
  eq(st.ok, true, 'U1 sweep 启动');
  let g = 0;
  while (env.calls.cameraMove.length === 0 && g++ < 20) { if (!vt.runNext()) break; await sleep(0); }
  eq(env.calls.cameraMove.length, 1, 'U1 第 2 步已发 1 次平滑移动');
  eq(S._treasureSweepState().active, true, 'U1 扫描前仍 active');
  // 用户在相机到位前后拖走视图：当前相机格远离本步目标格
  env.camMgr.currentCamera = { node: { position: { x: 900.5, y: 0, z: -900.5 } }, orthoHeight: 2.6 };
  let k = 0;
  while (S._treasureSweepState().active && k++ < 200) { if (!vt.runNext()) break; await sleep(0); }
  eq(S._treasureSweepState().active, false, 'U2 扫描时发现相机被用户移走 → 立即 abort');
  const ab = ctx.findLogs('treasure/sweep-abort').pop();
  ok(!!ab && ab.fields.reason === 'user-moved-camera', 'U2 abort reason=user-moved-camera');
  eq(S._treasureSweepState().steps, 2, 'U2 abort 时只走 2 步（中心 + 1 个平移步，不继续扫）');
  eq(env.calls.jump.length, 0, 'U2 不跳相机');
}

// =====================================================================
console.log('\n=== S-U3: 相机偏离阈值边界（8 格放行、9 格才让路） ===');
{
  const env = makeGameEnv();
  env.win.cc.WorldMap = { mapWidth: 1200, mapHeight: 1200 };
  env.camMgr.currentCamera = null;
  const vt = makeVirtualTimers(Date.now());
  const ctx = bootHelper(env, null, { Date: vt.FakeDate, setTimeout: vt.setTimeout, clearTimeout: vt.clearTimeout });
  const S = ctx.h.SearchSession;
  const runtime = ctx.runtime;
  runtime.searchSession = { mode: 'all', treasureKinds: new Set(['rob']), cityX: 43, cityY: 471, startedAt: Date.now(), visitedCells: new Set(), attempt: 0 };
  runtime.sessionTargets = { caravan: false, treasure: true, robSweep: true };
  runtime.lastSceneName = 'slg_worldmap_kvk_1006';
  ctx.clearLogs();
  env.calls.cameraMove.length = 0;
  const st = S._treasureSweepStart('test-drift-edge');
  eq(st.ok, true, 'U3-1 sweep 启动');
  let g = 0;
  while (env.calls.cameraMove.length === 0 && g++ < 20) { if (!vt.runNext()) break; await sleep(0); }
  eq(env.calls.cameraMove.length, 1, 'U3-2 第 2 步已发 1 次平滑移动');
  // 本步目标格 = 中心(43,471) + offset(0,-1)*200 = (43,271)；把相机放到 (51,271) = 正好偏 8 格
  const w8 = env.MapUtils.gridPosToWorldPos(51, 271);
  env.camMgr.currentCamera = { node: { position: { x: w8.x, y: 0, z: w8.z } }, orthoHeight: 2.6 };
  let k = 0;
  while (S._treasureSweepState().active && k++ < 200) { if (!vt.runNext()) break; await sleep(0); }
  eq(S._treasureSweepState().active, false, 'U3-3 整轮跑完');
  ok(ctx.findLogs('treasure/sweep-abort').every((l) => l.fields.reason !== 'user-moved-camera'), 'U3-4 偏离 8 格不触发 user-moved-camera（>8 才让路）');
  const st5 = ctx.findLogs('treasure/sweep-stop').pop();
  eq(st5 && st5.fields.reason, 'exhausted', 'U3-5 8 格内照常扫完（exhausted）');
}

// =====================================================================
console.log('\n=== S-R: 扫格恢复相机走平滑 1.2s（不瞬移），campPeek 恢复保持瞬回 ===');
{
  const env = makeGameEnv();
  env.camMgr.currentCamera = { node: { position: { x: 5, y: 0, z: -5 } }, orthoHeight: 2.2 };
  const ctx = bootHelper(env);
  env.calls.cameraMove.length = 0;
  const ground = { x: 10.5, y: 0, z: -20.5 };
  const r1 = ctx.h.MobCampProto._campPeekRestoreCamera({ x: ground.x, y: 0, z: ground.z, ortho: 2.2, gridX: 10, gridY: 20, ground }, 'sweep:test', true);
  eq(r1.restored, true, 'R1 sweep 恢复调用成功');
  eq(env.calls.cameraMove.length, 1, 'R1 调 1 次 cameraMoveToPos');
  eq(env.calls.cameraMove[0].bl, false, 'R1 平滑恢复 bl=false（不瞬移）');
  eq(env.calls.cameraMove[0].dur, 1.2, 'R1 平滑恢复时长 1.2s');
  eq(env.calls.cameraMove[0].zoom, 2.2, 'R1 恢复带当前 ortho=2.2');
  env.calls.cameraMove.length = 0;
  const r2 = ctx.h.MobCampProto._campPeekRestoreCamera({ x: ground.x, y: 0, z: ground.z, ortho: 2.2, ground }, 'peek:test', false);
  eq(r2.restored, true, 'R2 campPeek 恢复调用成功');
  eq(env.calls.cameraMove[0].bl, true, 'R2 campPeek 恢复仍瞬回（bl=true）');
  eq(env.calls.cameraMove[0].dur, 0.02, 'R2 campPeek 恢复时长 0.02s');
  const env3 = makeGameEnv();
  env3.camMgr.cameraMoveToPos = null;
  const ctx3 = bootHelper(env3);
  env3.calls.onlyMove.length = 0;
  const r3 = ctx3.h.MobCampProto._campPeekRestoreCamera({ x: ground.x, y: 0, z: ground.z, ortho: 2.2, gridX: 10, gridY: 20, ground }, 'sweep:test', true);
  eq(r3.restored, false, 'R3 cameraMoveToPos 缺失 → 恢复失败（留 err）');
  eq(env3.calls.onlyMove.length, 0, 'R3 不再用 onlyMoveCameraToPosImmediately 瞬时兜底');
}

// =====================================================================
console.log('\n=== S-G: tick 决策路径只用轻量快照（C7） ===');
{
  const env = makeGameEnv();
  // tick 要求逻辑上下文可用：stub 里补一个最小 director/scene。
  env.win.cc.director = { getScene: () => ({ name: 'stub-scene' }) };
  const ctx = bootHelper(env);
  const S = ctx.h.SearchSession;
  const runtime = ctx.runtime;
  S._diagLightReset();
  // 记录 engineProbe 真正读 cc.view 的次数：完整 diagSnapshot 每次都读，轻量复用不读。
  let viewReads = 0;
  const logicWin = runtime.discovered.logicWin;
  logicWin.cc.view = {
    getVisibleSize() { viewReads++; return { width: 1200, height: 800 }; },
    getFrameSize() { viewReads++; return { width: 1200, height: 800 }; },
    getDesignResolutionSize() { viewReads++; return { width: 1200, height: 800 }; },
    getDevicePixelRatio() { viewReads++; return 1; }
  };
  runtime.locked = true;
  const ss = { mode: 'all', treasureKinds: new Set(), startedAt: Date.now(), visitedCells: new Set(), attempt: 0, _tickLastStartAt: 0 };
  runtime.searchSession = ss;
  S.tick('timer', 'map');
  const after1 = viewReads;
  ok(after1 > 0, 'G1 首次 tick 做完整探测（engineProbe 读到 cc.view）', { after1 });
  // 第二拍同布局：签名不变 → 复用上次快照，不再探测。
  ss._tickLastStartAt = 0;
  S.tick('timer', 'map');
  eq(viewReads, after1, 'G2 布局未变时 tick 不再重复探测');
  // 布局变化（窗口尺寸变）→ 必须重新探测。
  ctx.w.innerWidth = 1000;
  ss._tickLastStartAt = 0;
  S.tick('timer', 'map');
  ok(viewReads > after1, 'G3 布局签名变化时重新探测', { viewReads, after1 });
  runtime.searchSession = null;
}

// =====================================================================
console.log('\n=== S-H: diag/scene-snapshot 周期日志不再输出（负向守护；diagSnapshot 仍返回快照） ===');
{
  const env = makeGameEnv();
  env.win.cc.director = { getScene: () => ({ name: 'stub-scene' }) };
  const ctx = bootHelper(env);
  const S = ctx.h.SearchSession;
  ctx.clearLogs();
  // diagSnapshot 仍返回 viewport/engine（探针还在，只是不再周期写日志）。
  const snap = S.diagSnapshot('h-1');
  ok(!!snap && !!snap.viewport && !!snap.engine, 'H1 diagSnapshot 仍返回 viewport / engine');
  eq(ctx.findLogs('diag/scene-snapshot').length, 0, 'H2 完整快照不写 diag/scene-snapshot 日志');
  // 布局变化时 diag/layout-change 仍保留（证明快照探测真的跑到了）。
  ctx.w.innerWidth = 1000;
  S.diagSnapshot('h-2');
  eq(ctx.findLogs('diag/layout-change').length, 1, 'H3 布局变化仍写 diag/layout-change（探针路径有效）');
  eq(ctx.findLogs('diag/scene-snapshot').length, 0, 'H4 布局变化也不写 diag/scene-snapshot 日志');
  // 轻量快照（tick 决策路径）同样不写。
  S._diagLightReset();
  S._diagSnapshotLight('h-3');
  S._diagSnapshotLight('h-4');
  eq(ctx.findLogs('diag/scene-snapshot').length, 0, 'H5 轻量快照也不写 diag/scene-snapshot 日志');
}

console.log('\n----------------------------------------');
console.log('边界部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
