// 吕布出征规划：最强队武士兵保留 / 兵种比例 1:1:8 / 剩余名额补队
import { makeGameEnv, bootHelper } from './env.mjs';
import { clearCreated, findByAttr } from './harness.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

const NOW = 1700000000000;
// 可控时钟（Date.now + new Date() 都走这里）：用于「场景文本扫描 30s 节流」这类不能真等 30s 的断言。
function makeClock(startMs) {
  let t = startMs;
  class FakeDate extends Date {
    constructor(...args) { if (args.length === 0) super(t); else super(...args); }
    static now() { return t; }
  }
  return { FakeDate, advance(ms) { t += ms; }, set(ms) { t = ms; }, now() { return t; } };
}
function presetOf(g, p, heroes, sid, count) {
  const id = String(sid);
  return { groupId: String(g), presetId: String(p), presetKey: g + '|' + p, heroIds: heroes.slice(), heroNames: heroes.map(() => '甲'),
    soldiers: { [id]: count }, soldierDetails: [{ id, name: '盾兵', count }], presetSoldierCount: count };
}
function boot(opt, globals) {
  const o = opt || {};
  clearCreated();
  const env = makeGameEnv();
  if (o.system) env.win.System = o.system;
  else env.win.System = { 'chunks:///_virtual/sanying_proxy.ts': { SanYingProxy: { Ins: { state: 3 } } }, get(k) { return this[k] || null; } };
  if (o.proxy) env.win.cc.AllianceWarProxy = o.proxy;
  const cd = env.win.cc.CommonData.instance;
  cd.serverCurrTime = NOW; cd.maxMarchNum = (o.limit === undefined) ? 60 : o.limit; cd.curMarchNum = 0;
  cd.citySoldiersData = o.soldiers || { '11011': 900, '11013': 900 };
  env.win.cc.MapGridContent = { instance: { getGrid() { return null; } } };
  env.win.cc.director = { getScene: () => ({ name: 'slg_worldmap' }) };
  env.win.cc.Int64 = class Int64 { constructor(v) { this.v = String(v); } };
  // 兵种行：与真机 CfgSoldier.type 一致，使用 SoldierType 数字枚举（1 步 / 2 骑 / 3 弓）。
  const _soldierRows = {
    '11011': { id: 11011, type: 1, name: '步兵' },
    '11012': { id: 11012, type: 2, name: '骑兵' },
    '11013': { id: 11013, type: 3, name: '弓兵' }
  };
  const _heroRows = o.heroRows || {};
  const _cuOrig = env.win.cc.ConfigUtils;
  env.win.cc.ConfigUtils = {
    GetRawConfigById(table, id) {
      if (/soldier/i.test(String(table))) { const r = _soldierRows[String(id)]; if (r) return r; }
      if (/HeroN/i.test(String(table))) { const hr = _heroRows[String(id)]; if (hr) return hr; }
      return _cuOrig.GetRawConfigById(table, id);
    },
    GetCfgRawList(table) {
      if (/soldier/i.test(String(table))) return Object.keys(_soldierRows).map((k) => _soldierRows[k]);
      return _cuOrig.GetCfgRawList(table);
    }
  };
  const handlers = {};
  env.win.cc.MsgMgr.regMsgHandler = (key, cb) => { handlers[String(key)] = cb; };
  const ctx = bootHelper(env, (w, h) => {
    const p = h.runtime.config.profiles['900001'];
    p.rally.protocolJoin.enabled = true;
    p.rally.protocolJoin.allowedPresetKeys = o.allowed || [];
    p.rally.protocolJoin.strongestPresetKey = o.strongest || '';
    p.rally.normalJoin = { enabled: false, targetTypes: [], heroRallyHeroIds: [], presetKey: '' };
    h.runtime.rallyLocalCache = { _pid: '900001', at: Date.now(), source: 'stub', presets: o.presets || [], follows: [], followNames: {} };
    h.runtime.config.defaultProfile = p;
  }, globals);
  if (o.heroes) {
    env.win.ME = { heroSystem: { getAllHasHero: () => o.heroes,
      getHero: (id) => o.heroes.filter((x) => String(x.id) === String(id))[0] || null } };
  }
  const rt = ctx.runtime;
  Object.assign(rt, {
    searchSession: null,
    searchSessionRally: { mode: 'rally', treasureKinds: new Set(), profileId: '900001' },
    rallyProtoSeen: {}, rallyProtoRetryAt: {}, rallyProtoLastSendAt: 0, rallyProtoPresetUsedAt: {}
  });
  return { env, ctx, h: ctx.h, rt, S: ctx.h.SearchSession, handlers, prof: rt.config.profiles['900001'] };
}

console.log('\n=== L-A: 兵种归类与 步:骑:弓 = 1:1:8 ===');
{
  // 通过补队规划间接验证比例：弓兵最多，其次骑/步
  const a = boot({
    presets: [presetOf(9, 1, ['1', '2', '3'], '11011', 100)],
    strongest: '', allowed: []
  });
  const fill = a.S._rallyFillPresetListOf(a.S._rallyCfgOf(a.prof).protocolJoin, {}, 1);
  ok(fill && Array.isArray(fill.list), 'L-A1 补队规划返回列表');
  ok(fill.list.length >= 1, 'L-A1b 名额 1 时补到 1 队');
  ok(fill.list[0].soldierTotal > 0, 'L-A1c 补到的队伍带正数兵力');
  ok(fill.list[0].ratioByClass && typeof fill.list[0].ratioByClass === 'object', 'L-A1d 补队带兵种比例分类');
}

console.log('\n=== L-B: 最强队武士兵保留 ===');
{
  const P_STRONG = presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500);
  const P_OTHER = presetOf(4, 2, ['2101', '2104', '2105'], '11013', 400);
  const a = boot({ presets: [P_STRONG, P_OTHER], strongest: P_STRONG.presetKey, allowed: [P_OTHER.presetKey], soldiers: { '11013': 700 } });
  const pick = a.S._rallyPickPresetOf(a.S._rallyCfgOf(a.prof).protocolJoin);
  ok(!!pick && pick.presetKey === P_OTHER.presetKey, 'L-B1 选中非最强队');
  eq(pick.plan.sendTotal, 200, 'L-B2 出兵 = 可用 700 − 最强预留 500 = 200');
  eq(pick.plan.availTotal, 200, 'L-B3 availTotal 为扣预留后的 200');
}

console.log('\n=== L-C: 剩余名额补队 ===');
{
  const P_STRONG = presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500);
  const P_A = presetOf(4, 2, ['2101', '2104', '2105'], '11013', 400);
  const P_B = presetOf(4, 3, ['2204', '2203', '2205'], '11013', 300);
  const a = boot({ presets: [P_STRONG, P_A, P_B], strongest: P_STRONG.presetKey, allowed: [P_A.presetKey], soldiers: { '11013': 5000 },
    heroes: ['2304', '2305', '3402', '2101', '2104', '2105', '2204', '2203', '2205'].map((id) => ({ id, heroStates: 0, state: 1 })) });
  const pj = a.S._rallyCfgOf(a.prof).protocolJoin;
  const used = {}; used[P_A.presetKey] = true;
  const fill = a.S._rallyFillPresetListOf(pj, used, 2);
  eq(fill.list.length, 1, 'L-C1 名额 2、已用 1 → 补 1 队');
  eq(fill.list[0].presetKey, P_B.presetKey, 'L-C2 补的是最强队之外、未使用的 B 队');
  ok(fill.skipped.some((x) => x.reason === 'strongest-preset'), 'L-C3 最强队被跳过并留痕');
  const fill0 = a.S._rallyFillPresetListOf(pj, used, 0);
  eq(fill0.list.length, 0, 'L-C4 无名额不补');
  eq(fill0.reason, 'no-slot', 'L-C5 reason=no-slot');
}

