// 集结核心契约（行为级，精选）：JOIN 协议口径 / 系统队列名额 / 每日 50 次上限 / 英雄忙检查 /
// 候选过滤与回包确认 / 监控开关写配置 / autoJoin 恒开 / 加星关注只用于吕布。
import { makeGameEnv, bootHelper, sleep } from './env.mjs';
import { findByAttr, clearCreated } from './harness.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

const NOW = 1700000000000;
const HERO3 = ['2304', '2305', '3402'];

// ---------- fixture ----------
function presetOf(groupId, presetId, heroIds, soldierId, count) {
  const sid = String(soldierId);
  return { groupId: String(groupId), presetId: String(presetId), presetKey: groupId + '|' + presetId, heroIds: heroIds.slice(),
    heroNames: heroIds.map(() => '甲'), soldiers: { [sid]: count },
    soldierDetails: [{ id: sid, name: '盾兵', count: count }], presetSoldierCount: count };
}
const P_NORMAL = presetOf(2, 5, [], '11011', 100);   // 无英雄预设
const P_LVBU = presetOf(1, 1, HERO3, '11013', 500); // 吕布 3 英雄预设
const P_HERO2 = presetOf(3, 2, ['2304', '2305'], '11013', 500);
const P_STRONG = presetOf(4, 1, HERO3, '11013', 500);
const P_OTHER = presetOf(4, 2, ['2101', '2104', '2105'], '11013', 400);

// 默认：山贼营寨（world_boss，armyType 19 / nodeType 6），同时带 attacker / defender 坐标
function mass(uid, over) {
  return Object.assign({ uid: uid, nodeType: 6, armyType: 19, state: 2, selfJoin: false, carry: 0, collectTime: 0,
    endTime: NOW + 200000,
    rallyInfo: { attacker: { x: 717, y: 188 }, defender: { x: 726, y: 204 }, maxRallyNum: 10, maxRallySoldierNum: 100000, rallyArmy: [] }
  }, over || {});
}
function heroOf(id, over) { return Object.assign({ id: id, heroStates: 0, state: 1 }, over || {}); }
function normalOf(presetKey, targetTypes) {
  return { enabled: true, targetTypes: targetTypes || ['world_boss'], heroRallyHeroIds: [], presetKey: presetKey };
}
const NO_NORMAL = { enabled: false, targetTypes: [], heroRallyHeroIds: [], presetKey: '' };

// opt: { massDatas, presets, normal, lvbu, allowed, limit, scene, gvg, heroes, autoJoin }
function makeClock(startMs) {
  let t = startMs;
  class FakeDate extends Date {
    constructor(...args) { if (args.length === 0) super(t); else super(...args); }
    static now() { return t; }
  }
  return { FakeDate, advance(ms) { t += ms; }, now() { return t; } };
}

function rallyEnv(opt) {
  const o = opt || {};
  clearCreated();
  const env = makeGameEnv();
  const cd = env.win.cc.CommonData.instance;
  cd.serverCurrTime = NOW; cd.maxMarchNum = (o.limit === undefined) ? 60 : o.limit; cd.curMarchNum = 0;
  cd.citySoldiersData = { '11011': 900, '11013': 900 };
  env.win.cc.MapGridContent = { instance: { getGrid() { return null; } } };
  env.win.cc.director = { getScene: () => ({ name: o.scene || 'slg_worldmap' }) };
  env.win.sg.PsArmyType.RALLY_SEVEN_CAPTURE = 90; env.win.sg.PsArmyType.RALLY_PVE_WHISPERER = 40;
  if (o.gvg) env.win.sg.PsArmyType.GVG_JOIN = 55;
  env.win.cc.Int64 = class Int64 { constructor(v) { this.v = String(v); } };
  const proxy = { massDatas: o.massDatas || [], isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } };
  env.win.cc.AllianceWarProxy = proxy;
  env.win.System = { 'chunks:///_virtual/sanying_proxy.ts': { SanYingProxy: { Ins: { state: (o.sanyingState === undefined ? 3 : o.sanyingState) } } }, get(k) { return this[k] || null; } };
  const handlers = {};
  env.win.cc.MsgMgr.regMsgHandler = (key, cb) => { handlers[String(key)] = cb; };
  const ctx = bootHelper(env, (w, h) => {
    const p = h.runtime.config.profiles['900001'];
    p.rally.protocolJoin.enabled = (o.lvbu === true);
    p.rally.protocolJoin.allowedPresetKeys = (o.allowed === undefined) ? (o.lvbu === true ? [P_LVBU.presetKey] : []) : o.allowed;
    p.rally.protocolJoin.strongestPresetKey = (o.strongest === undefined) ? '' : o.strongest;
    p.rally.normalJoin = o.normal || normalOf(P_NORMAL.presetKey);
    if (o.autoJoin !== undefined) p.rally.autoJoin = o.autoJoin;
    h.runtime.rallyLocalCache = { _pid: '900001', at: Date.now(), source: 'stub', presets: o.presets || [P_NORMAL], follows: [], followNames: {} };
    h.runtime.config.defaultProfile = p;   // stub 里设置页的写目标回落到 defaultProfile
  }, o.clock ? { Date: o.clock.FakeDate } : undefined);
  if (o.heroes) {
    env.win.ME = { heroSystem: { getAllHasHero: () => o.heroes,
      getHero: (id) => o.heroes.filter((x) => String(x.id) === String(id))[0] || null } };
  }
  const rt = ctx.runtime;
  Object.assign(rt, {
    searchSession: null,
    searchSessionRally: { mode: 'rally', treasureKinds: new Set(), startedAt: Date.now(), visitedCells: new Set(), attempt: 0, profileId: '900001' },
    rallyProtoSeen: {}, rallyProtoRetryAt: {}, rallyProtoLastSendAt: 0, rallyProtoPresetUsedAt: {}, rallyNormalJoinLastReason: null
  });
  return { env, ctx, S: ctx.h.SearchSession, runtime: rt, proxy, handlers, prof: rt.config.profiles['900001'] };
}
function sendOnce(a) { a.runtime.rallyProtoLastSendAt = 0; return a.S._protoMaybeSend(null, a.S._protoCandidatesFromProxy(a.proxy, null), {}); }
function joinPkts(env) { return env.sentPackets.filter((p) => p.key === 411); }
function pktOf(a) { return (joinPkts(a.env)[0] || {}).pkt || {}; }
function skipsOf(a, reason) { return a.ctx.findLogs('rally/proto-skip').filter((l) => l.fields && String(l.fields.reason) === String(reason)); }
function reasonOf(a) { return (a.runtime.rallyNormalJoinLastReason || {}).reason; }

// =====================================================================
console.log('\n=== R-A: JOIN 协议口径（JOIN 11 / GVG 55 · nodeType CITY 1 · attacker 坐标 · timeMetaId -1）===');
{
  const a = rallyEnv({ massDatas: [mass('3806900061917976')] });
  eq(sendOnce(a).sent, 1, 'R-A1 普通集结发出 1 包');
  const pk = pktOf(a);
  eq(pk.setoutType, 11, 'R-A2 setoutType=JOIN(11)（不用 md.armyType=19）');
  eq(pk.nodeType, 1, 'R-A3 nodeType=CITY(1)（不用 md.nodeType=6）');
  eq(pk.x + ',' + pk.y, '717,188', 'R-A4 x/y = rallyInfo.attacker 坐标（不是 defender）');
  eq(pk.timeMetaId, '-1', "R-A5 timeMetaId='-1'");
  eq(String(pk.rallyId && (pk.rallyId.v || pk.rallyId)), '3806900061917976', 'R-A6 rallyId=Int64(uid)');
  eq(JSON.stringify(pk.heroes), '[]', 'R-A7 普通无英雄预设 heroes=[]');
  const f = (a.ctx.findLogs('rally/proto-send').pop() || {}).fields || {};
  eq(f.setoutTypeName + '/' + f.joinAnchorVia, 'JOIN/rallyInfo.attacker', 'R-A8 发包日志 setoutTypeName=JOIN + joinAnchorVia');

  // 英雄集结 / 山贼营寨探索 / 煮酒 同一口径
  [['seven_capture', 90, 32, '7000000000000001'], ['explore_rally', 81, 2, '7000000000000002'], ['pve_whisperer', 40, 32, '7000000000000003']]
    .forEach(([key, armyType, nodeType, uid]) => {
      const b = rallyEnv({ massDatas: [mass(uid, { armyType: armyType, nodeType: nodeType })], normal: normalOf(P_NORMAL.presetKey, [key]) });
      const r = sendOnce(b), p = pktOf(b);
      eq([r.sent, p.setoutType, p.nodeType].join('/'), '1/11/1', 'R-A9 ' + key + ' 也是 JOIN/CITY 口径（不用自身 armyType/nodeType）');
    });

  // 吕布集结（77/31）同样走 JOIN，heroes 仍要求 3 名
  const c = rallyEnv({ massDatas: [mass('7100000000000001', { armyType: 77, nodeType: 31 })], presets: [P_LVBU], lvbu: true, normal: NO_NORMAL });
  const rc = sendOnce(c), pc = pktOf(c);
  eq([rc.sent, pc.setoutType, pc.nodeType].join('/'), '1/11/1', 'R-A10 吕布集结同样是 JOIN/CITY 口径');
  eq((pc.heroes || []).join(','), HERO3.join(','), 'R-A11 吕布仍带 3 名武将');

  // GVG 地图 → GVG_JOIN(55)，nodeType 仍 CITY
  const d = rallyEnv({ massDatas: [mass('7200000000000001')], gvg: true, scene: 'slg_worldmap_gvg' });
  sendOnce(d);
  eq(pktOf(d).setoutType + '/' + pktOf(d).nodeType, '55/1', 'R-A12 GVG 地图 setoutType=GVG_JOIN(55) + nodeType 仍 1');

  // attacker 缺失 → 回退 defender 坐标
  const e = rallyEnv({ massDatas: [mass('7300000000000001', { rallyInfo: { defender: { x: 726, y: 204 }, maxRallyNum: 10, maxRallySoldierNum: 100000, rallyArmy: [] } })] });
  sendOnce(e);
  eq(pktOf(e).x + ',' + pktOf(e).y, '726,204', 'R-A13 attacker 缺失回退 defender 坐标');

  // GcArmySetout(417) 回包确认 joined
  const g = rallyEnv({ massDatas: [mass('7400000000000002')] });
  g.env.state.nextReply = { code: 0, setoutType: 11 };
  eq(sendOnce(g).sent, 1, 'R-A14 回包场景发出 1 包');
  ok(!!g.handlers['417'], 'R-A15 绑定 GcArmySetout(417) 回包处理');
  eq(g.ctx.findLogs('rally/proto-result').length, 0, 'R-A16 发包当下未落定（等回包）');
  g.handlers['417']('bytes');
  const conf = g.ctx.findLogs('rally/proto-result').filter((l) => /confirmed/.test(String(l.msg))).pop();
  eq((conf && conf.fields || {}).joined, true, 'R-A17 回包确认 joined=true（rally/proto-result confirmed）');
  eq((conf && conf.fields || {}).resSetoutTypeName, 'JOIN', 'R-A18 确认日志记回包 setoutTypeName=JOIN');
  const bad = rallyEnv({ massDatas: [mass('7400000000000003')] });
  bad.env.state.nextReply = { code: 5, setoutType: 11 };
  sendOnce(bad); bad.handlers['417']('bytes');
  const rej = bad.ctx.findLogs('rally/proto-result').filter((l) => /rejected/.test(String(l.msg))).pop();
  eq((rej && rej.fields || {}).joined, false, 'R-A19 非 0 code → rejected joined=false');
}

// =====================================================================
console.log('\n=== R-B: 系统队列上限动态读取（普通 N 名额 · 吕布 N+1 独立人工名额、不自动发起）===');
{
  const a = rallyEnv({ limit: 6, massDatas: [mass('7600000000000001')] });
  eq(a.S._rallyMaxJoinTeamsSystemOf().limit, 6, 'R-B1 系统上限动态读到 6（CommonData.maxMarchNum）');
  a.env.win.cc.CommonData.instance.maxMarchNum = 4;
  eq(a.S._rallyMaxJoinTeamsSystemOf().limit, 4, 'R-B2 改 maxMarchNum → 上限跟着变（不写死）');
  a.env.win.cc.CommonData.instance.maxMarchNum = 6;
  const lim = a.S._rallyJoinTeamLimitOf('normal'), lv = a.S._rallyJoinTeamLimitOf('lvbu');
  eq([lim.joinTeamsLimit, lim.totalTeamLimit, lim.ownRallySlotMax].join('/'), '6/6/0', 'R-B3 普通集结 N 名额（系统 6 → total 6，无独立名额）');
  eq([lv.joinTeamsLimit, lv.totalTeamLimit, lv.ownRallySlotMax].join('/'), '6/7/1', 'R-B4 吕布 = 系统 6 + 1 个人工发起独立名额（total 7）');
  eq([lv.ownRallySlotSeparate, lv.ownRallySlotAutoLaunch].join('/'), 'true/false', 'R-B5 独立名额 separate=true 且不自动发起');
  a.env.win.cc.CommonData.instance.maxMarchNum = 4;
  eq([a.S._rallyJoinTeamLimitOf('normal').totalTeamLimit, a.S._rallyJoinTeamLimitOf('lvbu').totalTeamLimit].join('/'), '4/5', 'R-B6 名额跟着系统上限走（4 → 普通 4 / 吕布 5）');

  // 吕布不自动发起：脚本一个包都不发
  a.prof.rally.protocolJoin.enabled = true;
  eq(a.S._ownRallySlotStateOf().slotMax, 1, 'R-B7 ownRallySlotStateOf().slotMax=1');
  const lp = a.S._protoLvbuLaunchMaybe(null, { source: 'r-b8' });
  eq([lp.sent, lp.skip].join('/'), 'false/manual-launch', 'R-B8 最强·保留 = 人工发起（skip=manual-launch）');
  eq([a.env.win.cc.CommonData.instance.curMarchNum, a.S._ownRallySlotStateOf().active].join('/'), '0/false', 'R-B9 不自动发起 → 系统行军队列未占、己方名额未 active');

  // 系统队列满 → 不再加入
  const b = rallyEnv({ limit: 6, massDatas: [mass('7600000000000002')] });
  b.env.win.cc.CommonData.instance.curMarchNum = 6;
  const rf = sendOnce(b);
  eq([rf.sent, rf.blocked].join('/'), '0/queue-full', 'R-B10 系统队列已满 → 停发 blocked=queue-full');
  eq(joinPkts(b.env).length, 0, 'R-B11 队列满时一个 CgArmySetout 都不发');
}

