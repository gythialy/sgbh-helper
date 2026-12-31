// 本地数据 vs 服务器数据的对比留痕：compare 判定 / 日志字段 / 统计汇总 / 两侧缺失记 unknown
import { makeGameEnv, bootHelper } from './env.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

function newCtx() {
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  return ctx;
}

// ServerCompare 经 CaravanProto 导出，与 caravan 的位置对比共用同一份统计。
function S(ctx) { return ctx.h.CaravanProto._serverCompare; }

// ---------- compare 判定 ----------
{
  const ctx = newCtx();
  const C = S(ctx);

  const m = C.compare(10, 10, 0);
  eq(m.state, 'match', 'exact equal is match');
  eq(m.absDiff, 0, 'exact equal absDiff 0');

  const t = C.compare(10.4, 10, 0.5);
  eq(t.state, 'match', 'within tolerance is match');
  ok(t.absDiff > 0.3 && t.absDiff < 0.5, 'absDiff keeps real distance', t.absDiff);

  const mm = C.compare(12, 10, 1);
  eq(mm.state, 'mismatch', 'beyond tolerance is mismatch');
  eq(mm.diff, 2, 'diff is local - server');
  eq(mm.absDiff, 2, 'absDiff is absolute');

  const u1 = C.compare(null, 10, 0);
  eq(u1.state, 'unknown', 'missing local is unknown');
  eq(u1.diff, null, 'unknown has no diff');
  const u2 = C.compare(10, undefined, 0);
  eq(u2.state, 'unknown', 'missing server is unknown');
  const u3 = C.compare('abc', 10, 0);
  eq(u3.state, 'unknown', 'non-numeric local is unknown');
  const u4 = C.compare('10', '10', 0);
  eq(u4.state, 'match', 'numeric strings compare as numbers');

  const neg = C.compare(-5, -5, 0);
  eq(neg.state, 'match', 'negative values match');
  const negTol = C.compare(-5.2, -5, 0.1);
  eq(negTol.state, 'mismatch', 'negative diff beyond tolerance');
}

// ---------- record 写日志 + 统计 ----------
{
  const ctx = newCtx();
  const C = S(ctx);
  ctx.clearLogs();

  const f1 = C.record('grid-x', 'caravan abc x', 10, 10, { tol: 1, localVia: 'interp-linear', serverVia: 'army.gridX' });
  eq(f1.state, 'match', 'record returns fields with state');
  eq(f1.localVia, 'interp-linear', 'localVia carried into fields');
  eq(f1.serverVia, 'army.gridX', 'serverVia carried into fields');
  eq(ctx.findLogs('compare/grid-x').length, 1, 'one debug log for match');
  eq(ctx.findLogs('compare/grid-x')[0].msg, 'local vs server compare', 'match uses compare message');

  const f2 = C.record('grid-x', 'caravan def x', 40, 10, { tol: 1 });
  eq(f2.state, 'mismatch', 'record detects mismatch');
  const warns = ctx.logs.filter((l) => l.level === 'warn' && l.tag === 'compare/grid-x');
  eq(warns.length, 1, 'mismatch logs at warn level');
  eq(warns[0].msg, 'local vs server mismatch', 'mismatch uses mismatch message');

  const f3 = C.record('grid-y', 'caravan abc y', null, 10, {});
  eq(f3.state, 'unknown', 'null local recorded as unknown');

  const sum = C.summary();
  eq(sum.total, 3, 'summary total counts every record');
  eq(sum.match, 1, 'summary match count');
  eq(sum.mismatch, 1, 'summary mismatch count');
  eq(sum.unknown, 1, 'summary unknown count');
  eq(sum.byKind['grid-x'].total, 2, 'byKind groups per kind');
  eq(sum.byKind['grid-y'].unknown, 1, 'byKind tracks unknown');
  eq(sum.last.state, 'unknown', 'last record kept');

  C.reset();
  const sum2 = C.summary();
  eq(sum2.total, 0, 'reset clears stats');
  eq(sum2.last, null, 'reset clears last');
}

// ---------- 默认容差：未给 tol 时要求完全相等 ----------
{
  const ctx = newCtx();
  const C = S(ctx);
  eq(C.compare(1, 1, undefined).state, 'match', 'no tol, equal is match');
  eq(C.compare(1.0001, 1, undefined).state, 'mismatch', 'no tol, any difference is mismatch');
  eq(C.compare(5, 5, -3).state, 'match', 'negative tol treated as 0');
}

// ---------- 日志字段带 extra ----------
{
  const ctx = newCtx();
  const C = S(ctx);
  ctx.clearLogs();
  C.record('setout-x', 'setout x', 100, 101, { tol: 0, extra: { candidateKey: 'mob:12:34', seq: 7 } });
  const entry = ctx.logs.filter((l) => l.tag === 'compare/setout-x').pop();
  ok(!!entry, 'setout-x log exists');
  eq(entry.fields.candidateKey, 'mob:12:34', 'extra candidateKey merged into fields');
  eq(entry.fields.seq, 7, 'extra seq merged into fields');
  eq(entry.fields.diff, -1, 'diff logged for mismatch');
}

// =====================================================================
// 2026-12-25 新增：opt.throttleMs 节流 + 9 项 11 kind（docs/server-compare-spec.md §7）
// =====================================================================
import fs from 'node:fs';

function clockCtx(env, clock) { return bootHelper(env, null, { Date: clock.Date }); }

function fakeClock(startMs) {
  let now = startMs;
  function FakeDate(...args) { return args.length === 0 ? new Date(now) : new Date(...args); }
  FakeDate.now = () => now;
  FakeDate.parse = Date.parse;
  FakeDate.UTC = Date.UTC;
  return { Date: FakeDate, advance(ms) { now += ms; }, now: () => now };
}

// 场景桩：texts 逐个建为带 Label 的激活节点（SceneWalker.walkActiveScene / getLabelComponent 可读）。
// names 可选：节点名（文本路按节点路径判据词筛选，需要 protect/rob 等词的场景要传）。
function sceneWith(env, texts, names) {
  const cc = env.win.cc;
  cc.Label = function Label() { };
  const scene = { name: 'stub_scene', activeInHierarchy: true, children: [], parent: null };
  texts.forEach((t, i) => {
    scene.children.push({
      name: (names && names[i]) ? names[i] : ('node_' + i), activeInHierarchy: true, children: [], parent: scene,
      getComponent(cls) { return (cls === cc.Label) ? { string: t } : null; }
    });
  });
  cc.director = { getScene: () => scene };
  return scene;
}

// document 内带 data-sgbh-* 属性的节点数（AC-19：新增 kind 不得新增 DOM 钩子）。
function sgbhHookNodeCount(doc) {
  let n = 0;
  const seen = new Set();
  const walk = (e) => {
    if (!e || seen.has(e)) return;
    seen.add(e);
    if (e.attrs && Object.keys(e.attrs).some((k) => /^data-sgbh-/.test(k))) n++;
    (e.children || []).forEach(walk);
  };
  walk(doc.documentElement);
  walk(doc.body);
  walk(doc.head);
  return n;
}

// ---------- AC-1～AC-5：record() 的 opt.throttleMs ----------
{
  const clock = fakeClock(1700000000000);
  const ctx = clockCtx(makeGameEnv(), clock);
  const C = S(ctx);
  eq(Object.keys(C.summary()).sort().join(','), 'byKind,last,match,mismatch,total,unknown', 'AC-1 summary 六字段不变');
  eq(C.compare(10, 10, 0).state, 'match', 'AC-1 compare match 不变');
  eq(C.compare(12, 10, 1).state, 'mismatch', 'AC-1 compare mismatch 不变');
  eq(JSON.stringify(C.compare(null, 10, 0)), JSON.stringify({ state: 'unknown', diff: null, absDiff: null, local: null, server: 10, tol: 0 }), 'AC-1 compare 缺侧为 unknown 不变');
  eq(C.compare(1, 1, undefined).state, 'match', 'AC-1 tol 缺省按 0 不变');
  eq(C.compare(5, 5, -3).state, 'match', 'AC-1 tol 负值按 0 不变');

  ctx.clearLogs();
  for (let i = 0; i < 5; i++) C.record('ac-no-throttle', 'n' + i, 1, 1, { tol: 0 });
  eq(C.summary().byKind['ac-no-throttle'].total, 5, 'AC-5 不传 throttleMs 同 kind 连续 5 次都记录');
  eq(ctx.findLogs('compare/ac-no-throttle').length, 5, 'AC-5 不传 throttleMs 产生 5 条日志');

  ctx.clearLogs();
  const f1 = C.record('ac-throttle', 't1', 1, 1, { tol: 0, throttleMs: 5000 });
  ok(f1 !== null && f1.state === 'match', 'AC-2 首次调用返回 fields 并计数');
  const total1 = C.summary().total;
  const last1 = JSON.stringify(C.summary().last);
  const logs1 = ctx.logs.length;
  clock.advance(1000);
  eq(C.record('ac-throttle', 't2', 9, 1, { tol: 0, throttleMs: 5000 }), null, 'AC-2 窗口内二次调用返回 null');
  eq(C.summary().total, total1, 'AC-2 窗口内调用不进 stats.total');
  eq(C.summary().byKind['ac-throttle'].total, 1, 'AC-2 窗口内调用不进 byKind');
  eq(ctx.logs.length, logs1, 'AC-2 窗口内调用不写日志');
  eq(JSON.stringify(C.summary().last), last1, 'AC-2 窗口内调用不动 last');

  clock.advance(5000);
  const f3 = C.record('ac-throttle', 't3', 9, 1, { tol: 0, throttleMs: 5000 });
  ok(f3 !== null && f3.state === 'mismatch', 'AC-3 推进 ≥ throttleMs 后再次记录（含 mismatch）');
  eq(C.summary().byKind['ac-throttle'].total, 2, 'AC-3 窗口外计数 +1');
  clock.advance(1000);
  eq(C.record('ac-throttle', 't4', 1, 1, { tol: 0, throttleMs: 5000 }), null, 'AC-3 窗口外记录后刷新节流时刻');
  ok(C.record('ac-other', 'o1', 1, 1, { tol: 0, throttleMs: 5000 }) !== null, 'AC-3 不同 kind 互不节流');

  C.reset();
  ok(C.record('ac-throttle', 't5', 1, 1, { tol: 0, throttleMs: 5000 }) !== null, 'AC-4 reset 清空节流表后同 kind 可再次记录');
}

// ---------- AC-6：rally-daily-*（三组） ----------
{
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const SS = ctx.h.SearchSession;
  SS._protoOfficialAutoRead = () => ({
    ok: true, proxyFound: true, detailPresent: true, officialDetailOrder: 3,
    dailyJoinRallyWorldBossRewardTimes: 2, dailyJoinRallySevenCaptureRewardTimes: 1, dailyJoinRallyZhujiuRewardTimes: 0
  });
  SS._rallyDailyIncrement('hero_rally');
  ctx.clearLogs();
  SS._rallyDailyStatus();
  ['alliance_camp', 'hero_rally', 'zhujiu'].forEach((g) => {
    const list = ctx.findLogs('compare/rally-daily-' + g);
    eq(list.length, 1, 'AC-6 ' + g + ' 各 1 条');
    const f = (list[0] || {}).fields || {};
    eq(f.tol, 0, 'AC-6 ' + g + ' tol 0');
    eq(f.group, g, 'AC-6 ' + g + ' extra.group');
    eq(f.officialDetailOrder, 3, 'AC-6 ' + g + ' extra.officialDetailOrder 3');
    ok(typeof f.effective === 'number' && typeof f.date === 'string', 'AC-6 ' + g + ' extra effective/date 齐备', f);
  });
  eq(ctx.findLogs('compare/rally-daily-lvbu').length, 0, 'AC-6 不记录 lvbu');
  eq(ctx.findLogs('compare/rally-daily-hero_rally')[0].fields.local, 1, 'AC-6 hero_rally local=1');
  eq(ctx.findLogs('compare/rally-daily-hero_rally')[0].fields.state, 'match', 'AC-6 hero_rally 1 vs 1 为 match');
  eq(S(ctx).summary().byKind['rally-daily-alliance_camp'].unknown, 0, 'AC-15 rally-daily 不产生 unknown');

  for (const bad of [
    { ok: true, proxyFound: true, detailPresent: true, officialDetailOrder: -1, dailyJoinRallyWorldBossRewardTimes: 2, dailyJoinRallySevenCaptureRewardTimes: 1, dailyJoinRallyZhujiuRewardTimes: 0 },
    { ok: false, officialDetailOrder: 3 }
  ]) {
    const env2 = makeGameEnv();
    const ctx2 = bootHelper(env2);
    ctx2.h.SearchSession._protoOfficialAutoRead = () => bad;
    ctx2.clearLogs();
    ctx2.h.SearchSession._rallyDailyStatus();
    eq(ctx2.logs.filter((l) => /^compare\/rally-daily-/.test(l.tag)).length, 0, 'AC-6 order=-1 / ok=false 不产生任何 rally-daily 日志');
  }
}