console.log('\n=== L-FILL: 固定预设用尽后动态补队（A 预留 / B、C 固定 / 剩余 4 队）===');
{
  function lvbuMass(uid) {
    return { uid: String(uid), nodeType: 31, armyType: 77, state: 2, selfJoin: false, carry: 0, collectTime: 0, endTime: NOW + 200000,
      rallyInfo: { attacker: { x: 713, y: 188 }, defender: { x: 713, y: 188 }, maxRallyNum: 10, maxRallySoldierNum: 100000, rallyArmy: [] } };
  }
  const A = presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500);
  const B = presetOf(4, 2, ['2101', '2104', '2105'], '11013', 400);
  const C = presetOf(4, 3, ['2204', '2203', '2205'], '11013', 400);
  const dynHeroes = [];
  const heroRows = {};
  for (let i = 0; i < 12; i++) {
    const hid = String(3101 + i);
    const st = (i % 3) + 1;
    dynHeroes.push({ id: hid, battlePower: 9000 - i, heroStates: 0, state: 1 });
    heroRows[hid] = { id: hid, soldierType: st, troopsId: String(11010 + st) };
  }
  const heroes = [
    ...A.heroIds.map((id, i) => ({ id, battlePower: 8000 - i, heroStates: 0, state: 1 })),
    ...B.heroIds.map((id, i) => ({ id, battlePower: 7000 - i, heroStates: 0, state: 1 })),
    ...C.heroIds.map((id, i) => ({ id, battlePower: 6000 - i, heroStates: 0, state: 1 })),
    ...dynHeroes
  ];
  const masses = [];
  for (let i = 0; i < 7; i++) masses.push(lvbuMass('79000000000100' + i));
  const a = boot({
    presets: [A, B, C], strongest: A.presetKey, allowed: [B.presetKey, C.presetKey], limit: 6, heroes, heroRows,
    soldiers: { '11011': 50000, '11012': 50000, '11013': 50000 },
    proxy: { massDatas: masses, isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } }
  });
  a.S.rallyFormationCapacityExport = () => ({ cap: 1000, via: 'test-cap1000', parts: { initialTroopCapacity: 1000 } });
  const cd = a.env.win.cc.CommonData.instance;
  const sentPackets = [];
  const markSentBusy = (pkt) => {
    (pkt.heroes || []).forEach((hid) => { const h = heroes.find((x) => String(x.id) === String(hid)); if (h) { h.heroStates = 1; h.state = 2; } });
  };
  const sendOne = () => {
    a.rt.rallyProtoLastSendAt = 0;
    const r = a.S._protoMaybeSend(null, a.S._protoCandidatesFromProxy(a.env.win.cc.AllianceWarProxy, null), {});
    const pkts = a.env.sentPackets.filter((p) => p.key === 411);
    if (r.sent > 0 && pkts.length > sentPackets.length) {
      const np = pkts[pkts.length - 1].pkt;
      sentPackets.push(np);
      markSentBusy(np);
      cd.curMarchNum = sentPackets.length;
    }
    return r;
  };
  for (let i = 0; i < 6; i++) sendOne();
  eq(sentPackets.length, 6, 'L-FILL1 队列上限 6：B、C 两固定队 + 4 动态队全部发出');
  eq(JSON.stringify(sentPackets[0].heroes), JSON.stringify(B.heroIds), 'L-FILL2 第 1 队用固定预设 B');
  eq(JSON.stringify(sentPackets[1].heroes), JSON.stringify(C.heroIds), 'L-FILL3 第 2 队用固定预设 C');
  const dynPkts = sentPackets.slice(2);
  const usedDynHeroes = [];
  const allDynDistinct = new Set();
  let allDynUsesDynPool = true;
  let allDynExcludesFixed = true;
  let allSoldierTotals = true;
  let allRatio = true;
  let allOneTypeEach = true;
  const fixedHeroSet = new Set([...A.heroIds, ...B.heroIds, ...C.heroIds].map(String));
  dynPkts.forEach((p) => {
    const teamTypes = [];
    (p.heroes || []).forEach((hid) => {
      usedDynHeroes.push(String(hid)); allDynDistinct.add(String(hid));
      if (!dynHeroes.some((h) => h.id === String(hid))) allDynUsesDynPool = false;
      if (fixedHeroSet.has(String(hid))) allDynExcludesFixed = false;
      teamTypes.push(Number((heroRows[String(hid)] || {}).soldierType));
    });
    teamTypes.sort((x, y) => x - y);
    if (teamTypes.join(',') !== '1,2,3') allOneTypeEach = false;
    const sm = p.soldiers || {};
    let tot = 0; Object.keys(sm).forEach((k) => { tot += Number(sm[k]) || 0; });
    if (tot !== 1000) allSoldierTotals = false;
    if ((Number(sm['11011']) || 0) !== 100 || (Number(sm['11012']) || 0) !== 100 || (Number(sm['11013']) || 0) !== 800) allRatio = false;
  });
  eq(dynPkts.length, 4, 'L-FILL4 剩余 4 队全部动态生成');
  eq(usedDynHeroes.length, 12, 'L-FILL5 4 支动态队共使用 12 名武将');
  eq(allDynDistinct.size, 12, 'L-FILL6 动态队之间武将不重复');
  ok(allDynUsesDynPool, 'L-FILL7 动态队武将全部来自空闲武将池');
  ok(allDynExcludesFixed, 'L-FILL8 动态队不占用最强 A / 固定 B、C 的武将');
  ok(allOneTypeEach, 'L-FILL8b 每支动态队严格 soldierType 1/2/3 各 1 名（步/骑/弓）');
  ok(allSoldierTotals, 'L-FILL9 每支动态队出征人数 = 带兵上限 1000（补满）');
  ok(allRatio, 'L-FILL10 每支动态队按 步:骑:弓 = 1:1:8（100/100/800）');
  const r7 = sendOne();
  eq(r7.sent, 0, 'L-FILL11 队列满（6/6）后不再发第 7 队');
  ok(a.ctx.findLogs('rally/join-plan').some((l) => (l.fields || {}).dynamic === true && (l.fields || {}).presetKey === 'dynamic'),
    'L-FILL12 动态队 rally/join-plan 标 dynamic=true / presetKey=dynamic');

  // 比例凑不齐时只要有兵就把总数补满（capacity=1000，可用兵 300+300+100=700 → 全带 700）。
  const D2 = { groupId: '5', presetId: '1', presetKey: '5|1', heroIds: ['3901', '3902', '3903'], heroNames: ['甲', '乙', '丙'], soldiers: {}, soldierDetails: [], presetSoldierCount: 0 };
  const h2 = ['3901', '3902', '3903'].map((id, i) => ({ id, battlePower: 100 + i, heroStates: 0, state: 1 }));
  const hr2 = { '3901': { id: '3901', soldierType: 1 }, '3902': { id: '3902', soldierType: 2 }, '3903': { id: '3903', soldierType: 3 } };
  const b = boot({
    presets: [], strongest: '', allowed: [], limit: 6, heroes: h2, heroRows: hr2,
    soldiers: { '11011': 300, '11012': 300, '11013': 100 },
    proxy: { massDatas: [lvbuMass('790000000002001')], isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } }
  });
  b.S.rallyFormationCapacityExport = () => ({ cap: 1000, via: 'test-cap1000', parts: { initialTroopCapacity: 1000 } });
  b.rt.rallyProtoLastSendAt = 0;
  const rb = b.S._protoMaybeSend(null, b.S._protoCandidatesFromProxy(b.env.win.cc.AllianceWarProxy, null), {});
  const bpkts = b.env.sentPackets.filter((p) => p.key === 411);
  eq(rb.sent, 1, 'L-FILL13 无预设配置时也可动态补 1 队');
  const bsm = (bpkts[0] && bpkts[0].pkt && bpkts[0].pkt.soldiers) || {};
  eq((Number(bsm['11011']) || 0), 300, 'L-FILL14 步 300 全带');
  eq((Number(bsm['11012']) || 0), 300, 'L-FILL15 骑 300 全带');
  eq((Number(bsm['11013']) || 0), 100, 'L-FILL16 弓 100 全带');
  eq(Object.values(bsm).reduce((x, y) => x + (Number(y) || 0), 0), 700, 'L-FILL17 比例凑不齐时把可用人数补满（700）');

  // 连续动态队共用士兵账本：可用 900、每队上限 500 → 第 1 队 500、第 2 队 400，合计不超 900；武将与士兵都不重复。
  const h3 = [];
  const hr3 = {};
  for (let i = 0; i < 6; i++) {
    const hid = String(3901 + i);
    h3.push({ id: hid, battlePower: 1000 - i, heroStates: 0, state: 1 });
    hr3[hid] = { id: hid, soldierType: (i % 3) + 1 };
  }
  const c = boot({
    presets: [], strongest: '', allowed: [], limit: 6, heroes: h3, heroRows: hr3,
    soldiers: { '11011': 300, '11012': 300, '11013': 300 },
    proxy: { massDatas: [lvbuMass('790000000003001'), lvbuMass('790000000003002')], isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } }
  });
  c.S.rallyFormationCapacityExport = () => ({ cap: 500, via: 'test-cap500', parts: { initialTroopCapacity: 500 } });
  const cSent = [];
  for (let i = 0; i < 2; i++) {
    c.rt.rallyProtoLastSendAt = 0;
    const rr = c.S._protoMaybeSend(null, c.S._protoCandidatesFromProxy(c.env.win.cc.AllianceWarProxy, null), {});
    const pk = c.env.sentPackets.filter((x) => x.key === 411);
    if (rr.sent > 0 && pk.length > cSent.length) {
      const p0 = pk[pk.length - 1].pkt;
      cSent.push(p0);
      (p0.heroes || []).forEach((hid) => { const h = h3.find((x) => String(x.id) === String(hid)); if (h) { h.heroStates = 1; h.state = 2; } });
    }
  }
  const sumMap = (m) => Object.keys(m || {}).reduce((a, k) => a + (Number(m[k]) || 0), 0);
  eq(cSent.length, 2, 'L-FILL18 两轮各补 1 支动态队');
  eq(sumMap(cSent[0].soldiers), 500, 'L-FILL19 第 1 支动态队按上限 500 出兵');
  eq(sumMap(cSent[1].soldiers), 400, 'L-FILL20 第 2 支动态队只用剩余 400（士兵账本防超用）');
  eq(sumMap(cSent[0].soldiers) + sumMap(cSent[1].soldiers), 900, 'L-FILL21 两队合计不超可用 900');
  const hUsed = [...cSent[0].heroes, ...cSent[1].heroes].map(String);
  eq(new Set(hUsed).size, 6, 'L-FILL22 两轮动态队武将互不重复');
  const typesOf = (ids) => ids.map((id) => Number((hr3[String(id)] || {}).soldierType)).sort((x, y) => x - y).join(',');
  eq(typesOf(cSent[0].heroes) + '|' + typesOf(cSent[1].heroes), '1,2,3|1,2,3', 'L-FILL23 两轮动态队也都是步/骑/弓各一名');

  // 缺兵种（没有 soldierType=3）：仍补满 3 人，用其他兵种按战力补位。
  const h4 = [
    { id: '3951', battlePower: 500, heroStates: 0, state: 1 },
    { id: '3952', battlePower: 400, heroStates: 0, state: 1 },
    { id: '3953', battlePower: 300, heroStates: 0, state: 1 },
    { id: '3954', battlePower: 200, heroStates: 0, state: 1 }
  ];
  const hr4 = { '3951': { id: '3951', soldierType: 1 }, '3952': { id: '3952', soldierType: 2 }, '3953': { id: '3953', soldierType: 1 }, '3954': { id: '3954', soldierType: 2 } };
  const d = boot({
    presets: [], strongest: '', allowed: [], limit: 6, heroes: h4, heroRows: hr4,
    soldiers: { '11011': 500, '11012': 500, '11013': 500 },
    proxy: { massDatas: [lvbuMass('790000000004001')], isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } }
  });
  d.S.rallyFormationCapacityExport = () => ({ cap: 1000, via: 'test-cap1000', parts: { initialTroopCapacity: 1000 } });
  d.rt.rallyProtoLastSendAt = 0;
  const rd = d.S._protoMaybeSend(null, d.S._protoCandidatesFromProxy(d.env.win.cc.AllianceWarProxy, null), {});
  const dpkt = d.env.sentPackets.filter((p) => p.key === 411).pop();
  eq(rd.sent, 1, 'L-FILL24 缺兵种时仍可动态补 1 队');
  const dHeroes = (dpkt && dpkt.pkt && dpkt.pkt.heroes) || [];
  eq(dHeroes.length, 3, 'L-FILL25 缺兵种也补满 3 名武将');
  eq(JSON.stringify(dHeroes.slice().sort()), JSON.stringify(['3951', '3952', '3953']), 'L-FILL26 先各兵种最优，再用剩余战力最高的其他兵种补足（FILL24-26）');
}

console.log('\n=== L-ARR: 自动参与吕布集结：到达时间晚于活动结束时间不再加入 ===');
{
  const P = presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500);
  const heroes = ['2304', '2305', '3402'].map((id) => ({ id, battlePower: 5000, heroStates: 0, state: 1 }));
  const END = NOW + 300000;
  const sys = { 'chunks:///_virtual/MapDataManager.ts': { MapDataManager: { instance: { allianceBossData: {
    activing: true, readying: false, activityStartTime: NOW - 1000, activityEndTime: END, x: 713, y: 188
  } } } } };
  sys.get = (k) => sys[k];
  const lvMass = (uid, arriveAt) => ({
    uid: String(uid), nodeType: 31, armyType: 77, state: 2, selfJoin: false, carry: 0, collectTime: 0,
    startTime: NOW - 1000, endTime: NOW + 60000, arriveTime: arriveAt,
    rallyInfo: { attacker: { x: 713, y: 188 }, defender: { x: 713, y: 188 }, maxRallyNum: 10, maxRallySoldierNum: 1000000, rallyArmy: [] }
  });
  const mk = (masses) => boot({
    presets: [P], strongest: '', allowed: [P.presetKey], soldiers: { '11013': 2000 }, heroes, system: sys,
    proxy: { massDatas: masses, isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } }
  });
  const a = mk([lvMass('7700000000090001', END + 1000), lvMass('7700000000090002', END - 1000)]);
  const cands = a.S._protoCandidatesFromProxy(a.env.win.cc.AllianceWarProxy, null);
  eq(cands.length, 2, 'L-ARR1 两条候选都保留（不按到达时间直接丢候选）');
  const over = cands.filter((c) => String(c.uid).endsWith('90001'))[0] || {};
  const within = cands.filter((c) => String(c.uid).endsWith('90002'))[0] || {};
  eq(over.arriveAt, END + 1000, 'L-ARR2 候选带官方到达时间 arriveAt');
  eq(over.lvbuActivityEndAt, END, 'L-ARR3 候选带 SanYing 活动结束时间 activityEndTime');
  a.rt.rallyProtoLastSendAt = 0;
  const r = a.S._protoMaybeSend(null, cands, {});
  eq(r.sent, 1, 'L-ARR4 只发送到达时间早于活动结束的候选');
  const pkts = a.env.sentPackets.filter((x) => x.key === 411);
  eq(pkts.length, 1, 'L-ARR5 实际只发 1 个加入包');
  eq(String(pkts[0] && pkts[0].pkt && pkts[0].pkt.rallyId && (pkts[0].pkt.rallyId.v || pkts[0].pkt.rallyId)), '7700000000090002',
    'L-ARR6 发包目标是到达时间未超结束的候选');
  const skips = a.ctx.findLogs('rally/proto-skip').filter((l) => l.fields && l.fields.reason === 'lvbu-arrival-after-end');
  eq(skips.length, 1, 'L-ARR7 超结束候选记 lvbu-arrival-after-end 跳过日志');
  eq(skips[0] && skips[0].fields.arriveOverMs, 1000, 'L-ARR8 跳过日志带超出毫秒 arriveOverMs=1000');
  const mlog = a.ctx.findLogs('rally/proto-match').pop();
  eq(mlog && mlog.fields.arriveAt, END - 1000, 'L-ARR9 proto-match 日志带 arriveAt');
  eq(within.arriveAt, END - 1000, 'L-ARR10 达标候选 arriveAt 正确');

  // 只有到达时间超过结束时间的目标 → 一个包都不发
  const b = mk([lvMass('7700000000090003', END + 1)]);
  const bc = b.S._protoCandidatesFromProxy(b.env.win.cc.AllianceWarProxy, null);
  b.rt.rallyProtoLastSendAt = 0;
  const rb = b.S._protoMaybeSend(null, bc, {});
  eq(rb.sent, 0, 'L-ARR11 只剩到达超时的吕布目标时不发送');
  eq(b.env.sentPackets.filter((x) => x.key === 411).length, 0, 'L-ARR12 没有加入包发出');
  eq(b.ctx.findLogs('rally/proto-skip').filter((l) => l.fields && l.fields.reason === 'lvbu-arrival-after-end').length, 1,
    'L-ARR13 超时目标跳过热路径留痕');
  // 整秒截断：结束时间带毫秒（END+834）→ 阈值 END 整秒；到达 END+500 应拦（不截断会放行）
  const sysMs = { 'chunks:///_virtual/MapDataManager.ts': { MapDataManager: { instance: { allianceBossData: {
    activing: true, readying: false, activityStartTime: NOW - 1000, activityEndTime: END + 834, x: 713, y: 188
  } } } } };
  sysMs.get = (k) => sysMs[k];
  const aMs = boot({ presets: [P], strongest: '', allowed: [P.presetKey], soldiers: { '11013': 2000 }, heroes, system: sysMs,
    proxy: { massDatas: [lvMass('7700000000090004', END + 500)], isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } } });
  aMs.rt.rallyProtoLastSendAt = 0;
  const rMs = aMs.S._protoMaybeSend(null, aMs.S._protoCandidatesFromProxy(aMs.env.win.cc.AllianceWarProxy, null), {});
  eq(rMs.sent, 0, 'L-ARR14 结束时间截掉毫秒：到达 END+500ms > END 整秒 → 不加入');
}

console.log('\n=== L-D: 兵种比例（弓优先，不超预设兵种与容量）===');
{
  const a = boot({});
  const ratio = a.S._rallySoldierMapByRatio(
    { '11011': 1000, '11012': 1000, '11013': 1000 }, 1000,
    { infantry: 1, cavalry: 1, archer: 8 },
    { '11011': 500, '11012': 500, '11013': 500 }
  );
  ok(ratio && ratio.total === 1000, 'L-D1 比例分配总量 = 容量 1000');
  ok((ratio.byClass.archer || 0) > 0, 'L-D2a 弓兵被识别并至少分配一部分（' + JSON.stringify(ratio.byClass) + '）');
  ok((ratio.byClass.archer || 0) >= (ratio.byClass.cavalry || 0) && (ratio.byClass.cavalry || 0) >= (ratio.byClass.infantry || 0), 'L-D2b 弓 ≥ 骑 ≥ 步');
  const noArcher = a.S._rallySoldierMapByRatio(
    { '11011': 500, '11012': 500 }, 1000,
    { infantry: 1, cavalry: 1, archer: 8 },
    { '11011': 500, '11012': 500 }
  );
  ok(noArcher && noArcher.total === 1000, 'L-D3 无弓兵时用其他兵种补满');
  const allowedOnly = a.S._rallySoldierMapByRatio(
    { '11011': 1000, '11013': 1000 }, 500,
    { infantry: 1, cavalry: 1, archer: 8 },
    { '11011': 500 }
  );
  eq(allowedOnly && Object.keys(allowedOnly.map).join(','), '11011', 'L-D4 只发预设里存在的兵种');
}