// =====================================================================
console.log('\n=== R-C: 每日 50 次上限（非吕布 · 跨组独立 · 吕布不限次）===');
{
  const a = rallyEnv({ massDatas: [mass('8000000000000001')] });
  const S = a.S;
  eq(S._rallyDailyLimitReachedOf('alliance_camp', { alliance_camp: 49 }, {}), false, 'R-C1 49 次未到上限');
  eq(S._rallyDailyLimitReachedOf('alliance_camp', { alliance_camp: 50 }, {}), true, 'R-C2 50 次到上限');
  eq([S._rallyDailyLimitReachedOf('hero_rally', { hero_rally: 0 }, {}), S._rallyDailyLimitReachedOf('zhujiu', { zhujiu: 0 }, {})].join('/'), 'false/false', 'R-C3 跨组独立：山贼营寨满不影响英雄集结 / 煮酒');
  eq(S._rallyDailyLimitReachedOf('lvbu', { lvbu: 999 }, {}), false, 'R-C4 吕布不限次（999 次也不判上限）');
  eq(S._rallyDailyEffectiveCountOf('zhujiu', { zhujiu: 3 }, { zhujiu: 7 }), 7, 'R-C5 有效次数 = max(本地, 官方)');
  eq(S._rallyDailyEffectiveCountOf('lvbu', { lvbu: 99 }, { lvbu: 5 }), 99, 'R-C6 吕布只按本地计数');

  // 成功发送按目标类型分组 +1，其他组不动
  eq(sendOnce(a).sent, 1, 'R-C7 首次发送成功');
  eq(S._rallyDailyLocalCounts().alliance_camp, 1, 'R-C8 world_boss 成功后计 alliance_camp=1');
  eq([S._rallyDailyLocalCounts().hero_rally, S._rallyDailyLocalCounts().zhujiu].join('/'), '0/0', 'R-C9 其他两组计数不受影响');

  // 到量后第 51 次跳过（不发包 / 原因 daily-limit）
  const b = rallyEnv({ massDatas: [mass('8000000000000002')] });
  for (let i = 0; i < 50; i++) b.S._rallyDailyIncrement('alliance_camp');
  eq(b.S._rallyDailyLocalCounts().alliance_camp, 50, 'R-C10 预置山贼营寨 50 次');
  const r = sendOnce(b);
  eq([r.sent, r.blocked, r.stopReason].join('/'), '0/daily-limit/daily-limit', 'R-C11 到量后不再发送（blocked/stopReason=daily-limit）');
  eq(joinPkts(b.env).length, 0, 'R-C12 到量后 0 个 CgArmySetout');
  ok(!!skipsOf(b, 'daily-limit').pop(), 'R-C13 跳过留痕 rally/proto-skip reason=daily-limit');

  // 吕布到 50 仍照发
  const c = rallyEnv({ massDatas: [mass('8000000000000003', { armyType: 77, nodeType: 31 })], presets: [P_LVBU], lvbu: true, normal: NO_NORMAL });
  for (let i = 0; i < 50; i++) c.S._rallyDailyIncrement('lvbu');
  eq(sendOnce(c).sent, 1, 'R-C14 吕布第 51 次照发（每日只计数不限次）');
  eq(c.S._rallyDailyLocalCounts().lvbu, 51, 'R-C15 吕布本地计数 51');
  // 官方快照 48（GcAutoRallyDetail 不随协议加入刷新）+ 本地后续加入 → 有效次数递增到 50 并判定满额
  const d = rallyEnv({ massDatas: [mass('8000000000000004')] });
  eq(d.S._rallyDailyEffectiveCountOf('hero_rally', { hero_rally: 30 }, { hero_rally: 48 }, NOW), 48, 'R-C16 官方快照 48 + 本地 30 → 有效 48');
  eq(d.S._rallyDailyEffectiveCountOf('hero_rally', { hero_rally: 31 }, { hero_rally: 48 }, NOW), 49, 'R-C17 本地 +1 → 有效 49（不再卡在 48）');
  eq(d.S._rallyDailyEffectiveCountOf('hero_rally', { hero_rally: 32 }, { hero_rally: 48 }, NOW), 50, 'R-C18 本地再 +1 → 有效 50');
  eq(d.S._rallyDailyLimitReachedOf('hero_rally', { hero_rally: 32 }, { hero_rally: 48 }, NOW), true, 'R-C19 有效 50 → hero_rally 判定满额');
  eq(d.S._rallyDailyEffectiveCountOf('hero_rally', { hero_rally: 32 }, { hero_rally: 50 }, NOW), 50, 'R-C20 官方刷新到 50 → 不重复叠加（仍 50）');
  eq(d.S._rallyDailyEffectiveCountOf('hero_rally', { hero_rally: 32 }, { hero_rally: 29 }, NOW), 32, 'R-C21 官方向下修正 29 → 按 max(本地 32, 官方 29)=32 重建基线（不再卡旧 50）');
  eq(d.S._rallyDailyEffectiveCountOf('alliance_camp', { alliance_camp: 29 }, { alliance_camp: 50 }, NOW), 50, 'R-C22 山贼营寨官方 50 + 本地 29 → 50');
  eq(d.S._rallyDailyEffectiveCountOf('alliance_camp', { alliance_camp: 30 }, { alliance_camp: 50 }, NOW), 50, 'R-C23 非吕布有效次数封顶 50（不显示 51/50）');
  eq(d.S._rallyDailyEffectiveCountOf('alliance_camp', { alliance_camp: 29 }, { alliance_camp: 29 }, NOW), 29, 'R-C24 官方刷新到 29（与本地一致）→ 29，不保留旧 50');
}

// =====================================================================
console.log('\n=== R-D: 英雄忙检查（无英雄跳过 / 忙 / missing / 未知 / 不可用放行）===');
{
  const a = rallyEnv({ massDatas: [mass('9301000000000001')] });
  eq(a.S._normalPresetHeroBusyOf([]).via, 'no-heroes', 'R-D1 无英雄预设 → 跳过检查（via=no-heroes）');
  eq(sendOnce(a).sent, 1, 'R-D2 无英雄预设照发（不因英雄检查拦下）');

  const busy = rallyEnv({ massDatas: [mass('9301000000000002')], presets: [P_HERO2], normal: normalOf(P_HERO2.presetKey),
    heroes: [heroOf('2304'), heroOf('2305', { heroStates: 1 })] });
  eq([sendOnce(busy).sent, reasonOf(busy)].join('/'), '0/hero-busy', 'R-D3 预设英雄忙 → 不发包 reason=hero-busy');
  eq(joinPkts(busy.env).length, 0, 'R-D4 英雄忙时 0 个 CgArmySetout');
  eq(busy.S._rallyDailyLocalCounts().alliance_camp, 0, 'R-D5 被英雄忙拦下不递增每日次数');
  eq((skipsOf(busy, 'hero-busy').pop().fields || {}).heroBusyCount, 1, 'R-D6 跳过日志记 heroBusyCount=1');

  const missing = rallyEnv({ massDatas: [mass('9301000000000003')], presets: [P_HERO2], normal: normalOf(P_HERO2.presetKey), heroes: [heroOf('2304')] });
  eq([sendOnce(missing).sent, reasonOf(missing)].join('/'), '0/hero-missing', 'R-D7 英雄不在索引 → 不发包 reason=hero-missing');

  const unknown = rallyEnv({ massDatas: [mass('9301000000000004')], presets: [P_HERO2], normal: normalOf(P_HERO2.presetKey),
    heroes: [heroOf('2304'), { id: '2305' }] });
  eq([sendOnce(unknown).sent, reasonOf(unknown)].join('/'), '0/hero-state-unknown', 'R-D8 英雄状态字段缺失 → 不发包 reason=hero-state-unknown');

  // heroSystem 缺失 → 无法检查，非阻塞放行
  const noSys = rallyEnv({ massDatas: [mass('9301000000000005')], presets: [P_HERO2], normal: normalOf(P_HERO2.presetKey) });
  eq(sendOnce(noSys).sent, 1, 'R-D9 heroSystem 不可用 → 放行（不阻塞出征）');
  eq((pktOf(noSys).heroes || []).join(','), '2304,2305', 'R-D10 放行后英雄原样进包');
  eq(noSys.S._rallyDailyLocalCounts().alliance_camp, 1, 'R-D11 放行后正常计每日次数');
}

// =====================================================================
console.log('\n=== R-E: 集结监控四类开关写 config（protocolJoin.enabled / normalJoin.targetTypes+enabled）+ autoJoin 恒开 ===');
{
  clearCreated();
  const env = makeGameEnv();
  const ctx = bootHelper(env, null);
  const runtime = ctx.runtime;
  findByAttr('data-sgbh-profile-select')[0].value = '900001';
  ctx.h.UiPanel.refreshSettingsControls();
  const prof = runtime.config.profiles['900001'];
  const sw = {};
  findByAttr('data-sgbh-rally-monitor-switch').forEach((e) => { sw[String(e.attrs['data-sgbh-rally-monitor-switch'])] = e; });
  eq(Object.keys(sw).sort().join(','), 'alliance_camp,hero_rally,lvbu,zhujiu', 'R-E1 四类开关都在');
  eq(Object.keys(sw).map((k) => sw[k].checked).join(','), 'false,false,false,false', 'R-E2 初始都未勾');
  const njBefore = ctx.h.SearchSession._normalizeNormalJoinExport(prof.rally.normalJoin);

  sw.lvbu.checked = true; sw.lvbu.dispatch('change');
  eq(prof.rally.protocolJoin.enabled, true, 'R-E3 勾吕布 → protocolJoin.enabled=true');
  const njAfter = ctx.h.SearchSession._normalizeNormalJoinExport(prof.rally.normalJoin);
  eq([njAfter.enabled, njAfter.targetTypes.join(',')].join('/'), [njBefore.enabled, njBefore.targetTypes.join(',')].join('/'), 'R-E4 勾吕布不动普通集结口径');

  sw.alliance_camp.checked = true; sw.alliance_camp.dispatch('change');
  eq(prof.rally.normalJoin.enabled, true, 'R-E5 勾山贼营寨 → normalJoin.enabled=true');
  eq((prof.rally.normalJoin.targetTypes || []).join(','), 'world_boss,explore_rally', 'R-E6 只写入该组 keys');
  eq([sw.hero_rally.checked, sw.zhujiu.checked].join('/'), 'false/false', 'R-E7 勾一组不动另两组');

  sw.hero_rally.checked = true; sw.hero_rally.dispatch('change');
  sw.zhujiu.checked = true; sw.zhujiu.dispatch('change');
  eq((prof.rally.normalJoin.targetTypes || []).slice().sort().join(','), 'explore_rally,pve_whisperer,seven_capture,world_boss', 'R-E8 三类全勾 → 覆盖四个 key');

  sw.alliance_camp.checked = false; sw.alliance_camp.dispatch('change');
  sw.hero_rally.checked = false; sw.hero_rally.dispatch('change');
  sw.zhujiu.checked = false; sw.zhujiu.dispatch('change');
  eq([(prof.rally.normalJoin.targetTypes || []).length, prof.rally.normalJoin.enabled].join('/'), '0/false', 'R-E9 取消最后一组 → targetTypes=[] 且 normalJoin.enabled=false（不空转）');

  // 旧存档 autoJoin=false 不再阻止自动加入；面板也再无「自动加入 / 自动执行」勾选框
  const old = rallyEnv({ massDatas: [mass('8200000000000001')], autoJoin: false });
  eq(old.prof.rally.autoJoin, false, 'R-E10 fixture：旧存档 rally.autoJoin=false');
  eq(sendOnce(old).sent, 1, 'R-E11 旧 autoJoin=false 仍自动加入（发 1 包）');
  eq(findByAttr('aria-label').filter((e) => /自动加入|自动执行/.test(String((e.attrs || {})['aria-label']))).length, 0, 'R-E12 面板无「自动加入 / 自动执行」勾选框');
}

// =====================================================================
console.log('\n=== R-F: 候选过滤（按参与类型筛）+ 同一 uid 不重复加入 ===');
{
  const p = rallyEnv({ massDatas: [mass('3806900061945553'), mass('3806900061947777', { armyType: 90, nodeType: 2 })] });
  const cands = p.S._protoCandidatesFromProxy(p.proxy, null);
  eq(cands.length, 1, 'R-F1 targetTypes=[world_boss] → 英雄集结目标被筛掉');
  eq(String(cands[0].joinTargetKey) + '/' + String(cands[0].uid), 'world_boss/3806900061945553', 'R-F2 候选归到自己的目标类型');
  eq(sendOnce(p).sent, 1, 'R-F3 自动加入发出 1 包');
  eq(joinPkts(p.env).length, 1, 'R-F4 msgKey 411 包 1 个');
  p.runtime.rallyProtoLastSendAt = 0;
  eq(p.S._protoMaybeSend(null, p.S._protoCandidatesFromProxy(p.proxy, null), {}).sent, 0, 'R-F5 同一 uid 已加入 → 不再重复发');
  eq(joinPkts(p.env).length, 1, 'R-F6 包数仍为 1');

  p.prof.rally.normalJoin.targetTypes = ['world_boss', 'seven_capture'];
  p.runtime.rallyProtoSeen = {};
  eq(p.S._protoCandidatesFromProxy(p.proxy, null).map((c) => String(c.joinTargetKey)).sort().join(','), 'seven_capture,world_boss', 'R-F7 勾上英雄集结 → 两条候选各自归类（筛选取配置，不写死）');
}