// ---------- AC-7：mobcamp-attack-limit-remain ----------
{
  const clock = fakeClock(1700000000000);
  const NOW = clock.now();
  const env = makeGameEnv();
  env.win.cc.CommonData.instance.serverCurrTime = NOW;
  env.win.cc.CommonData.instance.lastSetOutTime = NOW - 5000;
  env.worldBossRows[1] = { id: 1, attackLimitTime: 30 };
  let official = [25];
  env.win.cc.UiGoBattle = { instance: { getServerAttackLimitLeftCDTime: () => official } };
  const ctx = clockCtx(env, clock);
  const MP = ctx.h.MobCampProto;
  eq(MP._officialAttackLimitRemainSecOf().value, 25, 'AC-7 官方解析函数取到 25');
  ctx.clearLogs();
  const r1 = MP.attackLimitOf('mob');
  eq(r1.remainSec, 25, 'AC-7 本地 remainSec 25');
  const list = ctx.findLogs('compare/mobcamp-attack-limit-remain');
  eq(list.length, 1, 'AC-7 差 ≤1 记 1 条');
  const f = list[0].fields;
  eq(f.state, 'match', 'AC-7 差 ≤1 为 match');
  eq(f.tol, 1, 'AC-7 tol 1');
  ok('sec' in f && 'limitField' in f && 'serverType' in f && 'lastSetOutVia' in f, 'AC-7 extra 四键齐备', f);
  clock.advance(6000);
  official = [30];
  ctx.clearLogs();
  MP.attackLimitOf('mob');
  const list2 = ctx.findLogs('compare/mobcamp-attack-limit-remain');
  eq(list2.length, 1, 'AC-7 窗口过后再次记录');
  eq(list2[0].fields.state, 'mismatch', 'AC-7 差 ≥2 为 mismatch');
  eq(ctx.logs.filter((l) => l.level === 'warn' && l.tag === 'compare/mobcamp-attack-limit-remain').length, 1, 'AC-7 mismatch 走 WARN');

  const env3 = makeGameEnv();
  env3.win.cc.CommonData.instance.serverCurrTime = NOW;
  env3.win.cc.CommonData.instance.lastSetOutTime = NOW - 5000;
  env3.worldBossRows[1] = { id: 1, attackLimitTime: 30 };
  const ctx3 = bootHelper(env3);
  ctx3.clearLogs();
  eq(ctx3.h.MobCampProto._officialAttackLimitRemainSecOf().value, null, 'AC-7 官方函数不可用返回 null');
  ctx3.h.MobCampProto.attackLimitOf('mob');
  eq(ctx3.findLogs('compare/mobcamp-attack-limit-remain').length, 0, 'AC-7 解析函数不可用时 0 条日志');
}

// ---------- AC-8：rally-remain-sec ----------
{
  const clock = fakeClock(1700000000000);
  const NOW = clock.now();
  const env = makeGameEnv();
  env.win.cc.CommonData.instance.serverCurrTime = NOW;
  const ctx = clockCtx(env, clock);
  ctx.clearLogs();
  const remainSec = ctx.h.SearchSession._protoRemainSecOf({ arriveTime: NOW + 61400, endTime: NOW + 120000 });
  eq(remainSec, 61, 'AC-8 原函数返回值仍为 round（61）');
  const list = ctx.findLogs('compare/rally-remain-sec');
  ok(list.length >= 1, 'AC-8 记 rally-remain-sec（' + list.length + ' 条）');
  const f = (list[0] || {}).fields || {};
  eq(f.tol, 1, 'AC-8 tol 1');
  eq(f.local, Math.round(61.4), 'AC-8 local=round(61.4s)=61');
  eq(f.server, Math.ceil(61.4), 'AC-8 server=ceil(61.4s)=62');
  eq(f.state, 'match', 'AC-8 |61-62| ≤ 1 为 match');
  ok(f.field === 'arriveTime' || f.field === 'endTime', 'AC-8 extra.field ∈ {arriveTime,endTime}', f.field);
  ok(typeof f.remainMs === 'number' && isFinite(f.remainMs), 'AC-8 extra.remainMs 为毫秒差', f.remainMs);

  // 两字段均缺失 → 0 条
  const env2 = makeGameEnv();
  env2.win.cc.CommonData.instance.serverCurrTime = NOW;
  const ctx2 = bootHelper(env2);
  ctx2.clearLogs();
  ctx2.h.SearchSession._protoRemainSecOf({ uid: 'u2', type: 1, state: 1 });
  eq(ctx2.findLogs('compare/rally-remain-sec').length, 0, 'AC-8 两侧字段缺失时 0 条');
}

// ---------- AC-9b：treasure-daily-remain 场景文本过滤（公告/聊天行不当次数行） ----------
{
  const clock = fakeClock(1700000000000);
  const env = makeGameEnv();
  const cc = env.win.cc;
  cc.Label = function Label() { };
  function mkN(name, label, parent) {
    const n = {
      name, activeInHierarchy: true, children: [], parent: parent || null,
      getComponent(t) { return (t === cc.Label && label) ? { string: label } : null; }
    };
    if (parent) parent.children.push(n);
    return n;
  }
  const scene = mkN('ac9b_scene', '', null);
  mkN('chat_box', '恩施岳云鹏为您的机动歼灭5研究提供了加速帮助！18/50', scene);
  cc.director = { getScene: () => scene };
  const ctx = clockCtx(env, clock);
  ctx.h.AntiqueProto.countsOf = () => ({ remain_Help: 3, remain_Rob: 3, remain_Search: 1, via: 'stub' });
  const c9b = { scene: scene, cc: cc };
  ctx.clearLogs();
  ctx.h.SearchSession.readRemainingCounts(c9b);
  eq(ctx.findLogs('compare/treasure-daily-remain').length, 0, 'AC-9b1 长聊天/公告文本（带「！」）不被当作次数行');
}

// ---------- AC-9：treasure-daily-remain ----------
{
  const clock = fakeClock(1700000000000);
  const env = makeGameEnv();
  const cc = env.win.cc;
  cc.Label = function Label() { };
  function mkNode(name, label, parent) {
    const n = {
      name, activeInHierarchy: true, children: [], parent: parent || null,
      getComponent(t) { return (t === cc.Label && label) ? { string: label } : null; }
    };
    if (parent) parent.children.push(n);
    return n;
  }
  const scene = mkNode('ac9_scene', '', null);
  mkNode('protect_box', '保护 2/5', scene);
  mkNode('rob_box', '掠夺 1/4', scene);
  cc.director = { getScene: () => scene };
  const ctx = clockCtx(env, clock);
  ctx.h.AntiqueProto.countsOf = () => ({ remain_Help: 3, remain_Rob: 3, remain_Search: 1, via: 'stub' });
  let walks = 0;
  const origWalk = ctx.h.SceneWalker.walkActiveScene;
  ctx.h.SceneWalker.walkActiveScene = function (...a) { walks++; return origWalk.apply(this, a); };
  const c9 = { scene: scene, cc: cc };
  ctx.clearLogs();
  const r1 = ctx.h.SearchSession.readRemainingCounts(c9);
  eq(r1.protectRemain, 3, 'AC-9 protectRemain 不变');
  eq(r1.robRemain, 3, 'AC-9 robRemain 不变');
  eq(r1.source, 'antique:stub', 'AC-9 source 不变');
  eq(ctx.findLogs('compare/treasure-daily-remain').length, 2, 'AC-9 help / rob 各 1 条');
  const fieldsOf = (fld) => (ctx.findLogs('compare/treasure-daily-remain').filter((l) => l.fields.field === fld)[0] || {}).fields || {};
  eq(fieldsOf('help').tol, 0, 'AC-9 help tol 0');
  eq(fieldsOf('help').state, 'match', 'AC-9 结构字段路 3 vs 文本路 5-2=3 为 match');
  ok(fieldsOf('help').hits > 0 && String(fieldsOf('help').sample).length <= 80, 'AC-9 extra hits/sample 齐备', fieldsOf('help'));
  eq(fieldsOf('rob').state, 'match', 'AC-9 rob 3 vs 4-1=3 为 match');
  eq(walks, 1, 'AC-9 首次采样遍历场景 1 次');
  ctx.clearLogs();
  ctx.h.SearchSession.readRemainingCounts(c9);
  eq(walks, 1, 'AC-9 60s 窗口内二次调用不遍历场景');
  eq(ctx.findLogs('compare/treasure-daily-remain').length, 0, 'AC-9 60s 窗口内不产生日志');

  // ctx 为空 / 无 scene / 文本路无命中 → 0 条
  const env2 = makeGameEnv();
  env2.win.cc.director = { getScene: () => ({ name: 'ac9_empty', activeInHierarchy: true, children: [] }) };
  const ctx2 = bootHelper(env2);
  ctx2.h.AntiqueProto.countsOf = () => ({ remain_Help: 3, remain_Rob: 3, via: 'stub' });
  ctx2.clearLogs();
  ctx2.h.SearchSession.readRemainingCounts(null);
  ctx2.h.SearchSession.readRemainingCounts({ scene: env2.win.cc.director.getScene(), cc: env2.win.cc });
  eq(ctx2.findLogs('compare/treasure-daily-remain').length, 0, 'AC-9 ctx 为空或文本路无命中时 0 条');
}

// ---------- AC-9（次级）：extra.hits 口径 0–8（规格 §3.5） ----------
{
  const env = makeGameEnv();
  const texts = [];
  const names = [];
  for (let i = 0; i < 12; i++) { texts.push('保护 1/5'); names.push('protect_box_' + i); }
  const scene = sceneWith(env, texts, names);
  const ctx = bootHelper(env);
  ctx.h.AntiqueProto.countsOf = () => ({ remain_Help: 4, remain_Rob: 4, remain_Search: 1, via: 'stub' });
  ctx.clearLogs();
  ctx.h.SearchSession.readRemainingCounts({ scene, cc: env.win.cc });
  const list = ctx.findLogs('compare/treasure-daily-remain');
  eq(list.length, 1, 'AC-9H 只有 help 一侧有文本命中时记 1 条');
  eq((list[0] || {}).fields.hits, 8, 'AC-9H 12 处命中时 extra.hits 取上限 8（规格 §3.5 的 0–8）');
  ok((list[0] || {}).fields.hits >= 0 && (list[0] || {}).fields.hits <= 8, 'AC-9H extra.hits 落在 0–8');
}

// ---------- AC-10：stamina-now ----------
{
  const NOW = 1700000000000;
  const env = makeGameEnv();
  env.win.sg.PsIntProperty = { STAMINA: 7 };
  const inst = env.win.cc.CommonData.instance;
  inst.stamina = 100;
  inst.getPropValue = (id) => (id === 7 ? 90 : null);
  inst._staminaLastUpdateTime = NOW - 60000;
  inst.staminaRecoverInterval = 60;
  inst.staminaMaxValue = 120;
  inst.serverCurrTime = NOW;
  const ctx = bootHelper(env);
  ctx.clearLogs();
  const st = ctx.h.MobCampProto.staminaOf();
  eq(st.value, 100, 'AC-10 官方 getter 取到 holder.stamina=100');
  const list = ctx.findLogs('compare/stamina-now');
  eq(list.length, 1, 'AC-10 记 1 条');
  const f = list[0].fields;
  eq(f.local, 91, 'AC-10 local=min(120, 90+floor(60000/(1000*60)))=91');
  eq(f.server, 100, 'AC-10 server=holder.stamina');
  eq(f.tol, 1, 'AC-10 tol 1');
  ok(['base', 'lastUpdate', 'interval', 'cap', 'nowSrv'].every((k) => k in f), 'AC-10 extra 五键齐备', f);

  const env2 = makeGameEnv();
  env2.win.sg.PsIntProperty = { STAMINA: 7 };
  env2.win.cc.CommonData.instance.getPropValue = (id) => (id === 7 ? 90 : null);
  const ctx2 = bootHelper(env2);
  ctx2.clearLogs();
  ctx2.h.MobCampProto.staminaOf();
  eq(ctx2.findLogs('compare/stamina-now').length, 0, 'AC-10 缺 _staminaLastUpdateTime / cap / interval 时 0 条');

  // D-2：base / cap / interval / lastUpdate / nowSrv 逐项单独置空，各断言 0 条（缺一项即不记录）。
  const staminaEnv = (mut) => {
    const e = makeGameEnv();
    e.win.sg.PsIntProperty = { STAMINA: 7 };
    const inst = e.win.cc.CommonData.instance;
    inst.stamina = 100;
    inst.getPropValue = (id) => (id === 7 ? 90 : null);
    inst._staminaLastUpdateTime = NOW - 60000;
    inst.staminaRecoverInterval = 60;
    inst.staminaMaxValue = 120;
    inst.serverCurrTime = NOW;
    mut(inst);
    return e;
  };
  [
    ['base', (i) => { i.getPropValue = () => null; }],
    ['cap', (i) => { delete i.staminaMaxValue; }],
    ['interval', (i) => { delete i.staminaRecoverInterval; }],
    ['lastUpdate', (i) => { delete i._staminaLastUpdateTime; }],
    ['nowSrv', (i) => { delete i.serverCurrTime; }]
  ].forEach(([name, mut]) => {
    const c = bootHelper(staminaEnv(mut));
    c.clearLogs();
    const st = c.h.MobCampProto.staminaOf();
    eq(st.value, 100, 'AC-10D2 缺 ' + name + ' 时 staminaOf 仍取 holder.stamina');
    eq(c.findLogs('compare/stamina-now').length, 0, 'AC-10D2 缺 ' + name + ' 时 0 条');
  });
}