console.log('\n=== L-F: 已发起后队列占用与名额释放 ===');
{
  const a = boot({ presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)], strongest: '4|1', allowed: [], limit: 2 });
  a.prof.rally.protocolJoin.autoLaunchStrongest = true;
  a.rt.rallyMarchQueue = { used: 0, limit: 2, remain: 2 };
  eq(a.S._ownRallySlotStateOf().active, false, 'L-F1 初始己方名额空闲');
  a.S._lvbuLaunchState().ownRallyActive = true;
  a.S._lvbuLaunchState().ownRallyLaunchAt = Date.now();
  const q = a.S._rallyMarchQueueOf();
  eq(q.localOwnHold, 0, 'L-F2 己方集结为独立名额，不占系统队列');
  eq(q.remain, 2, 'L-F3 系统队列 remain 不因己方发起扣减（2 保持 2）');
  a.env.win.cc.CommonData.instance.curMarchNum = 1;
  a.env.win.cc.MapArmyManager = { armyDatas: [{ heros: ['2304'] }] };
  const qUsed = a.S._rallyMarchQueueOf();
  eq(qUsed.used, 1, 'L-F4 官方 used 原样返回（不被己方名额改写）');
  eq(qUsed.remain, 1, 'L-F4b 官方 used=1 时 remain=1');
  a.env.win.cc.MapArmyManager = undefined;
  a.env.win.cc.CommonData.instance.curMarchNum = 0;
  a.S._lvbuLaunchState().ownRallyActive = false;
  eq(a.S._rallyMarchQueueOf().localOwnHold, 0, 'L-F5 名额释放后仍不占系统队列');
}

console.log('\n=== L-E: 发起集结门槛 ===');
{
  const a = boot({ presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)], strongest: '4|1', allowed: [] });
  const off = a.S._protoLvbuLaunchMaybe(null, { source: 'l-e' });
  eq(off.sent, false, 'L-E1 未开启自动发起 → 不发');
  eq(off.skip, 'manual-launch', 'L-E2 未开启时走人工发起（skip=manual-launch）');
  a.prof.rally.protocolJoin.autoLaunchStrongest = true;
  const on = a.S._protoLvbuLaunchMaybe(null, { source: 'l-e' });
  eq(on.autoLaunchEnabled, true, 'L-E3 开启后进入发起流程');
  eq(on.sent, false, 'L-E4 无 Boss 坐标/时间参数时不冒险发送');
  ok(['time-meta-unresolved', 'boss-coords-unavailable'].indexOf(on.skip) !== -1, 'L-E5 缺关键参数时明确跳过（' + on.skip + '）');
  a.prof.rally.protocolJoin.weakPeriodEnabled = true;
  const weak = a.S._protoLvbuLaunchMaybe(null, { source: 'l-e-weak' });
  ok(['weak-unknown', 'time-meta-unresolved', 'boss-coords-unavailable'].indexOf(weak.skip) !== -1, 'L-E6 虚弱期开启但不可读时不猜（' + weak.skip + '）');
}

console.log('\n=== L-G: 己方发起完全由设置决定（autoLaunchStrongest / protocolJoin.enabled）===');
{
  // Boss 节点 + 配置都齐：这时候发不发只取决于两个开关。
  function bootLaunch(opt) {
    const a = boot({ presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)], strongest: '4|1', allowed: [] });
    a.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 12, bossY: 34 } } };
    a.env.win.cc.MapGridContent = { instance: { getGrid() { return { occupyData: { metaId: '100507', rallyTime: '301|302', nodeType: 31 } }; } } };
    const cu = a.env.win.cc.ConfigUtils;
    a.env.win.cc.ConfigUtils = {
      GetRawConfigById(table, id) { if (String(id) === '100507') return { id: 100507, rallyTime: '301|302', time: 5 }; return cu.GetRawConfigById(table, id); },
      GetCfgRawList(t) { return cu.GetCfgRawList(t); }
    };
    a.prof.rally.protocolJoin.autoLaunchStrongest = (opt.auto === true);
    a.prof.rally.protocolJoin.enabled = (opt.proto !== false);
    a.S._lvbuLaunchState().lastSendAt = 0;
    a.S._lvbuLaunchState().skipLogged = {};
    return a;
  }
  const setouts = (a) => a.env.sentPackets.filter((p) => p.key === 411).length;

  const off = bootLaunch({ auto: false });
  const rOff = off.S._protoLvbuLaunchMaybe(null, { source: 'l-g-off' });
  eq([rOff.sent, rOff.skip].join('/'), 'false/manual-launch', 'L-G1 autoLaunchStrongest=关 → 不发起（skip=manual-launch）');
  eq(setouts(off), 0, 'L-G2 关时不发任何出征包');

  const on = bootLaunch({ auto: true });
  const rOn = on.S._protoLvbuLaunchMaybe(null, { source: 'l-g-on' });
  eq([rOn.sent, rOn.skip].join('/'), 'true/', 'L-G3 autoLaunchStrongest=开且参数齐全 → 发起');
  eq(setouts(on), 1, 'L-G4 开时恰好发 1 个出征包');
  eq(rOn.timeMetaId, '301', 'L-G5 timeMetaId 取 Boss 节点 rallyTime 首段');
  eq(rOn.timeMetaVia, 'MapGridContent.getGrid.occupyData.rallyTime', 'L-G6 记录 timeMetaId 来源');

  // 系统行军队列 6/6 满：己方集结独立，不应被 march-queue-full 拦截。
  const full = bootLaunch({ auto: true });
  full.env.win.cc.CommonData.instance.maxMarchNum = 6;
  full.env.win.cc.CommonData.instance.curMarchNum = 6;
  const rFull = full.S._protoLvbuLaunchMaybe(null, { source: 'l-g-full-queue' });
  eq([rFull.sent, rFull.skip].join('/'), 'true/', 'L-G21 系统行军队列满时仍发起己方独立集结');
  eq(rFull.queueRemain, 0, 'L-G22 日志仍记录系统队列余位为 0');
  eq(setouts(full), 1, 'L-G23 队列满时仍恰好发 1 个己方出征包');

  // protocolJoin.enabled=false 时即使 autoLaunchStrongest=true 也不发起。
  const gated = bootLaunch({ auto: true, proto: false });
  const rGated = gated.S._protoLvbuLaunchMaybe(null, { source: 'l-g-gated' });
  eq([rGated.sent, rGated.skip].join('/'), 'false/lvbu-disabled', 'L-G7 protocolJoin.enabled=关 → 即使 autoLaunchStrongest=开也不发起');
  eq(setouts(gated), 0, 'L-G8 总开关关闭时 0 个出征包');

  // timeMetaId 读不到：保留「不发」，但探针日志要给出来源排查字段。
  const noMeta = bootLaunch({ auto: true });
  noMeta.env.win.cc.MapGridContent = { instance: { getGrid() { return { occupyData: {} }; } } };
  noMeta.env.win.cc.ConfigUtils = { GetRawConfigById() { return null; }, GetCfgRawList() { return []; } };
  noMeta.ctx.clearLogs();
  const rNoMeta = noMeta.S._protoLvbuLaunchMaybe(null, { source: 'l-g-nometa' });
  eq([rNoMeta.sent, rNoMeta.skip].join('/'), 'false/time-meta-unresolved', 'L-G9 timeMetaId 不可解析 → 不发（保守）');
  eq(setouts(noMeta), 0, 'L-G10 不可解析时 0 个出征包');
  const probeLog = noMeta.ctx.findLogs('rally/lvbu-launch-probe').pop() || {};
  const pf = probeLog.fields || {};
  eq(pf.skip, 'time-meta-unresolved', 'L-G11 探针日志记 skip=time-meta-unresolved');
  ['bossX', 'bossY', 'nodeVia', 'metaIdVia', 'rallyTimeRaw', 'configIds', 'timeMetaId', 'timeMetaVia',
    'cfgAllianceWarVia', 'cfgAllianceWarFound', 'cfgTimeMin'].forEach((k) => {
    ok(Object.prototype.hasOwnProperty.call(pf, k), 'L-G12 探针日志含排查字段 ' + k);
  });
  eq(String(pf.bossX) + ',' + String(pf.bossY), '12,34', 'L-G13 探针记录已读到的 Boss 坐标');
  eq(pf.timeMetaId, '', 'L-G14 探针记录 timeMetaId 为空（不是硬编码时间值）');
  ok(Array.isArray(pf.timeSourcesTried) && pf.timeSourcesTried.length > 0, 'L-G15 探针列出尝试过的时间来源');
  eq(pf.timeSourcesTried.every((x) => x.hit === false), true, 'L-G16 每个来源都记了未命中（可据此定位）');
  // 跳过原因也必须落一条可检索的日志（不能只有节流的探针日志）。
  const reasonLog = noMeta.ctx.findLogs('rally/lvbu-launch-reason').pop() || {};
  const rf = reasonLog.fields || {};
  eq(rf.skip, 'time-meta-unresolved', 'L-G17 rally/lvbu-launch-reason 记 skip=time-meta-unresolved');
  ok(Array.isArray(rf.timeSourcesTried) && rf.timeSourcesTried.length > 0, 'L-G18 原因日志同样带 timeSourcesTried');
  ['bossX', 'bossY', 'nodeVia', 'metaIdVia', 'rallyTimeRaw', 'cfgAllianceWarVia', 'cfgTimeMin'].forEach((k) => {
    ok(Object.prototype.hasOwnProperty.call(rf, k), 'L-G19 原因日志含排查字段 ' + k);
  });
  eq(rf.autoLaunch, true, 'L-G20 原因日志标明是自动发起路径（不是被开关拦下）');
}


console.log('\n=== L-W: 虚弱期探针（SanYingProxy 数据源 / 窗口状态）===');
{
  const stageWith = (buffTypes) => ({
    startTime: NOW - 1000, endTime: NOW + 60000,
    buff: buffTypes.map((bt, i) => ({ buff: bt, startTime: NOW - 2000 + i * 1000, endTime: NOW + 60000 - i * 1000 }))
  });
  function sysOf(inst, boss) {
    const sys = {};
    if (inst) sys['chunks:///_virtual/sanying_proxy.ts'] = { SanYingProxy: { Ins: inst } };
    sys['chunks:///_virtual/MapDataManager.ts'] = { MapDataManager: { instance: { allianceBossData: boss || { activing: true, readying: false, activityStartTime: NOW - 1000, activityEndTime: NOW + 3600000, x: 713, y: 188 } } } };
    sys.get = (k) => sys[k];
    return sys;
  }
  // 方便按用例拼装：直接传 bufferData 对象
  function probe(inst, boss) {
    const a = boot({ system: sysOf(inst, boss) });
    return { a, p: a.S._weakPeriodProbeOf() };
  }

  const cur1 = stageWith([1, 2]);
  const bd1 = { buffTypeList: [2], buffList: [cur1], getCurBuffStageItem() { return cur1; } };
  const r1 = probe({ state: 3, activiyType: 2, readyOrOpen: true, stageEndTime: NOW + 3600000, coolendTime: 0, bufferData: bd1 });
  eq(r1.p.found, true, 'L-W1 state=ACTIVING 且当前阶段含 SURGE(2) → 虚弱期可读');
  eq(r1.p.via, 'sanying-buffer:cur', 'L-W2 via=sanying-buffer:cur（数据源读取）');
  eq(r1.p.remainSec, 59, 'L-W3 remainSec = 当前 SURGE 子 buff endTime − serverNow（59s）');
  eq(r1.p.state, 3, 'L-W4 state=3');
  eq(r1.p.stateName, 'ACTIVING', 'L-W5 stateName=ACTIVING');
  eq(r1.p.buffTypes.join(','), '1,2', 'L-W6 带出当前阶段 buff 列表');
  eq(r1.p.activeBuffTypes.join(','), '1,2', 'L-W6b 带出当前时间命中的子 buff 列表');
  eq(r1.p.weakBasis, 'buff-surge', 'L-W7 weakBasis=buff-surge');
  const lw = (r1.a.ctx.findLogs('rally/weak-probe').pop() || {}).fields || {};
  ['found', 'remainSec', 'via', 'state', 'stateName', 'activiyType', 'stageEndTime', 'stageCount', 'buffTypeList', 'weakBasis', 'activeBuffTypes'].forEach((k) => {
    ok(Object.prototype.hasOwnProperty.call(lw, k), 'L-W8 rally/weak-probe 日志含字段 ' + k);
  });

  // L-W19：同一阶段同时含 DAMPEN(1)+SURGE(2) 时按子 buff 自身时间窗判定，不能阶段一开始就放行。
  const curPhase = {
    startTime: NOW - 1000, endTime: NOW + 60000,
    buff: [
      { buff: 1, startTime: NOW - 1000, endTime: NOW + 30000 },
      { buff: 2, startTime: NOW + 30000, endTime: NOW + 60000 }
    ]
  };
  const rp1 = probe({ state: 3, activiyType: 2, readyOrOpen: true, stageEndTime: NOW + 3600000, coolendTime: 0,
    bufferData: { buffTypeList: [2], buffList: [curPhase], getCurBuffStageItem() { return curPhase; } } });
  eq(rp1.p.found, false, 'L-W19 阶段内仅 DAMPEN 子 buff 激活 → 不算虚弱期');
  eq(rp1.p.activeBuffTypes.join(','), '1', 'L-W20 activeBuffTypes 只含当前子窗的 DAMPEN(1)');
  eq(rp1.p.weakBasis, 'buff-type-1', 'L-W21 weakBasis 按当前激活子 buff 标注 buff-type-1');
  eq(rp1.p.via, 'sanying-buffer:cur:not-surge', 'L-W22 via 标注 not-surge');
  eq(rp1.p.remainSec, 60, 'L-W23 未到虚弱子窗时仍可给出阶段剩余秒数作诊断');
  rp1.a.env.win.cc.CommonData.instance.serverCurrTime = NOW + 30000;
  const rpGrace = rp1.a.S._weakPeriodProbeOf();
  eq(rpGrace.found, false, 'L-W24 SURGE 子 buff startTime 先加 1 秒保险，刚到点仍不放行');
  eq(rpGrace.via, 'sanying-buffer:cur:grace', 'L-W24b 1 秒保险窗口 via=sanying-buffer:cur:grace');
  eq(rpGrace.weakBasis, 'surge-grace', 'L-W24c 1 秒保险窗口 weakBasis=surge-grace');
  rp1.a.env.win.cc.CommonData.instance.serverCurrTime = NOW + 31000;
  const rp2 = rp1.a.S._weakPeriodProbeOf();
  eq(rp2.found, true, 'L-W24d 超过 startTime+1s 后 → 虚弱期可读');
  eq(rp2.via, 'sanying-buffer:cur', 'L-W25 进入子窗后 via=sanying-buffer:cur');
  eq(rp2.buffTypes.join(','), '1,2', 'L-W26 阶段完整 buff 列表仍带出 1,2');
  eq(rp2.activeBuffTypes.join(','), '2', 'L-W27 activeBuffTypes 只含当前子窗的 SURGE(2)');
  eq(rp2.remainSec, 29, 'L-W28 remainSec = SURGE 子 buff endTime − serverNow（29s）');
  eq(rp2.startMs, NOW + 31000, 'L-W29 startMs = SURGE 子 buff startTime + 1000ms');
  eq(rp2.endMs, NOW + 60000, 'L-W30 endMs = SURGE 子 buff endTime');
  eq(rp2.weakBasis, 'buff-surge', 'L-W31 超过 1 秒保险后 weakBasis=buff-surge');

  const cur2 = stageWith([1]); // 只有减伤阶段
  const r2 = probe({ state: 3, activiyType: 2, readyOrOpen: true, stageEndTime: NOW + 3600000, coolendTime: 0,
    bufferData: { buffTypeList: [2], buffList: [cur2], getCurBuffStageItem() { return cur2; } } });
  eq(r2.p.found, false, 'L-W9 当前阶段只有 DAMPEN(1) → 不算虚弱期');
  eq(r2.p.via, 'sanying-buffer:cur:not-surge', 'L-W10 via 标注 not-surge');
  eq(r2.p.remainSec, 60, 'L-W11 仍给出当前阶段剩余秒数（供对照）');

  // SURGE 子 buff 缺 startTime/endTime：不猜激活、不放行（避免活动一开始就误判虚弱期）。
  const curNoTime = { startTime: NOW - 1000, endTime: NOW + 60000, buff: [{ buff: 2 }] };
  const rNoTime = probe({ state: 3, activiyType: 2, readyOrOpen: true, stageEndTime: NOW + 3600000, coolendTime: 0,
    bufferData: { buffTypeList: [2], buffList: [curNoTime], getCurBuffStageItem() { return curNoTime; } } });
  eq(rNoTime.p.found, false, 'L-W32 SURGE 子 buff 缺时间字段 → 不放行');
  eq(rNoTime.p.via, 'sanying-buffer:cur:surge-time-missing', 'L-W32b 标记 surge-time-missing');
  eq(rNoTime.p.weakBasis, 'surge-time-missing', 'L-W32c weakBasis=surge-time-missing');

  const cur3 = stageWith([2]);
  const r3 = probe({ state: 2, activiyType: 2, readyOrOpen: true, stageEndTime: NOW + 3600000, coolendTime: 0,
    bufferData: { buffTypeList: [2], buffList: [cur3], getCurBuffStageItem() { return cur3; } } });
  eq(r3.p.found, false, 'L-W12 state=READY 时不算虚弱期');
  eq(r3.p.via, 'sanying-state:READY', 'L-W13 via=sanying-state:READY');

  const r4 = probe(null);
  eq(r4.p.found, false, 'L-W14 无 SanYingProxy 模块时不猜（found=false）');
  eq(r4.p.via, 'none', 'L-W15 via=none');

  // 窗口状态（MapDataManager.allianceBossData）→ 由 launch probe 输出
  const boss = { activing: true, readying: false, activityStartTime: NOW - 1000, activityEndTime: NOW + 3600000, x: 713, y: 188 };
  const aBoss = boot({ system: sysOf(null, boss) });
  aBoss.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 713, bossY: 188 } } };
  const pb = aBoss.S._protoLvbuLaunchProbe('test-boss-window');
  eq(pb.bossActiving, true, 'L-W16 allianceBossData.activing 读入探针');
  eq(pb.bossReadying, false, 'L-W17 allianceBossData.readying 读入探针');
  eq(pb.activityEndTime, NOW + 3600000, 'L-W18 activityEndTime 读入探针');
}