// =====================================================================
console.log('\n=== R-G: 加星关注只用于吕布；普通候选不带 star 优先级；读本地 storage + live collectTime + 用户名缓存 ===');
{
  const STARRED = { roleId: '900123456', name: '加星大佬' };
  const starRi = (over) => Object.assign({ attacker: STARRED, defender: { x: 30, y: 40 }, maxRallyNum: 10, maxRallySoldierNum: 100000, rallyArmy: [] }, over || {});
  const norm = rallyEnv({ massDatas: [mass('3806900070011', { collectTime: NOW, rallyInfo: starRi() }), mass('3806900070012')] });
  const nc = norm.S._protoCandidatesFromProxy(norm.proxy, null);
  eq(nc.length, 2, 'R-G1 两条普通集结候选');
  ok(nc.every((c) => c.followSources.length === 0 && c.followHit === false), 'R-G2 普通集结不带 star/follow 匹配');
  ok(nc.every((c) => c.layer === 2 && c.priority === false && c.nameHit === false), 'R-G3 普通集结不因加星提优先级（layer=2 / priority=false / 无昵称白名单）');

  const lv = rallyEnv({ massDatas: [mass('3806900070021', { armyType: 77, nodeType: 31, collectTime: NOW, rallyInfo: starRi() })],
    presets: [P_LVBU], lvbu: true, allowed: [P_LVBU.presetKey], normal: NO_NORMAL });
  const lc = lv.S._protoCandidatesFromProxy(lv.proxy, null);
  eq(lc.length + '/' + lc[0].joinTargetKey, '1/lvbu', 'R-G4 吕布集结 1 条候选，归到 lvbu');
  ok(lc[0].followSources.indexOf('starLive') !== -1, 'R-G5 吕布集结：collectTime>0 命中 starLive', lc[0].followSources);
  eq([lc[0].followHit, lc[0].layer, lc[0].priority].join('/'), 'true/0/true', 'R-G6 吕布集结加星提优先级（layer=0 / priority=true）');

  // 关注名单：live 来源 + 用户名缓存
  const star = lv.S.rallyFollowStarExport(lv.proxy);
  eq((star.byId['900123456'] || {}).name, '加星大佬', 'R-G7 用户名来自 massDatas.attacker 缓存');
  eq(star.nameKnownCount >= 1, true, 'R-G8 nameKnownCount ≥ 1');
  // 本地 storage 加星（alliance_war_collect<roleId>）
  lv.ctx.w.localStorage.setItem('alliance_war_collect880000001', '1');
  // 游戏 Storage 实际键带自己的 roleId 前缀：<own>_alliance_war_collect<target>
  lv.ctx.w.localStorage.setItem('900001_alliance_war_collect880000002', '1797819200000');
  // 其他账号前缀的旧键不应计入当前角色
  lv.ctx.w.localStorage.setItem('123456_alliance_war_collect880000003', '1');
  lv.runtime.rallyFollowNames = { '880000001': '星标盟友' };
  lv.env.win.cc.AllianceData = { data: { MemberData: { memberItemDataList: [
    { roleId: { valueOf: () => 880000002 }, name: '联盟成员甲' }
  ] } } };
  const star2 = lv.S.rallyFollowStarExport(lv.proxy);
  eq(star2.bySource.storage >= 2 && star2.bySource.live >= 1, true, 'R-G9 名单合并「本地加星（含 roleId 前缀键）+ 实时」两类来源', star2.bySource);
  eq(!!star2.byId['880000001'].sources.starStorage && !star2.byId['880000001'].sources.starLive, true, 'R-G10 本地 storage 加星单独标 starStorage');
  eq(star2.byId['880000001'].name, '星标盟友', 'R-G11 本地加星的用户名走缓存');
  eq(star2.byId['880000002'].name, '联盟成员甲', 'R-G11b 未在集结出现的加星玩家从联盟成员列表补用户名');
  ok(!!star2.byId['880000002'], 'R-G11b2 识别 <ownRoleId>_alliance_war_collect<target> 前缀键');
  ok(!star2.byId['880000003'], 'R-G11c 其他账号前缀的旧加星键不计入当前角色');
  lv.runtime.rallyLocalCache = lv.runtime.rallyLocalCache || {};
  lv.runtime.rallyLocalCache.follows = ['777777777'];
  const union = lv.S.rallyFollowUnionExport(null, lv.proxy);
  ok(!union.byId['777777777'], 'R-G11d 旧关注缓存 follows 不再作为加星来源参与合并');
  eq(Object.keys(union.byNick || {}).length, 0, 'R-G12 关注合并无 byNick（白名单已移除）');
  ok(union.count >= 2, 'R-G13 关注人数按 roleId 去重统计（' + union.count + '）');
  ok(!Object.prototype.hasOwnProperty.call(lv.prof.rally, 'manualFollowRoleIds'), 'R-G14 旧 manualFollowRoleIds 字段已从配置默认/归一化移除');
  ok(!Object.prototype.hasOwnProperty.call(lv.prof.rally.protocolJoin, 'followWhitelistRoleIds'), 'R-G15 旧 followWhitelistRoleIds 字段已从配置默认/归一化移除');
  ok(!Object.prototype.hasOwnProperty.call(lv.prof.rally, 'whitelist'), 'R-G16 旧 whitelist 字段已移除');
  ok(!Object.prototype.hasOwnProperty.call(lv.prof.rally.protocolJoin, 'dryRunOnly') &&
    !Object.prototype.hasOwnProperty.call(lv.prof.rally.protocolJoin, 'autoSend') &&
    !Object.prototype.hasOwnProperty.call(lv.prof.rally.protocolJoin, 'reserveStrongestTopN') &&
    !Object.prototype.hasOwnProperty.call(lv.prof.rally.protocolJoin, 'excludeHeroIds') &&
    !Object.prototype.hasOwnProperty.call(lv.prof.rally.protocolJoin, 'requireManualConfirm'), 'R-G17 protocolJoin 旧字段已移除');
  ok(!Object.prototype.hasOwnProperty.call(lv.runtime.config, 'wheelMode') &&
    !Object.prototype.hasOwnProperty.call(lv.runtime.config, 'wheelStep') &&
    !Object.prototype.hasOwnProperty.call(lv.runtime.config, 'identity') &&
    !Object.prototype.hasOwnProperty.call(lv.runtime.config, 'identityVerified'), 'R-G18 顶层旧滚轮/identity 字段已移除');
}

console.log('\n=== R-G2: 加星名单按当前同盟成员核对（离盟条目清掉，名单未知不删）===');
{
  // ① 名单已知（含自己 900001）：成员键保留，非成员键 removeItem 删掉
  const a = rallyEnv({ massDatas: [mass('3806900070031')] });
  a.ctx.w.localStorage.setItem('900001_alliance_war_collect880000001', '1797819200000'); // 成员
  a.ctx.w.localStorage.setItem('alliance_war_collect880000002', '1');                   // 成员（无前缀键）
  a.ctx.w.localStorage.setItem('900001_alliance_war_collect880000009', '1');            // 非成员
  a.ctx.w.localStorage.setItem('alliance_war_collect880000010', '1');                   // 非成员
  a.env.win.cc.AllianceData = { data: { MemberData: { memberItemDataList: [
    { roleId: { valueOf: () => 900001 }, name: '我自己' },
    { roleId: { valueOf: () => 880000001 }, name: '盟友甲' },
    { roleId: { valueOf: () => 880000002 }, name: '盟友乙' }
  ] } } };
  a.runtime.rallyFollowNames = { '880000001': '盟友甲', '880000009': '前盟友', '880000010': '前盟友二' };
  a.ctx.clearLogs();
  const r1 = a.S._rallyFollowStarCleanupForAlliance('test-login-unlock');
  eq(r1.known, true, 'R-G2-1 名单已知（含自己）→ known=true');
  eq(r1.rosterCount, 3, 'R-G2-2 名单成员数 3');
  eq(r1.removed, 2, 'R-G2-3 删掉 2 个非本盟的加星键');
  eq(r1.kept, 2, 'R-G2-4 保留 2 个本盟成员的加星键');
  eq(a.ctx.w.localStorage.getItem('900001_alliance_war_collect880000001'), '1797819200000', 'R-G2-5 成员键（带前缀）保留原值');
  eq(a.ctx.w.localStorage.getItem('alliance_war_collect880000002'), '1', 'R-G2-6 成员键（无前缀）保留');
  eq(a.ctx.w.localStorage.getItem('900001_alliance_war_collect880000009'), null, 'R-G2-7 非成员键被 removeItem 删除');
  eq(a.ctx.w.localStorage.getItem('alliance_war_collect880000010'), null, 'R-G2-8 非成员无前缀键同样删除');
  const cleanLog = a.ctx.findLogs('rally/follow-star-clean').pop();
  ok(!!cleanLog, 'R-G2-9 写 rally/follow-star-clean 日志');
  const cf = (cleanLog && cleanLog.fields) || {};
  eq([cf.reason, cf.removed, cf.kept, cf.skipped].join('/'), 'test-login-unlock/2/2/0', 'R-G2-10 日志字段 reason/removed/kept/skipped');
  eq(cf.via, 'AllianceData.MemberData', 'R-G2-11 日志 via=AllianceData.MemberData');
  ok(Array.isArray(cf.removedMasks) && cf.removedMasks.length === 2, 'R-G2-12 日志带 removedMasks（脱敏后的被删 roleId）', cf.removedMasks);
  ok(String(cf.removedMasks[0]).indexOf('***') !== -1, 'R-G2-13 removedMasks 是脱敏值', cf.removedMasks);

  // ② 显示过滤：非成员的 live/storage 条目不出现在名单里，runtime.rallyFollowNames 对应项被清
  const star = a.S.rallyFollowStarExport(a.proxy);
  ok(!star.byId['880000009'] && !star.byId['880000010'], 'R-G2-14 显示过滤：非本盟的加星条目不进名单');
  ok(!!star.byId['880000001'] && !!star.byId['880000002'], 'R-G2-15 本盟成员的加星条目照常显示');
  ok(!Object.prototype.hasOwnProperty.call(a.runtime.rallyFollowNames || {}, '880000009'),
    'R-G2-16 非成员的 runtime.rallyFollowNames 项被清掉');
  eq((a.runtime.rallyFollowNames || {})['880000001'], '盟友甲', 'R-G2-17 成员的用户名缓存保留');

  // ③ 每次刷新（含 rallyCacheRefresh('login-unlock')）都会跑一遍清理
  a.ctx.w.localStorage.setItem('900001_alliance_war_collect880000011', '1');
  a.ctx.clearLogs();
  a.S.rallyCacheRefresh('login-unlock');
  eq(a.ctx.w.localStorage.getItem('900001_alliance_war_collect880000011'), null, 'R-G2-18 rallyCacheRefresh(login-unlock) 触发清理');
  ok(a.ctx.findLogs('rally/follow-star-clean').some((l) => (l.fields || {}).reason === 'login-unlock'),
    'R-G2-19 清理日志 reason=login-unlock');

  // ④ 名单读不到 / 空 / 不含自己 → 一条都不删（宁可不删也不误删）
  const b = rallyEnv({ massDatas: [mass('3806900070032')] });
  b.ctx.w.localStorage.setItem('900001_alliance_war_collect880000021', '1');
  b.ctx.w.localStorage.setItem('alliance_war_collect880000022', '1');
  b.ctx.clearLogs();
  const r2 = b.S._rallyFollowStarCleanupForAlliance('no-alliance-data');
  eq(r2.known, false, 'R-G2-20 没有 AllianceData → known=false');
  eq(r2.removed, 0, 'R-G2-21 名单读不到 → 不删任何键');
  eq(b.ctx.w.localStorage.getItem('900001_alliance_war_collect880000021'), '1', 'R-G2-22 键 1 仍在');
  eq(b.ctx.w.localStorage.getItem('alliance_war_collect880000022'), '1', 'R-G2-23 键 2 仍在');
  const skipLog = b.ctx.findLogs('rally/follow-star-clean').pop();
  eq((skipLog && skipLog.fields || {}).known, false, 'R-G2-24 跳过日志 known=false');
  eq((skipLog && skipLog.fields || {}).removed, 0, 'R-G2-25 跳过日志 removed=0');
  // 空名单
  b.env.win.cc.AllianceData = { data: { MemberData: { memberItemDataList: [] } } };
  const r3 = b.S._rallyFollowStarCleanupForAlliance('empty-roster');
  eq(r3.known, false, 'R-G2-26 空名单 → known=false');
  eq(b.ctx.w.localStorage.getItem('900001_alliance_war_collect880000021'), '1', 'R-G2-27 空名单不删键');
  // 名单里没有自己（脏名单）
  b.env.win.cc.AllianceData = { data: { MemberData: { memberItemDataList: [{ roleId: { valueOf: () => 880000031 } }] } } };
  const r4 = b.S._rallyFollowStarCleanupForAlliance('no-self');
  eq(r4.known, false, 'R-G2-28 名单不含自己 → known=false');
  eq(r4.via, 'roster-missing-self', 'R-G2-29 via=roster-missing-self');
  eq(b.ctx.w.localStorage.getItem('900001_alliance_war_collect880000021'), '1', 'R-G2-30 脏名单不删键');
  // 名单未知时显示也不过滤
  const starB = b.S.rallyFollowStarExport(b.proxy);
  ok(!!starB.byId['880000021'] && !!starB.byId['880000022'], 'R-G2-31 名单未知 → 显示层不过滤');

  // ⑤ memberItemDataMap 形态同样能拿到成员集合
  const c = rallyEnv({ massDatas: [mass('3806900070033')] });
  c.ctx.w.localStorage.setItem('900001_alliance_war_collect880000041', '1');
  c.ctx.w.localStorage.setItem('900001_alliance_war_collect880000042', '1');
  const map = new Map([['900001', { roleId: 900001 }], ['880000042', { roleId: 880000042 }]]);
  c.env.win.cc.AllianceData = { data: { MemberData: { memberItemDataMap: map } } };
  const r5 = c.S._rallyFollowStarCleanupForAlliance('member-map');
  eq(r5.known, true, 'R-G2-32 memberItemDataMap 形态也能判定名单已知');
  eq(r5.removed, 1, 'R-G2-33 map 形态删掉 1 个非成员键');
  eq(c.ctx.w.localStorage.getItem('900001_alliance_war_collect880000041'), null, 'R-G2-34 非成员键被删（880000041）');
  eq(c.ctx.w.localStorage.getItem('900001_alliance_war_collect880000042'), '1', 'R-G2-35 成员键保留（880000042）');
}

console.log('\n=== R-H: 地图查找与集结监控双槽并存时仍能自动加入 === ');
{
  const a = rallyEnv({ massDatas: [mass('7500000000000001')] });
  a.runtime.searchSession = { mode: 'all', treasureKinds: new Set(['protect', 'rob']), startedAt: Date.now(), visitedCells: new Set(), attempt: 0, profileId: '900001' };
  eq(!!a.runtime.searchSessionRally, true, 'R-H1 地图会话运行中保留 rally 槽');
  eq(sendOnce(a).sent, 1, 'R-H2 地图 all 会话同时运行时 rally 仍会发送加入包');
  const f = (a.ctx.findLogs('rally/proto-send').pop() || {}).fields || {};
  eq(f.joinTargetKey + '/' + f.setoutTypeName, 'world_boss/JOIN', 'R-H3 发送日志 joinTargetKey=world_boss / JOIN');
  eq(a.runtime.searchSession.mode, 'all', 'R-H4 发送不覆盖地图会话槽');
  a.S.stop('manual', false, 'rally');
  eq(a.runtime.searchSessionRally, null, 'R-H5 指定 rally 槽停止只清集结');
  eq(a.runtime.searchSession && a.runtime.searchSession.mode, 'all', 'R-H6 停集结不清地图会话');
  a.S.stop('manual', false, 'map');
  eq(a.runtime.searchSession, null, 'R-H7 指定 map 槽停止只清地图');
  eq(a.runtime.searchSessionRally, null, 'R-H8 地图停止不产生新 rally 槽');
}