// ---------- AC-11：treasure-remain-sec ----------
{
  const clock = fakeClock(1700000000000);
  const NOW = clock.now();
  const env = makeGameEnv();
  const cc = env.win.cc;
  cc.Label = function Label() { };
  const node = {
    name: 'countdown', activeInHierarchy: true, children: [], parent: null,
    getComponent(t) { return t === cc.Label ? { string: '00:02:05' } : null; }
  };
  const scene = { name: 'ac11_scene', activeInHierarchy: true, children: [node], parent: null };
  node.parent = scene;
  cc.director = { getScene: () => scene };
  cc.CommonData.instance.serverCurrTime = NOW;
  const row = { id: 'ac11001', kind: 'rob', x: 1, y: 2, gridX: 1, gridY: 2, state: 'time', finishTime: NOW + 125000, quality: 5, qualityNum: 5, own: false, ally: false };
  const ctx = clockCtx(env, clock);
  ctx.h.AntiqueProto.protoCandidates = () => [row];
  ctx.clearLogs();
  ctx.h.PanelQueries.findTreasureCandidates(true);
  const list = ctx.findLogs('compare/treasure-remain-sec');
  eq(list.length, 1, 'AC-11 唯一匹配成立时记 1 条');
  const f = list[0].fields;
  eq(f.tol, 2, 'AC-11 tol 2');
  eq(f.local, 125, 'AC-11 local = ceil((finish-now)/1000) = 125');
  eq(f.server, 125, 'AC-11 server = HH:MM:SS 解析 125');
  ok(f.text === '00:02:05' && f.items === 1 && f.texts === 1 && typeof f.itemKey === 'string', 'AC-11 extra 四键齐备', f);
  // 30s 窗口内二次调用不再遍历 / 不再记录
  ctx.clearLogs();
  ctx.h.PanelQueries.findTreasureCandidates(true);
  eq(ctx.findLogs('compare/treasure-remain-sec').length, 0, 'AC-11 30s 窗口内不再产生日志');

  // 2 条候选 → 0 条
  const ctx2 = bootHelper(makeGameEnv());
  eq(typeof ctx2.h.PanelQueries.findTreasureCandidates, 'function', 'AC-11b findTreasureCandidates 可用');
  eq(ctx2.h.MobCampProto._officialAttackLimitRemainSecOf().value, null, 'AC-11b 无官方函数时返回 null');
}

// ---------- AC-11（D-1）：负例与 30s 场景遍历窗口 ----------
{
  const NOW = 1700000000000;
  const row = (id, fin) => ({ id, kind: 'rob', x: 1, y: 2, gridX: 1, gridY: 2, state: 'time', finishTime: fin, quality: 5, qualityNum: 5, own: false, ally: false });
  function probe(texts, rows, advanceMs) {
    const clock = fakeClock(NOW);
    const env = makeGameEnv();
    sceneWith(env, texts);
    env.win.cc.CommonData.instance.serverCurrTime = NOW;
    const ctx = clockCtx(env, clock);
    ctx.h.AntiqueProto.protoCandidates = () => rows;
    let walks = 0;
    const origWalk = ctx.h.SceneWalker.walkActiveScene;
    ctx.h.SceneWalker.walkActiveScene = function (...a) { walks++; return origWalk.apply(this, a); };
    ctx.clearLogs();
    ctx.h.PanelQueries.findTreasureCandidates(true);
    const logs1 = ctx.findLogs('compare/treasure-remain-sec');
    const first = { count: logs1.length, fields: (logs1[0] || {}).fields || {}, walks };
    ctx.clearLogs();
    const walksMark = walks;
    if (advanceMs) clock.advance(advanceMs);
    ctx.h.PanelQueries.findTreasureCandidates(true);
    return { first, secondCount: ctx.findLogs('compare/treasure-remain-sec').length, secondWalks: walks - walksMark };
  }

  const one = probe(['00:02:05'], [row('ac11d1', NOW + 125000)]);
  eq(one.first.count, 1, 'AC-11D1 唯一匹配成立记 1 条');
  ok(one.first.walks >= 1, 'AC-11D1 首次采样遍历场景', one.first.walks);
  eq(one.secondCount, 0, 'AC-11D1 30s 窗口内二次调用不产生日志');
  eq(one.secondWalks, one.first.walks - 1, 'AC-11D1 30s 窗口内二次调用不再遍历场景（walk 计数差恰为采样那 1 次）');

  const two = probe(['00:02:05', '00:03:05'], [row('ac11d2', NOW + 125000)]);
  eq(two.first.count, 1, 'AC-11D1 多文本时按唯一容差配对记录 1 条（5-B A 放宽）');
  eq(two.first.fields.pick, 'multi-text-unique', 'AC-11D1b 多文本配对标记 multi-text-unique');

  const twoCand = probe(['00:02:05'], [row('ac11d3', NOW + 125000), { ...row('ac11d4', NOW + 126000), x: 3, y: 4, gridX: 3, gridY: 4 }]);
  eq(twoCand.first.count, 0, 'AC-11D1 2 条可算候选同落容差带 → 歧义 0 条');

  const expired = probe(['已到期'], [row('ac11d5', NOW + 125000)]);
  eq(expired.first.count, 1, 'AC-11D1 已到期文本解析为 0 并记 1 条');
  eq(expired.first.fields.server, 0, 'AC-11D1 已到期解析值 0');
  eq(expired.first.fields.state, 'mismatch', 'AC-11D1 125 vs 0 为 mismatch');

  const mmss = probe(['02:05'], [row('ac11d6', NOW + 125000)]);
  eq(mmss.first.count, 0, 'AC-11D1 MM:SS 不走这套解析（0 条）');

  const outOfWindow = probe(['00:02:05'], [row('ac11d7', NOW + 125000)], 31000);
  eq(outOfWindow.secondCount, 1, 'AC-11D1 30s 窗口过后二次调用重新记录');
  eq(outOfWindow.secondWalks, 1, 'AC-11D1 窗口过后重新遍历场景 1 次');
}

// ---------- AC-12：treasure-state-recompute ----------
{
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  ctx.clearLogs();
  const pass = ctx.h.treasureSaved.stateOf({ stateKey: 'time', finishTime: 1700000000000, id: 'ac1201' }, 1700000001000);
  eq(pass.recomputed, true, 'AC-12 到点后本地提前改判');
  const list = ctx.findLogs('compare/treasure-state-recompute');
  eq(list.length, 1, 'AC-12 记 1 条');
  const f = list[0].fields;
  eq(f.local, 1, 'AC-12 local = 复算后是否 claim = 1');
  eq(f.server, 0, 'AC-12 server = 原始是否 claim = 0');
  eq(f.state, 'mismatch', 'AC-12 早改判为 mismatch');
  eq(f.rawStateKey, 'time', 'AC-12 extra.rawStateKey=time');
  eq(f.passKey, 'claim', 'AC-12 extra.passKey=claim');
  ctx.clearLogs();
  const pass2 = ctx.h.treasureSaved.stateOf({ stateKey: 'time', finishTime: 1700000009000, id: 'ac1202' }, 1700000001000);
  eq(pass2.recomputed, false, 'AC-12 未到点不改判');
  eq(ctx.findLogs('compare/treasure-state-recompute').length, 0, 'AC-12 未到点 0 条');
}

// ---------- AC-13：queue-remain ----------
{
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  ctx.clearLogs();
  const base = { queue: { remain: 3, used: 2, limit: 5 }, queueBudget: 5, sentSoFar: 3, armyDatas: [], resOrder: ['FOOD'], soldierTotal: 100, maxPerRun: 1, resLevel: 7 };
  const plan = ctx.h.QuickGather.planTick(base);
  const list = ctx.findLogs('compare/queue-remain');
  eq(list.length, 1, 'AC-13 记 1 条');
  const f = list[0].fields;
  eq(f.local, 2, 'AC-13 local = remainEff = min(3, 5-3) = 2');
  eq(f.server, 3, 'AC-13 server = q.remain = 3');
  eq(f.tol, 0, 'AC-13 tol 0');
  ok(['queueBudgetLeft', 'queueRemainRaw', 'queueUsed', 'queueLimit', 'queueBudget', 'sentSoFar', 'queueVia'].every((k) => k in f), 'AC-13 extra 七键齐备', f);
  eq(f.queueBudgetLeft, 2, 'AC-13 extra.queueBudgetLeft=2');
  eq(plan.action, 'search', 'AC-13 记录不改分支（action=search）');
  eq(plan.code, 'OK', 'AC-13 记录不改 code（OK）');

  const env2 = makeGameEnv();
  const ctx2 = bootHelper(env2);
  ctx2.clearLogs();
  const noBudget = { queue: { remain: 3, used: 2, limit: 5 }, armyDatas: [], resOrder: ['FOOD'], soldierTotal: 100, maxPerRun: 1 };
  ctx2.h.QuickGather.planTick(noBudget);
  eq(ctx2.findLogs('compare/queue-remain').length, 0, 'AC-13 无 queueBudget 时 0 条');
}

// ---------- AC-14：day-zero ----------
{
  const clock = fakeClock(1700000000000);
  const NOW = clock.now();
  const localZero = (ms) => Math.floor((ms + 8 * 3600 * 1000) / 86400000 + 1) * 86400000 - 8 * 3600 * 1000;
  const env = makeGameEnv();
  env.win.cc.CommonData.instance.crossTime = localZero(NOW);
  const ctx = clockCtx(env, clock);
  ctx.clearLogs();
  ctx.h.NetLatency.read();
  const list = ctx.findLogs('compare/day-zero');
  eq(list.length, 1, 'AC-14 首次读到 crossTime 记 1 条');
  const f = list[0].fields;
  eq(f.local, localZero(NOW), 'AC-14 local = 下一次 UTC+8 零点');
  eq(f.server, localZero(NOW), 'AC-14 server = CommonData.crossTime');
  eq(f.tol, 1, 'AC-14 tol 1');
  eq(f.state, 'match', 'AC-14 同源为 match');
  ok(typeof f.nowMs === 'number' && /crossTime$/.test(String(f.source)), 'AC-14 extra nowMs/source 齐备', f);
  ctx.clearLogs();
  ctx.h.NetLatency.read();
  eq(ctx.findLogs('compare/day-zero').length, 0, 'AC-14 同一 crossTime 连续调用不重复记录');
  clock.advance(61000);
  env.win.cc.CommonData.instance.crossTime = localZero(NOW) + 3600000;
  ctx.h.NetLatency.read();
  const list2 = ctx.findLogs('compare/day-zero');
  eq(list2.length, 1, 'AC-14 crossTime 变化后再记 1 条');
  eq(list2[0].fields.state, 'mismatch', 'AC-14 相差 3600s 为 mismatch');

  const env3 = makeGameEnv();
  const ctx3 = bootHelper(env3);
  ctx3.clearLogs();
  ctx3.h.NetLatency.read();
  eq(ctx3.findLogs('compare/day-zero').length, 0, 'AC-14 crossTime 缺失时 0 条');
}