console.log('\n=== WK: 虚弱期探针收紧（PD-06 / WK-1～WK-12）===');
{
  const stageOf = (buffTypes) => {
    const st = { startTime: NOW - 1000, endTime: NOW + 60000 };
    if (buffTypes !== null) st.buff = buffTypes.map((bt) => ({ buff: bt, startTime: NOW - 1000, endTime: NOW + 60000 }));
    return st;
  };
  function sysOf2(inst) {
    const sys = {};
    if (inst) sys['chunks:///_virtual/sanying_proxy.ts'] = { SanYingProxy: { Ins: inst } };
    sys['chunks:///_virtual/MapDataManager.ts'] = { MapDataManager: { instance: { allianceBossData: { activing: true, readying: false, activityStartTime: NOW - 1000, activityEndTime: NOW + 3600000, x: 713, y: 188 } } } };
    sys.get = (k) => sys[k];
    return sys;
  }
  // inst(over)：state / 当前阶段 buff 列表（null 表示阶段上没有 buff 字段）
  function probeOf(over, opt) {
    const o = opt || {};
    const cur = stageOf(over.buffTypes === undefined ? [1, 2] : over.buffTypes);
    const inst = Object.assign({
      state: 3, activiyType: 2, readyOrOpen: true, stageEndTime: NOW + 3600000, coolendTime: 0, subscribeTime: 0,
      bufferData: { buffTypeList: [2], buffList: [cur], getCurBuffStageItem() { return cur; } }
    }, over.inst || {});
    if (o.noInst) delete inst.bufferData;
    const a = boot({ system: o.noProxy ? sysOf2(null) : sysOf2(o.noInst ? null : inst) });
    if (o.scene) a.env.win.cc.director = { getScene: () => o.scene };
    return { a, p: a.S._weakPeriodProbeOf() };
  }

  // WK-1 ACTIVING + 阶段窗内 + buff 含 DAMAGE_SURGE(2) → 放行
  const w1 = probeOf({ buffTypes: [1, 2] });
  eq(w1.p.found, true, 'WK-1 ACTIVING + 阶段窗内 + buff 含 2 → found=true');
  eq(w1.p.weakBasis, 'buff-surge', 'WK-1b weakBasis=buff-surge');
  eq([w1.p.via, w1.p.remainSec, w1.p.state, w1.p.stateName].join('/'), 'sanying-buffer:cur/60/3/ACTIVING',
    'WK-1c via/remainSec/state/stateName = sanying-buffer:cur/60/3/ACTIVING');

  // WK-2 阶段内 + buff 列表读不到 → 读取异常，不放行（官方 stage 不会有无 buff 列表）
  const w2 = probeOf({ buffTypes: null });
  eq(w2.p.found, false, 'WK-2 buff 列表读不到 → found=false');
  eq(w2.p.weakBasis, 'buff-unreadable', 'WK-2b weakBasis=buff-unreadable');
  eq(w2.p.via, 'sanying-buffer:cur:buff-unreadable', 'WK-2b2 via=buff-unreadable');
  eq(w2.p.buffTypes.length, 0, 'WK-2c buffTypes 为空（列表未读到）');
  eq(w2.p.stageCount, 1, 'WK-2d stageCount 留痕');
  eq(w2.p.buffTypeList.join(','), '2', 'WK-2e buffTypeList 留痕（bufferData.buffTypeList）');
  const w2f = probeOf({ inst: { bufferData: { buffTypeList: [2], buffList: [stageOf([1, 2])], getCurBuffStageItem() { return null; } } } });
  eq(w2f.p.found, false, 'WK-2f 官方判定无当前阶段时不再用 helper 兜底扫描放行');
  eq(w2f.p.weakBasis, 'out-of-stage-window', 'WK-2g 无当前阶段 → weakBasis=out-of-stage-window');

  // WK-3 阶段内但 buff 不含 2 → 不放行
  const w3 = probeOf({ buffTypes: [1] });
  eq(w3.p.found, false, 'WK-3 buff 只有 DAMPEN(1) → found=false');
  eq(w3.p.weakBasis, 'buff-type-1', 'WK-3b weakBasis=buff-type-1');
  eq(w3.p.via, 'sanying-buffer:cur:not-surge', 'WK-3c via=sanying-buffer:cur:not-surge');

  // WK-4/5/6 非活动态（1 CAN_START / 2 READY / 4 COOLING）→ 不放行
  [[1, 'CAN_START'], [2, 'READY'], [4, 'COOLING']].forEach(([st, nm]) => {
    const r = probeOf({ inst: { state: st }, buffTypes: [1, 2] });
    eq(r.p.found, false, 'WK-' + (st === 1 ? 4 : (st === 2 ? 5 : 6)) + ' state=' + st + '(' + nm + ') → found=false');
    eq(r.p.via, 'sanying-state:' + nm, 'WK-' + (st === 1 ? 4 : (st === 2 ? 5 : 6)) + 'b via=sanying-state:' + nm);
    eq(r.p.stateName, nm, 'WK-' + (st === 1 ? 4 : (st === 2 ? 5 : 6)) + 'c stateName=' + nm);
  });

  // WK-7 state 字段缺失 / WK-8 state 读到 null → 不猜状态、不放行
  const w7 = probeOf({ inst: { state: undefined }, buffTypes: [1, 2] });
  eq(w7.p.found, false, 'WK-7 state 字段缺失 → found=false');
  eq(w7.p.weakBasis, 'state-unreadable', 'WK-7b weakBasis=state-unreadable');
  eq(w7.p.via, 'sanying-state:unreadable', 'WK-7c via=sanying-state:unreadable');
  const w8 = probeOf({ inst: { state: null }, buffTypes: [1, 2] });
  eq(w8.p.found, false, 'WK-8 state=null → found=false（不按活动态猜）');
  eq(w8.p.weakBasis, 'state-unreadable', 'WK-8b weakBasis=state-unreadable');
  eq(w8.p.via, 'sanying-state:unreadable', 'WK-8c via=sanying-state:unreadable');

  // WK-13 ACTIVING 但当前阶段不在时间窗内 → 不放行（PD-06 判定表新增行，weakBasis 可筛选）
  const w13 = probeOf({ buffTypes: [1, 2], inst: { bufferData: null } });
  const w13b = probeOf({
    buffTypes: [1, 2],
    inst: (() => {
      const stale = { startTime: NOW - 120000, endTime: NOW - 60000, buff: [{ buff: 2 }] };
      return { bufferData: { buffTypeList: [2], buffList: [stale], getCurBuffStageItem() { return stale; } } };
    })()
  });
  eq(w13b.p.found, false, 'WK-13 state=3 但不在阶段窗内 → found=false');
  eq(w13b.p.weakBasis, 'out-of-stage-window', 'WK-13b weakBasis=out-of-stage-window（PD-09 定值、日志可筛选）');
  eq(w13b.p.via, 'sanying-buffer:no-stage-window', 'WK-13c via=sanying-buffer:no-stage-window');
  eq(w13b.p.remainSec, null, 'WK-13d 阶段窗外 remainSec=null（不给假倒计时）');
  ok(w13.p.found === false, 'WK-13e 读不到阶段（bufferData 缺）时也不放行');
  // PD-09：weakBasis 在任何分支都不许留空串（下面覆盖非活动态 / 读不到 state / 找不到 SanYingProxy）。
  eq(probeOf({ inst: { state: 1 }, buffTypes: [1, 2] }).p.weakBasis, 'state-not-activing', 'WK-13f state=1 → weakBasis=state-not-activing');
  eq(probeOf({ inst: { state: null }, buffTypes: [1, 2] }).p.weakBasis, 'state-unreadable', 'WK-13g state 读不到 → weakBasis=state-unreadable');
  eq(probeOf({}, { noProxy: true }).p.weakBasis, 'no-sanying-proxy', 'WK-13h 找不到 SanYingProxy → weakBasis=no-sanying-proxy');
  [['buff surge', probeOf({ buffTypes: [1, 2] }).p.weakBasis], ['buff-unreadable', probeOf({ buffTypes: null }).p.weakBasis],
    ['buff-type', probeOf({ buffTypes: [1] }).p.weakBasis], ['out-of-stage-window', w13b.p.weakBasis],
    ['no-sanying-proxy', probeOf({}, { noProxy: true }).p.weakBasis]].forEach(([nm, v]) => {
    ok(String(v) !== '', 'WK-13i weakBasis 非空（' + nm + ' → ' + JSON.stringify(v) + '）');
  });

  // WK-13j / WK-13k 探针本身不可用（返回 null / 抛错）→ 不放行，且日志给出
  // weakBasis=probe-unavailable、weakVia=no-probe（PD-09；真实环境里这两条路径不可构造，
  // 走 runtime._weakProbeOverride 这个仅测试用的注入口，默认逻辑不变）。
  let probeUnavailableBasis = '';
  [['WK-13j 探针返回 null', () => null], ['WK-13k 探针抛错', () => { throw new Error('probe boom'); }]]
    .forEach(([nm, fn]) => {
      const w = boot({ presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)], strongest: '4|1', allowed: [] });
      w.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 12, bossY: 34 } } };
      w.prof.rally.protocolJoin.autoLaunchStrongest = true;
      w.prof.rally.protocolJoin.weakPeriodEnabled = true;
      w.S._lvbuLaunchState().skipLogged = {};
      w.S._lvbuLaunchState().lastSendAt = 0;
      w.env.sentPackets.length = 0;
      w.ctx.clearLogs();
      w.rt._weakProbeOverride = fn;
      const r = w.S._protoLvbuLaunchMaybe(null, { source: nm });
      eq(r.skip, 'weak-unknown', nm + ' 探针不可用 → skip=weak-unknown');
      eq(r.weakFound, false, nm + ' 探针不可用 → weakFound=false（不放行）');
      eq(w.env.sentPackets.length, 0, nm + ' 探针不可用时一个出征包都不发');
      const f = (w.ctx.findLogs('rally/lvbu-launch-reason').pop() || {}).fields || {};
      ok(Object.prototype.hasOwnProperty.call(f, 'weakBasis'), nm + ' rally/lvbu-launch-reason 含字段 weakBasis');
      eq(f.weakBasis, 'probe-unavailable', nm + ' weakBasis=probe-unavailable');
      eq(f.weakVia, 'no-probe', nm + ' weakVia=no-probe');
      probeUnavailableBasis = String(f.weakBasis || '');
    });
  // WK-13i 取值名单补齐 probe-unavailable（与其他分支同一口径：任何分支 weakBasis 都不许留空串）。
  ok(probeUnavailableBasis === 'probe-unavailable',
    'WK-13i weakBasis 取值名单含 probe-unavailable（实得 ' + JSON.stringify(probeUnavailableBasis) + '）');

  // TG-1 / TG-2 设置页「按虚弱期发起」开关的悬停标题（PD-06 文案口径）
  const w14 = boot({ presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)], strongest: '4|1', allowed: [] });
  const profSel = findByAttr('data-sgbh-profile-select')[0];
  if (profSel) profSel.value = '900001';
  w14.h.UiPanel.refreshSettingsControls();
  const weakChk = findByAttr('data-sgbh-proto-preset-weak')[0];
  ok(!!weakChk, 'TG-1 设置页渲染「按虚弱期发起」勾选框（data-sgbh-proto-preset-weak）');
  const weakLab = weakChk ? weakChk.parentNode : null;
  const weakLabText = (weakLab && weakLab.children || []).map((c) => String(c.textContent || '')).join(' ');
  ok(weakLabText.indexOf('按虚弱期发起') !== -1, 'TG-1b 标签文案含「按虚弱期发起」（' + weakLabText + '）');
  const weakTitle = String((weakLab && weakLab.title) || '');
  ok(weakTitle.length >= 15, 'TG-1c 悬停标题是简短的一句说明（' + weakTitle.length + ' 字）');
  ok(/最强队自动发起/.test(weakTitle), 'TG-1d 悬停标题说明只在「最强队自动发起」打开时生效');
  ok(/活动阶段/.test(weakTitle), 'TG-1e 悬停标题写明按活动阶段判断');
  ok(/不发起/.test(weakTitle), 'TG-1f 悬停标题写明状态读不到时不发起');
  ok(!/从集结界面的.*倒计时文本读取/.test(weakTitle), 'TG-2 悬停标题不再写「从集结界面倒计时文本读取」');

  // WK-9 只有场景文本：只记诊断，不置 found、不把文本时间当剩余秒数
  const sceneNode = { activeInHierarchy: true, children: [], _components: [{ string: '吕布虚弱状态 12:34:56' }] };
  const w9 = probeOf({}, { noProxy: true, scene: sceneNode });
  eq(w9.p.found, false, 'WK-9 只有场景文本 → found=false（文本不作发起许可）');
  eq(w9.p.sceneTextFound, true, 'WK-9b sceneTextFound=true');
  ok(/虚弱/.test(String(w9.p.text)) && /12:34:56/.test(String(w9.p.text)), 'WK-9c 保留文本原文（' + w9.p.text + '）');
  eq(w9.p.remainSec, null, 'WK-9d 不把文本里的时间当作 remainSec');
  eq(w9.p.via, 'none', 'WK-9e 数据源不可读时 via=none');

  // WK-10 weakPeriodEnabled 只在 autoLaunchStrongest 打开时参与门禁
  const w10 = boot({ presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)], strongest: '4|1', allowed: [] });
  w10.prof.rally.protocolJoin.weakPeriodEnabled = true;
  w10.prof.rally.protocolJoin.autoLaunchStrongest = false;
  w10.env.sentPackets.length = 0;
  const r10 = w10.S._protoLvbuLaunchMaybe(null, { source: 'wk-10' });
  eq(r10.skip, 'manual-launch', 'WK-10 autoLaunchStrongest=false → 跳过原因仍为 manual-launch');
  eq(w10.env.sentPackets.length, 0, 'WK-10b 不发包');

  // WK-11 探针日志字段 / weak-unknown 原因日志带齐 weak* 字段
  const w11 = probeOf({ buffTypes: [1, 2] });
  const wpLog = (w11.a.ctx.findLogs('rally/weak-probe').pop() || {}).fields || {};
  ['found', 'remainSec', 'via', 'source', 'weakBasis', 'sceneTextFound', 'state', 'stateName',
    'stageEndTime', 'stageCount', 'buffTypeList', 'activeBuffTypes', 'activityEndTime'].forEach((k) => {
    ok(Object.prototype.hasOwnProperty.call(wpLog, k), 'WK-11 rally/weak-probe 含字段 ' + k);
  });
  eq(wpLog.sceneTextFound, false, 'WK-11b 无场景文本时 sceneTextFound=false');
  eq(wpLog.activityEndTime, NOW + 3600000, 'WK-11c activityEndTime 来自 allianceBossData');

  const w11b = boot({ presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)], strongest: '4|1', allowed: [] });
  w11b.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 12, bossY: 34 } } };
  w11b.prof.rally.protocolJoin.autoLaunchStrongest = true;
  w11b.prof.rally.protocolJoin.weakPeriodEnabled = true;
  w11b.S._lvbuLaunchState().skipLogged = {};
  w11b.S._lvbuLaunchState().lastSendAt = 0;
  w11b.env.sentPackets.length = 0;
  w11b.ctx.clearLogs();
  const r11 = w11b.S._protoLvbuLaunchMaybe(null, { source: 'wk-11' });
  eq(r11.skip, 'weak-unknown', 'WK-11d 虚弱期开关开且读不到 → skip=weak-unknown（不发包）');
  eq(w11b.env.sentPackets.length, 0, 'WK-11e weak-unknown 时不发任何出征包');
  const whyLog = (w11b.ctx.findLogs('rally/lvbu-launch-reason').pop() || {}).fields || {};
  ['weakVia', 'weakState', 'weakStateName', 'weakStageEndTime', 'weakRemainSec',
    'weakSource', 'weakBasis', 'weakSceneTextFound', 'weakStageCount', 'weakBuffTypeList', 'weakActivityEndTime'].forEach((k) => {
    ok(Object.prototype.hasOwnProperty.call(whyLog, k), 'WK-11f rally/lvbu-launch-reason(weak-unknown) 含字段 ' + k);
  });

  // WK-12 现有 L-W 口径保持（L-W2 的 via 与 L-W10 的 not-surge via 不变）
  const w12a = probeOf({ buffTypes: [1, 2] });
  eq(w12a.p.via, 'sanying-buffer:cur', 'WK-12 buff-surge 的 via 保持 sanying-buffer:cur（L-W2 口径）');
  const w12b = probeOf({ buffTypes: [1] });
  eq(w12b.p.via, 'sanying-buffer:cur:not-surge', 'WK-12b not-surge 的 via 保持 sanying-buffer:cur:not-surge（L-W10 口径）');
}