console.log('\n=== R-I: 最强·保留预设兵优先预留（其他队列不够有多少发多少）===');
{
  // 可用 700：扣掉最强预留 500 → 其他预设剩 200（预设要 400，有多少发多少）
  const a = rallyEnv({ massDatas: [mass('7700000000000001', { armyType: 77, nodeType: 31 })], presets: [P_STRONG, P_OTHER], lvbu: true, allowed: [P_OTHER.presetKey], strongest: P_STRONG.presetKey, normal: NO_NORMAL });
  a.env.win.cc.CommonData.instance.citySoldiersData = { '11013': 700 };
  eq(sendOnce(a).sent, 1, 'R-I1 扣预留后仍有余额 → 发出 1 包');
  eq((pktOf(a).soldiers || {})['11013'], 200, 'R-I2 发货士兵 = 可用 700 − 最强预留 500 = 200（不够按剩余发）');
  const planA = (a.ctx.findLogs('rally/join-plan').pop() || {}).fields || {};
  eq([planA.strongestPresetKey, planA.reservedSoldierTotal].join('/'), '4|1/500', 'R-I3 join-plan 日志记 strongestPresetKey/reservedSoldierTotal');
  eq(planA.availCount, 200, 'R-I4 join-plan 的 availCount 为扣预留后的余额 200');
  eq(planA.sendCount, 200, 'R-I5 join-plan 的 sendCount=200');

  // 可用 2000：扣最强 500 → 1500，预设 400 照常发满
  const b = rallyEnv({ massDatas: [mass('7700000000000002', { armyType: 77, nodeType: 31 })], presets: [P_STRONG, P_OTHER], lvbu: true, allowed: [P_OTHER.presetKey], strongest: P_STRONG.presetKey, normal: NO_NORMAL });
  b.env.win.cc.CommonData.instance.citySoldiersData = { '11013': 2000 };
  eq(sendOnce(b).sent, 1, 'R-I6 余额充足 → 发出 1 包');
  eq((pktOf(b).soldiers || {})['11013'], 400, 'R-I7 余额充足时按预设原量 400 发');

  // 可用 300：不足最强预留 500 → 剩余 0，该其他预设不可用，不发送
  const c = rallyEnv({ massDatas: [mass('7700000000000003', { armyType: 77, nodeType: 31 })], presets: [P_STRONG, P_OTHER], lvbu: true, allowed: [P_OTHER.presetKey], strongest: P_STRONG.presetKey, normal: NO_NORMAL });
  c.env.win.cc.CommonData.instance.citySoldiersData = { '11013': 300 };
  eq(sendOnce(c).sent, 0, 'R-I8 可用 300 全被最强预留吃光 → 不发（保护最强队兵）');
  eq(joinPkts(c.env).length, 0, 'R-I9 0 个 CgArmySetout');

  // 未设置最强保留时行为不变（可用 700 直接按预设 400 发）
  const d = rallyEnv({ massDatas: [mass('7700000000000004', { armyType: 77, nodeType: 31 })], presets: [P_STRONG, P_OTHER], lvbu: true, allowed: [P_OTHER.presetKey], strongest: '', normal: NO_NORMAL });
  d.env.win.cc.CommonData.instance.citySoldiersData = { '11013': 700 };
  eq(sendOnce(d).sent, 1, 'R-I10 无最强保留 → 照常发送');
  eq((pktOf(d).soldiers || {})['11013'], 400, 'R-I11 无最强保留 → 按预设 400 发');
}

console.log('\n=== R-J: 登录后自动请求官方详情，把英雄集结等计数刷成实际值 ===');
{
  const a = rallyEnv({ massDatas: [mass('7800000000000001')] });
  a.proxy.autoRallyDetail = { order: -1, dailyJoinRallyWorldBossRewardTimes: 0, dailyJoinRallySevenCaptureRewardTimes: 0, dailyJoinRallyZhujiuRewardTimes: 0 };
  const S = a.S;
  const read0 = S._protoOfficialAutoRead('test');
  eq([read0.officialDetailReceived, read0.officialDetailOrder].join('/'), 'false/-1', 'R-J1 proxy 初始 order=-1 → 判定未收到官方详情');
  const c0 = S._rallyDailyOfficialCountsFrom(read0);
  eq([c0.alliance_camp, c0.hero_rally, c0.zhujiu].map((x) => String(x)).join(','), 'null,null,null', 'R-J2 未收到官方详情时不拿默认 0 当实际计数');

  a.env.sentPackets.length = 0;
  S.rallyCacheRefresh('login-unlock');
  const req = a.env.sentPackets.filter((p) => p.key === 6853);
  eq(req.length, 1, 'R-J3 登录解锁刷新会发送 1 个 CgAutoRallyDetail(6853)');
  ok(!!a.handlers['6854'], 'R-J4 绑定 GcAutoRallyDetail(6854) 回包处理');

  // 回包：服务器给出实际今日次数
  a.proxy.autoRallyDetail = { order: 0, dailyJoinRallyWorldBossRewardTimes: 50, dailyJoinRallySevenCaptureRewardTimes: 48, dailyJoinRallyZhujiuRewardTimes: 3 };
  a.runtime.rallyDailyOfficial = { at: Date.now(), counts: { alliance_camp: 0, hero_rally: 0, zhujiu: 0 } };
  a.ctx.clearLogs();
  a.handlers['6854']('bytes');
  ok(a.runtime.rallyDailyOfficial === null || (a.runtime.rallyDailyOfficial.counts && a.runtime.rallyDailyOfficial.counts.hero_rally === 48), 'R-J5 回包后旧缓存被清掉/立即刷新为实际值');
  const read1 = S._protoOfficialAutoRead('test');
  eq([read1.officialDetailReceived, read1.officialDetailOrder].join('/'), 'true/0', 'R-J6 回包后 order>=0 → 官方详情已收到');
  const st = S._rallyDailyStatus(NOW);
  eq([st.alliance_camp.official, st.hero_rally.official, st.zhujiu.official].join(','), '50,48,3', 'R-J7 三组官方次数刷新为实际值 50/48/3');
  eq([st.alliance_camp.effective, st.hero_rally.effective, st.zhujiu.effective].join(','), '50,48,3', 'R-J8 有效次数 = 实际官方值（本地 0 时不回退成 0）');
  eq(st.alliance_camp.full, true, 'R-J9 山贼营寨 50/50 判定满额');
  ok(a.ctx.findLogs('rally/official-detail-reply').some((l) => /received/.test(String(l.msg))), 'R-J10 写 rally/official-detail-reply received 日志');

  // 本次登录一直没收到官方详情时，计数读取会自动请求一次
  const b = rallyEnv({ massDatas: [] });
  b.proxy.autoRallyDetail = { order: -1, dailyJoinRallyWorldBossRewardTimes: 0, dailyJoinRallySevenCaptureRewardTimes: 0, dailyJoinRallyZhujiuRewardTimes: 0 };
  b.env.sentPackets.length = 0;
  b.S._rallyDailyStatus();
  const reqB = b.env.sentPackets.filter((p) => p.key === 6853);
  eq(reqB.length, 1, 'R-J11 官方详情缺失时读取计数会自动请求 1 次 CgAutoRallyDetail');
  b.S._rallyDailyStatus();
  eq(b.env.sentPackets.filter((p) => p.key === 6853).length, 1, 'R-J12 10s 内不重复请求（节流）');
}

console.log('\n=== R-J2: 每日次数有效值 vs 官方（加入后刷新官方 / 重建 anchor / compare 用 effective，pending 跳过） ===');
{
  const clock = makeClock(NOW);
  const a = rallyEnv({ massDatas: [], clock });
  a.proxy.autoRallyDetail = { order: 2, dailyJoinRallyWorldBossRewardTimes: 21, dailyJoinRallySevenCaptureRewardTimes: 3, dailyJoinRallyZhujiuRewardTimes: 0 };
  a.runtime.rallyDailyOfficial = null;
  for (let i = 0; i < 14; i++) a.S._rallyDailyIncrement('alliance_camp', NOW);
  a.ctx.clearLogs();
  const st0 = a.S._rallyDailyStatus(NOW);
  eq(st0.alliance_camp.effective, 21, 'R-J2a 建立 anchor：local 14 / official 21 → effective 21');
  const cmp0 = (a.ctx.findLogs('compare/rally-daily-alliance_camp').pop() || {}).fields || {};
  eq([cmp0.local, cmp0.server, cmp0.state, cmp0.localRaw].join('/'), '21/21/match/14', 'R-J2b compare 用 effective 比 official（21 vs 21 match，不拿 local 14 记 mismatch）');
  ok(/rally-daily\.effective/.test(String(cmp0.localVia || '')), 'R-J2b2 localVia=rally-daily.effective');
  const refCalls = [];
  a.S._protoOfficialDetailRefresh = (reason) => { refCalls.push(String(reason)); return { sent: true }; };
  a.S._rallyDailyIncrement('alliance_camp', NOW);
  ok(refCalls.indexOf('daily-inc') !== -1, 'R-J2c 加入成功后触发官方详情刷新（daily-inc）', refCalls);
  a.ctx.clearLogs();
  clock.advance(61000);
  const st1 = a.S._rallyDailyStatus(NOW);
  eq(st1.alliance_camp.effective, 22, 'R-J2d 旧官方快照 21 期间 effective = 21 + 本地新增 1 = 22');
  eq(st1.alliance_camp.pendingLocal, 1, 'R-J2d1 pendingLocal=1（本地新增未进官方快照）');
  eq(a.ctx.findLogs('compare/rally-daily-alliance_camp').length, 0, 'R-J2d2 有 pending 本地增量时跳过 compare（旧实现会记 25/24 mismatch WARN）');
  a.proxy.autoRallyDetail = { order: 3, dailyJoinRallyWorldBossRewardTimes: 22, dailyJoinRallySevenCaptureRewardTimes: 3, dailyJoinRallyZhujiuRewardTimes: 0 };
  a.runtime.rallyDailyOfficial = null;
  a.ctx.clearLogs();
  clock.advance(61000);
  const st2 = a.S._rallyDailyStatus(NOW);
  eq(st2.alliance_camp.official, 22, 'R-J2e 新官方快照 22 到达');
  eq(st2.alliance_camp.effective, 22, 'R-J2f anchor 重建 → effective=22（不叠加本地 +1 成 23）');
  eq(st2.alliance_camp.pendingLocal, 0, 'R-J2f2 官方追平后 pendingLocal=0');
  const cmp2 = (a.ctx.findLogs('compare/rally-daily-alliance_camp').pop() || {}).fields || {};
  eq(cmp2.state, 'match', 'R-J2g 官方追平后 compare 正常记录 match');
  const SC = (a.ctx.h.CaravanProto && a.ctx.h.CaravanProto._serverCompare) ? a.ctx.h.CaravanProto._serverCompare : null;
  const cmpSum = (SC && typeof SC.summary === 'function') ? SC.summary() : null;
  eq(cmpSum ? String(cmpSum.byKind['rally-daily-alliance_camp'].mismatch) : 'n/a', '0', 'R-J2h 本组 compare 全程 0 mismatch');
}

console.log('\n=== R-LOG2: rally/candidates 签名节流 + rally/scan 走 verbose + 空转扫描门 ===');
{
  const clock = makeClock(NOW);
  const a = rallyEnv({ massDatas: [], clock });
  a.ctx.clearLogs();
  const PQ = a.ctx.h.PanelQueries;
  PQ.findRallyCandidates(true);
  PQ.findRallyCandidates(true);
  eq(a.ctx.findLogs('rally/candidates').length, 1, 'R-LOG2a 同一候选快照连续扫描只写 1 条 rally/candidates');
  clock.advance(5000);
  PQ.findRallyCandidates(true);
  eq(a.ctx.findLogs('rally/candidates').length, 1, 'R-LOG2a2 5s 后同一快照再扫仍不重复写（旧 3s 固定节流会写第 2 条）');
  clock.advance(56000);
  PQ.findRallyCandidates(true);
  eq(a.ctx.findLogs('rally/candidates').length, 2, 'R-LOG2a3 60s 心跳到期后补写 1 条');
  eq(a.ctx.h.Logger.entries().filter((e) => e.tag === 'rally/scan').length, 0, 'R-LOG2b rally/scan 改走 verbose（不进诊断缓冲/导出）');
  ok(a.ctx.h.Logger.verboseEntries().some((e) => e.tag === 'rally/scan'), 'R-LOG2c rally/scan 仍在 verbose 环里可查');
  const S = a.S;
  const skipOf = typeof S._rallyScanIdleSkipOf === 'function' ? S._rallyScanIdleSkipOf : null;
  ok(typeof skipOf === 'function', 'R-SCANIDLE0 导出空转扫描门');
  if (skipOf) {
    eq(skipOf({ targetTypes: ['world_boss', 'seven_capture', 'pve_whisperer'], daily: { blockedOf: () => true } }), true, 'R-SCANIDLEa 三类目标键全满且无吕布 → 降频扫描');
    eq(skipOf({ targetTypes: ['world_boss', 'lvbu'], daily: { blockedOf: (g) => g !== 'lvbu' } }), false, 'R-SCANIDLEb 目标含吕布 → 不降频');
    eq(skipOf({ targetTypes: ['world_boss'], daily: { blockedOf: () => false } }), false, 'R-SCANIDLEc 有一类未满 → 不降频');
    eq(skipOf({ targetTypes: [], daily: { blockedOf: () => true } }), false, 'R-SCANIDLEd 无目标类型 → 不降频');
    eq(skipOf({ targetTypes: ['unknown_key'], daily: { blockedOf: () => true } }), false, 'R-SCANIDLEe 未知目标键保守不降频');
  }
}