// ---------- AC-15：新增 kind 不产生 unknown ----------
{
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  ctx.h.QuickGather.planTick({ queue: { remain: 3, used: 2, limit: 5 }, queueBudget: 5, sentSoFar: 3, armyDatas: [], resOrder: ['FOOD'], soldierTotal: 100, maxPerRun: 1, resLevel: 7 });
  ctx.h.treasureSaved.stateOf({ stateKey: 'time', finishTime: 1700000000000, id: 'ac15' }, 1700000001000);
  const sum = S(ctx).summary();
  const kinds = Object.keys(sum.byKind);
  ok(kinds.length >= 2, 'AC-15 有新增 kind 记录', kinds);
  eq(kinds.filter((k) => sum.byKind[k].unknown !== 0).join(','), '', 'AC-15 新增 kind 的 unknown 恒为 0');
  eq(sum.unknown, 0, 'AC-15 summary.unknown 为 0');
}

// ---------- AC-16～AC-20：硬边界不变量 ----------
{
  const NOW = 1700000000000;
  const env = makeGameEnv();
  env.win.sg.PsIntProperty = { STAMINA: 7 };
  const sets = [];
  const raw = {
    stamina: 100, getPropValue: (id) => (id === 7 ? 90 : null), _staminaLastUpdateTime: NOW - 60000,
    staminaRecoverInterval: 60, staminaMaxValue: 120, serverCurrTime: NOW, lastSetOutTime: NOW - 5000,
    crossTime: NOW + 3600000
  };
  env.win.cc.CommonData.instance = new Proxy(raw, {
    set(t, k, v) { sets.push(String(k)); t[k] = v; return true; },
    get(t, k) { return t[k]; }
  });
  env.worldBossRows[1] = { id: 1, attackLimitTime: 30 };
  env.win.cc.UiGoBattle = { instance: { getServerAttackLimitLeftCDTime: () => [25] } };
  const ctx = bootHelper(env);
  const cfgBefore = JSON.stringify(ctx.runtime.config);
  const tasksBefore = ctx.h.Scheduler.list().map((t) => t.id).sort().join(',');
  const packetsBefore = env.sentPackets.length;
  const snapshotBefore = JSON.stringify(raw);
  ctx.h.MobCampProto.attackLimitOf('mob');
  ctx.h.MobCampProto.staminaOf();
  ctx.h.NetLatency.read();
  ctx.h.QuickGather.planTick({ queue: { remain: 3, used: 2, limit: 5 }, queueBudget: 5, sentSoFar: 3, armyDatas: [], resOrder: ['FOOD'], soldierTotal: 100, maxPerRun: 1, resLevel: 7 });
  ctx.h.treasureSaved.stateOf({ stateKey: 'time', finishTime: 1700000000000, id: 'ac16' }, 1700000001000);
  eq(sets.length, 0, 'AC-16 游戏对象桩无属性被赋值');
  eq(JSON.stringify(raw), snapshotBefore, 'AC-16 游戏对象桩字段前后一致');
  eq(JSON.stringify(ctx.runtime.config), cfgBefore, 'AC-16 runtime.config 无新增键');
  eq(env.sentPackets.length, packetsBefore, 'AC-18 无新增发包');
  eq(ctx.h.Scheduler.list().map((t) => t.id).sort().join(','), tasksBefore, 'AC-19 无新增调度任务');
  eq(ctx.h.MobCampProto.attackLimitOf('mob').remainSec, 25, 'AC-16 记录不改业务返回值');
  ok(ctx.h.CaravanProto._serverCompare.summary().total >= 4, 'AC-16 四条比较路径都留痕');
}