console.log('\n=== L-CFG: CfgAllianceWar 按 timeMetaId 查询 / CfgAllianceBoss 兜底 ===');
{
  const cfgCalls = [];
  const a = boot({ presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)], strongest: '4|1', allowed: [] });
  a.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 713, bossY: 188 } } };
  a.env.win.cc.MapGridContent = { instance: { getGrid() { return { occupyData: { metaId: '1', rallyTime: '503', nodeType: 31 } }; } } };
  const cu0 = a.env.win.cc.ConfigUtils;
  a.env.win.cc.ConfigUtils = {
    GetRawConfigById(table, id) {
      cfgCalls.push(String(table) + ':' + String(id));
      if (/AllianceWar/i.test(String(table)) && String(id) === '503') return { id: 503, time: 5 };
      return cu0.GetRawConfigById(table, id);
    },
    GetCfgRawList(t) { return cu0.GetCfgRawList(t); }
  };
  const p = a.S._protoLvbuLaunchProbe('test-cfg');
  eq(p.timeMetaId, '503', 'L-CFG1 timeMetaId 取节点 meta.rallyTime 首段（503）');
  eq(p.cfgWarId, '503', 'L-CFG2 cfgWarId = timeMetaId');
  eq(p.cfgTimeMin, 5, 'L-CFG3 CfgAllianceWar[503].time → cfgTimeMin=5');
  eq(p.rallyTimeSec, 300, 'L-CFG4 rallyTimeSec=300');
  eq(p.cfgAllianceWarFound, true, 'L-CFG5 CfgAllianceWar 查到行');
  ok(cfgCalls.some((x) => /AllianceWar/i.test(x) && x.endsWith(':503')), 'L-CFG6 CfgAllianceWar 查询键是 503');
  ok(!cfgCalls.some((x) => /AllianceWar/i.test(x) && x.endsWith(':1')), 'L-CFG7 不再用 metaId=1 查 CfgAllianceWar');
  eq(p.skip, '', 'L-CFG8 timeMetaId 解析成功 → 无 skip');
}
{
  // 节点 meta 没有 rallyTime：用 CfgAllianceBoss[metaId].rallyTime 兜底
  const a = boot({ presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)], strongest: '4|1', allowed: [] });
  a.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 713, bossY: 188 } } };
  a.env.win.cc.MapGridContent = { instance: { getGrid() { return { occupyData: { metaId: '1', nodeType: 31 } }; } } };
  const cu0 = a.env.win.cc.ConfigUtils;
  a.env.win.cc.ConfigUtils = {
    GetRawConfigById(table, id) {
      if (/AllianceBoss/i.test(String(table)) && String(id) === '1') return { id: 1, rallyTime: '601|602' };
      if (/AllianceWar/i.test(String(table)) && String(id) === '601') return { id: 601, time: 7 };
      return cu0.GetRawConfigById(table, id);
    },
    GetCfgRawList(t) { return cu0.GetCfgRawList(t); }
  };
  const p = a.S._protoLvbuLaunchProbe('test-cfg-boss');
  eq(p.timeMetaId, '601', 'L-CFG9 无节点 rallyTime → CfgAllianceBoss.rallyTime 兜底（601）');
  eq(p.timeMetaVia, 'CfgAllianceBoss.rallyTime', 'L-CFG10 记录 timeMetaVia');
  eq(p.rallyTimeSec, 420, 'L-CFG11 CfgAllianceWar[601].time=7 → 420s');
}

console.log('\n=== L-T: 会话 tick 自动加入吕布集结（端到端）===');
{
  const a = boot({
    presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)],
    strongest: '', allowed: ['4|1'],
    proxy: {
      massDatas: [{
        uid: '7900000000000001', nodeType: 31, armyType: 77, state: 2, selfJoin: false, carry: 0, collectTime: 0, endTime: NOW + 200000,
        rallyInfo: { attacker: { x: 713, y: 188 }, defender: { x: 713, y: 188 }, maxRallyNum: 10, maxRallySoldierNum: 100000, rallyArmy: [] }
      }],
      isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} }
    }
  });
  // 让 tick 能跑
  a.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 713, bossY: 188 } } };
  a.S.tick('timer', 'rally');
  const pkts = a.env.sentPackets.filter((p) => p.key === 411);
  eq(pkts.length, 1, 'L-T1 tick 一轮即发出 1 个吕布加入包（CgArmySetout 411）');
  const pk = pkts[0] && pkts[0].pkt || {};
  eq(pk.setoutType, 11, 'L-T2 吕布加入 setoutType=JOIN(11)');
  eq(pk.nodeType, 1, 'L-T3 nodeType=CITY(1)');
  eq(String(pk.rallyId && (pk.rallyId.v || pk.rallyId)), '7900000000000001', 'L-T4 rallyId=Int64(uid)');
  eq(pk.timeMetaId, '-1', "L-T5 timeMetaId='-1'");
  ok(a.ctx.findLogs('rally/proto-send').length >= 1, 'L-T6 日志出现 rally/proto-send');
  ok(a.ctx.findLogs('rally/proto-tick-error').length === 0, 'L-T7 没有 proto tick 异常日志');
  eq(a.rt.protoLvbuCount, 1, 'L-T8 tick 记 protoLvbuCount=1（在窗口内的吕布候选）');
}
{
  // 过期（endTime 已过 → inWindow=false）的吕布候选不计入 protoLvbuCount（结束后的残留集结不能当「已开始」证据）
  const a = boot({
    presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)],
    strongest: '', allowed: ['4|1'],
    proxy: {
      massDatas: [{
        uid: '7900000000000002', nodeType: 31, armyType: 77, state: 2, selfJoin: false, carry: 0, collectTime: 0, endTime: NOW - 60000,
        rallyInfo: { attacker: { x: 713, y: 188 }, defender: { x: 713, y: 188 }, maxRallyNum: 10, maxRallySoldierNum: 100000, rallyArmy: [] }
      }],
      isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} }
    }
  });
  a.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 713, bossY: 188 } } };
  a.S.tick('timer', 'rally');
  eq(a.rt.protoLvbuCount, 0, 'L-T9 过期吕布候选（窗外）不计入 protoLvbuCount');
}