console.log('\n=== R-SCANIDLE2: 当日三类上限全满时，rally tick 第二拍不再全场景扫描（沿用缓存） ===');
{
  const a = rallyEnv({ massDatas: [] });
  a.prof.rally.normalJoin.enabled = true;
  a.prof.rally.normalJoin.targetTypes = ['world_boss', 'seven_capture', 'pve_whisperer'];
  for (const g of ['alliance_camp', 'hero_rally', 'zhujiu']) for (let i = 0; i < 50; i++) a.S._rallyDailyIncrement(g);
  a.env.win.cc.CommonData.instance.curMarchNum = 0;
  a.runtime.lastActionAt = 0; a.runtime.rallyProtoLastSendAt = 0;
  a.S.restartTimerIfRally();
  const PQ = a.ctx.h.PanelQueries;
  const origFind = PQ.findRallyCandidates;
  let calls = 0;
  PQ.findRallyCandidates = function () { calls++; return origFind.apply(PQ, arguments); };
  const Sc = a.ctx.h.Scheduler;
  const oneTick = () => {
    const tk = Sc.get('rally.session-tick');
    if (!tk) throw new Error('rally.session-tick 未注册');
    const ss = a.runtime.searchSessionRally;
    if (ss) ss._tickLastStartAt = 0;
    tk.run();
  };
  oneTick();
  eq(calls, 1, 'R-SCANIDLE2a 首拍仍执行全场景扫描（15s 保留拍）');
  oneTick();
  eq(calls, 1, 'R-SCANIDLE2b 第二拍 idle → 不再扫场景（旧实现会再调一次）');
  ok((a.ctx.findLogs('rally/scan-idle').length || 0) >= 1, 'R-SCANIDLE2c 记一次 rally/scan-idle 日志');
  const tl = a.runtime._rallyTickLast || {};
  ok(typeof tl.scanMs === 'number' && typeof tl.prepMs === 'number' && typeof tl.sendMs === 'number', 'R-SCANIDLE2d tick 记录分段耗时 scanMs/prepMs/sendMs');
  PQ.findRallyCandidates = origFind;
  a.ctx.h.Scheduler.stop();
}
console.log('\n=== R-PCL: 未发送候选的 rally/proto-candidate 日志每个 uid 只写一次 ===');
{
  const a = rallyEnv({ massDatas: [mass('8600000000000101')] });
  for (let i = 0; i < 50; i++) a.S._rallyDailyIncrement('alliance_camp');
  a.env.win.cc.CommonData.instance.curMarchNum = 0;
  a.runtime.lastActionAt = 0; a.runtime.rallyProtoLastSendAt = 0;
  a.S.restartTimerIfRally();
  a.ctx.clearLogs();
  const Sc = a.ctx.h.Scheduler;
  const oneTick = () => {
    const tk = Sc.get('rally.session-tick');
    if (!tk) throw new Error('rally.session-tick 未注册');
    const ss = a.runtime.searchSessionRally;
    if (ss) ss._tickLastStartAt = 0;
    tk.run();
  };
  oneTick();
  oneTick();
  const pcs = a.ctx.findLogs('rally/proto-candidate');
  eq(pcs.length, 1, 'R-PCL1 同一候选（daily-limit 未发送）两拍只写 1 条 rally/proto-candidate（旧实现每拍重复）');
  a.ctx.h.Scheduler.stop();
}

console.log('\n=== R-K: 界面候选清洗（未清洗前绝不点击）===');
{
  const { PanelQueries } = (() => { const env = makeGameEnv(); const ctx = bootHelper(env, null); return ctx.h; })();
  const san = (o) => PanelQueries.rallyUiCandidateSanitize(o);
  const good = { initiator: '张三', buttons: ['加入'], slots: { used: 1, total: 5 } };
  eq(san(good).ok, true, 'R-K1 干净候选（加入按钮 + 发起人 + slots）放行');
  eq(san(Object.assign({}, good, { buttons: ['集结攻击'] })).reason, 'no-join-button', 'R-K2 只有「集结攻击」不点');
  eq(san(Object.assign({}, good, { buttons: ['(button)'] })).reason, 'no-join-button', 'R-K3 只有「(button)」不点');
  eq(san(Object.assign({}, good, { buttons: ['取消集结'] })).reason, 'no-join-button', 'R-K4 只有「取消集结」不点');
  eq(san(Object.assign({}, good, { buttons: ['加入', '取消集结'] })).reason, 'ambiguous-buttons', 'R-K5 加入 + 取消混在一起 → 歧义不点');
  eq(san(Object.assign({}, good, { buttons: ['加入', '(button)'] })).reason, 'ambiguous-buttons', 'R-K6 加入 + 无名按钮 → 歧义不点');
  eq(san(Object.assign({}, good, { slots: null })).reason, 'slots-unreadable', 'R-K7 slots 读不到不点（无法判断满员）');
  eq(san(Object.assign({}, good, { initiator: '(button)' })).reason, 'initiator-unreadable', 'R-K8 发起人不可读不点');
  ok(san(null).ok === false, 'R-K9 null 输入安全返回 false');
  const initOf = typeof PanelQueries.rallyUiInitiatorOf === 'function' ? PanelQueries.rallyUiInitiatorOf : null;
  ok(typeof initOf === 'function', 'R-K10 导出 rallyUiInitiatorOf');
  if (initOf) {
    eq(initOf(['43:15:23', '希林浅墨']), '希林浅墨', 'R-K10a 跳过倒计时串取真实昵称');
    eq(initOf(['12:34', '(button)', '张三']), '张三', 'R-K10b 跳过 mm:ss 与占位');
    eq(initOf(['43:15:23']), '', 'R-K10c 只有倒计时串 → 空（按 initiator-unreadable 拒）');
    eq(initOf(['3天12小时', '王五']), '王五', 'R-K10d 跳过天/小时剩余时间串');
    eq(san(Object.assign({}, good, { initiator: '43:15:23', buttons: ['加入'] })).reason, 'initiator-unreadable', 'R-K10e sanitize 兜底拒掉时间串 initiator');
  }
}

console.log('\n=== R-L: 协议候选为 0 时的行为（协议为主、界面仅在清洗后兜底）===');
{
  // 协议开启但 massDatas 为空 → 允许界面兜底；界面候选脏数据仍被清洗掉。
  const a = rallyEnv({ massDatas: [], lvbu: true, presets: [P_LVBU], allowed: [P_LVBU.presetKey], normal: NO_NORMAL });
  const dirty = [{ initiator: '(button)', buttons: ['(button)'], slots: null, inWindow: true, bonusOk: true, path: 'mass_1' }];
  a.runtime.lastActionAt = 0;
  a.S._maybeAutoJoin(null, dirty, { sent: 0, blocked: 'no-usable-candidate', fallbackAllowed: true });
  eq(a.runtime.rallyObserve ? 1 : 0, 0, 'R-L1 脏界面候选不会进入点击观察');
  const clean = [{ initiator: '李四', buttons: ['加入'], slots: { used: 1, total: 5 }, inWindow: true, bonusOk: true, path: 'mass_2' }];
  a.runtime.lastActionAt = 0;
  a.ctx.clearLogs();
  a.S._maybeAutoJoin(null, clean, { sent: 0, blocked: 'no-usable-candidate', fallbackAllowed: true });
  ok(a.ctx.findLogs('rally/skip').some((l) => l.fields && l.fields.reason === 'follow-empty'), 'R-L2 干净候选在无关注名单时明确记 follow-empty（不盲点）');

  // 协议已送出 → 不回落界面。
  const b = rallyEnv({ massDatas: [mass('7800000000000009')] });
  b.runtime.lastActionAt = 0;
  b.ctx.clearLogs();
  b.S._maybeAutoJoin(null, clean, { sent: 1, blocked: '', fallbackAllowed: false });
  ok(!b.runtime.rallyObserve, 'R-L3 协议已发送时不回落界面点击');
  ok(!b.ctx.findLogs('rally/match').length && !b.ctx.findLogs('rally/action').length, 'R-L4 回落被抑制时既不匹配也不动作');

  // 吕布界面候选同样受活动门禁：COOLING(4) 时跳过（不进候选处理），state=3 对照照常处理
  const lvClean = [{ initiator: '李四', buttons: ['加入'], slots: { used: 1, total: 5 }, inWindow: true, bonusOk: true, path: 'mass_3', joinCard: 'lvbu' }];
  const c4 = rallyEnv({ massDatas: [], lvbu: true, presets: [P_LVBU], allowed: [P_LVBU.presetKey], normal: NO_NORMAL, sanyingState: 4 });
  c4.runtime.lastActionAt = 0;
  c4.ctx.clearLogs();
  c4.S._maybeAutoJoin(null, lvClean, { sent: 0, blocked: 'no-usable-candidate', fallbackAllowed: true });
  eq(c4.ctx.findLogs('rally/skip').filter((l) => (l.fields || {}).reason === 'follow-empty').length, 0,
    'R-L5 吕布界面候选在活动结束(COOLING)时被门禁跳过（不进候选处理）');
  const c3 = rallyEnv({ massDatas: [], lvbu: true, presets: [P_LVBU], allowed: [P_LVBU.presetKey], normal: NO_NORMAL });
  c3.runtime.lastActionAt = 0;
  c3.ctx.clearLogs();
  c3.S._maybeAutoJoin(null, lvClean, { sent: 0, blocked: 'no-usable-candidate', fallbackAllowed: true });
  ok(c3.ctx.findLogs('rally/skip').some((l) => (l.fields || {}).reason === 'follow-empty'),
    'R-L6 活动进行中(state=3)时吕布界面候选走到 follow-empty（对照组）');
}

console.log('\n=== R-N: 行军队列日志只在变化时输出（C4）===');
{
  const a = rallyEnv({ massDatas: [] });
  const cd = a.env.win.cc.CommonData.instance;
  cd.maxMarchNum = 5;
  cd.curMarchNum = 2;
  a.ctx.clearLogs();
  for (let i = 0; i < 3; i++) a.S._rallyMaxJoinTeamsSystemOf();
  const same = a.ctx.findLogs('rally/march-queue').length;
  eq(same, 1, 'R-N1 同一份 used/limit 连读 3 次只写 1 条 rally/march-queue');
  cd.curMarchNum = 3;
  a.S._rallyMaxJoinTeamsSystemOf();
  eq(a.ctx.findLogs('rally/march-queue').length, 2, 'R-N2 值变化后重新输出一条');
  a.S._rallyMaxJoinTeamsSystemOf();
  eq(a.ctx.findLogs('rally/march-queue').length, 2, 'R-N3 变化后的相同值不再重复输出');
}

console.log('\n=== R-O: readRemainingCounts 无 ctx 不遍历场景（F4）===');
{
  const a = rallyEnv({ massDatas: [] });
  const mk = (name, kids, comp) => ({ name, activeInHierarchy: true, children: kids || [], getComponent: (cls) => (comp && cls === a.env.win.cc.Label) ? comp : null });
  const labelComp = { string: '1 / 3' };
  a.env.win.cc.Label = function Label() { };
  const scene = mk('Canvas', [mk('treasure_protect_panel', [mk('remain_label', [], labelComp)])]);
  const noCtx = a.S.readRemainingCounts(null);
  eq(noCtx.source, 'no-ctx', 'R-O1 无 ctx 时 source=no-ctx（明确早退）');
  eq(noCtx.paths.length, 0, 'R-O2 无 ctx 时不做场景遍历（paths 为空）');
  // 同一棵树在给了 ctx 时必须能被遍历到，证明 R-O2 不是「正好也没东西可找」。
  const withCtx = a.S.readRemainingCounts({ scene: scene, cc: a.env.win.cc });
  ok(withCtx.paths.length > 0, 'R-O3 同一棵树给 ctx 时能遍历出命中（对照）', withCtx.paths.length);
}

console.log('\n=== R-M: 拆出的子任务不阻塞 tick ===');
{
  const a = rallyEnv({ massDatas: [mass('7900000000000001')] });
  const Sc = a.ctx.h.Scheduler;
  // tick 只做扫描+决策：发起/界面刷新被排成独立任务，而不是在 tick 内同步跑完。
  a.runtime.searchSessionRally = a.runtime.searchSessionRally || { mode: 'rally', treasureKinds: new Set(), visitedCells: new Set() };
  a.S._scheduleRallyDeferred(true, true, false, a.prof.rally, 'test');
  const after = Sc.list().map((t) => t.id);
  ok(after.indexOf('rally.lvbu-launch') !== -1, 'R-M2 己方发起拆成独立任务 rally.lvbu-launch');
  ok(after.indexOf('rally.ui-refresh') !== -1, 'R-M3 界面刷新拆成独立任务 rally.ui-refresh');
  ok(after.indexOf('rally.counts-rescan') !== -1, 'R-M4 计数补读拆成独立任务 rally.counts-rescan');
  // 每拍都重排会把子任务永远推到未来：已排队时不能再改 nextDue。
  const uiBefore = Sc.get('rally.ui-refresh').nextDue;
  a.S._scheduleRallyDeferred(true, true, false, a.prof.rally, 'test');
  eq(Sc.get('rally.ui-refresh').nextDue, uiBefore, 'R-M6 已排队的子任务不会被下一拍重排');
  // 只断言 nextDue 不变还不够：任务必须真的能到期执行，否则「不重排」只是把它钉死。
  // 推进时间到 nextDue 之后，子任务必须跑过一次（runtime._rallyDeferredLast 是它执行时写的痕迹）。
  a.runtime._rallyDeferredLast = {};
  // 一拍只服务一个级别，所以推进时间后要多跑几拍，L 级的 ui-refresh 才会轮到。
  for (let i = 0; i < 6 && !a.runtime._rallyDeferredLast['rally.ui-refresh']; i++) Sc.tick(uiBefore + 1 + i);
  ok(!!a.runtime._rallyDeferredLast['rally.ui-refresh'], 'R-M6b 推进时间后 rally.ui-refresh 子任务真的执行（不是被钉在未来）', a.runtime._rallyDeferredLast);
  // 执行后重新 arm 必须拿到新的 nextDue（链不能断）。
  a.S._scheduleRallyDeferred(true, true, false, a.prof.rally, 'test');
  const rearmed = Sc.get('rally.ui-refresh');
  ok(!!rearmed && rearmed.nextDue >= Date.now(), 'R-M6c 子任务执行后可再次 arm（重新排队、nextDue 在未来）', rearmed && rearmed.nextDue - Date.now());
}