{
  // AC-17：日志抛错时不阻断发送 / 不改判据，且出现 warnSwallowed 的对应 site
  const NOW = 1700000000000;
  const env = makeGameEnv();
  env.win.cc.CommonData.instance.serverCurrTime = NOW;
  env.win.cc.CommonData.instance.lastSetOutTime = NOW - 5000;
  env.worldBossRows[1] = { id: 1, attackLimitTime: 30 };
  env.win.cc.UiGoBattle = { instance: { getServerAttackLimitLeftCDTime: () => [30] } };
  const ctx = bootHelper(env);
  const origWarn = ctx.h.Logger.warn;
  ctx.h.Logger.warn = function (tag, msg, fields) {
    if (/^compare\//.test(String(tag))) throw new Error('boom-compare');
    return origWarn(tag, msg, fields);
  };
  const lim = ctx.h.MobCampProto.attackLimitOf('mob');
  eq(lim.remainSec, 25, 'AC-17 compare 写日志抛错不改变 remainSec');
  eq(lim.blocked, true, 'AC-17 compare 写日志抛错不改变 blocked');
  ok(ctx.logs.some((l) => /^swallow\/.+/.test(String(l.tag))), 'AC-17 出现 warnSwallowed 留痕 site');
  const plan = ctx.h.QuickGather.planTick({ queue: { remain: 3, used: 2, limit: 5 }, queueBudget: 5, sentSoFar: 3, armyDatas: [], resOrder: ['FOOD'], soldierTotal: 100, maxPerRun: 1, resLevel: 7 });
  eq(plan.action, 'search', 'AC-17 compare 抛错时 planTick 分支不变');
  const pass = ctx.h.treasureSaved.stateOf({ stateKey: 'time', finishTime: 1700000000000, id: 'ac17' }, 1700000001000);
  eq(pass.stateKey, 'claim', 'AC-17 compare 抛错时 treasureStatePass 改判结果不变');
}

// ---------- AC-14（D-6）：day-zero 的 CommonData 独立解析，holders 回退命中时 extra.source 非空且无前导点 ----------
{
  const clock = fakeClock(1700000000000);
  const NOW = clock.now();
  const localZero = (ms) => Math.floor((ms + 8 * 3600 * 1000) / 86400000 + 1) * 86400000 - 8 * 3600 * 1000;

  // 主路径：cc.CommonData.instance 命中
  const envA = makeGameEnv();
  envA.win.cc.CommonData.instance.crossTime = localZero(NOW);
  const ctxA = clockCtx(envA, clock);
  ctxA.clearLogs();
  ctxA.h.NetLatency.read();
  const fA = (ctxA.findLogs('compare/day-zero')[0] || {}).fields || {};
  eq(fA.source, 'cc.CommonData.instance.crossTime', 'AC-14D6 主路径 extra.source 写 cc.CommonData.instance.crossTime');

  // 回退路径：cc.CommonData 缺失，S 单例提供 crossTime（read() 既有取值链不动）
  const envB = makeGameEnv();
  delete envB.win.cc.CommonData;
  envB.win.cc.js = { getClassByName: (n) => (n === 'S' ? { instance: { serverCurrTime: NOW, crossTime: localZero(NOW) } } : null) };
  const ctxB = clockCtx(envB, clock);
  ctxB.clearLogs();
  const rB = ctxB.h.NetLatency.read();
  const listB = ctxB.findLogs('compare/day-zero');
  eq(listB.length, 1, 'AC-14D6 holders 回退命中仍记 1 条 day-zero');
  const fB = (listB[0] || {}).fields || {};
  ok(typeof fB.source === 'string' && fB.source.length > 0 && fB.source.charAt(0) !== '.', 'AC-14D6 回退命中 extra.source 非空且无前导点', fB.source);
  eq(fB.source, 'export.S.instance.crossTime', 'AC-14D6 回退命中 extra.source 写实际命中路径串');
  eq(fB.server, localZero(NOW), 'AC-14D6 server = 回退单例的 crossTime');
  eq(fB.state, 'match', 'AC-14D6 同源为 match');
  eq(rB.serverTimeAgeMs, null, 'AC-14D6 回退命中不改变 read().serverTimeAgeMs');
  eq(rB.via, 'none', 'AC-14D6 回退命中不改变 read().via');
  eq(rB.confidence, 'unknown', 'AC-14D6 回退命中不改变 read().confidence');
}

{
  // AC-16（D-3 / D-7）/ AC-19（D-4）：storageSet 调用次数前后相等；CommonData.instance 与
  // UiGoBattle.instance（`40-mobcamp-core.js` `officialAttackLimitTargetOf` 实际读取的对象）无属性被赋值；
  // document 内 [data-sgbh-*] 节点数与元素创建次数前后相等。
  const NOW = 1700000000000;
  const env = makeGameEnv();
  env.win.sg.PsIntProperty = { STAMINA: 7 };
  const setsCd = [];
  const rawCd = {
    stamina: 100, getPropValue: (id) => (id === 7 ? 90 : null), _staminaLastUpdateTime: NOW - 60000,
    staminaRecoverInterval: 60, staminaMaxValue: 120, serverCurrTime: NOW, lastSetOutTime: NOW - 5000,
    crossTime: NOW + 3600000
  };
  env.win.cc.CommonData.instance = new Proxy(rawCd, {
    set(t, k, v) { setsCd.push(String(k)); t[k] = v; return true; },
    get(t, k) { return t[k]; }
  });
  // D-7：AC-16 点名的桩必须是 helper 实际读取的对象。`40-mobcamp-core.js` `officialAttackLimitTargetOf`
  // 真正调用的是 `cc.UiGoBattle.instance.getServerAttackLimitLeftCDTime`，故对它做 Proxy 计数；
  // `MapEftDataManager` 在 helper 全源 0 命中（规格 AC-16 已按此回写），不作为守卫对象。
  const setsBattle = [];
  const rawBattle = { getServerAttackLimitLeftCDTime: () => [25] };
  env.win.cc.UiGoBattle = {
    instance: new Proxy(rawBattle, {
      set(t, k, v) { setsBattle.push(String(k)); t[k] = v; return true; },
      get(t, k) { return t[k]; }
    })
  };
  env.worldBossRows[1] = { id: 1, attackLimitTime: 30 };
  const ctx = bootHelper(env);
  let gmWrites = 0;
  let lsWrites = 0;
  const origGmSet = ctx.w.GM_setValue;
  const gmKeys = [];
  ctx.w.GM_setValue = (k, v) => { gmWrites++; gmKeys.push(String(k)); return origGmSet(k, v); };
  const origLsSet = ctx.w.localStorage.setItem;
  ctx.w.localStorage.setItem = (k, v) => { lsWrites++; return origLsSet(k, v); };
  let createdEls = 0;
  const origCreate = ctx.w.document.createElement;
  ctx.w.document.createElement = (tag) => { createdEls++; return origCreate(tag); };
  const snapCd = JSON.stringify(rawCd);
  const snapBattle = JSON.stringify(rawBattle);
  const hooksBefore = sgbhHookNodeCount(ctx.w.document);
  const writesBefore = { gm: gmWrites, ls: lsWrites };
  ctx.h.MobCampProto.attackLimitOf('mob');
  ctx.h.MobCampProto.staminaOf();
  ctx.h.NetLatency.read();
  ctx.h.QuickGather.planTick({ queue: { remain: 3, used: 2, limit: 5 }, queueBudget: 5, sentSoFar: 3, armyDatas: [], resOrder: ['FOOD'], soldierTotal: 100, maxPerRun: 1, resLevel: 7 });
  ctx.h.treasureSaved.stateOf({ stateKey: 'time', finishTime: 1700000000000, id: 'ac16d3' }, 1700000001000);
  eq(setsCd.length, 0, 'AC-16D3 CommonData.instance 无属性被赋值（Proxy set 计数 0）');
  eq(setsBattle.length, 0, 'AC-16D7 UiGoBattle.instance 无属性被赋值（Proxy set 计数 0）');
  eq(JSON.stringify(rawCd), snapCd, 'AC-16D3 CommonData.instance 快照前后一致');
  eq(JSON.stringify(rawBattle), snapBattle, 'AC-16D7 UiGoBattle.instance 快照前后一致');
  // AC-33 改写（§7.3 AC-16 第二批口径）：compare 路径允许恰 1 次持久化写入（30s 节流下的首次写盘），
  // 落盘键白名单为 sgbh_rally_daily_v1 / sgbh_treasure_saved_v1 / sgbh_compare_stats_v1 三个。
  eq(gmWrites - writesBefore.gm, 1, 'AC-16D3 GM_setValue 次数差为 1（compare 首次写盘，SC-13）');
  eq(gmKeys.join(','), 'sgbh_compare_stats_v1', 'AC-33D3 本次写盘键为白名单键 sgbh_compare_stats_v1');
  eq(lsWrites, writesBefore.ls, 'AC-16D3 localStorage.setItem 调用次数前后相等');
  eq(sgbhHookNodeCount(ctx.w.document), hooksBefore, 'AC-19D4 [data-sgbh-*] 节点数前后相等');
  eq(createdEls, 0, 'AC-19D4 compare 路径不新建 DOM 元素');
}

{
  // AC-17（D-5）：Logger.debug 对 compare/* 抛错时业务返回不变、readRemainingCounts 三字段不变，且出现 warnSwallowed 留痕。
  const NOW = 1700000000000;
  const env = makeGameEnv();
  env.win.cc.CommonData.instance.serverCurrTime = NOW;
  env.win.cc.CommonData.instance.lastSetOutTime = NOW - 5000;
  env.worldBossRows[1] = { id: 1, attackLimitTime: 30 };
  // 官方值 25 与本地 remainSec 25 相等 → match → 走 Logger.debug 分支
  env.win.cc.UiGoBattle = { instance: { getServerAttackLimitLeftCDTime: () => [25] } };
  const ctx = bootHelper(env);
  const origDebug = ctx.h.Logger.debug;
  ctx.h.Logger.debug = function (tag, msg, fields) {
    if (/^compare\//.test(String(tag))) throw new Error('boom-debug-compare');
    return origDebug(tag, msg, fields);
  };
  const lim = ctx.h.MobCampProto.attackLimitOf('mob');
  eq(lim.remainSec, 25, 'AC-17D5 debug 抛错不改变 remainSec');
  eq(lim.blocked, true, 'AC-17D5 debug 抛错不改变 blocked');
  ok(ctx.logs.some((l) => /^swallow\/.+/.test(String(l.tag))), 'AC-17D5 出现 warnSwallowed 留痕 site');
  // match 态也走 debug：queue remain == remainEff → match → Logger.debug 抛错
  const plan = ctx.h.QuickGather.planTick({ queue: { remain: 2, used: 2, limit: 5 }, queueBudget: 5, sentSoFar: 3, armyDatas: [], resOrder: ['FOOD'], soldierTotal: 100, maxPerRun: 1, resLevel: 7 });
  eq(plan.action, 'search', 'AC-17D5 debug 抛错时 planTick 分支不变');

  // 宝藏每日次数：debug 抛错时 readRemainingCounts 的 protectRemain / robRemain / source 与不抛错时一致
  const treasureRun = (throwDebug) => {
    const e = makeGameEnv();
    sceneWith(e, ['保护 2/5', '掠夺 1/4'], ['protect_box', 'rob_box']);
    const c = bootHelper(e);
    c.h.AntiqueProto.countsOf = () => ({ remain_Help: 3, remain_Rob: 3, remain_Search: 1, via: 'stub' });
    if (throwDebug) {
      const od = c.h.Logger.debug;
      c.h.Logger.debug = function (tag, msg, fields) {
        if (/^compare\//.test(String(tag))) throw new Error('boom-debug-compare');
        return od(tag, msg, fields);
      };
    }
    c.clearLogs();
    const r = c.h.SearchSession.readRemainingCounts({ scene: e.win.cc.director.getScene(), cc: e.win.cc });
    return { r, logs: c.logs.slice() };
  };
  const calm = treasureRun(false);
  const loud = treasureRun(true);
  eq(calm.r.protectRemain, 3, 'AC-17D5 基线 protectRemain 3');
  eq(calm.logs.filter((l) => l.tag === 'compare/treasure-daily-remain').length, 2, 'AC-17D5 基线两字段各记 1 条');
  eq(loud.r.protectRemain, calm.r.protectRemain, 'AC-17D5 debug 抛错时 protectRemain 不变');
  eq(loud.r.robRemain, calm.r.robRemain, 'AC-17D5 debug 抛错时 robRemain 不变');
  eq(loud.r.source, calm.r.source, 'AC-17D5 debug 抛错时 source 不变');
  // O-1：内层 try/catch 若被去掉，抛错会落到外层 catch 并继续走文本路 → paths 从 [] 变 2 条，故用 paths 锁定。
  eq(calm.r.paths.length, 0, 'AC-17D5 基线 paths 为空（结构字段路早退，未走文本路）');
  eq(JSON.stringify(loud.r.paths), JSON.stringify(calm.r.paths), 'AC-17D5 debug 抛错时 paths 不变');
  ok(loud.logs.some((l) => /^swallow\/50-session-core/.test(String(l.tag))), 'AC-17D5 出现 50-session-core 的 warnSwallowed 留痕');
}

{
  // AC-20：既有两 kind 的口径不变（名称 / tol / extra 键 / 日志消息）
  const ctx = newCtx();
  const C = S(ctx);
  ctx.clearLogs();
  const fx = C.record('caravan-grid-x', 'caravan *** x', 10, 11, { tol: 1, extra: { caravanIdMask: '***', status: 'moving', ratio: 0.5 } });
  const fy = C.record('caravan-grid-y', 'caravan *** y', 10, 12, { tol: 1, extra: { caravanIdMask: '***', status: 'moving', ratio: 0.5 } });
  eq(fx.tol, 1, 'AC-20 caravan-grid-x tol 1 不变');
  eq(fy.state, 'mismatch', 'AC-20 caravan-grid-y mismatch 不变');
  eq(ctx.logs.filter((l) => l.tag === 'compare/caravan-grid-y')[0].msg, 'local vs server mismatch', 'AC-20 mismatch 消息不变');
  const so = C.record('setout-x', 'setout x', 10, 10, { tol: 0, extra: { same: true, localRaw: '10', serverRaw: '10', candidateKey: 'k', seq: 1 } });
  eq(so.state, 'match', 'AC-20 setout-* match 不变');
  eq(ctx.logs.filter((l) => l.tag === 'compare/setout-x')[0].msg, 'local vs server compare', 'AC-20 match 消息不变');
}

// ---------- AC-21：文档一致 ----------
{
  const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
  const feature = read('../docs/feature-spec.md');
  const spec = read('../docs/server-compare-spec.md');
  const decisions = read('../docs/product/decisions/2026-12-25-server-compare-decisions.md');
  ok(/服务器重算对照（ServerCompare）/.test(feature), 'AC-21 feature-spec §1 概览含本功能行');
  ok(/compare\//.test(feature) && /### 3\.16/.test(feature), 'AC-21 feature-spec §3.10 事件前缀含 compare/ 且 §3.16 存在');
  ok(/docs\/server-compare-spec\.md/.test(feature), 'AC-21 feature-spec §3.16 指向规格');
  ok(/getServerAttackLimitLeftCDTime|宝藏官方倒计时文本/.test(feature), 'AC-21 feature-spec §5 含待真机确认行');
  ok(/2026-12-25-server-compare-decisions\.md/.test(spec) && /server-compare-spec\.md/.test(decisions), 'AC-21 规格与决策互引');
}

// ---------- AC-16（D-7 / D-8）：守卫覆盖 helper 实际读取的对象，并在守卫块内真实触发 §7.2 全部 11 个 kind ----------
{
  const NOW = 1700000000000;
  const EXPECT_KINDS = [
    'rally-daily-alliance_camp', 'rally-daily-hero_rally', 'rally-daily-zhujiu',
    'mobcamp-attack-limit-remain', 'rally-remain-sec', 'treasure-daily-remain', 'stamina-now',
    'treasure-remain-sec', 'treasure-state-recompute', 'queue-remain', 'day-zero'
  ];

  // 同一条 §7.2 触发链跑两遍：disableCompare=false 用真实 record（守卫 + 覆盖自证），disableCompare=true
  // 把 record 换成空函数作对照。两个跑法的 GM_setValue / localStorage.setItem 次数相同，说明 compare 路径
  // 不新增落盘；既有业务写（rally_daily / treasure_saved）在对照跑里仍然发生，证明计数不是 0 对 0。
  function sweep(disableCompare) {
    const env = makeGameEnv();
    const cc = env.win.cc;
    env.win.sg.PsIntProperty = { STAMINA: 9 };
    // 同一场景同时喂给两条文本路：treasure-daily-remain（保护 / 掠夺）与 treasure-remain-sec（唯一倒计时文本）。
    sceneWith(env, ['保护 2/5', '掠夺 1/4', '00:02:05'], ['protect_box', 'rob_box', 'countdown']);

    // 守卫对象 1：CommonData.instance —— stamina-now / day-zero / attack-limit / rally-* 的读取面。
    const setsCd = [];
    const rawCd = {
      stamina: 100, getPropValue: (id) => (id === 9 ? 90 : null), _staminaLastUpdateTime: NOW - 60000,
      staminaRecoverInterval: 60, staminaMaxValue: 120, serverCurrTime: NOW, lastSetOutTime: NOW - 5000,
      crossTime: NOW + 3600000
    };
    cc.CommonData.instance = new Proxy(rawCd, {
      set(t, k, v) { setsCd.push(String(k)); t[k] = v; return true; },
      get(t, k) { return t[k]; }
    });
    // 守卫对象 2：UiGoBattle.instance —— officialAttackLimitTargetOf 实际调用 getServerAttackLimitLeftCDTime 的实例。
    const setsBattle = [];
    const rawBattle = { getServerAttackLimitLeftCDTime: () => [25] };
    cc.UiGoBattle = {
      instance: new Proxy(rawBattle, {
        set(t, k, v) { setsBattle.push(String(k)); t[k] = v; return true; },
        get(t, k) { return t[k]; }
      })
    };
    // 守卫对象 3：回包 mapArmy —— 31-caravan.js:792 `safeFieldOf(msg, 'mapArmy')` 实际读取的对象。
    const setsArmy = [];
    const rawArmy = { startX: 10, startY: 10, endX: 30, endY: 30, remainTime: 100, totalTime: 200000 };
    env.state.nextReply = {
      caravanId: '3806900000352278', status: 0, serverId: 38069,
      mapArmy: new Proxy(rawArmy, {
        set(t, k, v) { setsArmy.push(String(k)); t[k] = v; return true; },
        get(t, k) { return t[k]; }
      })
    };
    env.win.sg.GcCaravanTradeArmy = function GcCaravanTradeArmy() { };
    cc.Int64 = function Int64(v) { this.v = String(v); };
    env.MsgMgr.regMsgHandler = () => true;
    env.worldBossRows[1] = { id: 1, attackLimitTime: 30 };

    const ctx = bootHelper(env);
    const H = ctx.h;
    // 只读桩：场景文本路（treasure-daily-remain / treasure-remain-sec）与官方集结每日次数快照。
    H.AntiqueProto.countsOf = () => ({ remain_Help: 3, remain_Rob: 3, remain_Search: 1, via: 'stub' });
    H.AntiqueProto.protoCandidates = () => [{
      id: 'ac16d8', kind: 'rob', x: 1, y: 2, gridX: 1, gridY: 2, state: 'time',
      finishTime: NOW + 125000, quality: 5, qualityNum: 5, own: false, ally: false
    }];
    H.SearchSession._protoOfficialAutoRead = () => ({
      ok: true, proxyFound: true, detailPresent: true, officialDetailOrder: 3,
      dailyJoinRallyWorldBossRewardTimes: 2, dailyJoinRallySevenCaptureRewardTimes: 1, dailyJoinRallyZhujiuRewardTimes: 0
    });

    let gmWrites = 0;
    let lsWrites = 0;
    let createdEls = 0;
    const gmKeys = [];
    const lsKeys = [];
    const origGmSet = ctx.w.GM_setValue;
    ctx.w.GM_setValue = (k, v) => { gmWrites++; gmKeys.push(String(k)); return origGmSet(k, v); };
    const origLsSet = ctx.w.localStorage.setItem;
    ctx.w.localStorage.setItem = (k, v) => { lsWrites++; lsKeys.push(String(k)); return origLsSet(k, v); };
    const origCreate = ctx.w.document.createElement;
    ctx.w.document.createElement = (tag) => { createdEls++; return origCreate(tag); };

    const cfgBefore = JSON.stringify(ctx.runtime.config);
    const tasksBefore = H.Scheduler.list().map((t) => t.id).sort().join(',');
    const hooksBefore = sgbhHookNodeCount(ctx.w.document);
    const packetsBefore = env.sentPackets.length;
    const snap = { cd: JSON.stringify(rawCd), battle: JSON.stringify(rawBattle), army: JSON.stringify(rawArmy) };
    if (disableCompare) H.CaravanProto._serverCompare.record = () => null;

    // §7.2 全部 11 个 kind 的真实触发路径，同一守卫块内一次跑完。
    H.SearchSession._rallyDailyStatus();
    H.MobCampProto.attackLimitOf('mob');
    H.SearchSession._protoRemainSecOf({ arriveTime: NOW + 61400, endTime: NOW + 120000 });
    H.SearchSession.readRemainingCounts({ scene: cc.director.getScene(), cc: cc });
    H.MobCampProto.staminaOf();
    H.PanelQueries.findTreasureCandidates(true);
    H.treasureSaved.stateOf({ stateKey: 'time', finishTime: NOW, id: 'ac16d8' }, NOW + 1000);
    H.QuickGather.planTick({ queue: { remain: 3, used: 2, limit: 5 }, queueBudget: 5, sentSoFar: 3, armyDatas: [], resOrder: ['FOOD'], soldierTotal: 100, maxPerRun: 1, resLevel: 7 });
    H.NetLatency.read();
    H.CaravanProto._handleLocReply('personal', [1, 2, 3], 'GcCaravanTradeArmy');

    return {
      byKind: S(ctx).summary().byKind,
      sets: [setsCd.length, setsBattle.length, setsArmy.length],
      same: [JSON.stringify(rawCd) === snap.cd, JSON.stringify(rawBattle) === snap.battle, JSON.stringify(rawArmy) === snap.army],
      gmWrites, lsWrites, createdEls, gmKeys, lsKeys,
      hooksSame: sgbhHookNodeCount(ctx.w.document) === hooksBefore,
      tasksSame: H.Scheduler.list().map((t) => t.id).sort().join(',') === tasksBefore,
      packetsSame: env.sentPackets.length === packetsBefore,
      cfgSame: JSON.stringify(ctx.runtime.config) === cfgBefore
    };
  }

  const real = sweep(false);
  const ctrl = sweep(true);

  eq(EXPECT_KINDS.length, 11, 'AC-16D8 期望 kind 数 11（rally-daily-* 计 3 个）');
  eq(EXPECT_KINDS.filter((k) => !(real.byKind[k] && real.byKind[k].total >= 1)).join(','), '', 'AC-16D8 守卫块内真实触发 §7.2 全部 11 个 kind（byKind 逐个 total ≥ 1）', Object.keys(real.byKind));
  eq(EXPECT_KINDS.filter((k) => real.byKind[k] && real.byKind[k].unknown !== 0).join(','), '', 'AC-16D8 11 个 kind 均无 unknown');
  eq(Object.keys(ctrl.byKind || {}).join(','), '', 'AC-16D7 对照跑关闭 record 后无 compare 记录（证明对照有效）', Object.keys(ctrl.byKind || {}));
  eq(real.sets.join(','), '0,0,0', 'AC-16D7 三个守卫对象（CommonData.instance / UiGoBattle.instance / 回包 mapArmy）11 kind 跑完无属性被赋值');
  eq(real.same.join(','), 'true,true,true', 'AC-16D7 三个守卫对象快照前后一致');
  // AC-33：compare 路径在守卫块内恰 1 次持久化写入（首次记录触发写盘，其后仍在 30s 窗口内）。
  eq(real.gmWrites - ctrl.gmWrites, 1, 'AC-33 compare 路径在守卫块内恰 1 次持久化写入（对照跑 + 1）');
  eq(real.lsWrites, ctrl.lsWrites, 'AC-16D7 localStorage.setItem 调用次数与对照跑相同');
  ok(ctrl.gmWrites > 0, 'AC-16D7 对照跑仍有既有业务落盘（GM_setValue 计数有效，非 0 对 0）', ctrl.gmWrites);
  ok(real.gmKeys.every((k) => /^sgbh_(rally_daily_v1|treasure_saved_v1|compare_stats_v1)$/.test(k)),
    'AC-33 守卫块内落盘键全在白名单（rally_daily / treasure_saved / compare_stats）', real.gmKeys);
  eq(real.gmKeys.filter((k) => k === 'sgbh_compare_stats_v1').length, 1, 'AC-33 守卫块内 compare 键恰写 1 次');
  eq(ctrl.gmKeys.filter((k) => k === 'sgbh_compare_stats_v1').length, 0, 'AC-33 对照跑不含 sgbh_compare_stats_v1');
  eq(real.gmKeys.filter((k) => k !== 'sgbh_compare_stats_v1').join(','), ctrl.gmKeys.join(','),
    'AC-33 除 compare 键外落盘键序列与对照跑一致');
  eq(real.lsKeys.length + ctrl.lsKeys.length, 0, 'AC-16D7 localStorage 无任何落盘键');
  eq(real.createdEls + ctrl.createdEls, 0, 'AC-19D7 11 kind 路径不新建 DOM 元素');
  eq(real.hooksSame && ctrl.hooksSame, true, 'AC-19D7 [data-sgbh-*] 节点数前后相等');
  eq(real.tasksSame && ctrl.tasksSame, true, 'AC-19D7 无新增调度任务');
  eq(real.packetsSame && ctrl.packetsSame, true, 'AC-18D7 无新增发包');
  eq(real.cfgSame && ctrl.cfgSame, true, 'AC-16D7 runtime.config 无新增键');
  // 自证：helper 全源不引用规格旧名 MapEftDataManager，故 AC-16 的桩只能落在实际读取对象上（§7.3 AC-16 已同步）。
  const src = fs.readFileSync(new URL('../userscript/sgbh-helper.src.user.js', import.meta.url), 'utf8');
  ok(!/MapEftDataManager/.test(src), 'AC-16D7 helper 全源不引用 MapEftDataManager（规格 AC-16 桩名同步依据）');
}

// =====================================================================
// 第二批（docs/server-compare-spec.md §7.5～§7.7）：持久化 / 清空语义 / 文档一致
// =====================================================================
import { findByAttr } from './harness.mjs';

const CMP_KEY = 'sgbh_compare_stats_v1';

// 持久化测试上下文：捕获 sgbh_compare_stats_v1 的每次写入（深拷贝），可选注入一份已存值。
// bootHelper 的 mutate 在脚本装载后运行，懒加载保证此时替换 GM_getValue 仍然生效。
function pctx(clock, inject) {
  const env = makeGameEnv();
  const rec = { writes: [], keyReads: 0, gmSets: 0, lsSets: 0, cfgDumps: [] };
  const mutate = (w) => {
    const origGet = w.GM_getValue;
    w.GM_getValue = (k, d) => {
      if (String(k) === CMP_KEY) {
        rec.keyReads++;
        if (inject !== undefined && inject !== null) return JSON.parse(JSON.stringify(inject));
      }
      return origGet(k, d);
    };
    const origSet = w.GM_setValue;
    w.GM_setValue = (k, v) => {
      rec.gmSets++;
      if (String(k) === CMP_KEY) rec.writes.push(JSON.parse(JSON.stringify(v)));
      if (String(k) === 'sgbh_config_v1') rec.cfgDumps.push(JSON.stringify(v));
      return origSet(k, v);
    };
  };
  const ctx = clock ? bootHelper(env, mutate, { Date: clock.Date }) : bootHelper(env, mutate);
  const origLs = ctx.w.localStorage.setItem;
  ctx.w.localStorage.setItem = (k, v) => { rec.lsSets++; return origLs(k, v); };
  return { env, ctx, rec };
}

// ---------- AC-28：跨会话往返 ----------
{
  const clock = fakeClock(1700000000000);
  const a = pctx(clock);
  const CA = S(a.ctx);
  CA.record('k1', 'k1 label', 5, 5, { tol: 0 });
  clock.advance(30000);
  CA.record('k2', 'k2 label', 20, 10, { tol: 1 });
  eq(a.rec.writes.length, 2, 'AC-28 会话 A 两次窗口外记录各写盘一次');
  const S1 = a.rec.writes[1];
  eq(S1.v, 1, 'AC-28 S.v === 1');
  eq(typeof S1.at, 'number', 'AC-28 S.at 为数值');
  eq(Object.keys(S1).sort().join(','), 'at,byKind,v', 'AC-28 落盘对象只有 v / at / byKind 三键');
  eq([S1.byKind.k1.match, S1.byKind.k1.mismatch, S1.byKind.k1.unknown].join('/'), '1/0/0', 'AC-28 S.byKind.k1 计数 1/0/0');
  eq(Object.prototype.hasOwnProperty.call(S1.byKind.k1, 'lastMismatch'), false, 'AC-28 k1 未失配时不写 lastMismatch 键');
  const lm = S1.byKind.k2.lastMismatch;
  eq(Object.keys(lm).sort().join(','), 'at,diff,label,local,server,tol', 'AC-28 S.byKind.k2.lastMismatch 六键齐备');
  eq(lm.diff, 10, 'AC-28 S.byKind.k2.lastMismatch.diff === 10');

  const b = pctx(null, S1);
  const CB = S(b.ctx);
  const sumB = CB.summary();
  eq([sumB.total, sumB.match, sumB.mismatch, sumB.unknown].join('/'), '2/1/1/0', 'AC-28 会话 B 载入后 total/match/mismatch/unknown');
  eq(sumB.byKind.k1.total, 1, 'AC-28 会话 B byKind.k1.total === 1');
  eq(sumB.byKind.k2.mismatch, 1, 'AC-28 会话 B byKind.k2.mismatch === 1');
  const vB = CB.view();
  ok(!!vB.lastMismatch && vB.lastMismatch.kind === 'k2' && vB.lastMismatch.label === 'k2 label' &&
    vB.lastMismatch.local === 20 && vB.lastMismatch.server === 10 && vB.lastMismatch.diff === 10 &&
    vB.lastMismatch.tol === lm.tol && vB.lastMismatch.at === lm.at,
    'AC-28 view().lastMismatch = 会话 A 的失配六字段并带 kind === "k2"', vB.lastMismatch);
  eq(vB.byKind.k1.lastMismatch, null, 'AC-28 view().byKind.k1.lastMismatch 为 null 而非 undefined');
  eq(sumB.last, null, 'AC-28 summary().last === null（last 不持久化）');
  eq(Object.keys(sumB).sort().join(','), 'byKind,last,match,mismatch,total,unknown', 'AC-28 summary() 键集合不变（SC-16）');
  eq(Object.keys(vB).sort().join(','), 'byKind,last,lastMismatch,match,mismatch,total,unknown', 'AC-28 view() 返回键集合');
  eq(b.rec.writes.length, 0, 'AC-28 会话 B 载入与读取不写盘');
}

// ---------- AC-29：节流表与 last 不落盘 ----------
{
  const clock = fakeClock(1700000000000);
  const a = pctx(clock);
  const CA = S(a.ctx);
  const f1 = CA.record('k1', 'k1 label', 5, 5, { tol: 0, throttleMs: 60000 });
  ok(!!f1, 'AC-29 首次带 throttleMs 记录成功');
  eq(CA.record('k1', 'k1 label', 5, 5, { tol: 0, throttleMs: 60000 }), null, 'AC-29 窗口内同 kind 二次调用返回 null');
  const S1 = a.rec.writes[0];
  ok(!/throttle/.test(JSON.stringify(S1)), 'AC-29 落盘值不含 throttle 字样');
  eq(Object.prototype.hasOwnProperty.call(S1, 'last'), false, 'AC-29 落盘值不含 last');
  const b = pctx(null, S1);
  const CB = S(b.ctx);
  const f2 = CB.record('k1', 'k1 label', 5, 5, { tol: 0, throttleMs: 60000 });
  ok(!!f2 && typeof f2 === 'object', 'AC-29 节流窗口不跨会话：会话 B 立刻可记（返回 fields 而非 null）');
  eq(CB.summary().total, 2, 'AC-29 会话 B total = 注入 1 + 本次 1');
}

// ---------- AC-30：写入节流 30s ----------
{
  const clock = fakeClock(1700000000000);
  const a = pctx(clock);
  const lsBefore = a.rec.lsSets;
  const C = S(a.ctx);
  C.record('m1', 'm1', 1, 1, { tol: 0 });
  for (let i = 1; i <= 4; i++) { clock.advance(1000); C.record('n' + i, 'n' + i, 1, 2, { tol: 0 }); }
  eq(a.rec.writes.length, 1, 'AC-30 5s 内 5 次 record 只写盘 1 次');
  eq(Object.keys(a.rec.writes[0].byKind).join(','), 'm1', 'AC-30 第 1 次写入值为第 1 次之后的状态');
  clock.advance(26000);
  C.record('m2', 'm2', 1, 1, { tol: 0, throttleMs: 60000 });
  eq(a.rec.writes.length, 2, 'AC-30 推进到 t0+30000 后再次 record 写盘 +1');
  eq(Object.keys(a.rec.writes[1].byKind).sort().join(','), 'm1,m2,n1,n2,n3,n4', 'AC-30 第二次写入含前 5 次与本次的累计');
  const w2 = a.rec.writes[1];
  eq(Object.keys(w2.byKind).map((k) => w2.byKind[k].match + w2.byKind[k].mismatch).sort().join(','), '1,1,1,1,1,1',
    'AC-30 第二次写入每条 kind 各 1 次记录');
  const before = a.rec.writes.length;
  eq(C.record('m2', 'm2', 1, 1, { tol: 0, throttleMs: 60000 }), null, 'AC-30 throttleMs 窗口内同 kind 返回 null');
  eq(a.rec.writes.length, before, 'AC-30 被 opt.throttleMs 跳过的调用不产生写入');
  for (let i = 0; i < 20; i++) { C.summary(); C.view(); }
  eq(a.rec.writes.length, before, 'AC-30 summary() / view() 各 20 次不产生写入');
  eq(a.rec.lsSets - lsBefore, 0, 'AC-30 写入只走 GM 通道，localStorage.setItem 调用 0 次');
}

// ---------- AC-31：上限与裁剪 ----------
{
  const clock = fakeClock(1700000000000);
  const a = pctx(clock);
  const C = S(a.ctx);
  for (let i = 0; i < 30; i++) {
    for (let n = 0; n <= 29 - i; n++) C.record('k' + String(i).padStart(2, '0'), 'kk', 1, 1, { tol: 0 });
  }
  clock.advance(30000);
  C.record('k00', 'kk', 1, 1, { tol: 0 });
  const W = a.rec.writes[a.rec.writes.length - 1];
  eq(Object.keys(W.byKind).length, 24, 'AC-31 落盘 byKind 恰 24 个 kind');
  eq(Object.keys(W.byKind).sort().join(','), new Array(24).fill(0).map((_, i) => 'k' + String(i).padStart(2, '0')).join(','),
    'AC-31 保留按 (total 降序 → mismatch 降序 → 名升序) 的前 24（k00…k23）');
  ok(JSON.stringify(W).length <= 8192, 'AC-31 落盘序列化长度 ≤ 8192', JSON.stringify(W).length);
  eq(Object.keys(C.summary().byKind).length, 30, 'AC-31 内存 summary().byKind 仍含 30 个 kind（裁剪只影响落盘）');
  eq(W.byKind.k00.match, 31, 'AC-31 落盘计数为真实累计（k00 = 31）');

  // 24 个 kind + 每条 lastMismatch.label 40 字符：落盘仍 ≤ 8192。
  const clockB = fakeClock(1700000000000);
  const b = pctx(clockB);
  const CB = S(b.ctx);
  const label40 = 'L'.repeat(40);
  for (let i = 0; i < 24; i++) CB.record('t' + String(i).padStart(2, '0'), label40, 20, 10, { tol: 1 });
  clockB.advance(30000);
  CB.record('t00', label40, 20, 10, { tol: 1 });
  const Wb = b.rec.writes[b.rec.writes.length - 1];
  ok(JSON.stringify(Wb).length <= 8192, 'AC-31 24 kind × 40 字符 label 落盘长度仍 ≤ 8192', JSON.stringify(Wb).length);
  eq(Object.keys(Wb.byKind).length, 24, 'AC-31 该场景 24 个 kind 全部保留（未超字符上限）');

  // 强制触发字符上限：kind 名与 label 用 JSON 转义后会膨胀的控制字符（每个 6 字符），
  // 走完第 2 阶段（label 截 24）与第 3 阶段（从排序末位整条移除）。
  const clockC = fakeClock(1700000000000);
  const c = pctx(clockC);
  const CC = S(c.ctx);
  const ctrl = String.fromCharCode(1);
  for (let i = 0; i < 24; i++) {
    const kind = ctrl.repeat(39) + String.fromCharCode(65 + i);
    CC.record(kind, ctrl.repeat(48), 20, 10, { tol: 1 });
  }
  // 写盘有 30s 节流：先推进 30s 再记一条同 kind 记录，让落盘快照覆盖全部 24 个 kind（否则拿到的是首条记录时的 1 kind）。
  clockC.advance(30000);
  CC.record(ctrl.repeat(39) + 'A', ctrl.repeat(48), 20, 10, { tol: 1 });
  const Wc = c.rec.writes[c.rec.writes.length - 1];
  ok(JSON.stringify(Wc).length <= 8192, 'AC-31 超字符上限时落盘仍 ≤ 8192', JSON.stringify(Wc).length);
  ok(Object.keys(Wc.byKind).length < 24, 'AC-31 第 3 阶段从排序末位整条移除 kind', Object.keys(Wc.byKind).length);
  const memKinds = Object.keys(CC.summary().byKind);
  eq(memKinds.length, 24, 'AC-31 被移除 kind 的计数在内存 summary() 中仍可读');
  const droppedKind = ctrl.repeat(39) + 'X';
  eq(memKinds.indexOf(droppedKind) !== -1, true, 'AC-31 内存仍含被裁掉的 kind（排序末位）');
  eq(CC.summary().byKind[droppedKind].total, 1, 'AC-31 被裁掉 kind 的内存计数仍可读');

  // D-9：第二阶段的「label 截到 24 字符」必须可被断言检出（把 24 改回 COMPARE_STORE_LABEL_MAX 时应 FAIL）。
  // 本场景每条 label 都是 48 字符的控制字符，故第二阶段产物的 label 长必为 24。
  const stage2Kinds = Object.keys(Wc.byKind).filter((k) => Wc.byKind[k] && Wc.byKind[k].lastMismatch);
  eq(stage2Kinds.length > 0, true, 'AC-31D9 落盘 byKind 仍含带 lastMismatch 的 kind（第 2/3 阶段都跑到了）', stage2Kinds.length);
  const stage2Lens = stage2Kinds.map((k) => String(Wc.byKind[k].lastMismatch.label).length);
  ok(stage2Lens.every((n) => n <= 24), 'AC-31D9 第二阶段落盘 lastMismatch.label 长度 ≤ 24', stage2Lens);
  eq(stage2Lens.filter((n) => n === 24).length > 0, true, 'AC-31D9 第二阶段至少一条 label 长度恰为 24（48 → 24 截断生效）', stage2Lens);
}

// ---------- AC-32：脏数据兜底（5 组） ----------
{
  const loadWith = (raw) => {
    const g = pctx(null, raw);
    const Cg = S(g.ctx);
    return { g: g, C: Cg, sum: Cg.summary(), view: Cg.view(), storeLogs: g.ctx.logs.filter((l) => l.tag === 'compare/store') };
  };
  const ones = (r) => [r.sum.total, r.sum.match, r.sum.mismatch, r.sum.unknown].join('/');

  const r1 = loadWith('not-json');
  eq(ones(r1), '0/0/0/0', 'AC-32 ① 键值为非对象串 → 全零（不抛错）');
  const r2 = loadWith({ v: 2, byKind: { k1: { match: 5, mismatch: 0, unknown: 0 } } });
  eq(ones(r2), '0/0/0/0', 'AC-32 ② v !== 1 → 整份丢弃，全零');
  const r3 = loadWith({ v: 1, byKind: [] });
  eq(ones(r3), '0/0/0/0', 'AC-32 ③ byKind 是数组 → 丢弃，全零');
  const r4 = loadWith({ v: 1, byKind: { k1: { match: -3, mismatch: 'x', unknown: null } } });
  eq([r4.sum.byKind.k1.match, r4.sum.byKind.k1.mismatch, r4.sum.byKind.k1.unknown].join('/'), '0/0/0',
    'AC-32 ④ 负值与非数值按 0');
  const r5 = loadWith({
    v: 1,
    byKind: {
      k1: { match: 1, mismatch: 0, unknown: 0, lastMismatch: { at: 'x' } },
      '': { match: 9, mismatch: 0, unknown: 0 }
    }
  });
  eq(r5.sum.byKind.k1.match, 1, 'AC-32 ⑤ 合法计数保留（k1.match === 1）');
  eq(Object.prototype.hasOwnProperty.call(r5.sum.byKind, ''), false, 'AC-32 ⑤ 空串 kind 被丢弃');
  eq(r5.view.byKind.k1.lastMismatch, null, 'AC-32 ⑤ lastMismatch 不合法整条丢弃（view 为 null）');
  eq(r5.storeLogs.length, 1, 'AC-32 ⑤ 发生丢弃恰 1 条 compare/store 日志');
  eq(r5.storeLogs[0].msg, 'compare stats load', 'AC-32 ⑤ 消息为 compare stats load');
  eq(r5.storeLogs[0].level, 'debug', 'AC-32 ⑤ 等级 DEBUG');
  ok(['keptKinds', 'droppedKinds', 'droppedMismatch'].every((k) => typeof r5.storeLogs[0].fields[k] === 'number'),
    'AC-32 ⑤ 字段含 keptKinds / droppedKinds / droppedMismatch', r5.storeLogs[0].fields);
  eq(r5.storeLogs[0].fields.keptKinds, 1, 'AC-32 ⑤ keptKinds === 1');
  ok(r5.storeLogs[0].fields.droppedKinds >= 1, 'AC-32 ⑤ droppedKinds ≥ 1（空串 kind 被丢）', r5.storeLogs[0].fields);
  eq(r5.storeLogs[0].fields.droppedMismatch, 1, 'AC-32 ⑤ droppedMismatch === 1');

  // 干净数据载入：不写丢弃日志；GM_getValue 对该键只读 1 次（懒加载）。
  const clean = { v: 1, at: 1700000000000, byKind: { k1: { match: 2, mismatch: 1, unknown: 0, lastMismatch: { at: 1700000000000, label: 'ok', local: 2, server: 1, diff: 1, tol: 0 } } } };
  const g6 = pctx(null, clean);
  const C6 = S(g6.ctx);
  for (let i = 0; i < 3; i++) { C6.summary(); C6.view(); C6.record('k2', 'k2', 1, 1, { tol: 0 }); }
  eq(g6.ctx.logs.filter((l) => l.tag === 'compare/store').length, 0, 'AC-32 干净数据载入不写 compare/store 日志');
  eq(g6.rec.keyReads, 1, 'AC-32 懒加载：多次 record / summary / view 后 GM_getValue 对该键只读 1 次');
}

// ---------- AC-34：不进配置导入导出 ----------
{
  const a = pctx(fakeClock(1700000000000));
  const C = S(a.ctx);
  C.record('k1', 'k1', 5, 5, { tol: 0 });
  const IO = a.ctx.h.ConfigIO;
  const prof = a.ctx.runtime.config.profiles['900001'];
  const text = IO.buildEnvelope(prof, false, { scriptVersion: '0.2.137', profileKey: '900001', profileLabel: '900***001' });
  eq(text.indexOf('sgbh_compare_stats_v1') === -1, true, 'AC-34 导出 envelope 不含 sgbh_compare_stats_v1');
  eq(text.indexOf('compare') === -1, true, 'AC-34 导出 envelope 不含 compare 字样');
  eq(/compare/.test(JSON.stringify(prof)), false, 'AC-34 档案配置对象不含 compare 字段');

  // 写一份配置存档（改日志等级触发既有 saveConfig），检查落盘值不含 compare 字段。
  // 日志等级 select 的选项恰为 ERROR / WARN / INFO / DEBUG（筛选 select 带 ALL，靠此项区分）。
  const logPage = findByAttr('data-sgbh-tab-page').filter((e) => e.attrs['data-sgbh-tab-page'] === 'logs').pop();
  let levelSel = null;
  const walk = (el) => {
    if (!el) return;
    const opts = (el.children || []).map((o) => o.textContent).join(',');
    if (el.tagName === 'SELECT' && opts === 'ERROR,WARN,INFO,DEBUG') levelSel = el;
    (el.children || []).forEach(walk);
  };
  walk(logPage);
  if (levelSel) { levelSel.value = 'INFO'; levelSel.dispatch('change'); }
  ok(a.rec.cfgDumps.length > 0, 'AC-34 触发了一次 sgbh_config_v1 写盘（用于检查落盘值）', a.rec.cfgDumps.length);
  eq(a.rec.cfgDumps.every((d) => d.indexOf('compare') === -1), true, 'AC-34 sgbh_config_v1 落盘值不含 compare 相关字段');

  // 导入含未知顶层键 compare 的 envelope：不写进 runtime.config，统计与落盘不变。
  const sumBefore = JSON.stringify(C.summary());
  const writesBefore = a.rec.writes.length;
  const envText = JSON.parse(IO.buildEnvelope({ caravan: { enabled: true } }, false, { scriptVersion: '0.2.137', profileKey: '900001', profileLabel: '900***001' }));
  envText.config.compare = { total: 999, byKind: { evil: { match: 1, mismatch: 0, unknown: 0 } } };
  const parsed = IO.parseEnvelope(JSON.stringify(envText));
  const merged = IO.mergeInto(prof, parsed.config, 'merge');
  eq(merged.ok, true, 'AC-34 含未知顶层键的 envelope 可解析并合并');
  a.ctx.runtime.config.profiles['900001'] = merged.config;
  eq(Object.prototype.hasOwnProperty.call(a.ctx.runtime.config.profiles['900001'], 'compare'), false,
    'AC-34 导入后档案配置无 compare 键');
  eq(Object.prototype.hasOwnProperty.call(a.ctx.runtime.config, 'compare'), false, 'AC-34 导入后 runtime.config 无 compare 键');
  eq(JSON.stringify(C.summary()), sumBefore, 'AC-34 导入后 summary() 不变');
  eq(a.rec.writes.length, writesBefore, 'AC-34 导入后 sgbh_compare_stats_v1 落盘不变（无新写入）');
}

// ---------- AC-35：reset() 立即写空记录 ----------
{
  const clock = fakeClock(1700000000000);
  const a = pctx(clock);
  const C = S(a.ctx);
  C.record('k1', 'k1', 5, 5, { tol: 0 });
  clock.advance(1000);
  C.record('k2', 'k2', 20, 10, { tol: 1 });
  eq(a.rec.writes.length, 1, 'AC-35 制造 2 个 kind 累计（窗口内只写盘 1 次）');
  C.reset();
  eq(a.rec.writes.length, 2, 'AC-35 reset() 立即写盘（不受 30s 节流约束）');
  const sum = C.summary();
  eq(JSON.stringify(sum), JSON.stringify({ total: 0, match: 0, mismatch: 0, unknown: 0, byKind: {}, last: null }), 'AC-35 reset() 后 summary() 全零');
  eq(C.view().lastMismatch, null, 'AC-35 reset() 后 view().lastMismatch === null');
  const W = a.rec.writes[1];
  eq(W.v, 1, 'AC-35 空记录 v === 1');
  eq(Object.keys(W.byKind).length, 0, 'AC-35 空记录 byKind 为空（键保留不删）');
  eq(Object.keys(W).sort().join(','), 'at,byKind,v', 'AC-35 空记录只有 v / at / byKind 三键');
  clock.advance(1000);
  C.record('k3', 'k3', 1, 1, { tol: 0 });
  eq(a.rec.writes.length, 2, 'AC-35 reset() 后 30s 窗口内 record() 不立即写盘');
  C.record('k3', 'k3', 1, 1, { tol: 0, throttleMs: 60000 });
  ok(!!C.record('k4', 'k4', 1, 1, { tol: 0 }), 'AC-35 reset() 后节流表已清空，同 kind 可再次记录');
}

// ---------- AC-36：清空日志不动对比统计 ----------
{
  const clock = fakeClock(1700000000000);
  const a = pctx(clock);
  const C = S(a.ctx);
  C.record('k1', 'k1', 5, 5, { tol: 0 });
  clock.advance(30000);
  C.record('k2', 'k2', 20, 10, { tol: 1 });
  const sumBefore = JSON.stringify(C.summary());
  const viewBefore = JSON.stringify(C.view());
  const storeBefore = JSON.stringify(a.rec.writes[a.rec.writes.length - 1]);
  const writesBefore = a.rec.writes.length;
  ok(a.ctx.h.Logger.entries().length > 0, 'AC-36 清空日志前 Logger 缓冲非空', a.ctx.h.Logger.entries().length);

  const clearBtn = findByAttr('data-sgbh-log-clear').pop();
  const confirmBox = findByAttr('data-sgbh-log-clear-confirm').pop();
  eq(confirmBox.style.display, 'none', 'AC-36 确认块默认关闭');
  clearBtn.click();
  eq(confirmBox.style.display, 'block', 'AC-36 点 data-sgbh-log-clear 后确认块出现');
  let okBtn = null;
  const walk = (el) => {
    if (!el) return;
    if (el.tagName === 'BUTTON' && el.textContent === '确认清空') okBtn = el;
    (el.children || []).forEach(walk);
  };
  walk(confirmBox);
  ok(!!okBtn, 'AC-36 确认块内有「确认清空」按钮');
  okBtn.click();
  // Logger.clear() 只清 Logger 内部缓冲（测试侧 ctx.logs 是 append-only 捕获数组，不受其影响）。
  eq(a.ctx.h.Logger.entries().length, 0, 'AC-36 确认清空后 Logger 缓冲（entries）被清空');
  eq(JSON.stringify(C.summary()), sumBefore, 'AC-36 清空日志后 summary() 各计数不变');
  eq(JSON.stringify(C.view()), viewBefore, 'AC-36 清空日志后 view() 的 byKind / lastMismatch 不变');
  eq(JSON.stringify(a.rec.writes[a.rec.writes.length - 1]), storeBefore, 'AC-36 清空日志后落盘值 S 不变');
  eq(a.rec.writes.length, writesBefore, 'AC-36 清空日志后 sgbh_compare_stats_v1 写入次数不变');
}

// ---------- AC-38：文档一致（第二批） ----------
{
  const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
  const spec = read('../docs/server-compare-spec.md');
  const feature = read('../docs/feature-spec.md');
  const ia = read('../docs/panel-ia-and-config-io-spec.md');
  const design = read('../docs/panel-ia-design.md');
  const decisions = read('../docs/product/decisions/2026-12-25-server-compare-decisions.md');
  ok(/^## 9 调试页/m.test(spec), 'AC-38 规格含 §9');
  ok([22, 30, 33, 36, 38].every((n) => spec.indexOf('AC-' + n) !== -1), 'AC-38 规格含 AC-22～AC-38');
  ok(/sgbh_compare_stats_v1/.test(spec) && /data-sgbh-debug-compare/.test(spec), 'AC-38 规格 B-3 / §9 含存储键与新钩子');
  ok(/重算对比/.test(feature) && /sgbh_compare_stats_v1/.test(feature), 'AC-38 feature-spec §1 概览行提到调试页「重算对比」与 sgbh_compare_stats_v1');
  ok(/存档键[\s\S]*sgbh_compare_stats_v1/.test(feature), 'AC-38 feature-spec §3.12 存档键列表含 sgbh_compare_stats_v1');
  ok(/view\(\)/.test(feature), 'AC-38 feature-spec §3.16 提到 view()');
  ok(/「重算对比」小节/.test(feature), 'AC-38 feature-spec §2.6 提到「重算对比」小节');
  ok(/sgbh_compare_stats_v1[\s\S]{0,200}真机|对比统计落盘稳定性/.test(feature), 'AC-38 feature-spec §5 含本批待确认行');
  ok(/data-sgbh-debug-compare/.test(ia) && /26/.test(ia), 'AC-38 panel-ia 规格 §4.3 钩子表含 data-sgbh-debug-compare 且计数 26');
  ok(/debug-compare/.test(design) && /26/.test(design), 'AC-38 panel-ia-design §6 含 debug-compare 且计数 26');
  ok(/SC-11/.test(decisions) && /SC-16/.test(decisions), 'AC-38 决策文档含 SC-11～SC-16');
  ok(/SC-11/.test(spec) && /server-compare-spec\.md/.test(decisions), 'AC-38 决策与规格互引');
}

// ---------- AC-9（R2）：真机文案「可协助盟友次数：3/3」「可劫掠他人次数：2/3」 ----------
// 关键字在标签文本里、节点名/路径不含英文关键字（真机就是这样）→ 旧实现按 path 过滤永远 0 条。
{
  const env = makeGameEnv();
  const scene = sceneWith(env, ['可协助盟友次数：3/3', '可劫掠他人次数：2/3'], ['row_a', 'row_b']);
  const ctx = bootHelper(env);
  ctx.h.AntiqueProto.countsOf = () => ({ remain_Help: 0, remain_Rob: 1, remain_Search: 1, via: 'stub' });
  ctx.clearLogs();
  const out = ctx.h.SearchSession.readRemainingCounts({ scene, cc: env.win.cc });
  const list = ctx.findLogs('compare/treasure-daily-remain');
  eq(list.length, 2, 'AC-9R 真机文案 help / rob 各记 1 条（旧实现 0 条）');
  const of = (fld) => (list.filter((l) => l.fields.field === fld)[0] || {}).fields || {};
  eq(of('help').tol, 0, 'AC-9R help tol 0');
  eq(of('help').local, 0, 'AC-9R help local=remain_Help 0');
  eq(of('help').server, 0, 'AC-9R help server=3-3=0');
  eq(of('help').state, 'match', 'AC-9R help match');
  eq(of('rob').local, 1, 'AC-9R rob local=remain_Rob 1');
  eq(of('rob').server, 1, 'AC-9R rob server=3-2=1');
  eq(of('rob').state, 'match', 'AC-9R rob match');
  ok(of('rob').hits >= 1 && of('rob').hits <= 8, 'AC-9R extra.hits 仍在 0–8', of('rob').hits);
  eq(out.protectRemain, 0, 'AC-9R readRemainingCounts 返回不变（protectRemain）');
  eq(out.robRemain, 1, 'AC-9R readRemainingCounts 返回不变（robRemain）');

  // 平铺兄弟节点（标签与数值分属四个兄弟）也能配对；help / rob 各自 sample 取本行。
  const envFlat = makeGameEnv();
  const sceneFlat = sceneWith(envFlat, ['可协助盟友次数', '3/5', '可劫掠他人次数', '2/4'], ['k1', 'v1', 'k2', 'v2']);
  const ctxFlat = bootHelper(envFlat);
  ctxFlat.h.AntiqueProto.countsOf = () => ({ remain_Help: 2, remain_Rob: 2, remain_Search: 1, via: 'stub' });
  ctxFlat.clearLogs();
  ctxFlat.h.SearchSession.readRemainingCounts({ scene: sceneFlat, cc: envFlat.win.cc });
  const flatList = ctxFlat.findLogs('compare/treasure-daily-remain');
  eq(flatList.length, 2, 'AC-9F 平铺兄弟标签/数值 → help / rob 各 1 条');
  const flatOf = (fld) => (flatList.filter((l) => l.fields.field === fld)[0] || {}).fields || {};
  eq(flatOf('help').server, 2, 'AC-9F help server=5-3=2');
  eq(flatOf('rob').server, 2, 'AC-9F rob server=4-2=2');
  ok(/协助/.test(String(flatOf('help').sample)), 'AC-9F help sample 带协助关键字', flatOf('help').sample);
  ok(/劫掠/.test(String(flatOf('rob').sample)) && !/协助/.test(String(flatOf('rob').sample)),
    'AC-9F rob sample 只带本行劫掠关键字', flatOf('rob').sample);
}

// ---------- AC-11（R2）：多候选口径（容差带唯一 / 明显差异 mismatch / 歧义不记录） ----------
{
  const NOW = 1700000000000;
  const mkRow = (id, fin, gx) => ({
    id, kind: 'rob', x: gx, y: 2, gridX: gx, gridY: 2, state: 'time', finishTime: fin,
    quality: 5, qualityNum: 5, own: false, ally: false
  });
  function probeR2(texts, rows) {
    const clock = fakeClock(NOW);
    const env = makeGameEnv();
    sceneWith(env, texts);
    env.win.cc.CommonData.instance.serverCurrTime = NOW;
    const ctx = clockCtx(env, clock);
    ctx.h.AntiqueProto.protoCandidates = () => rows;
    ctx.clearLogs();
    ctx.h.PanelQueries.findTreasureCandidates(true);
    const logs = ctx.findLogs('compare/treasure-remain-sec');
    return { count: logs.length, fields: (logs[0] || {}).fields || {} };
  }
  const multi = probeR2(['00:02:05'], [mkRow('r1', NOW + 125000, 1), mkRow('r2', NOW + 900000, 3), mkRow('r3', NOW + 1800000, 5)]);
  eq(multi.count, 1, 'AC-11R 多候选（3 条）时容差带唯一命中仍记 1 条');
  eq(multi.fields.state, 'match', 'AC-11R 容差带内 → match');
  eq(multi.fields.local, 125, 'AC-11R local = 命中候选的剩余秒 125');
  eq(multi.fields.server, 125, 'AC-11R server = 文本解析 125');
  eq(multi.fields.items, 3, 'AC-11R extra.items = 可算候选数 3');
  eq(multi.fields.pick, 'within-tol', 'AC-11R extra.pick=within-tol');

  const far = probeR2(['00:02:05'], [mkRow('f1', NOW + 900000, 1), mkRow('f2', NOW + 1800000, 3)]);
  eq(far.count, 1, 'AC-11R 明显差异（最近差 775s ≥ 60s）仍记 1 条');
  eq(far.fields.state, 'mismatch', 'AC-11R 明显差异 → mismatch');
  eq(far.fields.local, 900, 'AC-11R mismatch 的 local = 最近候选剩余秒');
  eq(far.fields.pick, 'nearest-far', 'AC-11R extra.pick=nearest-far');

  const amb = probeR2(['00:02:05'], [mkRow('a1', NOW + 125000, 1), mkRow('a2', NOW + 126000, 3)]);
  eq(amb.count, 0, 'AC-11R 容差带内多条 → 歧义不记录');

  const jitter = probeR2(['00:02:05'], [mkRow('j1', NOW + 180000, 1), mkRow('j2', NOW + 1800000, 3)]);
  eq(jitter.count, 0, 'AC-11R 最近差 55s 落在抖动带（<60s）→ 不记录（不造 mismatch）');
}

console.log('\n部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项: ' + failures.join(', '));
process.exit(fail ? 1 : 0);