console.log('\n=== L-TE: proto tick 步骤抛错写出 WARN rally/proto-tick-error（正向）===');
{
  // L-T7 只有负向（没抛错时不出日志）；这里让合并候选步骤真的抛错，断言正向留痕：
  // WARN + phase=merge + 原始 message（否则异常会被静默吞掉，真机上无从定位）。
  const a = boot({
    presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)],
    strongest: '', allowed: ['4|1'],
    proxy: {
      massDatas: [{
        uid: '7900000000000009', nodeType: 31, armyType: 77, state: 2, selfJoin: false, carry: 0, collectTime: 0, endTime: NOW + 200000,
        rallyInfo: { attacker: { x: 713, y: 188 }, defender: { x: 713, y: 188 }, maxRallyNum: 10, maxRallySoldierNum: 100000, rallyArmy: [] }
      }],
      isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} }
    }
  });
  a.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 713, bossY: 188 } } };
  const origSet = a.h.PanelQueries.setRallyCandidates;
  let mergeCalls = 0;
  a.h.PanelQueries.setRallyCandidates = function () { mergeCalls++; throw new Error('merge boom (test)'); };
  a.ctx.clearLogs();
  a.S.tick('timer', 'rally');
  a.h.PanelQueries.setRallyCandidates = origSet;
  eq(mergeCalls, 1, 'L-TE1 tick 里合并候选只调一次 setRallyCandidates');
  const errLogs = a.ctx.findLogs('rally/proto-tick-error');
  eq(errLogs.length, 1, 'L-TE2 抛错写出 1 条 rally/proto-tick-error');
  const el = errLogs[0] || { fields: {} };
  eq(el.level, 'warn', 'L-TE3 级别是 WARN');
  eq((el.fields || {}).phase, 'merge', 'L-TE4 phase=merge');
  ok(/merge boom/.test(String((el.fields || {}).message)), 'L-TE5 message 带原始错误文本（' + String((el.fields || {}).message) + '）');
  ok(/Error/.test(String((el.fields || {}).name)), 'L-TE6 name=Error');
  // 合并失败不能让整个 tick 塌掉：会话仍在跑、候选缓存回落到界面侧数量。
  eq(a.rt.searchSessionRally && a.rt.searchSessionRally.mode, 'rally', 'L-TE7 合并抛错后集结会话仍在运行');
  eq((a.rt.searchSessionLastRally || {}).count, 0, 'L-TE8 合并失败时 count 回落为 0（不写脏数）');
}
console.log('\n=== WK-R: 虚弱期探针实时性 / 单次探测 / 场景扫描节流 / 只读不变量（2026-12-24 反馈）===');
{
  // 用户反馈：虚弱期功能不能改集结面板的吕布虚弱期时间 / 到达时间不刷新。
  // 这里固化三条实现约束：
  //   1) 每次 weakPeriodProbeOf 只探测一次 SanYingProxy（不再整对象缓存 5s，found/remainSec 用最新 serverNow 重算）；
  //   2) 阶段一到点立即 found=false（out-of-stage-window），场景文本全场景扫描按 30s 节流；
  //   3) 探针 / 发起 / tick 全程只读，游戏对象（serverCurrTime、阶段 endTime、buff endTime、arriveTime 等）快照不变。
  const stageR = (endAt) => ({
    startTime: NOW - 1000, endTime: endAt,
    buff: [{ buff: 1, startTime: NOW - 1000, endTime: endAt }, { buff: 2, startTime: NOW - 1000, endTime: endAt }]
  });
  function sysR(inst, boss) {
    const sys = {};
    if (inst) sys['chunks:///_virtual/sanying_proxy.ts'] = { SanYingProxy: { Ins: inst } };
    sys['chunks:///_virtual/MapDataManager.ts'] = { MapDataManager: { instance: { allianceBossData: boss || { activing: true, readying: false, activityStartTime: NOW - 1000, activityEndTime: NOW + 3600000, x: 713, y: 188 } } } };
    sys.get = (k) => sys[k];
    return sys;
  }
  // 带计数 getter 的实例：sanYingStateProbeOf 每次探测读一次 bufferData。
  function instR(opt) {
    const o = opt || {};
    const cur = stageR(o.endAt === undefined ? NOW + 60000 : o.endAt);
    const bd = { buffTypeList: [2], buffList: [cur], getCurBuffStageItem() { return cur; } };
    const inst = {
      state: 3, activiyType: 2, readyOrOpen: true, stageEndTime: NOW + 3600000, coolendTime: 4321, subscribeTime: 0,
      _reads: 0
    };
    Object.defineProperty(inst, 'bufferData', { get() { inst._reads++; return bd; }, enumerable: true, configurable: true });
    return inst;
  }

  // ---- WK-R1..R9：每次调用恰一次状态探测；found/remainSec 实时（无 5s 陈旧缓存）----
  const instA = instR({});
  const aA = boot({ system: sysR(instA), presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)], strongest: '4|1', allowed: [] });
  const pA1 = aA.S._weakPeriodProbeOf();
  eq(instA._reads, 1, 'WK-R1 一次 weakPeriodProbeOf 恰好探测一次 SanYingProxy（无重复调用）');
  eq(pA1.found, true, 'WK-R2 首次探测命中虚弱期（buff-surge）');
  eq(pA1.remainSec, 60, 'WK-R2b remainSec=60（阶段 endTime − serverNow）');
  const pA2 = aA.S._weakPeriodProbeOf();
  eq(instA._reads, 2, 'WK-R3 第二次调用重新探测（没有 5s 整对象缓存）');
  eq([pA2.found, pA2.remainSec].join('/'), 'true/60', 'WK-R4 第二次结果仍由最新数据算出');
  eq(aA.ctx.findLogs('rally/weak-probe').length, 1, 'WK-R4b 连续两次探测只落 1 条 rally/weak-probe 日志（10s 节流不变）');

  // serverNow 前进 → remainSec 立即跟着降，不滞后
  aA.env.win.cc.CommonData.instance.serverCurrTime = NOW + 30000;
  const pA3 = aA.S._weakPeriodProbeOf();
  eq([pA3.found, pA3.remainSec].join('/'), 'true/30', 'WK-R5 serverNow +30s → remainSec 实时重算为 30（不沿用旧缓存 60）');
  aA.env.win.cc.CommonData.instance.serverCurrTime = NOW + 59000;
  const pA4 = aA.S._weakPeriodProbeOf();
  eq([pA4.found, pA4.remainSec].join('/'), 'true/1', 'WK-R6 阶段结束前 1s → found=true / remainSec=1');
  // 阶段一到点（nowSrv >= 阶段 endTime）→ 立即不放行，不等 5s 缓存过期
  aA.env.win.cc.CommonData.instance.serverCurrTime = NOW + 60000;
  const pA5 = aA.S._weakPeriodProbeOf();
  eq([pA5.found, pA5.weakBasis, pA5.via].join('/'), 'false/out-of-stage-window/sanying-buffer:no-stage-window',
    'WK-R7 阶段到点立即 found=false / out-of-stage-window');
  eq(pA5.remainSec, null, 'WK-R8 阶段到期后 remainSec=null（不给假倒计时）');
  eq(instA._reads, 5, 'WK-R9 5 次调用 = 5 次状态探测（每次恰一次）');
  eq(pA5.sceneTextFound, false, 'WK-R9b found=false 且无场景文本时 sceneTextFound=false（不因缓存沿用旧值）');

  // ---- WK-R10..R15：场景文本全场景扫描按 30s 节流（!found 时不再每拍遍历）----
  function scanEnv() {
    const clock = makeClock(NOW);
    let scans = 0;
    const comps = [{ string: '吕布虚弱状态 12:34:56' }];
    const sceneNode = { name: 'slg_worldmap', activeInHierarchy: true, children: [] };
    Object.defineProperty(sceneNode, '_components', { get() { scans++; return comps; }, enumerable: true, configurable: true });
    const a = boot({}, { Date: clock.FakeDate });
    a.env.win.cc.director = { getScene: () => sceneNode };
    return { a, clock, scansOf: () => scans };
  }
  const s1 = scanEnv();
  const q1 = s1.a.S._weakPeriodProbeOf();
  eq(s1.scansOf(), 1, 'WK-R10 首次 !found 做一次全场景扫描');
  eq(q1.sceneTextFound, true, 'WK-R10b 场景文本命中只写诊断字段（sceneTextFound）');
  eq(q1.found, false, 'WK-R10c 场景文本仍不置 found（PD-06）');
  const q2 = s1.a.S._weakPeriodProbeOf();
  eq(s1.scansOf(), 1, 'WK-R11 30s 内再次探测不重复全场景扫描（走缓存）');
  eq(q2.sceneTextFound, true, 'WK-R11b 缓存结果仍报 sceneTextFound=true（日志字段不丢）');
  ok(/虚弱/.test(String(q2.text)) && /12:34:56/.test(String(q2.text)), 'WK-R11c 缓存文本仍带出（' + q2.text + '）');
  eq(q2.found, false, 'WK-R12 缓存文本同样不置 found');
  s1.clock.advance(29000);
  s1.a.S._weakPeriodProbeOf();
  eq(s1.scansOf(), 1, 'WK-R13 第 29s 仍在节流窗内（不重扫）');
  s1.clock.advance(2000); // 累计 31s
  const q4 = s1.a.S._weakPeriodProbeOf();
  eq(s1.scansOf(), 2, 'WK-R14 超过 30s 后重扫一次（节流不是永久缓存）');
  eq(q4.found, false, 'WK-R15 重扫后仍不置 found');

  // ---- WK-R16..R18：发起路径的 weakRemainSec 也实时（旧 5s 缓存会滞后）----
  function launchEnvR() {
    const inst = instR({});
    const a = boot({ presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)], strongest: '4|1', allowed: [], system: sysR(inst) });
    a.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 713, bossY: 188 } } };
    a.env.win.cc.MapGridContent = { instance: { getGrid() { return { occupyData: { metaId: '503', rallyTime: '503', nodeType: 31 } }; } } };
    const cu0 = a.env.win.cc.ConfigUtils;
    a.env.win.cc.ConfigUtils = {
      GetRawConfigById(table, id) {
        if (/AllianceWar/i.test(String(table)) && String(id) === '503') return { id: 503, time: 5 };
        return cu0.GetRawConfigById(table, id);
      },
      GetCfgRawList(t) { return cu0.GetCfgRawList(t); }
    };
    a.env.win.cc.AllianceWarProxy = { massDatas: [], isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } };
    a.prof.rally.protocolJoin.autoLaunchStrongest = true;
    a.prof.rally.protocolJoin.weakPeriodEnabled = true;
    a.S._lvbuLaunchState().skipLogged = {};
    a.S._lvbuLaunchState().lastSendAt = 0;
    a.env.sentPackets.length = 0;
    return { a, inst };
  }
  const lr = launchEnvR();
  const lr1 = lr.a.S._protoLvbuLaunchMaybe(null, { source: 'wk-r16' });
  eq([lr1.weakFound, lr1.weakRemainSec, lr1.inWeakPeriod, lr1.sent].join('/'), 'true/60/true/true',
    'WK-R16 发起路径按当前阶段给出 weakRemainSec=60 并放行发起');
  lr.a.env.win.cc.CommonData.instance.serverCurrTime = NOW + 45000;
  lr.a.S._lvbuLaunchState().ownRallyActive = false;
  lr.a.S._lvbuLaunchState().lastSendAt = 0;
  const lr2 = lr.a.S._protoLvbuLaunchMaybe(null, { source: 'wk-r17' });
  eq([lr2.weakFound, lr2.weakRemainSec].join('/'), 'true/15', 'WK-R17 再探针 weakRemainSec 实时降到 15（不沿用旧值 60）');
  lr.a.env.win.cc.CommonData.instance.serverCurrTime = NOW + 61000;
  lr.a.S._lvbuLaunchState().ownRallyActive = false;
  lr.a.S._lvbuLaunchState().lastSendAt = 0;
  lr.a.env.sentPackets.length = 0;
  const lr3 = lr.a.S._protoLvbuLaunchMaybe(null, { source: 'wk-r18' });
  eq([lr3.weakFound, lr3.skip, lr3.inWeakPeriod].join('/'), 'false/weak-unknown/false', 'WK-R18 阶段结束后发起路径立即不认虚弱期（skip=weak-unknown）');
  eq(lr.a.env.sentPackets.length, 0, 'WK-R18b 阶段结束后 0 个出征包');

  // ---- 4-G B+C：isRallyNow 读不到时 5 秒兜底释放己方名额（不是 30 秒盲拦）----
  lr.a.env.win.cc.CommonData.instance.serverCurrTime = NOW;
  delete lr.a.env.win.cc.AllianceWarProxy.isRally;
  lr.a.env.sentPackets.length = 0;
  const stU = lr.a.S._lvbuLaunchState();
  stU.ownRallyActive = false; stU.ownRallySeen = false; stU.ownRallyLaunchAt = 0; stU.lastSendAt = 0; stU.skipLogged = {};
  const u1 = lr.a.S._protoLvbuLaunchMaybe(null, { source: 'wk-r-u1' });
  eq(u1.sent, true, 'WK-R-U1 状态读不到时首次发起成功');
  stU.ownRallyLaunchAt -= 4000; stU.lastSendAt -= 4000;
  const u2 = lr.a.S._protoLvbuLaunchMaybe(null, { source: 'wk-r-u2' });
  eq(u2.skip, 'own-rally-active', 'WK-R-U2 状态未知 4s 内仍由己方名额门禁拦住');
  stU.ownRallyLaunchAt -= 1500; stU.lastSendAt -= 1500;
  const u3 = lr.a.S._protoLvbuLaunchMaybe(null, { source: 'wk-r-u3' });
  eq(u3.ownRallyReleased, 'state-unknown-fallback', 'WK-R-U3 状态未知超过 5s 释放己方名额（5s 兜底可达）');
  eq(u3.sent, true, 'WK-R-U4 5s 兜底后允许再次发起');

  // ---- WK-R19..R28：只读不变量（探针 / 发起探针 / 自动发起 / tick 都不写任何游戏字段）----
  const roCur = stageR(NOW + 60000);
  const roBd = { buffTypeList: [2], buffList: [roCur], getCurBuffStageItem() { return roCur; } };
  const roInstRaw = { state: 3, activiyType: 2, readyOrOpen: true, stageEndTime: NOW + 3600000, coolendTime: 4321, subscribeTime: 0, bufferData: roBd };
  const roBossRaw = { activing: true, readying: false, activityStartTime: NOW - 1000, activityEndTime: NOW + 3600000, x: 713, y: 188 };
  // 写陷阱：任何赋值 / defineProperty / delete 都会被记下（只读探针不得触发）
  const roWrites = [];
  function readOnlyOf(obj, tag) {
    return new Proxy(obj, {
      set(t, k) { roWrites.push(tag + '.set:' + String(k)); return true; },
      defineProperty(t, k) { roWrites.push(tag + '.define:' + String(k)); return true; },
      deleteProperty(t, k) { roWrites.push(tag + '.delete:' + String(k)); return true; }
    });
  }
  const sysRo = {};
  sysRo['chunks:///_virtual/sanying_proxy.ts'] = { SanYingProxy: { Ins: readOnlyOf(roInstRaw, 'sanying') } };
  sysRo['chunks:///_virtual/MapDataManager.ts'] = { MapDataManager: { instance: { allianceBossData: readOnlyOf(roBossRaw, 'boss') } } };
  sysRo.get = (k) => sysRo[k];
  const ro = boot({ presets: [presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500)], strongest: '4|1', allowed: ['4|1'], system: sysRo });
  ro.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 713, bossY: 188 } } };
  ro.env.win.cc.MapGridContent = { instance: { getGrid() { return { occupyData: { metaId: '503', rallyTime: '503', nodeType: 31 } }; } } };
  const roCu = ro.env.win.cc.ConfigUtils;
  ro.env.win.cc.ConfigUtils = {
    GetRawConfigById(table, id) {
      if (/AllianceWar/i.test(String(table)) && String(id) === '503') return { id: 503, time: 5 };
      return roCu.GetRawConfigById(table, id);
    },
    GetCfgRawList(t) { return roCu.GetCfgRawList(t); }
  };
  const roProxy = {
    massDatas: [{
      uid: '7900000000000003', nodeType: 31, armyType: 77, state: 2, selfJoin: false, carry: 0, collectTime: NOW - 1000,
      arriveTime: NOW + 120000, endTime: NOW + 180000,
      rallyInfo: { attacker: { x: 713, y: 188 }, defender: { x: 713, y: 188 }, maxRallyNum: 10, maxRallySoldierNum: 100000, rallyArmy: [] }
    }],
    isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} }
  };
  ro.env.win.cc.AllianceWarProxy = roProxy;
  ro.prof.rally.protocolJoin.autoLaunchStrongest = true;
  ro.prof.rally.protocolJoin.weakPeriodEnabled = true;
  ro.S._lvbuLaunchState().skipLogged = {};
  ro.S._lvbuLaunchState().lastSendAt = 0;
  ro.env.sentPackets.length = 0;
  const roCd = ro.env.win.cc.CommonData.instance;
  const roSnap = () => JSON.stringify({
    serverCurrTime: roCd.serverCurrTime, curMarchNum: roCd.curMarchNum, maxMarchNum: roCd.maxMarchNum,
    citySoldiersData: roCd.citySoldiersData,
    inst: roInstRaw, boss: roBossRaw, mass: roProxy.massDatas
  });
  const roBefore = roSnap();
  const roP = ro.S._weakPeriodProbeOf();
  const roLp = ro.S._protoLvbuLaunchProbe('wk-r-ro');
  const roLm = ro.S._protoLvbuLaunchMaybe(null, { source: 'wk-r-ro' });
  ro.ctx.clearLogs();
  ro.S.tick('timer', 'rally');
  const roAfter = roSnap();
  ok(roBefore === roAfter, 'WK-R19 探针 / 发起探针 / 自动发起 / tick 后游戏对象快照逐字节不变');
  if (roBefore !== roAfter) { console.log('  before=' + roBefore); console.log('  after =' + roAfter); }
  eq(roWrites.join(','), '', 'WK-R20 只读陷阱：对 SanYingProxy / allianceBossData 无任何写操作（set/define/delete 计数 0）');
  eq(roP.found, true, 'WK-R21 只读代理下探针仍读到虚弱期（读取路径未受影响）');
  eq(roCd.serverCurrTime, NOW, 'WK-R22 CommonData.serverCurrTime 未被改写');
  eq(roInstRaw.stageEndTime, NOW + 3600000, 'WK-R23 SanYingProxy.stageEndTime 未被改写');
  eq(roInstRaw.coolendTime, 4321, 'WK-R24 SanYingProxy.coolendTime 未被改写');
  eq(roInstRaw.bufferData.buffList[0].endTime, NOW + 60000, 'WK-R25 当前阶段 endTime 未被改写');
  eq(roInstRaw.bufferData.buffList[0].buff[1].endTime, NOW + 60000, 'WK-R26 阶段 buff 的 endTime 未被改写');
  eq(roProxy.massDatas[0].arriveTime, NOW + 120000, 'WK-R27 集结到达时间 arriveTime 未被改写');
  eq(roProxy.massDatas[0].endTime, NOW + 180000, 'WK-R28 集结 endTime 未被改写');
  eq(roBossRaw.activityEndTime, NOW + 3600000, 'WK-R28b allianceBossData.activityEndTime 未被改写');
  ok(!!roLp && roLp.readOnly === true, 'WK-R28c 发起探针仍标 readOnly=true');
  ok(!!roLm && roLm.weakFound === true, 'WK-R28d 自动发起路径读到虚弱期（只读）');
}