console.log('\n=== R-P: 417 广播只在加入类回包上认领（B2）===');
{
  // GcArmySetout(417) 是广播：setoutType 说明这次出征是「加入」还是「发起」。
  // 发起广播（77）既不能 confirm，也不能被 rally.join-confirm 吞掉——后面的处理器
  // （营寨攻击 / 一键采集的 noteSetoutReply）还要靠它。
  const a = rallyEnv({ massDatas: [mass('7510000000000001')] });
  a.env.state.nextReply = { setoutType: 77 };
  eq(sendOnce(a).sent, 1, 'R-P1 发出 1 个加入包（等待确认中）');
  const after = [];
  // 排在后面的处理器：模拟营寨攻击 / 一键采集链路（真实那边返回 false）。
  a.ctx.h.MsgBus.on(417, 'test.after-join-confirm', () => { after.push('after'); return false; });
  const ownerList = () => {
    const st = a.ctx.h.MsgBus.state().filter((x) => String(x.msgKey) === '417')[0];
    return st ? (st.handlers || []).join(',') : '';
  };
  const awaitTaskIds = () => a.ctx.h.Scheduler.list().map((t) => String(t.id)).filter((id) => id.indexOf('rally.setout-await') === 0);
  eq(ownerList(), 'rally.join-confirm,test.after-join-confirm', 'R-P2 417 上两个处理器按登记顺序排列');
  a.ctx.clearLogs();
  a.handlers['417']('bytes');
  const confirmedLogs = () => a.ctx.findLogs('rally/proto-result').filter((l) => /confirmed|rejected/.test(String(l.msg)));
  eq(confirmedLogs().length, 0, 'R-P3 setoutType=77 发起广播不 confirm（无 rally/proto-result confirmed）');
  eq(after.join(','), 'after', 'R-P4 77 广播不被吞：后续处理器仍被调用');
  eq(awaitTaskIds().length, 1, 'R-P5 77 广播不消费加入等待（rally.setout-await 任务仍在）');

  // 同一个等待在真正收到 JOIN(11) 回包时才确认，并且此时才认领（停止分发给后面的处理器）。
  a.env.state.nextReply = { code: 0, setoutType: 11 };
  a.ctx.clearLogs();
  after.length = 0;
  a.handlers['417']('bytes');
  const conf = confirmedLogs().pop();
  ok(!!conf && /confirmed/.test(String(conf.msg)), 'R-P6 setoutType=11 加入回包才 confirm');
  eq((conf && conf.fields || {}).joined, true, 'R-P6b confirm 日志 joined=true');
  eq((conf && conf.fields || {}).resSetoutTypeName, 'JOIN', 'R-P6c confirm 日志 resSetoutTypeName=JOIN');
  eq(after.length, 0, 'R-P7 认领后不再分发给后面的处理器');

  // GVG 地图：GVG_JOIN(55) 同样是加入类，且与 JOIN 等待互不串号。
  const g = rallyEnv({ massDatas: [mass('7510000000000002')], gvg: true, scene: 'slg_worldmap_gvg' });
  g.env.state.nextReply = { code: 0, setoutType: 11 };
  eq(sendOnce(g).sent, 1, 'R-P8 GVG 场景发出 1 个 GVG_JOIN(55) 包');
  g.ctx.clearLogs();
  g.handlers['417']('bytes');
  eq(g.ctx.findLogs('rally/proto-result').filter((l) => /confirmed|rejected/.test(String(l.msg))).length, 0,
    'R-P9 等待 GVG_JOIN(55) 时 JOIN(11) 回包不确认（setoutType 不匹配）');
  g.env.state.nextReply = { code: 0, setoutType: 55 };
  g.ctx.clearLogs();
  g.handlers['417']('bytes');
  const confG = g.ctx.findLogs('rally/proto-result').filter((l) => /confirmed/.test(String(l.msg))).pop();
  eq((confG && confG.fields || {}).resSetoutTypeName, 'GVG_JOIN', 'R-P10 GVG_JOIN(55) 回包确认（resSetoutTypeName=GVG_JOIN）');
}

console.log('\n=== R-Q: 集结停止摘 417 处理器 + 清 setout-await 任务（B3）===');
{
  const a = rallyEnv({ massDatas: [mass('7520000000000001')] });
  eq(sendOnce(a).sent, 1, 'R-Q1 发出 1 个加入包');
  const ownerList = () => {
    const st = a.ctx.h.MsgBus.state().filter((x) => String(x.msgKey) === '417')[0];
    return st ? (st.handlers || []).join(',') : '';
  };
  const awaitTaskIds = () => a.ctx.h.Scheduler.list().map((t) => String(t.id)).filter((id) => id.indexOf('rally.setout-await') === 0);
  ok(ownerList().indexOf('rally.join-confirm') >= 0, 'R-Q2 发包后 417 上有 rally.join-confirm');
  eq(awaitTaskIds().length, 1, 'R-Q3 发包后留下 1 个 rally.setout-await 待定任务');
  a.S.stop('manual', false, 'rally');
  eq(a.runtime.searchSessionRally, null, 'R-Q4 stop 清掉集结会话');
  ok(ownerList().indexOf('rally.join-confirm') === -1, 'R-Q5 stop 后 417 无 rally.join-confirm（' + ownerList() + '）');
  eq(awaitTaskIds().length, 0, 'R-Q6 stop 后无 rally.setout-await* 残留任务');
  // 停止后迟到回包不再落「等待确认」的假象：等待已清，回包无从认领。
  a.ctx.clearLogs();
  if (typeof a.handlers['417'] === 'function') a.handlers['417']('bytes');
  eq(a.ctx.findLogs('rally/proto-result').length, 0, 'R-Q7 stop 后 417 回包不再产生 rally/proto-result 日志');
  // 再启动一条新的加入：停止摘掉的处理器必须能重新绑定（B1 同型回归）。
  a.runtime.searchSessionRally = { mode: 'rally', treasureKinds: new Set(), profileId: '900001' };
  a.runtime.rallyProtoSeen = {}; a.runtime.rallyProtoPending = {}; a.runtime.rallyProtoLastSendAt = 0;
  eq(sendOnce(a).sent, 1, 'R-Q8 stop 后再发 1 个加入包');
  ok(ownerList().indexOf('rally.join-confirm') >= 0, 'R-Q9 stop 后重新绑定 417 处理器（' + ownerList() + '）');
  eq(awaitTaskIds().length, 1, 'R-Q10 新等待的 rally.setout-await 任务重新排队');
}

console.log('\n=== R-R: 加入等待先登记再发包 + 5s 结算窗口（0.2.118 清理轮）===');
{
  // ① 发包那一刻 _setoutPending 里必须已经登记（旧实现是 sendMsg 之后才写，在途回包会「没人等」）
  const a = rallyEnv({ massDatas: [mass('7530000000000001')] });
  const probe = [];
  const origSend = a.env.win.cc.MsgMgr.sendMsg;
  a.env.win.cc.MsgMgr.sendMsg = function (pkt, key) {
    probe.push({ key: String(key), pendingAtSend: a.S._setoutPendingKeys().length });
    return origSend.call(this, pkt, key);
  };
  eq(sendOnce(a).sent, 1, 'R-R1 发出 1 个加入包');
  eq(probe.filter((p) => p.key === '411').length, 1, 'R-R2 探针捕获 1 次加入包 sendMsg（411）');
  ok(probe.some((p) => p.key === '6853'), 'R-R2c 加入成功后顺带刷新官方每日详情（6853 CgAutoRallyDetail）');
  eq(probe[0].key, '411', 'R-R2b 探针记到 CgArmySetout(411)');
  eq(probe[0].pendingAtSend, 1, 'R-R3 sendMsg 调用时 _setoutPending 已登记 1 条（先登记再发包）');
  eq(a.S._setoutPendingKeys().length, 1, 'R-R4 发包后仍挂着 1 条等待');
  // ② 结算窗口 = 5000ms（旧实现 1500ms）
  const awaitTask = a.ctx.h.Scheduler.list().filter((t) => String(t.id).indexOf('rally.setout-await') === 0)[0];
  ok(!!awaitTask, 'R-R5 排了 1 个 rally.setout-await 结算任务');
  const settleMs = awaitTask ? (awaitTask.nextDue - Date.now()) : -1;
  ok(settleMs > 4000 && settleMs <= 5200, 'R-R6 结算窗口 ≈5000ms（旧实现 1500ms）', settleMs);
  // ③ 2000ms 后才到的 JOIN(11) 回包仍能命中等待并 confirm
  await sleep(2000);
  eq(a.S._setoutPendingKeys().length, 1, 'R-R7 2000ms 后等待仍在（旧实现 1500ms 已被结算任务摘掉）');
  a.env.state.nextReply = { code: 0, setoutType: 11 };
  a.ctx.clearLogs();
  a.handlers['417']('bytes');
  const conf = a.ctx.findLogs('rally/proto-result').filter((l) => /confirmed/.test(String(l.msg))).pop();
  ok(!!conf, 'R-R8 2000ms 后到达的 JOIN(11) 回包仍命中等待并 confirm', a.ctx.findLogs('rally/proto-result').map((l) => l.msg));
  eq((conf && conf.fields || {}).joined, true, 'R-R8b confirm 日志 joined=true');
  eq(a.S._setoutPendingKeys().length, 0, 'R-R9 confirm 后等待被摘掉');
  // ④ 到期清理：把结算任务的 delay 推到未来之后手动触发一次即可验证（不必真等 5s）
  const b = rallyEnv({ massDatas: [mass('7530000000000002')] });
  eq(sendOnce(b).sent, 1, 'R-R10 再发 1 个加入包（另一份沙盒）');
  eq(b.S._setoutPendingKeys().length, 1, 'R-R10b 等待已登记');
  const awaitB = b.ctx.h.Scheduler.get(b.ctx.h.Scheduler.list().map((t) => t.id).filter((id) => String(id).indexOf('rally.setout-await') === 0)[0]);
  ok(!!awaitB, 'R-R11 找到结算任务');
  awaitB.nextDue = Date.now() - 1;                       // 让它现在到期
  b.ctx.h.Scheduler.tick(Date.now());
  eq(b.S._setoutPendingKeys().length, 0, 'R-R12 结算任务到期后摘掉等待（5s 清理不变）');
  ok(b.ctx.findLogs('rally/proto-result').some((l) => /awaiting confirm/.test(String(l.msg))),
    'R-R13 到期写 awaiting confirm 日志');
  // 迟到回包在到期后不再 confirm
  b.env.state.nextReply = { code: 0, setoutType: 11 };
  b.ctx.clearLogs();
  b.handlers['417']('bytes');
  eq(b.ctx.findLogs('rally/proto-result').filter((l) => /confirmed/.test(String(l.msg))).length, 0,
    'R-R14 到期后的迟到回包不再 confirm');
}

console.log('\n=== R-W: rally.session-tick 只在「可加入窗口」内 urgent（scenario rally） ===');
{
  // 窗口 = 存在可尝试加入的目标（协议候选未试过/在窗口/加成够/未满员，或界面候选清洗通过且关注命中）。
  // 无窗口 → 普通 M 节拍（非 urgent）；窗口内 → urgent + deadlineAt（本地 now + 服务器剩余秒）；
  // 加入成功/候选清空/停止会话 → urgent 立刻解除。
  const a = rallyEnv({ massDatas: [mass('3806900061917901')] });
  const Sc = a.ctx.h.Scheduler;
  a.runtime.rallyProtoSeen = {};
  a.runtime.rallyProtoRetryAt = {};
  // ① 会话启动但还没有窗口判定 → 注册的是普通 M 任务（不带 urgent）
  eq(a.S.restartTimerIfRally(), true, 'R-W1 启动集结会话定时器');
  const tick0 = Sc.get('rally.session-tick');
  ok(!!tick0, 'R-W2 注册了 rally.session-tick');
  eq(tick0 && tick0.scenario, 'rally', 'R-W3 rally.session-tick scenario=rally');
  eq(tick0 && tick0.level, 'M', 'R-W4 节拍仍是 M 档（rallyPollMsOf 500–5000ms 未改）');
  eq(tick0 && tick0.urgent, false, 'R-W5 尚未判定窗口 → 不是 urgent（不再无条件常驻 urgent）');
  eq(Sc.stats().urgentCount, 0, 'R-W6 无窗口时调度器 urgent 数为 0');
  Sc.stop();                                   // 停掉真定时器，后面手动驱动
  // ② 空候选 → 窗口不成立，仍然非 urgent
  eq(a.S._rallyJoinWindowRefresh([], [], { reason: 'r-w-empty' }).open, false, 'R-W7 无候选 → 窗口不成立');
  eq(Sc.get('rally.session-tick').urgent, false, 'R-W8 空候选时 rally.session-tick 仍非 urgent');
  // ③ 出现可加入协议候选（未试过/在窗口/加成够/未满员）→ 窗口成立 → urgent + deadlineAt
  const cand = { uid: '880010', remainSec: 120, inWindow: true, bonusOk: true, slotsFull: false, slots: { used: 2, total: 10 } };
  const win1 = a.S._rallyJoinWindowRefresh([cand], [], { reason: 'r-w-open' });
  eq([win1.open, win1.count, win1.protoCount].join('/'), 'true/1/1', 'R-W9 有可加入候选 → 窗口成立（count=1）');
  Sc.setUrgent('rally.session-tick', true, win1.deadlineAt);   // refresh 内部已经做过，这里确认语义可复用
  const tickU = Sc.get('rally.session-tick');
  eq(tickU.urgent, true, 'R-W10 窗口内 rally.session-tick 变 urgent');
  const dl = tickU.deadlineAt - Date.now();
  ok(dl > 110000 && dl <= 120500, 'R-W11 deadlineAt = 本地 now + 服务器剩余秒（≈120s，不混用时钟）', { dl });
  eq(Sc.stats().urgentCount, 1, 'R-W12 窗口内 urgent 数为 1');
  // ④ 窗口内重排（下一拍 armRallyTick）：新注册的任务直接带 urgent + scenario
  a.S.restartTimerIfRally();
  const tickRearm = Sc.get('rally.session-tick');
  eq([tickRearm.urgent, tickRearm.scenario, tickRearm.level].join('/'), 'true/rally/M',
    'R-W13 窗口内重排的任务仍是 urgent + scenario rally + M 档');
  ok(tickRearm.deadlineAt > Date.now(), 'R-W14 重排后 deadlineAt 仍按窗口截止时间写入');
  Sc.stop();
  // ⑤ 加入成功 / 已尝试（seen）→ 窗口消失，urgent 立刻解除
  a.runtime.rallyProtoSeen = { '880010': true };
  const win2 = a.S._rallyJoinWindowRefresh([cand], [], { reason: 'r-w-joined' });
  eq([win2.open, win2.count].join('/'), 'false/0', 'R-W15 已尝试/已加入的目标不再算窗口');
  eq(Sc.get('rally.session-tick').urgent, false, 'R-W16 加入成功后 urgent 解除');
  eq(Sc.get('rally.session-tick').deadlineAt, 0, 'R-W17 窗口关闭同时清掉 deadlineAt');
  eq(Sc.stats().urgentCount, 0, 'R-W18 窗口关闭后 urgent 数为 0');
  // ⑥ 行军队列余位 0（真实队列：curMarchNum = maxMarchNum，与 protoMaybeSend 同一份门禁）→ 不算窗口；
  // 队列回转后窗口恢复（不再靠测试手传 remainAfter 才能走到这条分支）。
  a.runtime.rallyProtoSeen = {};
  const cdWin = a.env.win.cc.CommonData.instance;
  cdWin.maxMarchNum = 6; cdWin.curMarchNum = 6;
  const win3 = a.S._rallyJoinWindowRefresh([cand], [], { reason: 'r-w-queue-full' });
  eq([win3.open, win3.count, win3.protoBlocked].join('/'), 'false/0/queue-full', 'R-W19 队列满（真实队列余位 0）→ 窗口不成立');
  cdWin.curMarchNum = 0;
  const win3b = a.S._rallyJoinWindowRefresh([cand], [], { reason: 'r-w-queue-back' });
  eq([win3b.open, win3b.count].join('/'), 'true/1', 'R-W19b 队列回转 → 窗口重新成立');
  // ⑦ 满员/加成不够的候选不算窗口
  eq(a.S._rallyJoinWindowRefresh([Object.assign({}, cand, { slotsFull: true })], []).open, false,
    'R-W20 已满员（slotsFull）的候选不算可加入窗口');
  eq(a.S._rallyJoinWindowRefresh([Object.assign({}, cand, { bonusOk: false })], []).open, false,
    'R-W21 加成不够（bonusOk=false）的候选不算可加入窗口');
  eq(a.S._rallyJoinWindowRefresh([], [Object.assign({}, cand, { uid: '880011', remainSec: 90 })], {}).open, false,
    'R-W22 界面候选没有关注命中（union 为空）时也不算窗口');
  // ⑧ 窗口内 urgent 与宝藏 urgent 的排序：同拍按 scenario（rally 先于 treasure）
  a.runtime.rallyProtoSeen = {};
  a.S._rallyJoinWindowRefresh([cand], [], { reason: 'r-w-open2' });
  a.S.restartTimerIfRally();
  eq(Sc.get('rally.session-tick').urgent, true, 'R-W23 重新打开窗口后 urgent 恢复');
  const order = [];
  const rallyTask = Sc.get('rally.session-tick');
  // 同 deadline 的宝藏 urgent（H 档、级别更靠前）：deadline 相同时必须按 scenario 让集结先跑。
  Sc.add({
    id: 'fake.treasure.auto-task', level: 'H', scenario: 'treasure', urgent: true,
    deadlineAt: rallyTask.deadlineAt, intervalMs: 1000, run: () => order.push('treasure')
  });
  const origRun = rallyTask.run;
  rallyTask.run = function () { order.push('rally'); };
  Sc.stop();
  Sc.tick(rallyTask.nextDue + 1);
  eq(order.join(','), 'rally,treasure',
    'R-W24 同拍两个 urgent（同 deadline）：按 scenario 排序，集结先于宝藏（H 档宝藏也不抢先）');
  rallyTask.run = origRun;
  Sc.stop();
  Sc.remove('fake.treasure.auto-task');
  // ⑨ 停止会话 → 任务摘除 + 窗口状态清空（不会带着旧 urgent 依据进下一轮）
  a.S.stop('r-w-stop');
  eq(Sc.has('rally.session-tick'), false, 'R-W25 会话停止后 rally.session-tick 已摘除');
  eq(a.S._rallyJoinWindow(), null, 'R-W26 会话停止后窗口状态清空');
  eq(Sc.stats().urgentCount, 0, 'R-W27 停止后 urgent 数为 0');
}

console.log('\n=== R-X: 真实 rally.session-tick：窗口 = 本拍真的可能尝试加入的目标（B1/B2） ===');
{
  // 全部走生产路径：Scheduler 里注册的 rally.session-tick 任务 run() → tickBody('timer','rally') →
  // protoMaybeSend / maybeAutoJoin / rallyJoinWindowRefresh，断言后读 Scheduler.get('rally.session-tick')。
  // 唯一的测试夹层是「把上一拍起点清零」——真实定时器有 400ms min-gap，测试不能真等。
  function runRallyTick(a) {
    const Sc = a.ctx.h.Scheduler;
    const t = Sc.get('rally.session-tick');
    if (!t) throw new Error('rally.session-tick 未注册');
    const ss = a.runtime.searchSessionRally;
    if (ss) ss._tickLastStartAt = 0;
    t.run();
    const next = Sc.get('rally.session-tick');
    return { win: a.S._rallyJoinWindow() || { open: false, count: 0 }, urgent: !!(next && next.urgent), urgentCount: Sc.stats().urgentCount };
  }
  // 界面候选注入：真实场景扫描（findRallyCandidates）不会给候选打关注命中/initiatorRoleIdRaw，
  // 这里按 Evaluator 复现口径塞一份带关注命中的 UI 候选（没有 _node → 点击后落到 node missing）。
  function stubUiCandidates(a, list) {
    a.pq = a.pq || a.ctx.h.PanelQueries;
    a.pq.findRallyCandidates = () => list.slice();
  }
  // 关注名单（union.count>0）：本地加星键 alliance_war_collect<roleId>
  function starFollow(a, roleId) {
    a.ctx.w.localStorage.setItem('alliance_war_collect' + String(roleId), '1');
  }
  const UI_CAND = (over) => Object.assign({
    initiator: '关注甲', buttons: ['加入'], slots: { used: 1, total: 5 }, inWindow: true, bonusOk: true,
    remainSec: 120, bonus: 10, path: 'mass_ui_1', followHit: true, initiatorRoleIdRaw: '880001001'
  }, over || {});

  // ① 行军队列满（curMarchNum = maxMarchNum）：一个加入包都不发 → 窗口关闭、非 urgent（连续多拍也不常驻）
  const a = rallyEnv({ massDatas: [mass('8600000000000001'), mass('8600000000000003')], limit: 6 });
  a.env.win.cc.CommonData.instance.curMarchNum = 6;
  a.runtime.lastActionAt = 0;
  a.runtime.rallyProtoLastSendAt = 0;
  ok(a.S.restartTimerIfRally(), 'R-X1 注册真实 rally.session-tick（restartTimerIfRally）');
  a.ctx.clearLogs();
  const r1 = runRallyTick(a);
  eq(joinPkts(a.env).length, 0, 'R-X2 队列满：真实 tick 一个 CgArmySetout 都不发');
  ok(a.ctx.findLogs('rally/march-queue-full').some((l) => (l.fields || {}).joinBlocked === 'queue-full'),
    'R-X3 日志记 joinBlocked=queue-full');
  eq([r1.win.open, r1.win.count, r1.win.protoCount, r1.win.uiCount].join('/'), 'false/0/0/0',
    'R-X4 队列满 → 窗口关闭（count/protoCount/uiCount 全 0）');
  eq(r1.win.protoBlocked, 'queue-full', 'R-X5 窗口记 protoBlocked=queue-full（与实际门禁同源）');
  eq([r1.urgent, r1.urgentCount].join('/'), 'false/0', 'R-X6 队列满 → rally.session-tick 非 urgent、urgentCount=0');
  eq([a.runtime._rallyTickLast.urgent, a.runtime._rallyTickLast.windowCount, a.runtime._rallyTickLast.windowProto,
    a.runtime._rallyTickLast.protoBlocked, a.runtime._rallyTickLast.queueRemain].join('/'), 'false/0/0/queue-full/0',
    'R-X6b 本拍 tick 视图（_rallyTickLast）：urgent=false / 窗口计数 0 / protoBlocked=queue-full / 队列余位 0');
  const multi = [];
  for (let i = 0; i < 3; i++) {
    const ri = runRallyTick(a);
    multi.push((ri.win.open ? 'open' : 'closed') + '/' + (ri.urgent ? 'urgent' : 'idle') + '/u' + ri.urgentCount);
  }
  eq(multi.join(','), 'closed/idle/u0,closed/idle/u0,closed/idle/u0',
    'R-X7 队列满连续 3 拍仍关闭 + 非 urgent（不再常驻 urgent）');
  eq(joinPkts(a.env).length, 0, 'R-X8 3 拍内依旧 0 个加入包');

  // ② 队列回转 + 还有真正可尝试的候选 → 立刻恢复：发 1 包、窗口仍开、urgent
  a.env.win.cc.CommonData.instance.curMarchNum = 0;
  a.runtime.rallyProtoLastSendAt = 0;
  const r2 = runRallyTick(a);
  eq(joinPkts(a.env).length, 1, 'R-X9 队列回转 → 真实发出 1 个加入包');
  eq([r2.win.open, r2.win.protoCount, r2.urgent, r2.urgentCount].join('/'), 'true/1/true/1',
    'R-X10 还有可尝试候选 → 窗口重开（protoCount=1）+ urgent 恢复（避免只修成永不 open）');
  eq(r2.win.protoBlocked, '', 'R-X11 队列回转后窗口无 queue 拦截');
  eq([a.runtime._rallyTickLast.urgent, a.runtime._rallyTickLast.windowCount, a.runtime._rallyTickLast.windowProto,
    a.runtime._rallyTickLast.protoBlocked].join('/'), 'true/1/1/',
    'R-X11b 队列回转后的 tick 视图：urgent=true / 窗口计数 1（剩 1 条可尝试）');
  a.ctx.h.Scheduler.stop();

  // ③ 每日 50 次用尽（非吕布 50 上限）：不发包 → 窗口关闭、非 urgent
  const b = rallyEnv({ massDatas: [mass('8600000000000101')] });
  for (let i = 0; i < 50; i++) b.S._rallyDailyIncrement('alliance_camp');
  b.env.win.cc.CommonData.instance.curMarchNum = 0;
  b.runtime.lastActionAt = 0;
  b.runtime.rallyProtoLastSendAt = 0;
  b.S.restartTimerIfRally();
  b.ctx.clearLogs();
  const r3 = runRallyTick(b);
  eq(joinPkts(b.env).length, 0, 'R-X12 每日 50 次用尽：真实 tick 0 个加入包');
  ok(skipsOf(b, 'daily-limit').length > 0, 'R-X13 留痕 rally/proto-skip reason=daily-limit');
  eq([r3.win.open, r3.win.count, r3.win.protoCount, r3.urgent, r3.urgentCount].join('/'), 'false/0/0/false/0',
    'R-X14 每日用尽 → 窗口关闭 + rally.session-tick 非 urgent');
  const r3b = runRallyTick(b);
  eq([r3b.win.open, r3b.urgent].join('/'), 'false/false', 'R-X15 每日用尽下一拍仍关闭 + 非 urgent');
  b.ctx.h.Scheduler.stop();

  // ④ 协议优先 + 有 UI 关注命中候选但 fallbackAllowed=false：UI 不点、不计窗口
  const c = rallyEnv({ massDatas: [mass('8600000000000201', { armyType: 77, nodeType: 31 })],
    presets: [P_LVBU], lvbu: true, allowed: [P_LVBU.presetKey], normal: NO_NORMAL });
  c.runtime.lastActionAt = 0;
  c.runtime.rallyProtoLastSendAt = Date.now();   // 协议 join-gap 内：本拍协议发不出去
  starFollow(c, '880001001');
  // 协议候选进入冷却 → 协议这一拍既不发也不进入「尝试」，但 protoList 非空 → 不允许界面兜底。
  c.runtime.rallyProtoRetryAt = { '8600000000000201': Date.now() + 5000 };
  stubUiCandidates(c, [UI_CAND()]);
  c.S.restartTimerIfRally();
  c.ctx.clearLogs();
  const r4 = runRallyTick(c);
  eq(joinPkts(c.env).length, 0, 'R-X16 协议优先且本拍不允许兜底：0 个协议包');
  eq(c.ctx.findLogs('rally/action').length, 0, 'R-X17 协议优先：界面候选不点（无 rally/action 点击尝试）');
  eq(c.ctx.findLogs('rally/match').length, 0, 'R-X18 协议优先：界面候选不进入匹配（无 rally/match）');
  eq([r4.win.open, r4.win.uiCount, r4.win.uiBlocked].join('/'), 'false/0/protocol-primary',
    'R-X19 UI 候选不计窗口（fallbackAllowed=false → uiBlocked=protocol-primary）');
  eq([r4.urgent, r4.urgentCount].join('/'), 'false/0', 'R-X20 协议优先且无可发目标 → 非 urgent');
  eq([c.runtime._rallyTickLast.fallbackAllowed, c.runtime._rallyTickLast.uiBlocked, c.runtime._rallyTickLast.windowUi].join('/'),
    'false/protocol-primary/0', 'R-X20b tick 视图：fallbackAllowed=false / uiBlocked=protocol-primary / windowUi=0');
  c.ctx.h.Scheduler.stop();

  // ⑤ UI 候选被点过一次（attempted）后：不再计入窗口，也不会每次失败都把 urgent 拉起来
  const d = rallyEnv({ massDatas: [] });   // 协议关闭（protocolJoin.enabled=false）→ 界面是主路径
  d.runtime.lastActionAt = 0;
  d.runtime.rallyProtoLastSendAt = 0;
  starFollow(d, '880001001');
  stubUiCandidates(d, [UI_CAND()]);
  d.S.restartTimerIfRally();
  d.ctx.clearLogs();
  const r5 = runRallyTick(d);
  ok(d.ctx.findLogs('rally/action').some((l) => /autoJoin attempt/.test(String(l.msg))),
    'R-X21 界面路径生效（协议关闭）：这一拍真的尝试点了 UI 候选');
  ok(d.ctx.findLogs('rally/result').some((l) => /node missing/.test(String(l.msg))),
    'R-X22 点击后确认失败（node missing）→ 该候选已 attempted');
  eq([r5.win.open, r5.win.uiCount].join('/'), 'false/0', 'R-X23 attempted 的 UI 候选不计窗口 → 窗口关闭');
  eq([r5.urgent, r5.urgentCount].join('/'), 'false/0', 'R-X24 失败后非 urgent（不再一次失败永久锁 urgent）');
  d.ctx.clearLogs();
  const r5b = runRallyTick(d);
  const r5c = runRallyTick(d);
  eq(d.ctx.findLogs('rally/action').length, 0, 'R-X25 后续拍不再重复点同一 attempted 候选');
  eq([r5b.win.open, r5c.win.open, r5b.urgent, r5c.urgent].join('/'), 'false/false/false/false',
    'R-X26 后续两拍窗口仍关闭 + 非 urgent（attempted 死条目不常驻）');
  // 本拍点掉一条、还剩一条没试过的关注候选 → 窗口重新成立 + urgent 恢复
  stubUiCandidates(d, [
    UI_CAND({ path: 'mass_ui_2', initiatorRoleIdRaw: '880001002' }),
    UI_CAND({ path: 'mass_ui_3', initiatorRoleIdRaw: '880001003' })
  ]);
  const r5d = runRallyTick(d);
  eq([r5d.win.open, r5d.win.uiCount, r5d.urgent, r5d.urgentCount].join('/'), 'true/1/true/1',
    'R-X27 还有没试过的界面候选 → 窗口重开（uiCount=1）+ urgent 恢复');
  d.ctx.h.Scheduler.stop();
}