console.log('\n=== L-ACT: 吕布活动开始门禁（多源：state / 有吕布集结 / 时间窗 / stageEndTime）===');
{
  const P = presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500);
  const heroes = ['2304', '2305', '3402'].map((id) => ({ id, battlePower: 5000, heroStates: 0, state: 1 }));
  const sysOf = (over) => {
    const sys = {};
    const o = over || {};
    if (o.state !== null && o.state !== undefined) sys['chunks:///_virtual/sanying_proxy.ts'] = { SanYingProxy: { Ins: { state: o.state, stageEndTime: o.stageEndTime || 0 } } };
    if (o.boss) sys['chunks:///_virtual/MapDataManager.ts'] = { MapDataManager: { instance: { allianceBossData: o.boss } } };
    sys.get = (k) => sys[k];
    return sys;
  };
  const lvMass = (uid) => ({
    uid: String(uid), nodeType: 31, armyType: 77, state: 2, selfJoin: false, carry: 0, collectTime: 0,
    startTime: NOW - 1000, endTime: NOW + 60000,
    rallyInfo: { attacker: { x: 713, y: 188 }, defender: { x: 713, y: 188 }, maxRallyNum: 10, maxRallySoldierNum: 1000000, rallyArmy: [] }
  });
  const bootLv = (over, masses) => boot({
    presets: [P], strongest: '', allowed: [P.presetKey], soldiers: { '11013': 2000 }, heroes,
    system: sysOf(over),
    proxy: { massDatas: masses || [lvMass('7700000000095001')], isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } }
  });
  const sendOf = (over) => {
    const a = bootLv(over);
    const cands = a.S._protoCandidatesFromProxy(a.env.win.cc.AllianceWarProxy, null);
    a.rt.rallyProtoLastSendAt = 0;
    const r = a.S._protoMaybeSend(null, cands, {});
    return { a, r };
  };
  // 候选路径：state=1(CAN_START) 滞后但本拍已有吕布集结 → 放行；
  // READY(2) 是准备期（官方 UiAllianceBossMainPanel 仅 ACTIVING 显示 but_mass），期间残留集结不算已开始证据。
  const c1 = sendOf({ state: 1 });
  eq(c1.r.sent, 1, 'L-ACT-1 state=1(CAN_START) 滞后但有吕布集结 → 放行');
  const c2 = sendOf({ state: 2 });
  eq(c2.r.sent, 0, 'L-ACT-2 state=2(READY) 准备期有吕布集结 → 不加入');
  eq(c2.a.ctx.findLogs('rally/proto-skip').filter((l) => (l.fields || {}).reason === 'lvbu-activity-not-active').length, 1,
    'L-ACT-2b 记 skip 原因 lvbu-activity-not-active');
  // 结束判据优先：COOLING(4) / 活动结束时间已过 → 即使还有残留吕布集结也不放行
  const e4 = sendOf({ state: 4 });
  eq(e4.r.sent, 0, 'L-ACT-4 state=4(COOLING) 活动已结束 → 有残留集结也不发');
  eq(e4.a.ctx.findLogs('rally/proto-skip').filter((l) => (l.fields || {}).reason === 'lvbu-activity-not-active').length, 1,
    'L-ACT-4b 记 skip 原因 lvbu-activity-not-active');
  const eEnd = sendOf({ state: null, boss: { activing: false, readying: false, activityStartTime: NOW - 300000, activityEndTime: NOW - 1000, x: 713, y: 188 } });
  eq(eEnd.r.sent, 0, 'L-ACT-E1 活动结束时间已过（state 不可读）→ 有残留集结也不发');
  // 结束判据最高优先：即使 state 仍残留 ACTIVING(3)，活动结束时间已过也不放行
  const e2 = sendOf({ state: 3, boss: { activing: false, readying: false, activityStartTime: NOW - 300000, activityEndTime: NOW - 1000, x: 713, y: 188 } });
  eq(e2.r.sent, 0, 'L-ACT-E2 state=3 残留但活动结束时间已过 → 仍拦');
  eq(e2.a.ctx.findLogs('rally/proto-skip').filter((l) => (l.fields || {}).reason === 'lvbu-activity-not-active').length, 1,
    'L-ACT-E2b 跳过原因是 lvbu-activity-not-active（门禁先于 lvbu-arrival-after-end）');
  eq(sendOf({ state: null }).r.sent, 1, 'L-ACT-U 无 state 无 boss 但有吕布集结 → 放行');
  eq(sendOf({ state: null, boss: { activing: true, readying: false, activityStartTime: NOW + 60000, activityEndTime: NOW + 300000, x: 713, y: 188 } }).r.sent, 0,
    'L-ACT-W2 开战时间未到（activityStartTime 在未来）→ 有吕布集结也不加入');

  const mkLaunch = (over) => {
    const a = boot({ presets: [P], strongest: P.presetKey, allowed: [], soldiers: { '11013': 2000 }, heroes, system: sysOf(over),
      proxy: { massDatas: [lvMass('7700000000095001')], isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } } });
    a.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 12, bossY: 34 } } };
    a.env.win.cc.MapGridContent = { instance: { getGrid() { return { occupyData: { metaId: '100507', rallyTime: '301|302', nodeType: 31 } }; } } };
    const cu = a.env.win.cc.ConfigUtils;
    a.env.win.cc.ConfigUtils = {
      GetRawConfigById(t, id) { if (String(id) === '100507') return { id: 100507, rallyTime: '301|302', time: 5 }; return cu.GetRawConfigById(t, id); },
      GetCfgRawList(t) { return cu.GetCfgRawList(t); }
    };
    a.prof.rally.protocolJoin.autoLaunchStrongest = true;
    a.S._lvbuLaunchState().lastSendAt = 0;
    a.S._lvbuLaunchState().skipLogged = {};
    a.rt.protoLvbuCount = 0;
    return a;
  };
  const launchOf = (over) => { const a = mkLaunch(over); return { a, r: a.S._protoLvbuLaunchMaybe(null, { source: 'l-act' }) }; };
  const pkts = (a) => a.env.sentPackets.filter((p) => p.key === 411).length;
  const l1 = launchOf({ state: 1 });
  eq([l1.r.sent, l1.r.skip].join('/'), 'false/lvbu-activity-not-active', 'L-ACT-L1 无任何已开始证据（state=1）→ 自动发起跳过');
  eq(pkts(l1.a), 0, 'L-ACT-L2 未开始 0 个出征包');
  const l3 = launchOf({ state: 3 });
  eq(l3.r.sent, true, 'L-ACT-L3 state=3 → 自动发起照常发出');
  eq(pkts(l3.a), 1, 'L-ACT-L4 进行中恰好 1 个出征包');
  const lu = launchOf({ state: null });
  eq([lu.r.sent, lu.r.skip].join('/'), 'false/lvbu-activity-unknown', 'L-ACT-L5 无 state 无时间窗 → lvbu-activity-unknown');
  const lh = mkLaunch({ state: 1 });
  lh.rt.protoLvbuCount = 5;
  eq(lh.S._protoLvbuLaunchMaybe(null, { source: 'l-act-hint' }).sent, true, 'L-ACT-L6 最近一拍有 5 条吕布集结 → 自动发起放行（state 滞后不拦）');
  const boss = (startOff, endOff) => ({ activing: true, readying: false, activityStartTime: NOW + startOff, activityEndTime: NOW + endOff, x: 713, y: 188 });
  eq(launchOf({ state: 3, boss: boss(-300000, -1000) }).r.skip, 'lvbu-activity-not-active', 'L-ACT-E3 自动发起同判据（state=3 + 已结束 → 跳过）');
  eq(launchOf({ state: null, boss: boss(-1000, 300000) }).r.sent, true, 'L-ACT-W1 无 state、时间窗已开始 → 放行');
  eq(launchOf({ state: null, boss: boss(60000, 300000) }).r.skip, 'lvbu-activity-not-active', 'L-ACT-W3 时间窗未到（无候选）→ 拦（not-active）');
  eq(launchOf({ state: null, boss: boss(-300000, -1000) }).r.skip, 'lvbu-activity-not-active', 'L-ACT-W4 时间窗已结束 → 拦（not-active）');
  const endOnly = (endOff) => ({ activing: true, readying: false, activityEndTime: NOW + endOff, x: 713, y: 188 });
  eq(launchOf({ state: null, boss: endOnly(300000) }).r.sent, true, 'L-ACT-W5 无开始时间、剩余时间 > 0 → 放行');
  eq(launchOf({ state: null, boss: endOnly(-1000) }).r.skip, 'lvbu-activity-not-active', 'L-ACT-W6 无开始时间、剩余时间 ≤ 0 → 拦（not-active）');
  const lEnd = mkLaunch({ state: 1, boss: boss(-300000, -1000) });
  lEnd.rt.protoLvbuCount = 5;
  eq(lEnd.S._protoLvbuLaunchMaybe(null, { source: 'l-act-ended' }).skip, 'lvbu-activity-not-active', 'L-ACT-W8 活动结束时间已过 → 即使有候选 hint 也不发起');
  eq(launchOf({ state: 1, stageEndTime: NOW + 120000 }).r.sent, true, 'L-ACT-W7 state 滞后但 stageEndTime 剩余时间 > 0 → 放行');
  // 真机 run-mybhowq8-a42o（2026-12-31 20:27/20:29）：state=2 READY、activityStartTime=stageEndTime=开战时刻（未来 38s）、
  // activityEndTime=null、READY 期仍有吕布集结（lvBuCount=1）→ 两次提前发起。READY 期一律不发起。
  const readyBoss = { activing: false, readying: true, activityStartTime: NOW + 38000, activityEndTime: null, x: 713, y: 188 };
  const early = launchOf({ state: 2, stageEndTime: NOW + 38000, boss: readyBoss });
  eq([early.r.sent, early.r.skip].join('/'), 'false/lvbu-activity-not-active', 'L-ACT-R1 真机 READY 场景（stageEndTime=开战时刻）→ 自动发起拦');
  eq(pkts(early.a), 0, 'L-ACT-R2 真机 READY 场景 0 个 411 出征包');
  const earlyHint = mkLaunch({ state: 2, stageEndTime: NOW + 38000, boss: readyBoss });
  earlyHint.rt.protoLvbuCount = 1;
  eq(earlyHint.S._protoLvbuLaunchMaybe(null, { source: 'l-act-ready-hint' }).sent, false, 'L-ACT-R3 READY 期有候选 hint 也不发起');
  const readyNoTime = launchOf({ state: 2, stageEndTime: NOW + 38000 });
  eq([readyNoTime.r.sent, readyNoTime.r.skip].join('/'), 'false/lvbu-activity-not-active', 'L-ACT-R4 无 boss 时间窗时 state=2(READY) 仍拦');
  const startedNow = launchOf({ state: 3, stageEndTime: NOW + 60000, boss: { activing: true, readying: false, activityStartTime: NOW - 1000, activityEndTime: NOW + 600000, x: 713, y: 188 } });
  eq(startedNow.r.sent, true, 'L-ACT-R5 开战后（state=3、activityStartTime 已过）正常发起');
  // 非吕布（普通集结）不受活动门禁影响
  const normalMass = {
    uid: '7700000000095002', nodeType: 6, armyType: 19, state: 2, selfJoin: false, carry: 0, collectTime: 0, endTime: NOW + 200000,
    rallyInfo: { attacker: { x: 1, y: 2 }, defender: { x: 3, y: 4 }, maxRallyNum: 10, maxRallySoldierNum: 100000, rallyArmy: [] }
  };
  const nEnv = bootLv({ state: 1 }, [normalMass]);
  nEnv.prof.rally.normalJoin = { enabled: true, targetTypes: ['world_boss'], heroRallyHeroIds: [], presetKey: P.presetKey };
  nEnv.rt.rallyProtoLastSendAt = 0;
  eq(nEnv.S._protoMaybeSend(null, nEnv.S._protoCandidatesFromProxy(nEnv.env.win.cc.AllianceWarProxy, null), {}).sent, 1,
    'L-ACT-N1 活动未开始时普通集结照常发送（门禁只针对吕布）');
  // 早退原因都有 rally/lvbu-launch-reason 留痕
  const noStrong = boot({ presets: [P], strongest: '', allowed: [P.presetKey], soldiers: { '11013': 2000 }, heroes, system: sysOf({ state: 3 }),
    proxy: { massDatas: [lvMass('7700000000095001')], isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } } });
  noStrong.prof.rally.protocolJoin.autoLaunchStrongest = true;
  const rNoStrong = noStrong.S._protoLvbuLaunchMaybe(null, { source: 'l-act-nostrong' });
  eq([rNoStrong.sent, rNoStrong.skip].join('/'), 'false/strongest-not-set', 'L-ACT-L7 未设最强队 → skip strongest-not-set');
  eq(((noStrong.ctx.findLogs('rally/lvbu-launch-reason').pop() || {}).fields || {}).skip, 'strongest-not-set', 'L-ACT-L8 早退原因留痕 rally/lvbu-launch-reason');
  const offA = mkLaunch({ state: 3 });
  offA.prof.rally.protocolJoin.autoLaunchStrongest = false;
  eq(offA.S._protoLvbuLaunchMaybe(null, { source: 'l-act-off' }).skip, 'manual-launch', 'L-ACT-L9 自动发起关 → skip manual-launch');
  eq(((offA.ctx.findLogs('rally/lvbu-launch-reason').pop() || {}).fields || {}).skip, 'manual-launch', 'L-ACT-L10 manual-launch 也留痕');
  // L-ACT-HB：回城队伍（workType=RETURN）里的最强队武将也算 busy；回城结束后再等 1 秒才发起
  // （真机 run-mybhowq8-a42o：集结刚消失就抢发 → 服务端 armysetoutfail05「武将在别的编队里出征了」）
  {
    const clock = makeClock(NOW);
    const a = boot({ presets: [P], strongest: P.presetKey, allowed: [], soldiers: { '11013': 2000 }, heroes, system: sysOf({ state: 3 }),
      proxy: { massDatas: [lvMass('7700000000095001')], isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } } }, { Date: clock.FakeDate });
    a.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 12, bossY: 34 } } };
    a.env.win.cc.MapGridContent = { instance: { getGrid() { return { occupyData: { metaId: '100507', rallyTime: '301|302', nodeType: 31 } }; } } };
    const cu = a.env.win.cc.ConfigUtils;
    a.env.win.cc.ConfigUtils = {
      GetRawConfigById(t, id) { if (String(id) === '100507') return { id: 100507, rallyTime: '301|302', time: 5 }; return cu.GetRawConfigById(t, id); },
      GetCfgRawList(t) { return cu.GetCfgRawList(t); }
    };
    a.prof.rally.protocolJoin.autoLaunchStrongest = true;
    a.S._lvbuLaunchState().lastSendAt = 0;
    a.S._lvbuLaunchState().skipLogged = {};
    a.S._lvbuLaunchState().heroesBusyAt = 0;
    a.rt.protoLvbuCount = 0;
    a.env.win.cc.MapArmyManager = { armyDatas: [{ heros: ['2304'], workType: 'RETURN' }] };
    const rBusy = a.S._protoLvbuLaunchMaybe(null, { source: 'hb-busy' });
    eq([rBusy.sent, rBusy.skip].join('/'), 'false/strongest-heroes-busy', 'L-ACT-HB1 回城队伍里的最强队武将算 busy → 不发起');
    eq(pkts(a), 0, 'L-ACT-HB2 busy 时 0 个 411 包');
    a.env.win.cc.MapArmyManager = { armyDatas: [] };
    clock.advance(500);
    const rWait = a.S._protoLvbuLaunchMaybe(null, { source: 'hb-wait' });
    eq([rWait.sent, rWait.skip].join('/'), 'false/strongest-heroes-busy', 'L-ACT-HB3 首次观测到空闲（t+0.5s）仍等待 1s');
    eq(pkts(a), 0, 'L-ACT-HB4 等待期 0 个 411 包');
    clock.advance(500);
    eq(a.S._protoLvbuLaunchMaybe(null, { source: 'hb-wait2' }).skip, 'strongest-heroes-busy', 'L-ACT-HB5 空闲后 1s 未满（t+1.0s）仍等待');
    clock.advance(500);
    const rGo = a.S._protoLvbuLaunchMaybe(null, { source: 'hb-go' });
    eq(rGo.sent, true, 'L-ACT-HB6 空闲满 1s（t+1.5s）放行发起');
    eq(pkts(a), 1, 'L-ACT-HB7 满 1s 后恰好 1 个 411 包');
  }
  // L-ACT-AR：发起到达时间（服务器时间 + CfgAllianceWar.time）晚于活动结束（整秒）→ 不发
  {
    const arBoss = (endOff) => ({ activing: true, readying: false, activityStartTime: NOW - 300000, activityEndTime: NOW + endOff, x: 713, y: 188 });
    const mkAr = (over) => {
      const a = boot({ presets: [P], strongest: P.presetKey, allowed: [], soldiers: { '11013': 2000 }, heroes, system: sysOf(over),
        proxy: { massDatas: [lvMass('7700000000095001')], isRally: () => false, autoRallyInfo: { heroInfo: [], soldierMap: {} } } });
      a.env.win.cc.AllianceData = { data: { selfAllianceData: { id: '880000001', bossX: 12, bossY: 34 } } };
      a.env.win.cc.MapGridContent = { instance: { getGrid() { return { occupyData: { metaId: '100507', rallyTime: '301|302', nodeType: 31 } }; } } };
      const cu = a.env.win.cc.ConfigUtils;
      a.env.win.cc.ConfigUtils = {
        GetRawConfigById(t, id) {
          if (String(id) === '100507') return { id: 100507, rallyTime: '301|302', time: 5 };
          if (String(id) === '301') return { id: 301, time: 5 };
          return cu.GetRawConfigById(t, id);
        },
        GetCfgRawList(t) { return cu.GetCfgRawList(t); }
      };
      a.prof.rally.protocolJoin.autoLaunchStrongest = true;
      a.S._lvbuLaunchState().lastSendAt = 0;
      a.S._lvbuLaunchState().skipLogged = {};
      a.rt.protoLvbuCount = 0;
      a.arCalls = [];
      a.arRet = NOW + 300000;
      a.env.win.System['chunks:///_virtual/map_battle_time.ts'] = { MBTUtil: { getTroopsFormationEndTimeWithRally: (nd, tr, at, aa, tm) => { a.arCalls.push([nd.gridX, nd.gridY, at, tm].join(',')); return a.arRet; } } };
      return a;
    };
    const arProbe = mkAr({ state: 3 }).S._protoLvbuLaunchProbe('ar-probe');
    eq(arProbe.rallyTimeSec, 300, 'L-ACT-AR0 CfgAllianceWar.time=5 → rallyTimeSec=300');
    eq(mkAr({ state: 3 }).S._protoLvbuLaunchProbe('ar-probe2').rallyTimeSec, 300, 'L-ACT-AR0b 探针 rallyTimeSec 恒为 300');
    const aEnd = mkAr({ state: 3, boss: arBoss(60000) });
    const rEnd = aEnd.S._protoLvbuLaunchMaybe(null, { source: 'ar-end' });
    eq([rEnd.sent, rEnd.skip].join('/'), 'false/lvbu-arrival-after-end', 'L-ACT-AR1 到达时间（now+300s）晚于活动结束 → 不发起');
    eq(pkts(aEnd), 0, 'L-ACT-AR2 到达时间晚于活动结束 → 0 个 411 包');
    const aOk = mkAr({ state: 3, boss: arBoss(3600000) });
    eq(aOk.S._protoLvbuLaunchMaybe(null, { source: 'ar-ok' }).sent, true, 'L-ACT-AR3 到达时间早于活动结束 → 正常发起');
    eq(aEnd.arCalls[0], '12,34,77,301', 'L-ACT-AR4 调官方 getTroopsFormationEndTimeWithRally 的实参（boss 坐标 / armyType=77 / timeMetaId=301）');
    eq(rEnd.arriveAt, NOW + 300000, 'L-ACT-AR5 结果带 arriveAt（供日志追溯）');
    // 整秒截断：结束 20:50:00.834 → 阈值 20:50:00.000；到达 20:50:00.500 应被拦（不截断则会放行）
    const aMs = mkAr({ state: 3, boss: arBoss(300834) });
    aMs.arRet = NOW + 300500;
    eq(aMs.S._protoLvbuLaunchMaybe(null, { source: 'ar-ms' }).skip, 'lvbu-arrival-after-end', 'L-ACT-AR6 结束时间截掉毫秒：到达 300.5s > 300.000s → 拦');
    const aEq = mkAr({ state: 3, boss: arBoss(300834) });
    aEq.arRet = NOW + 300000;
    eq(aEq.S._protoLvbuLaunchMaybe(null, { source: 'ar-eq' }).sent, true, 'L-ACT-AR7 到达 == 整秒阈值 → 放行');
    // 2038 后秒级时间戳超 int32：Math.floor 正常，~~ 会溢出成负数 → 门禁恒拦
    const aFar = mkAr({ state: 3, boss: arBoss(3000000000000 - NOW) });
    eq(aFar.S._protoLvbuLaunchMaybe(null, { source: 'ar-far' }).sent, true, 'L-ACT-AR8 远期结束时间（超 int32）仍正常放行（Math.floor 不溢出）');
    // MBTUtil 缺失：门禁 fail-open（不拦）但留 WARN
    const aNoMbt = mkAr({ state: 3, boss: arBoss(3600000) });
    delete aNoMbt.env.win.System['chunks:///_virtual/map_battle_time.ts'];
    aNoMbt.ctx.clearLogs();
    eq(aNoMbt.S._protoLvbuLaunchMaybe(null, { source: 'ar-nombt' }).sent, true, 'L-ACT-AR9 无 MBTUtil 时门禁跳过（fail-open）仍发起');
    ok(aNoMbt.ctx.findLogs('rally/lvbu-launch-arrive').length >= 1, 'L-ACT-AR10 无 MBTUtil 记 WARN 留痕');
  }
}

console.log('\n----------------------------------------');
console.log('吕布规划部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