console.log('\n=== R-Y: 吕布预设按实时武将状态轮转（无 30s 冷却、无单轮 3 队上限）===');
{
  const A = presetOf(4, 2, ['2101', '2104', '2105'], '11013', 400);
  const B = presetOf(4, 3, ['2204', '2203', '2205'], '11013', 400);
  const heroA = ['2101', '2104', '2105'].map((id) => heroOf(id));
  const heroB = ['2204', '2203', '2205'].map((id) => heroOf(id));
  const allHeroes = heroA.concat(heroB);
  const lvbuMass = (uid) => mass(uid, { armyType: 77, nodeType: 31 });
  const a = rallyEnv({
    massDatas: [lvbuMass('7510000000000001'), lvbuMass('7510000000000002'), lvbuMass('7510000000000003')],
    presets: [A, B], lvbu: true, allowed: [A.presetKey, B.presetKey], normal: NO_NORMAL, heroes: allHeroes
  });
  const r1 = sendOnce(a);
  eq(r1.sent, 1, 'R-Y1 首次吕布加入发出 1 包');
  eq(JSON.stringify(pktOf(a).heroes), JSON.stringify(A.heroIds), 'R-Y2 首次按勾选顺序选 A 预设');
  heroA.forEach((h) => { h.heroStates = 1; h.state = 2; }); // 模拟 A 已出征
  a.env.sentPackets.length = 0;
  const r2 = sendOnce(a);
  eq(r2.sent, 1, 'R-Y3 A 武将行军中 → 立即换 B，不等待 30s');
  eq(JSON.stringify(pktOf(a).heroes), JSON.stringify(B.heroIds), 'R-Y4 第二包使用 B 预设');
  eq(skipsOf(a, 'preset-reuse-cooldown').length, 0, 'R-Y5 不再产生 preset-reuse-cooldown 跳过');
  heroA.forEach((h) => { h.heroStates = 0; h.state = 1; }); // 模拟 A 已回城
  a.env.sentPackets.length = 0;
  const r3 = sendOnce(a);
  eq(r3.sent, 1, 'R-Y6 A 回城后立即可复用，不等待 30s 冷却');
  eq(JSON.stringify(pktOf(a).heroes), JSON.stringify(A.heroIds), 'R-Y7 第三包回到顺位最前的 A 预设');
  // 所有已选预设武将都在行军：跳过该目标，不退化为游戏托管队凑数。
  heroA.concat(heroB).forEach((h) => { h.heroStates = 1; h.state = 2; });
  const b = rallyEnv({
    massDatas: [lvbuMass('7510000000000011')], presets: [A, B], lvbu: true,
    allowed: [A.presetKey, B.presetKey], normal: NO_NORMAL, heroes: allHeroes
  });
  b.ctx.clearLogs();
  const rb = sendOnce(b);
  eq([rb.sent, joinPkts(b.env).length].join('/'), '0/0', 'R-Y8 全部预设武将忙 → 不发包、不回退托管');
  ok(skipsOf(b, 'no-preset-available').length > 0, 'R-Y9 记录 no-preset-available 跳过（含 preset 跳过明细）');

  // 移除单轮 3 队上限：4 个候选都在组包前失败时，一次调用应尝试全部 4 个（旧逻辑第 4 个被 max-per-tick 截断）。
  const badUid = (uid) => mass(uid, { rallyInfo: { attacker: {}, defender: {}, maxRallyNum: 10, maxRallySoldierNum: 100000, rallyArmy: [] } });
  const c = rallyEnv({ massDatas: [badUid('7510000000000021'), badUid('7510000000000022'), badUid('7510000000000023'), badUid('7510000000000024')], normal: normalOf(P_NORMAL.presetKey) });
  c.ctx.clearLogs();
  sendOnce(c);
  const noCoords = skipsOf(c, 'no-coords').length;
  eq(noCoords, 4, 'R-Y10 单轮尝试全部 4 个失败候选（无 max-per-tick=3 限制）');
}

console.log('\n=== R-Z: 无指定目标时动态选队：容量达标 → 加成最高，同加成取第一个 ===');
{
  const lvMass = (uid, bonus, maxSold, carry, extra) => mass(uid, Object.assign({
    armyType: 77, nodeType: 31, carry: carry || 0,
    recommendData: (bonus === null || bonus === undefined) ? {} : { bonusPercent: bonus },
    rallyInfo: { attacker: { x: 713, y: 188 }, defender: { x: 713, y: 188 }, maxRallyNum: 10, maxRallySoldierNum: maxSold, rallyArmy: [] }
  }, extra || {}));
  const a = rallyEnv({
    massDatas: [
      lvMass('7700000000010001', 10, 50000, 1000),  // bonus10 left49000
      lvMass('7700000000010002', 20, 30000, 5000),  // bonus20 left25000
      lvMass('7700000000010003', 20, 40000, 3000),  // bonus20 left37000
      lvMass('7700000000010004', 10, 60000, 0),     // bonus10 left60000
      lvMass('7700000000010005', 20, null, 0)       // bonus20 left unknown
    ],
    presets: [P_LVBU], lvbu: true, allowed: [P_LVBU.presetKey], normal: NO_NORMAL
  });
  const cands = a.S._protoCandidatesFromProxy(a.proxy, null);
  eq(cands.map((c) => String(c.uid).slice(-2)).join(','), '02,03,01,04,05',
    'R-Z1 容量达标候选按加成降序，同加成保持原始顺序（容量未知排最后）');
  eq(cands[0].leftSoldier, 25000, 'R-Z2 leftSoldier = maxRallySoldierNum − carry（25000）');
  eq(cands[0].maxRallySoldierNum, 30000, 'R-Z3 候选带 maxRallySoldierNum');
  eq(cands[1].leftSoldier, 37000, 'R-Z4 加成相同的候选保持原始顺序（不比较 leftSoldier）');
  eq(cands[4].leftSoldier, null, 'R-Z5 目标容量读不到时 leftSoldier=null（排最后）');
  eq(cands[2].leftSoldier, 49000, 'R-Z6 低加成候选排在加成高的候选后面');
  const sent = sendOnce(a);
  eq(sent.sent, 1, 'R-Z7 实际加入按排序取第 1 支可加入队伍');
  const pk = a.env.sentPackets.filter((x) => x.key === 411).pop();
  eq(String(pk && pk.pkt && pk.pkt.rallyId && (pk.pkt.rallyId.v || pk.pkt.rallyId)), '7700000000010002',
    'R-Z8 发包 rallyId 指向满足容量、加成最高的第一个队伍');
  const sf = (a.ctx.findLogs('rally/proto-match').pop() || {}).fields || {};
  eq([sf.bonus, sf.leftSoldier, sf.maxRallySoldierNum].join('/'), '20/25000/30000', 'R-Z9 rally/proto-match 日志带 bonus/leftSoldier/maxRallySoldierNum');

  // 已指定目标（加星/关注）仍优先，不被更高加成的普通候选挤掉。
  const b = rallyEnv({
    massDatas: [
      lvMass('7700000000020001', 5, 30000, 0, { collectTime: NOW }),
      lvMass('7700000000020002', 90, 90000, 0)
    ],
    presets: [P_LVBU], lvbu: true, allowed: [P_LVBU.presetKey], normal: NO_NORMAL
  });
  const bc = b.S._protoCandidatesFromProxy(b.proxy, null);
  eq(bc[0].followHit + '/' + String(bc[0].uid).slice(-2), 'true/01', 'R-Z10 有加星指定目标时，指定目标排在动态计算前面');

  // 合并列表的吕布候选比较器与协议排序同口径：容量达标 → 加成 → 保持原顺序（不再比较空位/时间/uid）。
  const cmp = a.ctx.h.PanelQueries.rallyCandidateCompare;
  const list = [
    { uid: 'u1', joinCard: 'lvbu', availSendTotal: 50, bonus: 20, leftSoldier: 100, remainSec: 999, slots: { used: 0, total: 10 } },
    { uid: 'u2', joinCard: 'lvbu', availSendTotal: 50, bonus: 20, leftSoldier: 200, remainSec: 1, slots: { used: 9, total: 10 } },
    { uid: 'u3', joinCard: 'lvbu', availSendTotal: 50, bonus: 30, leftSoldier: 50, remainSec: 1, slots: { used: 9, total: 10 } }
  ];
  list.sort(cmp);
  eq(list.map((x) => x.uid).join(','), 'u3,u1,u2', 'R-Z11 合并候选比较器：bonus 相同保持原顺序，不比较空位/时间/uid');
  const list2 = [
    { uid: 'v1', joinCard: 'lvbu', availSendTotal: 150, bonus: 20, leftSoldier: 100, remainSec: 999 },
    { uid: 'v2', joinCard: 'lvbu', availSendTotal: 150, bonus: 20, leftSoldier: 200, remainSec: 1 }
  ];
  list2.sort(cmp);
  eq(list2.map((x) => x.uid).join(','), 'v2,v1', 'R-Z12 容量不足排到达标之后（leftSoldier < 可派出兵）');

  // 容量不足的吕布目标不作为可加入目标：可派出 500，目标只余 100 → 不发包并留痕。
  const cap = rallyEnv({
    massDatas: [lvMass('7700000000030001', 90, 100, 0)],
    presets: [P_LVBU], lvbu: true, allowed: [P_LVBU.presetKey], normal: NO_NORMAL
  });
  const rCap = sendOnce(cap);
  eq(rCap.sent, 0, 'R-Z13 目标可接收兵 < 我方本次可派出兵 → 不发送');
  eq(skipsOf(cap, 'target-capacity-insufficient').length, 1, 'R-Z13b 跳过原因 target-capacity-insufficient 留痕');

  // 混合列表有确定顺序：同层/同加成时吕布候选在普通候选之前，容量门槛仍只约束吕布候选。
  const mixed = [
    { uid: 'n1', joinCard: 'normal', bonus: 20, remainSec: 100, slots: { used: 0, total: 10 } },
    { uid: 'l1', joinCard: 'lvbu', availSendTotal: 500, leftSoldier: 600, bonus: 20, remainSec: 10, slots: { used: 9, total: 10 } }
  ];
  mixed.sort(cmp);
  eq(mixed.map((x) => x.uid).join(','), 'l1,n1', 'R-Z14 混合候选：同层同加成吕布优先，普通候选尾部保持原排序');
}

console.log('\n=== R-G3: 加星导入（走官方 setCollectTime，并集合并；helper 不直接写游戏 Storage）===');
{
  function starMass(rid, collect) {
    const m = mass('3806900081' + String(rid).slice(-2), { collectTime: collect || 0,
      rallyInfo: { attacker: { roleId: { valueOf: () => rid }, x: 1, y: 2 }, defender: { x: 3, y: 4 }, maxRallyNum: 10, maxRallySoldierNum: 100, rallyArmy: [] } });
    m.setCollectTimeCalls = [];
    m.setCollectTime = function (v) { m.setCollectTimeCalls.push(v); m.collectTime = v; };
    return m;
  }
  const roster = (ids) => ({ data: { MemberData: { memberItemDataList: ids.map((r) => ({ roleId: { valueOf: () => r } })) } } });

  const m1 = starMass(880000101, 0), m2 = starMass(880000102, 111), m3 = starMass(880000103, 0);
  const e = rallyEnv({ massDatas: [m1, m2, m3] });
  e.env.win.cc.AllianceData = roster([900001, 880000101, 880000102, 880000103, 880000105]);
  const r1 = e.S._rallyStarApplyIds(['880000101', '880000102', '880000104', 'bad', '880000101']);
  eq(r1.applied, 1, 'R-G3-1 未加星且在列表 → 调 setCollectTime 一次');
  eq(m1.setCollectTimeCalls.join(','), String(NOW), 'R-G3-2 setCollectTime 用服务器时刻 CommonData.serverCurrTime');
  eq(m1.collectTime, NOW, 'R-G3-3 条目 collectTime 更新为服务器时刻');
  eq(e.ctx.w.localStorage.getItem('alliance_war_collect880000101'), null, 'R-G3-4 helper 不直接写游戏 Storage（键仍为空）');
  eq(e.ctx.w.localStorage.getItem('900001_alliance_war_collect880000101'), null, 'R-G3-4b 带前缀键同样未写');
  eq(r1.existed, 1, 'R-G3-5 已加星（collectTime>0）跳过不重设');
  eq(m2.setCollectTimeCalls.length, 0, 'R-G3-6 已加星条目不调用 setCollectTime');
  eq(r1.rosterSkipped, 1, 'R-G3-7 名单已知且 880000104 不在本盟 → rosterSkipped');
  eq(r1.missing, 0, 'R-G3-7b 不在本盟的 id 不进入 massDatas 查找');
  eq(r1.invalid, 2, 'R-G3-8 非法 roleId 与重复 id → invalid 计数');
  const r1b = e.S._rallyStarApplyIds(['880000199']);
  eq(r1b.rosterSkipped, 1, 'R-G3-9 名单已知且不在本盟 → rosterSkipped');
  const r1c = e.S._rallyStarApplyIds(['880000105']);
  eq(r1c.missing, 1, 'R-G3-10 本盟成员但不在当前集结列表 → missing');

  const n1 = starMass(880000201, 0);
  const e2 = rallyEnv({ massDatas: [n1] });
  const r2 = e2.S._rallyStarApplyIds(['880000201']);
  eq(r2.applied, 1, 'R-G3-11 名单未知时不预过滤（按 massDatas 匹配恢复）');

  const e3 = rallyEnv({ massDatas: [mass('38069000819', { collectTime: 0, rallyInfo: { attacker: { roleId: { valueOf: () => 880000301 } } } })] });
  const r3 = e3.S._rallyStarApplyIds(['880000301']);
  eq(r3.missing, 1, 'R-G3-12 条目无 setCollectTime → 计入 missing 不抛错');
  eq(r3.applied, 0, 'R-G3-13 无 setCollectTime 不计 applied');

  // 空 laundry：空数组 / null 不抛、全 0
  const r4 = e.S._rallyStarApplyIds([]);
  eq([r4.applied, r4.missing, r4.invalid].join('/'), '0/0/0', 'R-G3-14 空名单全 0');
}

console.log('\n----------------------------------------');
console.log('集结部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
