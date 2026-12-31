// 流寇 / 山贼营寨：共享一份多选出征队列 / 选 k 队发 k 路 / 队列余位·英雄忙·体力 / 自动执行恒开 /
// 候选页开始按钮用集结页配置 / campPeek 短跳 / 计数与候选只保留最新一条
import { makeGameEnv, bootHelper, sleep } from './env.mjs';
import { findByAttr, clearCreated } from './harness.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

// ---------- DOM 工具 ----------
function walk(el, fn) { if (!el) return; fn(el); (el.children || []).forEach((c) => walk(c, fn)); }
function descendants(el) { const out = []; walk(el, (n) => { if (n !== el) out.push(n); }); return out; }
function attrOf(el, name) { return el && el.attrs && Object.prototype.hasOwnProperty.call(el.attrs, name) ? String(el.attrs[name]) : null; }
function textOf(el) { return String((el && el.textContent) || ''); }
function selectProfile(ctx) {
  const profileSel = findByAttr('data-sgbh-profile-select')[0];
  if (profileSel) profileSel.value = '900001';
  ctx.h.UiPanel.refreshSettingsControls();
}

const NOW = 1700000000000;

// 可控时钟：候选新鲜度阈值（15s）用 Date.now() 判定，测试里必须冻结时间
function makeClock(startMs) {
  let t = startMs;
  class FakeDate extends Date {
    constructor(...args) { if (args.length === 0) super(t); else super(...args); }
    static now() { return t; }
  }
  return { FakeDate, advance(ms) { t += ms; }, now() { return t; } };
}

// ---------- 队伍 / 候选 fixture ----------
const HEROES = [
  { id: 2304, name: '祝融', heroStates: 0, state: 1 },
  { id: 2305, name: '张飞', heroStates: 0, state: 1 },
  { id: 3402, name: '关羽', heroStates: 0, state: 1 },
  { id: 3403, name: '赵云', heroStates: 0, state: 1 },
  { id: 3404, name: '马超', heroStates: 0, state: 1 },
  { id: 3405, name: '黄忠', heroStates: 0, state: 1 }
];
function presetOf(groupId, presetId, heroIds, heroNames, soldierCount) {
  const cnt = soldierCount === undefined ? 500 : soldierCount;
  return {
    groupId: String(groupId), presetId: String(presetId), presetKey: groupId + '|' + presetId,
    heroIds: heroIds.slice(), heroNames: heroNames.slice(),
    soldiers: cnt > 0 ? { '1': cnt } : {},
    soldierDetails: cnt > 0 ? [{ id: '1', name: '盾兵', count: cnt }] : [],
    presetSoldierCount: cnt
  };
}
const P1 = presetOf(1, 1, ['2304', '2305', '3402'], ['祝融', '张飞', '关羽'], 500);
const P2 = presetOf(1, 2, ['3403', '3404', '3405'], ['赵云', '马超', '黄忠'], 400);

function candOf(opt) {
  const o = opt || {};
  const kind = o.kind || 'camp';
  const row = {
    kind: kind, source: 'GcMapSearch', level: 7,
    x: o.x === undefined ? 731 : o.x, y: o.y === undefined ? 156 : o.y,
    nodeId: String(o.nodeId || '555001'), nodeType: o.nodeType === undefined ? 6 : o.nodeType,
    metaId: '', metaVia: '', name: '',
    foundAt: o.foundAt === undefined ? null : o.foundAt, requestSeq: 1
  };
  if (kind === 'camp') row.rallyCost = 25;
  else row.physicalExertion = 25;
  return row;
}

// ---------- 环境 fixture ----------
function setup(opt) {
  const o = opt || {};
  const env = makeGameEnv();
  const grids = {};
  env.win.cc.MapGridContent = {
    instance: {
      getGrid(x, y) {
        const key = x + ',' + y;
        if (!Object.prototype.hasOwnProperty.call(grids, key)) return { occupyData: null };
        return { occupyData: grids[key] };
      }
    }
  };
  const clock = makeClock(NOW);
  const ctx = bootHelper(env, (w, h) => {
    const prof = h.runtime.config.profiles['900001'];
    prof.campRaid = { enabled: true, autoExecute: true, level: 7, presetIds: (o.presetIds || ['1|1']).slice() };
    prof.mobHunt = { enabled: true, autoExecute: true, level: 7, presetIds: (o.presetIds || ['1|1']).slice() };
    h.runtime.rallyLocalCache = {
      _pid: '900001', at: NOW, source: 'stub',
      presets: (o.presets || [P1, P2]).slice(), follows: []
    };
    h.runtime.candidatesStore.campRaid = (o.campRows || []).slice();
    h.runtime.candidatesStore.mobHunt = (o.mobRows || []).slice();
    env.win.cc.CommonData.instance.stamina = (o.stamina === undefined ? 500 : o.stamina);
    env.win.cc.CommonData.instance.citySoldiersData = { '1': { count: 5000 } };
    env.win.cc.SLGUIUtils = o.queueUnknown
      ? {}
      : { getMarchQueueNumData() { return { unlockNum: (o.queueLimit === undefined ? 6 : o.queueLimit), maxNum: 6 }; }, curMarchNum: (o.queueUsed === undefined ? 0 : o.queueUsed) };
    if (o.queueUnknown) env.win.cc.CommonData.instance.maxMarchNum = null;
    env.win.ME = { heroSystem: { getAllHasHero() { return (o.heroes || HEROES); } } };
    env.sg.GcNoticeInfo = class GcNoticeInfo {};
    if (o.heroUtils) env.win.cc.HeroUtils = { getAllHeroSkillEffectValueByProperty() { return o.heroUtils(); } };
    if (!o.noGrid) {
      (o.campRows || []).forEach((r) => {
        grids[r.x + ',' + r.y] = { uid: String(r.nodeId), nodeType: r.nodeType === undefined ? 6 : r.nodeType, serverData: { linkMetaId: '100507' }, npcMeta: { rallyTime: '301|302', rallyCost: 25, power: 123456, level: 7 } };
      });
      (o.mobRows || []).forEach((r) => {
        grids[r.x + ',' + r.y] = { uid: String(r.nodeId), nodeType: r.nodeType === undefined ? 2 : r.nodeType, serverData: { linkMetaId: '999999' } };
      });
    }
  }, { Date: clock.FakeDate });
  const M = ctx.h.MobCampProto;
  const kind = o.kind || 'camp';
  M._sessions()[kind].running = true;
  M._sessions()[kind].startedAt = clock.now();
  clock.advance(3000);   // 让面板建成时那份 2s 队伍记忆过期
  return { env, ctx, M, runtime: ctx.runtime, grids, kind, clock };
}
function attackPackets(env) { return env.sentPackets.filter((p) => p.key === 411); }

// =====================================================================
console.log('\n=== M-A: 自动执行 / 启用恒开（旧存档 false 仍运行，没有开关可关） ===');
{
  const env = makeGameEnv();
  const cand = candOf({ kind: 'mob', nodeId: '555006', x: 731, y: 156, nodeType: 2 });
  const clockA = makeClock(NOW);
  const ctx = bootHelper(env, (w, h) => {
    const p = h.runtime.config.profiles['900001'];
    p.rally.autoJoin = false;                                   // 旧存档：关
    p.mobHunt = { enabled: false, autoExecute: false, level: 7, presetIds: ['1|1'] };
    p.campRaid = { enabled: false, autoExecute: false, level: 7, presetIds: ['1|1'] };
    h.runtime.rallyLocalCache = { _pid: '900001', at: NOW, source: 'stub', presets: [P1], follows: [] };
    h.runtime.candidatesStore.mobHunt = [cand];
  }, { Date: clockA.FakeDate });
  env.win.cc.CommonData.instance.stamina = 120;
  env.win.cc.CommonData.instance.citySoldiersData = { '1': { count: 5000 } };
  env.win.cc.SLGUIUtils = { getMarchQueueNumData() { return { unlockNum: 0, maxNum: 2 }; }, curMarchNum: 0 };
  env.win.ME = { heroSystem: { getAllHasHero() { return HEROES; } } };
  env.grid.occupyData = { serverData: { linkMetaId: '999999' } };
  const M = ctx.h.MobCampProto;
  M._sessions().mob.running = true;
  M._sessions().mob.startedAt = clockA.now();
  eq(M.statusOf('mob').autoExecute, true, 'A1 statusOf.autoExecute 恒 true（旧存档 false 不作数）');
  eq(M.statusOf('mob').enabled, true, 'A1 statusOf.enabled 恒 true');
  ctx.clearLogs();
  const res = M._tryAttack('mob', 'M-A');
  eq(res.ok, true, 'A1 autoExecute=false 旧存档 → 照样出征');
  ok(attackPackets(env).length >= 1, 'A1 已发 411（' + env.sentPackets.length + '）');
  M._stop('mob', 'M-A', 'manual');
}

// =====================================================================
console.log('\n=== M-B: 流寇 / 山贼营寨共享一份多选出征队列（两份 presetIds 同一份） ===');
{
  clearCreated();
  const env = makeGameEnv();
  const ctx = bootHelper(env, (w, h) => {
    const p = h.runtime.config.profiles['900001'];
    p.mobHunt = { enabled: true, autoExecute: true, level: 7, presetIds: ['1|1'] };
    p.campRaid = { enabled: true, autoExecute: true, level: 7, presetIds: ['1|1'] };
    h.runtime.rallyLocalCache = { _pid: '900001', at: NOW, source: 'stub', presets: [P1, P2], follows: [] };
  });
  selectProfile(ctx);
  const prof = ctx.runtime.config.profiles['900001'];
  const M = ctx.h.MobCampProto;

  // 两份 presetIds 永远相同（同一份数组源）
  eq(M.cfgOf('mob').cfg.presetIds.join(','), M.cfgOf('camp').cfg.presetIds.join(','), 'B1 cfgOf(mob).presetIds === cfgOf(camp).presetIds');
  eq(prof.campRaid.presetIds.join(','), prof.mobHunt.presetIds.join(','), 'B1 两份 presetIds 内容相同');

  // UI：只有一份多选列表
  const lists = findByAttr('data-sgbh-npc-preset-list');
  eq(lists.length, 1, 'B1 UI 只渲染一份共享出征队列');
  const chks = descendants(lists[0]).filter((n) => attrOf(n, 'data-sgbh-npc-preset') !== null);
  eq(chks.length, 2, 'B1 共享队列列出 2 支预设');
  eq(chks.map((c) => c.type).join(','), 'checkbox,checkbox', 'B1 共享队列是多选（checkbox）');
  ok(/选几队发几路/.test(descendants(findByAttr('data-sgbh-npc-settings')[0]).map(textOf).join('|')),
    'B1 队列标题写明「选几队发几路」');

  // 勾第二支 → 两份一起写
  ctx.clearLogs();
  const chk2 = chks.filter((c) => attrOf(c, 'data-sgbh-npc-preset') === '1|2')[0];
  chk2.checked = true;
  chk2.dispatch('change');
  eq(prof.mobHunt.presetIds.join(','), '1|1,1|2', 'B1 勾 1|2 → mobHunt.presetIds=[1|1,1|2]');
  eq(prof.campRaid.presetIds.join(','), '1|1,1|2', 'B1 勾 1|2 → campRaid.presetIds 同步相同');
  ok(prof.mobHunt.presetIds === prof.campRaid.presetIds, 'B1 勾选后两份仍是同一个数组');
  const cfgLog = ctx.findLogs('config/change').filter((l) => (l.fields || {}).field === 'presetIds' && (l.fields || {}).shared === true).pop();
  ok(!!cfgLog, 'B1 写 config/change 日志（field=presetIds, shared=true）');
  eq(cfgLog.fields.count, 2, 'B1 日志 count=2');

  // 取消 → 两份一起回
  chk2.checked = false;
  chk2.dispatch('change');
  eq(prof.mobHunt.presetIds.join(','), '1|1', 'B1 取消 1|2 → mobHunt 回到 [1|1]');
  eq(prof.campRaid.presetIds.join(','), '1|1', 'B1 取消 1|2 → campRaid 同步');
}

// =====================================================================
console.log('\n=== M-C: 选 k 队发 k 路（同队列两 kind 都认） ===');
{
  function raidEnv(kind, presetIds) {
    const cand = { kind: kind, source: 'GcMapSearch', level: 7, x: 731, y: 156, nodeId: '555006', nodeType: 6, metaId: '', metaVia: '', name: '', foundAt: NOW, requestSeq: 1, rallyCost: 25, physicalExertion: 25 };
    const t = setup({
      kind: kind, presetIds: presetIds.slice(), presets: [P1, P2],
      campRows: (kind === 'camp') ? [cand] : [], mobRows: (kind === 'mob') ? [cand] : []
    });
    t.M._attackRt()[kind].lastTeam = null;
    t.M._attackRt()[kind].lastTeamAt = 0;
    return t;
  }
  // 选 2 队 → mob 发 2 路
  const a = raidEnv('mob', ['1|1', '1|2']);
  eq(a.M.cfgOf('mob').cfg.presetIds.join(','), '1|1,1|2', 'C1 选 2 队 → mob cfg presetIds 2 条');
  eq(a.M.teamBatchOf('mob').batchReadyCount, 2, 'C1 batchReadyCount=2');
  eq((a.M.teamBatchOf('mob').batchKeys || []).join(','), '1|1,1|2', 'C1 批次按勾选顺序 [1|1,1|2]');
  a.ctx.clearLogs();
  eq(a.M._tryAttack('mob', 'M-C-mob2').ok, true, 'C1 mob 出征 ok');
  eq(a.env.sentPackets.filter((p) => p.key === 411).length, 2, 'C1 选 2 队 → mob 发 2 个 411 包（2 路）');
  eq(a.env.sentPackets[0].pkt.heroes.join(','), '2304,2305,3402', 'C1 第 1 路用预设 1|1 的英雄');
  eq(a.env.sentPackets[1].pkt.heroes.join(','), '3403,3404,3405', 'C1 第 2 路用预设 1|2 的英雄');
  eq(a.M._mobCampCounts('mob').attackSentCount, 2, 'C1 attackSentCount += 2');
  a.M._stop('mob', 'M-C', 'manual');

  // 同一份队列 → camp 也发 2 路
  const b = raidEnv('camp', ['1|1', '1|2']);
  eq(b.M.cfgOf('camp').cfg.presetIds.join(','), '1|1,1|2', 'C1 同一份队列 → camp cfg presetIds 同样 2 条');
  b.ctx.clearLogs();
  eq(b.M._tryAttack('camp', 'M-C-camp2').ok, true, 'C1 camp 出征 ok');
  eq(b.env.sentPackets.filter((p) => p.key === 411).length, 2, 'C1 选 2 队 → camp 发 2 个 411 包（2 路）');
  const sends = b.ctx.findLogs('camp/attack-send');
  eq(sends.length, 2, 'C1 2 条 camp/attack-send（每队一条）');
  eq(sends.map((l) => l.fields.batchPresetKey).join(','), '1|1,1|2', 'C1 send 日志 batchPresetKey 按勾选顺序');
  eq(sends[1].fields.batchTotal, 2, 'C1 send[1].batchTotal=2');
  eq(sends[1].fields.batchSentBefore, 1, 'C1 send[1].batchSentBefore=1');
  b.M._stop('camp', 'M-C', 'manual');

  // 只勾 1 队 → 1 路
  const c = raidEnv('mob', ['1|1']);
  c.ctx.clearLogs();
  c.M._tryAttack('mob', 'M-C-one');
  eq(c.env.sentPackets.filter((p) => p.key === 411).length, 1, 'C1 只勾 1 队 → 只发 1 路');
  c.M._stop('mob', 'M-C', 'manual');
}

// =====================================================================
console.log('\n=== M-D: batch 队列余位 / 英雄忙 / 共享英雄 / 无兵 / 目标分配 / 重复预设 ===');
{
  const c = candOf({ nodeId: '555001', x: 731, y: 156, foundAt: NOW });

  // ① 队列余位 1（勾 2 队）→ 只发 1 路
  {
    const t = setup({ presetIds: ['1|1', '1|2'], presets: [P1, P2], campRows: [c], queueLimit: 6, queueUsed: 5 });
    t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
    const tb = t.M.teamBatchOf('camp');
    eq(tb.batchQueueRemain, 1, 'D1 队列余位=1');
    eq(tb.batchMax, 1, 'D1 batchMax=min(2 队, 余位 1)=1');
    const res = t.M._tryAttack('camp', 'M-D-queue1');
    eq(res.batchSent, 1, 'D1 batchSent=1（不绕过队列上限）');
    eq(t.env.sentPackets.length, 1, 'D1 只发 1 个包');
    t.M._stop('camp', 'M-D', 'manual');
  }
  // ② 队列余位 0 → march-queue-full，不发包
  {
    const t = setup({ presetIds: ['1|1', '1|2'], presets: [P1, P2], campRows: [c], queueLimit: 6, queueUsed: 6 });
    t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
    t.ctx.clearLogs();
    const res = t.M._tryAttack('camp', 'M-D-queuefull');
    eq(res.ok, false, 'D2 队列满 tryAttack 未发送');
    eq(res.skipped, 'march-queue-full', "D2 skipped='march-queue-full'");
    eq(t.env.sentPackets.length, 0, 'D2 队列满不发包');
    const waitF = t.ctx.findLogs('camp/attack-wait').pop().fields;
    eq(waitF.reason, 'march-queue-full', 'D2 attack-wait reason=march-queue-full');
    eq(waitF.batchReadyCount, 2, 'D2 attack-wait 带 batchReadyCount=2');
    eq(waitF.batchMax, 0, 'D2 attack-wait 带 batchMax=0');
    t.M._stop('camp', 'M-D', 'manual');
  }
  // ③ 第 2 队英雄忙 → 只发可用 1 路
  {
    const heroes = HEROES.map((h) => (h.id === 3403 ? Object.assign({}, h, { heroStates: 3 }) : h));
    const t = setup({ presetIds: ['1|1', '1|2'], presets: [P1, P2], campRows: [c], heroes });
    t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
    const tb = t.M.teamBatchOf('camp');
    eq(tb.batchReadyCount, 1, 'D3 batchReadyCount=1（第 2 队英雄忙）');
    eq((tb.batchSkipped || []).map((s) => s.presetKey + ':' + s.reason).join(','), '1|2:hero-busy', 'D3 跳过原因 hero-busy');
    const res = t.M._tryAttack('camp', 'M-D-busy');
    eq(res.batchSent, 1, 'D3 batchSent=1');
    eq(t.env.sentPackets.length, 1, 'D3 只发 1 个包');
    eq(t.env.sentPackets[0].pkt.heroes.join(','), '2304,2305,3402', 'D3 发的是可用的 1|1');
    t.M._stop('camp', 'M-D', 'manual');
  }
  // ④ 两队共享英雄 → 只取先满足的一队
  {
    const shared = presetOf(1, 9, ['2304', '3404', '3405'], ['祝融', '马超', '黄忠'], 300);
    const t = setup({ presetIds: ['1|1', '1|9'], presets: [P1, shared], campRows: [c] });
    t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
    const tb = t.M.teamBatchOf('camp');
    eq((tb.batchKeys || []).join(','), '1|1', 'D4 共享英雄只取先满足的 1|1');
    ok((tb.batchSkipped || []).some((s) => s.reason === 'hero-shared'), 'D4 记录 skipped hero-shared');
    t.M._stop('camp', 'M-D', 'manual');
  }
  // ⑤ 第 2 队无兵 → 跳过
  {
    const empty = presetOf(1, 8, ['3403', '3404', '3405'], ['赵云', '马超', '黄忠'], 0);
    const t = setup({ presetIds: ['1|1', '1|8'], presets: [P1, empty], campRows: [c] });
    t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
    const tb = t.M.teamBatchOf('camp');
    eq((tb.batchKeys || []).join(','), '1|1', 'D5 无兵的第 2 队被跳过');
    eq(t.M._tryAttack('camp', 'M-D-nosoldier').batchSent, 1, 'D5 batchSent=1');
    eq(t.env.sentPackets.length, 1, 'D5 只发 1 个包');
    t.M._stop('camp', 'M-D', 'manual');
  }
  // ⑥ 2 候选 → 每队各打一个；1 候选 → 两队打同一候选；重复预设只发 1 次
  {
    const c1 = candOf({ nodeId: '556001', x: 700, y: 150, foundAt: NOW });
    const c2 = candOf({ nodeId: '556002', x: 710, y: 160, foundAt: NOW });
    const t = setup({ presetIds: ['1|1', '1|2'], presets: [P1, P2], campRows: [c1, c2] });
    t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
    const res = t.M._tryAttack('camp', 'M-D-2cand');
    eq(res.batchSent, 2, 'D6 2 候选 → batchSent=2');
    eq((res.batchCandidateKeys || []).join(','), '556001|700,150,556002|710,160', 'D6 两队各打一个候选');
    eq(t.env.sentPackets[0].pkt.x, 700, 'D6 第 1 包打 (700,150)');
    eq(t.env.sentPackets[1].pkt.x, 710, 'D6 第 2 包打 (710,160)');
    t.M._stop('camp', 'M-D', 'manual');
  }
  {
    const c1 = candOf({ nodeId: '556003', x: 720, y: 150, foundAt: NOW });
    const t = setup({ presetIds: ['1|1', '1|2'], presets: [P1, P2], campRows: [c1] });
    t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
    const res = t.M._tryAttack('camp', 'M-D-1cand');
    eq(res.batchSent, 2, 'D6 1 候选 → 两队都发（同批复用）');
    eq((res.batchCandidateKeys || []).join('|'), '556003|720,150|556003|720,150', 'D6 两个包都打同一候选');
    eq((res.batchPresetKeys || []).join(','), '1|1,1|2', 'D6 预设仍然各不相同');
    t.M._stop('camp', 'M-D', 'manual');
  }
  {
    const c1 = candOf({ nodeId: '556004', x: 720, y: 150, foundAt: NOW });
    const t = setup({ presetIds: ['1|1', '1|1'], presets: [P1, P2], campRows: [c1] });
    t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
    eq(t.M.teamBatchOf('camp').batchReadyCount, 1, 'D6 同一预设只进批次一次');
    eq(t.M._tryAttack('camp', 'M-D-dup').batchSent, 1, 'D6 batchSent=1');
    eq(t.env.sentPackets.length, 1, 'D6 只发 1 个包');
    t.M._stop('camp', 'M-D', 'manual');
  }
}

// =====================================================================
console.log('\n=== M-OFFCMP: 官方快照来自别的出征类型（如集结加入 11）时不参与 setout 字段对照 ===');
{
  const c = candOf({ nodeId: '566001', x: 720, y: 150, foundAt: NOW });
  const t = setup({ presetIds: ['1|1'], presets: [P1], campRows: [c] });
  t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
  t.M._recOff({ setoutType: 11, nodeType: 1, x: 1015, y: 840, heroes: [], soldiers: [], timeMetaId: '-1' }, 411, 'test');
  t.ctx.clearLogs();
  t.M._tryAttack('camp', 'M-OFFCMP');
  const sendF = (t.ctx.findLogs('camp/attack-send').pop() || {}).fields || {};
  eq((sendF.officialCompare || {}).note, 'setoutType-mismatch', 'OFFCMP1 不同 setoutType 的官方快照不参与对照');
  eq(t.ctx.findLogs('compare/setout-x').length, 0, 'OFFCMP2 不同出征类型不写 compare/setout-* 误报');
  t.M._stop('camp', 'M-OFFCMP', 'manual');
}

// =====================================================================
console.log('\n=== M-E: 体力折扣 / 体力不足停 / 队列未知 / 候选冷却 ===');
{
  // 体力折扣（HeroUtils -0.2 → 25 × 0.8 = 20），体力 24 仍可发
  const c = candOf({ nodeId: '564001', x: 731, y: 156, foundAt: NOW });
  const t = setup({ presetIds: ['1|1'], presets: [P1], campRows: [c], stamina: 24, heroUtils: () => -0.2 });
  t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
  t.ctx.clearLogs();
  const res = t.M._tryAttack('camp', 'M-E-discount');
  eq(res.ok, true, 'E1 折扣后体力足够 → ok');
  const sendF = t.ctx.findLogs('camp/attack-send').pop().fields;
  eq(sendF.staminaCost, 20, 'E1 折扣后 staminaCost=20');
  eq(sendF.staminaRawCost, 25, 'E1 staminaRawCost=25');
  eq(sendF.staminaDiscountFactor, 0.8, 'E1 staminaDiscountFactor=0.8');
  t.M._stop('camp', 'M-E', 'manual');
}
{
  // 体力不足 → 停止 + hint 文案
  const c = candOf({ nodeId: '564002', x: 731, y: 156, foundAt: NOW });
  const t = setup({ presetIds: ['1|2'], presets: [P2], campRows: [c], stamina: 24 });
  t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
  t.ctx.clearLogs();
  const res = t.M._tryAttack('camp', 'M-E-stamina');
  eq(res.skipped, 'stamina-insufficient', 'E2 体力不足跳过');
  eq(attackPackets(t.env).length, 0, 'E2 体力不足不发包');
  const stopF = t.ctx.findLogs('camp/attack-stop').pop().fields;
  eq(stopF.why, 'stamina-insufficient', 'E2 attack-stop why=stamina-insufficient');
  eq(stopF.hint, '体力不足（当前24，需要25），已停止', 'E2 hint 文案');
  t.M._stop('camp', 'M-E', 'manual');
}
{
  // 队列读不到 → 等待（不猜默认队数）
  const c = candOf({ nodeId: '564003', x: 731, y: 156, foundAt: NOW });
  const t = setup({ presetIds: ['1|1'], presets: [P1], campRows: [c], queueUnknown: true });
  t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
  t.ctx.clearLogs();
  const res = t.M._tryAttack('camp', 'M-E-queueunknown');
  eq(res.ok, false, 'E3 队列未知不发包');
  eq(t.env.sentPackets.length, 0, 'E3 队列未知不发包（不猜）');
  ok(/march-queue/.test(String(t.ctx.findLogs('camp/attack-wait').pop().fields.reason)), 'E3 wait reason 与队列相关');
  t.M._stop('camp', 'M-E', 'manual');
}
{
  // 候选冷却中 → 等待
  const c = candOf({ nodeId: '564004', x: 731, y: 156, foundAt: NOW });
  c.attackCooldownUntil = NOW + 20000;
  const t = setup({ presetIds: ['1|1'], presets: [P1], campRows: [c] });
  t.M._attackRt().camp.lastTeam = null; t.M._attackRt().camp.lastTeamAt = 0;
  t.ctx.clearLogs();
  const res = t.M._tryAttack('camp', 'M-E-cooling');
  eq(res.skipped, 'no-candidate-ready', 'E4 冷却中返回 no-candidate-ready');
  eq(t.ctx.findLogs('camp/attack-wait').pop().fields.reason, 'candidate-cooling', 'E4 reason=candidate-cooling');
  eq(t.env.sentPackets.length, 0, 'E4 冷却中不发包');
  t.M._stop('camp', 'M-E', 'manual');
}

// =====================================================================
console.log('\n=== M-F: 候选页「开始」按钮启动即用集结页保存的等级（流寇 / 山贼营寨） ===');
{
  clearCreated();
  const env = makeGameEnv();
  const ctx = bootHelper(env, (w, h) => {
    const p = h.runtime.config.profiles['900001'];
    p.mobHunt = { enabled: false, autoExecute: false, level: 5, presetIds: ['1|1'] };
    p.campRaid = { enabled: false, autoExecute: false, level: 6, presetIds: ['1|1'] };
    h.runtime.rallyLocalCache = { _pid: '900001', at: NOW, source: 'stub', presets: [], follows: [] };
  });
  selectProfile(ctx);
  const M = ctx.h.MobCampProto;
  ctx.w.__sgbhRefreshMobCamp();
  const mobBtn = () => findByAttr('data-sgbh-mob-toggle').pop();
  const campBtn = () => findByAttr('data-sgbh-camp-toggle').pop();

  // P1-3 统一：会话启停直接开始/停止，不再内联确认。
  mobBtn().click();
  eq(M.statusOf('mob').running, true, 'F1 点流寇「开始」直接启动（不依赖 mobHunt.enabled）');
  eq(M.statusOf('mob').searchLevel, 5, 'F1 用集结页保存的流寇等级 5');
  mobBtn().click();
  eq(M.statusOf('mob').running, false, 'F1 再点「停止」直接停止');

  campBtn().click();
  eq(M.statusOf('camp').running, true, 'F1 点山贼营寨「开始」直接启动');
  eq(M.statusOf('camp').searchLevel, 6, 'F1 用集结页保存的山贼营寨等级 6');
  campBtn().click();
  eq(M.statusOf('camp').running, false, 'F1 再点「停止」直接停止');
}

// =====================================================================
console.log('\n=== M-G: campPeek 短跳 —— 无数据先跳，数据到位 ready + 恢复镜头；已可见不跳；mob 永不跳 ===');
{
  function peekSetup(cand) {
    const env = makeGameEnv();
    const ctx = bootHelper(env, (w, h) => {
      h.runtime.candidatesStore.campRaid = cand ? [cand] : [];
      h.runtime.candidatesStore.mobHunt = [];
    });
    const M = ctx.h.MobCampProto;
    M._sessions().camp.running = true;
    M._sessions().camp.startedAt = Date.now();
    return { env, ctx, M };
  }
  const cand = candOf({ nodeId: '555001', x: 731, y: 156, foundAt: Date.now() });
  const { env, ctx, M } = peekSetup(cand);

  const r1 = M._campPeekEnsure('camp', cand);
  eq(r1.state, 'pending', 'G1 初始 grid 无数据 → pending');
  eq(env.calls.jump.length, 1, 'G1 jumpToMapPos 被调用 1 次（短跳）');
  eq(M.campPeekSupported().active, true, 'G1 peek 在途（active）');
  const startLog = ctx.findLogs('camp/peek-start').pop();
  ok(!!startLog, 'G1 写 camp/peek-start');
  eq(startLog.fields.cameraMoved, true, 'G1 peek-start cameraMoved:true');
  eq(startLog.fields.targetX, 731, 'G1 peek-start targetX=731');
  ok(!!startLog.fields.originCamera && startLog.fields.originCamera.x === 100, 'G1 peek-start originCamera.x=100');

  // 200ms 后 grid 数据到位
  env.grid.occupyData = { serverData: { linkMetaId: '100507' }, npcMeta: { rallyTime: '301|302', rallyCost: 18, power: 123456, level: 7 }, physicalExertion: 12 };
  await sleep(320);
  const readyLog = ctx.findLogs('camp/peek-ready').pop();
  ok(!!readyLog, 'G1 写 camp/peek-ready');
  eq(readyLog.fields.metaId, '100507', 'G1 peek-ready metaId=100507');
  eq(readyLog.fields.timeMetaId, '301', 'G1 peek-ready timeMetaId=301');
  eq(readyLog.fields.rallyCost, 18, 'G1 peek-ready rallyCost=18（真实 npcMeta）');
  eq(cand.metaId, '100507', 'G1 候选行写回 metaId');
  eq(cand.rallyCost, 18, 'G1 候选行写回 rallyCost=18');
  ok(/^campPeek:/.test(String(cand.metaVia)), 'G1 候选行 metaVia 以 campPeek: 开头（' + cand.metaVia + '）');
  eq(env.calls.jump.length, 2, 'G1 jumpToMapPos 共 2 次（短跳 + 官方恢复）');
  const rj = env.calls.jump[1];
  ok(!!rj && rj.x === 100 && rj.y === 50, 'G1 恢复跳到保存的 origin 格 (100,50)', rj);
  eq(env.calls.cameraMove.length, 0, 'G1 官方跳转恢复时不调 cameraMoveToPos');
  const restLog = ctx.findLogs('camp/peek-restore').pop();
  ok(!!restLog && restLog.fields.restored === true, 'G1 写 camp/peek-restore restored:true');
  eq(M._campPeekState().active, false, 'G1 peek 结束 active=false');

  // 缓存命中：再次 ensure 不再跳
  const r2 = M._campPeekEnsure('camp', cand);
  eq(r2.state, 'ready', 'G1 第二次 ensure 返回 ready（缓存）');
  eq(env.calls.jump.length, 2, 'G1 缓存命中后不再跳镜头');
  const tm = M._campTimeMetaOf(cand, {});
  eq(tm.timeMetaId, '301', 'G1 campTimeMetaOf timeMetaId=301');
  eq(tm.timeMetaSource, 'node-peek', "G1 campTimeMetaOf timeMetaSource='node-peek'");
  const cost = M._mobStaminaCostOf('camp', cand, {});
  eq(cost.cost, 18, 'G1 mobStaminaCostOf cost=18（真实 rallyCost 优先于 level fallback）');
  M._campPeekAbort('cleanup');
}
{
  // 目标格已可见 → 直接读快照，不跳镜头
  const cand = candOf({ nodeId: '555004', x: 731, y: 156, foundAt: Date.now() });
  const env = makeGameEnv();
  const ctx = bootHelper(env, (w, h) => { h.runtime.candidatesStore.campRaid = [cand]; });
  const M = ctx.h.MobCampProto;
  M._sessions().camp.running = true;
  env.grid.occupyData = { serverData: { linkMetaId: '100507' }, npcMeta: { rallyTime: '302|303', rallyCost: 20 } };
  const r = M._campPeekEnsure('camp', cand);
  eq(r.state, 'ready', 'G2 可见时直接 ready');
  eq(env.calls.jump.length, 0, 'G2 可见时不跳镜头');
  eq(cand.metaId, '100507', 'G2 候选行 metaId 写入');
  eq(cand.rallyTime, '302|303', 'G2 候选行 rallyTime 写入');
  eq(M._campTimeMetaOf(cand, {}).timeMetaId, '302', 'G2 timeMetaId 取真实 rallyTime 首段 302');
}
{
  // mob 永不短跳
  const cand = candOf({ kind: 'mob', nodeId: '666001', x: 77, y: 88, nodeType: 2, foundAt: Date.now() });
  const env = makeGameEnv();
  const ctx = bootHelper(env, (w, h) => { h.runtime.candidatesStore.mobHunt = [cand]; });
  const M = ctx.h.MobCampProto;
  M._sessions().mob.running = true;
  const r = M._campPeekEnsure('mob', cand);
  eq(r.state, 'skip', 'G3 mob 时 campPeekEnsure 返回 skip');
  eq(env.calls.jump.length, 0, 'G3 mob 不调用 jumpToMapPos');
  eq(env.calls.cameraMove.length, 0, 'G3 mob 不调用 cameraMoveToPos');
  eq(M._campPeekState().active, false, 'G3 mob peek 未激活');
  eq(M._campPeekInfoOf('mob', cand, null).jumped, false, 'G3 mob campPeekInfo.jumped=false');
}
{
  // 探针能力（只读）
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const sp = ctx.h.MobCampProto._campPeekSupportedOf();
  eq(sp.hasCameraManager, true, 'G4 hasCameraManager:true');
  eq(sp.hasCurrentPos, true, 'G4 hasCurrentPos:true');
  eq(sp.hasMoveApi, true, 'G4 hasMoveApi:true');
  eq(sp.hasMapUtils, true, 'G4 hasMapUtils:true');
  eq(sp.timeoutMs, 4000, 'G4 timeoutMs=4000');
  eq(sp.pollMs, 200, 'G4 pollMs=200');
  eq(sp.cacheMs, 15000, 'G4 cacheMs=15000');
  eq(sp.maxAttempts, 2, 'G4 maxAttempts=2');
}

// =====================================================================
console.log('\n=== M-G8: 屏幕中心坐标用 cc.screen.windowSize（官方 getMapPosByScreenPos 口径）优先 ===');
{
  const env = makeGameEnv();
  env.win.cc.screen = { windowSize: { width: 1500, height: 800 } };
  env.win.cc.view = { getVisibleSize: () => ({ width: 720, height: 1280 }) };
  const seen = [];
  env.camMgr.currentTouchCamera = {
    getMapPosByScreenPos(p) {
      seen.push(p && p.x);
      return (p && Math.abs(p.x - 750) <= 1) ? { x: 11, y: 22, z: -33 } : null;
    }
  };
  const ctx = bootHelper(env);
  const o = ctx.h.MobCampProto._campPeekOriginOf();
  eq(o.via, 'ground-center:getMapPosByScreenPos', 'M-G8a 地面中心经 getMapPosByScreenPos 成功（不再落 camera-node fallback）');
  eq(o.fallbackCameraNode, false, 'M-G8b fallbackCameraNode=false');
  eq(o.screen && o.screen.source, 'cc.screen.windowSize', 'M-G8c 屏幕中心取 cc.screen.windowSize');
  eq(seen[0], 750, 'M-G8d 传给 getMapPosByScreenPos 的 x = windowSize.width/2 = 750（不是 visibleSize 的 360）');
}

console.log('\n=== M-G5: 跳转带当前 ortho（不改缩放）+ 恢复等落地复核（不立即补跳） ===');
{
  const cand = candOf({ nodeId: '555010', x: 731, y: 156, foundAt: Date.now() });
  const env = makeGameEnv();
  env.camMgr.currentCamera.orthoHeight = 2.2;
  // 提供 ground 采样（把屏幕中心映射到当前 camera node 位置），模拟真机 ground-center 路径
  env.camMgr.cameraControl = {
    getMapPosByScreenPos(p) {
      const pos = env.camMgr.currentCamera.node.position;
      return { x: pos.x, y: 0, z: pos.z };
    }
  };
  const ctx = bootHelper(env, (w, h) => { h.runtime.candidatesStore.campRaid = [cand]; });
  const M = ctx.h.MobCampProto;
  M._sessions().camp.running = true;
  M._campPeekEnsure('camp', cand);
  eq(env.calls.jump.length, 1, 'G5-1 短跳发出');
  eq(env.calls.jump[0].ortho, 2.2, 'G5-2 跳转带当前 ortho=2.2（不落默认 2.6）');
  env.grid.occupyData = { serverData: { linkMetaId: '100507' }, npcMeta: { rallyTime: '301|302', rallyCost: 18 } };
  env.camMgr.currentCamera.node.position = { x: 900, y: 0, z: -900 };
  await sleep(320);
  eq(env.calls.cameraMove.length, 0, 'G5-3 官方跳转恢复刚返回时不做立即 backup（等落地复核）');
  const rLog = ctx.findLogs('camp/peek-restore').pop();
  ok(!!rLog && rLog.fields.restoreOffTarget === true && rLog.fields.backupRestore === false,
    'G5-4 恢复日志：刚落跳时 off-target 但未立刻 backup');
  await sleep(560);
  eq(env.calls.cameraMove.length, 0, 'G5-5 官方跳转恢复路径不再立刻补跳（等官方 0.2s 动画落地）');
  ok(!ctx.findLogs('camp/peek-restore').some((l) => /backup restore once/.test(String(l.msg))), 'G5-6 不写 backup restore once 日志');
  M._campPeekAbort('cleanup');
}

console.log('\n=== M-H: 候选只保留最新一条 + 计数累加/重置 + UI 只显示计数行 ===');
{
  function reply(nodeId, x, y, metaId) {
    const env = reply.env;
    env.state.nextReply = {
      nodeId: (nodeId === null || nodeId === undefined) ? null : { nodeId: Number(nodeId), nodeType: 6 },
      x: x, y: y, metaId: metaId || ''
    };
  }
  const env = makeGameEnv();
  const ctx = bootHelper(env, (w, h) => {
    const p = h.runtime.config.profiles['900001'];
    p.campRaid = { enabled: true, autoExecute: false, level: 7, presetIds: ['1|1'] };
    p.mobHunt = { enabled: true, autoExecute: false, level: 7, presetIds: ['1|1'] };
  });
  reply.env = env;
  const M = ctx.h.MobCampProto;
  const runtime = ctx.runtime;

  // ① 连续 3 次不同搜索结果 → store.length 始终 ≤1 且最新覆盖
  runtime.candidatesStore.campRaid = [
    { kind: 'camp', level: 7, x: 1, y: 1, nodeId: 'old1', nodeType: 6 },
    { kind: 'camp', level: 7, x: 2, y: 2, nodeId: 'old2', nodeType: 6 }
  ];
  const nodes = [['111001', 731, 156], ['111002', 500, 600], ['111003', 900, 100]];
  for (let i = 0; i < nodes.length; i++) {
    M._searchThrottleReset();
    ctx.clearLogs();
    M._sendSearchRequest('camp', 7, 'test-M-H');
    reply(nodes[i][0], nodes[i][1], nodes[i][2], '100507');
    M._handleSearchReply('bytes');
    const list = M._candidatesOf('camp');
    ok(list.length <= 1, 'H1 第 ' + (i + 1) + ' 次搜索后 store.length ≤1（' + list.length + '）');
    eq(list[0] && list[0].nodeId, nodes[i][0], 'H1 第 ' + (i + 1) + ' 次候选 = 最新 nodeId ' + nodes[i][0]);
  }
  eq(M._candidatesOf('camp')[0].nodeId, '111003', 'H1 最终候选 = 最后一次');
  eq(M._candidatesOf('camp').length, 1, 'H1 最终 store 只有 1 条');

  // ② 未找到 → 清空当前候选
  M._searchThrottleReset();
  M._sendSearchRequest('camp', 7, 'test-M-H');
  reply(null, 0, 0, '');
  M._handleSearchReply('bytes');
  eq(M._candidatesOf('camp').length, 0, 'H2 not found → 当前候选清空（0 条）');

  // ③ 计数累加 + start 重置
  M._mobCampCountsReset('camp');
  function searchWith(nodeId, x, y) {
    M._searchThrottleReset();
    M._sendSearchRequest('camp', 7, 'test-M-H');
    reply(nodeId, x, y, '100507');
    M._handleSearchReply('bytes');
  }
  searchWith('222001', 731, 156);
  searchWith(null, 0, 0);
  searchWith('222002', 100, 200);
  const cnt = M._mobCampCounts('camp');
  eq(cnt.foundCount, 2, 'H3 foundCount=2');
  eq(cnt.notFoundCount, 1, 'H3 notFoundCount=1');
  ok(cnt.searchCount >= 2, 'H3 searchCount ≥ 2（' + cnt.searchCount + '）');
  ok(/\*/.test(String(cnt.lastFoundNodeMask)), 'H3 lastFoundNodeMask 是掩码（' + cnt.lastFoundNodeMask + '）');
  eq(cnt.lastFoundX, 100, 'H3 lastFoundX=最近一次 100');
  eq(cnt.lastFoundY, 200, 'H3 lastFoundY=最近一次 200');
  M._start('camp', 'test-M-H');
  const after = M._mobCampCounts('camp');
  eq(after.foundCount, 0, 'H3 start 后 foundCount 重置为 0');
  eq(after.notFoundCount, 0, 'H3 start 后 notFoundCount 重置为 0');
  eq(after.attackSentCount, 0, 'H3 start 后 attackSentCount 重置为 0');
  M._stop('camp', 'test-M-H', 'manual');

  // ④ 计数独立（mob / camp 各自一份）
  eq(M._mobCampCounts('mob').foundCount, 0, 'H4 mob 计数独立（0）');

  // ⑤ UI：无历史候选行，只显示计数行
  clearCreated();
  const env2 = makeGameEnv();
  const ctx2 = bootHelper(env2);
  const runtime2 = ctx2.runtime;
  runtime2.panels = runtime2.panels || {};
  runtime2.panels.mapCarListEl = findByAttr('data-sgbh-map-car-list')[0];
  runtime2.panels.mapTreListEl = findByAttr('data-sgbh-map-tre-list')[0];
  runtime2.candidatesStore.campRaid = [
    { kind: 'camp', source: 'GcMapSearch', level: 7, x: 321, y: 654, nodeId: '444001', nodeType: 6, metaId: '100507', foundAt: Date.now(), requestSeq: 3 }
  ];
  ctx2.w.__sgbhRefreshMobCamp();
  const campList = findByAttr('data-sgbh-camp-list').pop();
  ok(!!campList, 'H5 找到 data-sgbh-camp-list 容器');
  const kids = campList.children || [];
  eq(kids.filter((k) => k.attrs && k.attrs['data-sgbh-camp-row']).length, 0, 'H5 列表里没有 data-sgbh-camp-row 历史行');
  eq(findByAttr('data-sgbh-mob-row').length, 0, 'H5 全页没有 data-sgbh-mob-row 历史行');
  const countEls = kids.filter((k) => k.attrs && k.attrs['data-sgbh-camp-count']);
  eq(countEls.length, 1, 'H5 列表里恰好 1 个 data-sgbh-camp-count 元素');
  const t = String(countEls[0].textContent || '');
  ok(/候选 1/.test(t), 'H5 计数行含候选数（' + t + '）');
  ok(/搜索 \d+ 次/.test(t), 'H5 计数行含「搜索 N 次」');
  ok(/找到 \d+ 次/.test(t), 'H5 计数行含「找到 N 次」');
  ok(/已出征 \d+ 次/.test(t), 'H5 计数行含「已出征 N 次」');
  ok(!/格 321:654/.test(t), 'H5 计数行不含坐标明细（只留日志）');
  runtime2.candidatesStore.campRaid = [];
  ctx2.w.__sgbhRefreshMobCamp();
  const kids2 = findByAttr('data-sgbh-camp-list').pop().children || [];
  const t2 = String((kids2.filter((k) => k.attrs && k.attrs['data-sgbh-camp-count'])[0] || {}).textContent || '');
  ok(/候选 0/.test(t2), 'H5 无候选时计数行显示候选 0（' + t2 + '）');
  eq(kids2.filter((k) => k.attrs && k.attrs['data-sgbh-camp-empty']).length, 0, 'H5 未运行时不显示重复的空态提示');
}

console.log('\n=== I: npcUnlocked 探针缓存（同一等级 30s 内不重复调用/报错） ===');
{
  const env = makeGameEnv();
  let calls = 0;
  env.win.cc.MilestoneSysManager = {
    Instance: {
      npcUnlocked(level, _tip) {
        calls++;
        throw new Error("Cannot read properties of undefined (reading 'value')");
      }
    }
  };
  const ctx = bootHelper(env);
  const M = ctx.h.MobCampProto;
  ctx.clearLogs();
  const r1 = M._mobNpcUnlocked(1);
  eq(r1.via, 'unavailable', 'I1 已知 null 读 value 异常降为 unavailable');
  eq(r1.err, '', 'I1 unavailable 不带 err');
  eq(calls, 1, 'I1 首次调用 1 次');
  const r2 = M._mobNpcUnlocked(1);
  eq(r2.via, 'unavailable', 'I2 缓存结果仍为 unavailable');
  eq(calls, 1, 'I2 30s 内不重复调用游戏探针');
  eq(ctx.findLogs('camp/search-request').length, 0, 'I3 unavailable 不写 camp/search-request WARN');
  const r3 = M._mobNpcUnlocked(2);
  eq(calls, 2, 'I4 换等级仍调用探针（缓存按 level 区分）');
  ok(r3.via === 'unavailable', 'I4 换等级结果仍降级为 unavailable');
}

console.log('\n=== J: pending TTL 过期留墓碑 + 迟到回包丢弃（B1/B4）===');
{
  // 请求方没回包、TTL 过期：条目必须移进墓碑（不能只删掉留个空位），
  // 否则迟到的回包会被下一条请求认领（串号）。
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const M = ctx.h.MobCampProto;
  const drain = () => { while (M._searchPending().length) M._attributePending(); };
  drain();
  M._searchThrottleReset();
  M._sendSearchRequest('camp', 7, 'test-J-B1');
  const rt = M._searchRtOf();
  eq(M._searchPending().length, 1, 'J1 请求发出后 pending=1');
  rt.pending.forEach((p) => { p.at = Date.now() - 60000; });
  ctx.clearLogs();
  const got = M._attributePending();
  eq(got, null, 'J2 TTL 过期时不把请求交给任何回包');
  eq(M._searchPending().length, 0, 'J3 过期条目已从 pending 移出');
  eq((rt.abandoned || []).length, 1, 'J4 过期条目留了墓碑（abandoned=1）');
  ok(ctx.findLogs('mobcp/search-info').some((l) => /dropped \(once per seq\)/.test(String(l.msg)) && l.fields.reason === 'ttl-expired'), 'J5 丢弃写了统一日志（reason=ttl-expired）');
  const expAfterTtl = rt.expired;
  // 迟到回包：墓碑先出，回包必须被丢弃，不能变成营寨候选；同一 seq 不重复记账。
  env.state.nextReply = { nodeId: { nodeId: 777001, nodeType: 6 }, x: 5, y: 6 };
  const cands0 = JSON.stringify(M._candidatesOf('camp'));
  ctx.clearLogs();
  M._handleSearchReply('bytes');
  eq(JSON.stringify(M._candidatesOf('camp')), cands0, 'J6 迟到回包不生成营寨候选（被墓碑吞掉）');
  eq(rt.expired, expAfterTtl, 'J7 同一 seq 只记一次丢弃（TTL 过期 + 墓碑命中不重复计数）');
  ok(!ctx.findLogs('mobcp/search-info').some((l) => /dropped \(once per seq\)/.test(String(l.msg))), 'J8 墓碑命中不再重复写丢弃日志');
}

console.log('\n=== J2: 回包按 owner 匹配，不是纯 FIFO（B2）===');
{
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const M = ctx.h.MobCampProto;
  while (M._searchPending().length) M._attributePending();
  M._searchThrottleReset();
  const rt = M._searchRtOf();
  rt.abandoned = [];
  // 资源节点枚举：stub 没带，真实游戏里 PsMapNodeType 有 NEW_RES；这里显式给出以便区分 quick 回包。
  env.win.sg.PsMapNodeType.NEW_RES = 5;
  // camp 先发、quick 后发，但 quick 的回包先到：必须交给 quick，而不是队首的 camp。
  M._searchThrottleReset();
  const rc = M._sendSearchRequest('camp', 7, 'test-J2-camp');
  const rq = M._quickSearchOf('res', 3, 'test-J2-quick', 'FOOD', true);
  eq(rc.ok && rq.ok, true, 'J2-1 camp 与 quick 两个请求同时在途');
  const owners = M._searchPending().map((p) => p.owner).join(',');
  eq(owners, 'camp,quick', 'J2-2 pending 顺序是 camp→quick');
  const pend = M._attributePending(5);
  eq(pend && pend.owner, 'quick', 'J2-3 资源回包（nodeType=NEW_RES）归给 quick，不抢 camp');
  eq(M._searchPending().length, 1, 'J2-4 camp 仍留在 pending');
  // 营寨回包（nodeType=6=WORLD_BOSS）归 camp。
  const pend2 = M._attributePending(6);
  eq(pend2 && pend2.owner, 'camp', 'J2-5 营寨回包归给 camp');
  // 识别不到 nodeType：保留 FIFO，但记 ownerAmbiguous。
  M._searchThrottleReset();
  const r3 = M._sendSearchRequest('camp', 7, 'test-J2-camp2');
  eq(r3.ok, true, 'J2-6 再发一条 camp 请求');
  const amb0 = rt.ownerAmbiguous || 0;
  const pend3 = M._attributePending(null);
  eq(pend3 && pend3.owner, 'camp', 'J2-7 无法识别 owner 时退回 FIFO');
  eq((rt.ownerAmbiguous || 0), amb0 + 1, 'J2-8 退回 FIFO 时记 ownerAmbiguous');
  // owner 不匹配：回包指向没有在途请求的 owner，绝不能交给别人。
  M._searchThrottleReset();
  M._sendSearchRequest('camp', 7, 'test-J2-camp3');
  const mis0 = rt.ownerMismatch || 0;
  eq(M._attributePending(2), null, 'J2-9 指向无在途请求的 owner 时返回 null（不串号）');
  eq((rt.ownerMismatch || 0), mis0 + 1, 'J2-10 记 ownerMismatch');
  while (M._searchPending().length) M._attributePending();
}

console.log('\n=== K: 按 owner 分通道限流（B7）===');
{
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const M = ctx.h.MobCampProto;
  while (M._searchPending().length) M._attributePending();
  M._searchThrottleReset();
  ctx.runtime.config.quickGather = { searchGapMs: 1500, searchTimeoutMs: 5000 };
  const r1 = M._quickSearchOf('res', 3, 'test-K-quick', 'FOOD', true);
  const r2 = M._sendSearchRequest('camp', 7, 'test-K-camp');
  eq(r1.ok, true, 'K1 一键采集请求已发出');
  eq(r2.ok, true, 'K2 同一瞬间营寨请求也能发出（不共用一条通道）');
  const r3 = M._quickSearchOf('res', 4, 'test-K-quick2', 'WOOD', true);
  eq(r3.skipped, 'throttle', 'K3 同一 owner 仍在自己的间隔内被限流');
  eq(M._searchGapMsOf('quick'), 1500, 'K4 quick 通道间隔取配置 searchGapMs');
  ok(M._searchGapMsOf('camp') !== M._searchGapMsOf('quick'), 'K5 不同 owner 的间隔各自独立');
}

console.log('\n=== L: start → stop → start 后搜索回包处理器仍重新注册（B1 回归）===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env, (w, h) => {
    const p = h.runtime.config.profiles['900001'];
    p.campRaid = { enabled: true, autoExecute: true, level: 7, presetIds: ['1|1'] };
    p.mobHunt = { enabled: true, autoExecute: true, level: 7, presetIds: ['1|1'] };
    h.runtime.rallyLocalCache = { _pid: '900001', at: NOW, source: 'stub', presets: [P1], follows: [] };
    env.win.cc.CommonData.instance.stamina = 500;
    env.win.cc.CommonData.instance.citySoldiersData = { '1': { count: 5000 } };
    env.win.cc.SLGUIUtils = { getMarchQueueNumData() { return { unlockNum: 6, maxNum: 6 }; }, curMarchNum: 0 };
    env.win.ME = { heroSystem: { getAllHasHero() { return HEROES; } } };
    env.sg.GcNoticeInfo = class GcNoticeInfo {};
  });
  const M = ctx.h.MobCampProto;
  const B = ctx.h.MsgBus;
  // 真实链路：MsgBus 把 314 / 316 注册进 MsgMgr，回包从 MsgMgr 的 handler 进来。
  const busOwners = (key) => {
    const st = B.state().filter((x) => String(x.msgKey) === String(key))[0];
    return st ? (st.handlers || []).join(',') : '';
  };
  while (M._searchPending().length) M._attributePending();

  M._start('camp', 'test-L-1');
  ok(busOwners(314).indexOf('mobcamp.search') >= 0, 'L1 start 后 314 注册 mobcamp.search（' + busOwners(314) + '）');
  ok(busOwners(316).indexOf('mobcamp.search-info') >= 0, 'L1b start 后 316 注册 mobcamp.search-info（' + busOwners(316) + '）');

  M._stop('camp', 'test-L-1', 'manual');
  ok(busOwners(314).indexOf('mobcamp.search') === -1, 'L2 stop 后 314 摘掉 mobcamp.search');
  ok(busOwners(316).indexOf('mobcamp.search-info') === -1, 'L2b stop 后 316 摘掉 mobcamp.search-info');
  eq(M.searchState().msgs.bindVia, '', 'L2c stop 后绑定标记已回到未绑定口径（bindVia 空）');

  // 关键回归：停一次之后再启动，必须重新把 314 / 316 注册回 MsgBus。
  // 旧实现只摘 handler、不清 searchRt.msgs.mgrs，ensureReplyBound 第一条就 return，
  // 于是之后所有搜索回包都没有处理器（回包全丢）。
  M._start('camp', 'test-L-2');
  ok(busOwners(314).indexOf('mobcamp.search') >= 0, 'L3 二次 start 后 314 重新注册 mobcamp.search（' + busOwners(314) + '）');
  ok(busOwners(316).indexOf('mobcamp.search-info') >= 0, 'L3b 二次 start 后 316 重新注册 mobcamp.search-info（' + busOwners(316) + '）');
  eq(M.searchState().msgs.bindVia, 'MsgBus', 'L3c 二次 start 后 bindVia=MsgBus');

  // 重新注册后的回包必须真正走通：候选更新 + 搜索信息生效 + 无「无 handler」日志。
  ctx.clearLogs();
  M._searchThrottleReset();
  M._sendSearchRequest('camp', 7, 'test-L-reply');
  env.state.nextReply = { nodeId: { nodeId: 314001, nodeType: 6 }, x: 731, y: 156, metaId: '100507' };
  ok(typeof env.msgHandlers['314'] === 'function', 'L4 MsgMgr 上有 314 的注册入口');
  env.msgHandlers['314']('bytes');
  env.msgHandlers['314']('bytes');   // 第二条是孤儿回包（pending 已用完），只走日志
  const cands = M._candidatesOf('camp');
  eq(cands.length, 1, 'L5 二次 start 后 GcMapSearch 回包生成 1 条营寨候选');
  eq(cands[0] && cands[0].nodeId, '314001', 'L5b 候选 nodeId=314001');
  ok(M._searchRtOf().lastReplyAt > 0, 'L5c lastReplyAt 更新（回包被处理）');
  const noHandler = ctx.findLogs('msg/dispatch').filter((l) => /no handler/i.test(String(l.msg)));
  eq(noHandler.length, 0, 'L6 回包分发没有「msg/dispatch 无 handler」日志');
  ctx.clearLogs();
  const infoBefore = M.searchState().infoReplies;
  env.state.nextReply = { npcLevelLimit: 30, npcCanAttackLevel: 20 };
  env.msgHandlers['316']('bytes');
  const st2 = M.searchState();
  eq(st2.infoReplies, infoBefore + 1, 'L7 二次 start 后 GcMapSearchInfo 回包被处理（infoReplies +1）');
  eq(st2.levelLimit, 20, 'L7b 搜索信息生效 levelLimit=20（min(30,20)）');
  eq(ctx.findLogs('msg/dispatch').filter((l) => /no handler/i.test(String(l.msg))).length, 0, 'L8 GcMapSearchInfo 分发无「无 handler」日志');
  M._stop('camp', 'test-L-2', 'manual');
}

console.log('\n=== N: 墓碑只被相容 owner 的回包消费（阻塞-2）===');
{
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const M = ctx.h.MobCampProto;
  const rt = M._searchRtOf();
  const NEW_RES = 5;
  env.win.sg.PsMapNodeType.NEW_RES = NEW_RES;
  const drain = () => { while (M._searchPending().length) M._attributePending(); };
  drain();
  rt.abandoned = [];
  // quick 请求发出后被放弃 → 墓碑（owner=quick）
  M._searchThrottleReset();
  eq(M._quickSearchOf('res', 3, 'N1-quick', 'FOOD', true).ok, true, 'N1 quick 请求已发出');
  eq(M._releaseSearchPendingOf('quick', null), true, 'N1b quick 放弃 → 留墓碑');
  eq((rt.abandoned || []).length, 1, 'N1c 墓碑 1 条');
  eq((rt.abandoned || [])[0].owner, 'quick', 'N1d 墓碑 owner=quick');
  // 营寨请求在途
  M._searchThrottleReset();
  eq(M._sendSearchRequest('camp', 7, 'N2-camp').ok, true, 'N2 营寨请求已发出');
  eq(M._searchPending().length, 1, 'N2b 营寨 pending 在途');
  const expBefore = rt.expired || 0;
  ctx.clearLogs();
  const got = M._attributePending(6);
  eq(got && got.owner, 'camp', 'N3 nodeType=6 回包归营寨（不被 quick 墓碑吞掉）');
  eq((rt.abandoned || []).length, 1, 'N4 不相容的 quick 墓碑不被消耗');
  eq(rt.expired || 0, expBefore, 'N4b 墓碑没被错记一次丢弃');
  eq(M._searchPending().length, 0, 'N5 营寨 pending 被正常摘走');
  ok((rt.tombstoneSkipped || 0) >= 1, 'N5b 记 tombstoneSkipped（墓碑被跳过）');
  // 真正属于 quick 的迟到回包仍被墓碑按「迟到」丢弃
  const late = M._attributePending(NEW_RES);
  eq(late && late.abandoned, true, 'N6 相容（quick）回包仍被墓碑丢弃');
  eq(late && late.owner, 'quick', 'N6b 丢弃归属仍是 quick');
  eq((rt.abandoned || []).length, 0, 'N7 相容墓碑被消费掉');
}

console.log('\n=== O: 未映射 nodeType 不乱摘 pending（必须修-2）===');
{
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const M = ctx.h.MobCampProto;
  const rt = M._searchRtOf();
  env.win.sg.PsMapNodeType.NEW_RES = 5;
  const drain = () => { while (M._searchPending().length) M._attributePending(); };
  drain();
  rt.abandoned = [];
  M._searchThrottleReset();
  M._sendSearchRequest('mob', 7, 'O1-mob');
  M._searchThrottleReset();
  M._sendSearchRequest('camp', 7, 'O1-camp');
  eq(M._searchPending().map((p) => p.owner).join(','), 'mob,camp', 'O1 两条 pending 在途（mob,camp）');
  const orph0 = rt.orphanReplies || 0;
  const got = M._attributePending(90);
  eq(got && got.orphan, true, 'O2 nodeType=90（不在 2/6/15）→ 不是我们的回包，按孤儿丢弃（orphan 标记）');
  eq(got && got.reason, 'nodeType-unmapped', 'O2a 丢弃原因 reason=nodeType-unmapped');
  eq(M._searchPending().length, 2, 'O2b 两条 pending 都保留（不摘）');
  eq((rt.orphanReplies || 0) - orph0, 1, 'O3 记 orphanReplies +1');
  eq(rt.lastOrphanReason, 'nodeType-unmapped:90', 'O3b 记 lastOrphanReason');
  // 走 MsgBus 路径也一样：孤儿丢弃、不认领、不生成候选
  env.state.nextReply = { nodeId: { nodeId: 424242, nodeType: 90 }, x: 5, y: 6 };
  const cand0 = JSON.stringify(M._candidatesOf('camp'));
  const claimed = M._handleSearchReply('bytes');
  eq(claimed, false, 'O3c 孤儿回包不认领（handleSearchReply false）');
  eq(M._searchPending().length, 2, 'O3d MsgBus 路径同样不摘 pending');
  eq(JSON.stringify(M._candidatesOf('camp')), cand0, 'O3e 不生成营寨候选');
  eq((rt.orphanReplies || 0) - orph0, 2, 'O3f 孤儿计数各记一次（不重复计数）');
  // nodeType 完全读不到 → 保留 FIFO + ownerAmbiguous
  const amb0 = rt.ownerAmbiguous || 0;
  const fifo = M._attributePending(null);
  eq(fifo && fifo.owner, 'mob', 'O4 nodeType 读不到 → 退回 FIFO（取最早一条 mob）');
  eq(rt.ownerAmbiguous || 0, amb0 + 1, 'O4b 记 ownerAmbiguous +1');
  eq(M._searchPending().map((p) => p.owner).join(','), 'camp', 'O4c FIFO 只摘一条');
  // 枚举读不到时 NEW_RES 用静态 15 兜底
  delete env.win.sg.PsMapNodeType.NEW_RES;
  M._searchThrottleReset();
  eq(M._quickSearchOf('res', 3, 'O5-quick', 'FOOD', true).ok, true, 'O5 枚举缺失时 quick 请求仍能发出');
  const q = M._attributePending(15);
  eq(q && q.owner, 'quick', 'O5b 枚举缺失时 nodeType=15 兜底归属 quick');
  eq(M._newNodeResNodeType(), 15, 'O5c 兜底枚举值 = 15');
  drain();
}

console.log('\n=== P: 417 广播日志节流（必须修-5）===');
{
  const env = makeGameEnv();
  const clock = makeClock(NOW);
  const ctx = bootHelper(env, (w) => {
    env.win.cc.CommonData.instance.stamina = 500;
    env.win.cc.CommonData.instance.citySoldiersData = { '1': { count: 5000 } };
    env.win.cc.SLGUIUtils = { getMarchQueueNumData() { return { unlockNum: 6, maxNum: 6 }; }, curMarchNum: 0 };
    env.win.ME = { heroSystem: { getAllHasHero() { return HEROES; } } };
    env.sg.GcNoticeInfo = class GcNoticeInfo {};
  }, { Date: clock.FakeDate });
  const M = ctx.h.MobCampProto;
  const B = ctx.h.MsgBus;
  eq(M._ensureAttackReplyBound(), true, 'P0 417 观察者绑定成功');
  env.state.nextReply = { setoutType: 11, code: 0 };
  ctx.clearLogs();
  for (let i = 0; i < 500; i++) B.dispatch(417, 'bytes');
  const logs = ctx.findLogs('mobcp/army-setout-broadcast');
  eq(M._attackMsgRt().replies, 500, 'P1 500 条广播都被处理（观察者每条都跑）');
  eq(logs.length, 1, 'P2 500 条同型广播只产生 1 条日志（首次必写 + 节流）');
  eq((logs[0].fields || {}).setoutType, 11, 'P2b 首条日志带 setoutType=11');
  eq((logs[0].fields || {}).suppressedBroadcasts, 0, 'P2c 首条日志 suppressedBroadcasts=0');
  clock.advance(3100);
  ctx.clearLogs();
  B.dispatch(417, 'bytes');
  const logs2 = ctx.findLogs('mobcp/army-setout-broadcast');
  eq(logs2.length, 1, 'P3 过节流窗口后再写 1 条');
  eq((logs2[0].fields || {}).suppressedBroadcasts, 499, 'P3b 下一条日志带被压掉的条数 499');
  // 不同 setoutType 各自成桶：另一型广播立刻能写
  env.state.nextReply = { setoutType: 35, code: 0 };
  ctx.clearLogs();
  B.dispatch(417, 'bytes');
  eq(ctx.findLogs('mobcp/army-setout-broadcast').length, 1, 'P4 换 setoutType 的广播立即记录（按型分桶）');
}

console.log('\n=== Q: 41 侧 quick 丢弃日志（独立节流键 + 字段齐全，必须修-3）===');
{
  // 探针：41 的 pending 路径与 18 共用节流键 quickgather/reply-ignored|not-waiting，
  // 18 先写一条（没有 expectNodeType、pendingSeq 恒为 null）就把 41 这条 3s 内吞掉。
  // 现在 41 自成一桶（|pending|not-waiting），6 个字段都由 41 写入。
  const env = makeGameEnv();
  env.win.sg.PsMapNodeType.NEW_RES = 5;
  const ctx = bootHelper(env);
  const M = ctx.h.MobCampProto;
  const QG = ctx.h.QuickGather;
  QG._reset();                          // 一键采集未在等（stop / 未启动）
  M._searchThrottleReset();
  M._searchRtOf().abandoned = [];
  const q = M._quickSearchOf('res', 3, 'Q-quick', 'FOOD', true);
  eq(q.ok, true, 'Q1 quick 搜索请求发出（QuickGather 未在等）');
  ctx.clearLogs();
  env.state.nextReply = { nodeId: { nodeId: 515101, nodeType: 5 }, x: 12, y: 34 };
  eq(M._handleSearchReply('bytes'), true, 'Q2 quick 归属回包被判丢弃（不喂营寨管线）');
  const logs = ctx.findLogs('quickgather/reply-ignored');
  eq(logs.length, 1, 'Q3 丢弃只写 1 条 quickgather/reply-ignored（18 不再重复记）');
  const f = (logs[0] && logs[0].fields) || {};
  eq(f.discarded, true, 'Q4 字段 discarded=true（41 侧写入）');
  eq(f.why, 'not-waiting', 'Q5 字段 why=not-waiting');
  eq(f.nodeType, 5, 'Q6 字段 nodeType=5（NEW_RES）');
  eq(f.expectNodeType, 5, 'Q7 字段 expectNodeType=5（旧实现被 18 吞掉时缺这一项）');
  eq(f.pendingSeq, q.seq, 'Q8 字段 pendingSeq=41 那条 quick 请求的 seq（旧实现恒为 null）');
  eq(f.via, 'pending', 'Q9 字段 via=pending（41 侧产生）');

  // 枚举读不到 → expectNodeType 用协议常量 15 兜底（字段仍由 41 写全）
  const env2 = makeGameEnv();
  delete env2.win.sg.PsMapNodeType.NEW_RES;
  const ctx2 = bootHelper(env2);
  const M2 = ctx2.h.MobCampProto;
  ctx2.h.QuickGather._reset();
  M2._searchThrottleReset();
  M2._searchRtOf().abandoned = [];
  const q2 = M2._quickSearchOf('res', 3, 'Q2-quick', 'FOOD', true);
  eq(q2.ok, true, 'Q10 枚举缺失时 quick 请求仍能发出');
  ctx2.clearLogs();
  env2.state.nextReply = { nodeId: { nodeId: 515102, nodeType: 15 }, x: 5, y: 6 };
  eq(M2._handleSearchReply('bytes'), true, 'Q11 枚举缺失时 quick 回包同样被判丢弃');
  const f2 = ((ctx2.findLogs('quickgather/reply-ignored').filter((l) => (l.fields || {}).why === 'not-waiting').pop() || {}).fields) || {};
  eq(f2.expectNodeType, 15, 'Q12 expectNodeType 枚举读不到 → 协议常量 15 兜底');
  eq(f2.pendingSeq, q2.seq, 'Q13 pendingSeq 仍是 41 那条请求的 seq');
  eq(f2.via, 'pending', 'Q14 via=pending');
}

console.log('\n=== M-Q: 417 里 quick 自发判定只做一次（0.2.118 清理轮）===');
{
  // 旧实现在候选循环（mob / camp）里各问一次 mobSelfSendTakeOf：第一条命中就把 8s 自发窗口
  // 消费掉，同拍第二个候选再问就是「认不出来」。判定挪到循环外后一条回包只问一次。
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const M = ctx.h.MobCampProto;
  const QG = ctx.h.QuickGather;
  const SS = ctx.h.SearchSession;
  const realRemain = SS._rallyMarchQueueOf;
  SS._rallyMarchQueueOf = () => ({ used: 1, limit: 6, remain: 5, via: 'test-MQ' });
  ctx.runtime.config.quickGather = {
    resLevel: 5, unMinedOnly: true, resOrder: ['FOOD', 'WOOD', 'WATER', 'IRON'], maxPerRun: null,
    pollMs: 3000, searchGapMs: 0, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000
  };
  const deps = {
    queue: { used: 1, limit: 6, remain: 5 }, queueOf: () => ({ used: 1, limit: 6, remain: 5 }),
    armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: () => ({ ok: true }), sendSetout: () => ({ ok: true }),
    availableSoldiers: () => ({ '11011': 1000 }), capacity: () => 500, pickHeroes: () => ['h1', 'h2', 'h3'],
    setTimer: () => 1, cancelTimer: () => { }
  };
  QG._reset();
  QG.setDeps(deps);
  QG.start(deps);
  eq(QG.state().active, true, 'M-Q1 一键采集在跑（active=true）');
  const send0 = M._mobSendPacket(new env.win.sg.CgArmySetout(), 'CgArmySetout');
  eq(send0.ok, true, 'M-Q2 一键采集侧发出 CgArmySetout（登记 8s 自发窗口）');
  const takes0 = M.diagState().selfSendTakes;
  const hits0 = M.diagState().selfSendHits;
  // 这条回包不属于一键采集（setoutType=11 集结加入广播）；两个攻击候选都没在等 → 循环跑满两轮
  env.state.nextReply = { setoutType: 11, code: 0 };
  M._handleAttackReply('bytes');
  eq(M.diagState().selfSendTakes - takes0, 1,
    'M-Q3 一条 417 回包只调 mobSelfSendTakeOf 1 次（旧实现按 mob/camp 各调一次=2）');
  eq(M.diagState().selfSendHits - hits0, 1, 'M-Q3b 自发窗口命中 1 次（被这条回包消费）');
  // quick 不自发：不属于它的回包不推进它（相位/发包数都不动）
  eq(QG.state().phase, 'wait-result', 'M-Q4 别人的回包不推进一键采集（仍等搜索结果）');
  eq(QG.state().sent, 0, 'M-Q4b 没有凭空发出新的采集出征');
  // 下一次仍可识别：重新登记自发窗口后，下一条回包还是只问一次并照常命中
  M._mobSendPacket(new env.win.sg.CgArmySetout(), 'CgArmySetout');
  const takes1 = M.diagState().selfSendTakes;
  QG.state().phase = 'wait-setout-reply';     // 让它此刻在等自己的出征确认
  env.state.nextReply = { setoutType: 35, code: 0 };
  M._handleAttackReply('bytes');
  eq(M.diagState().selfSendTakes - takes1, 1, 'M-Q5 下一条回包同样只问 1 次');
  eq(M.diagState().selfSendHits - hits0, 2, 'M-Q6 重新登记窗口后仍能识出自发回包（命中累加到 2）');
  eq(QG.state().sent, 1, 'M-Q6b 属于一键采集的回包被它消费（sent=1）');
  SS._rallyMarchQueueOf = realRemain;
}

console.log('\n=== M-G9: 相机抑制只拦搜索回包自动跳图（jumpToMyTown 放行，城镇→大地图相机回主城） ===');
{
  const env = makeGameEnv();
  const calls = { find: [], jump: [], cam: [] };
  env.win.cc.ViewFactory = { findView(name) { calls.find.push(String(name)); return []; } };
  env.win.cc.MapJumpUtils = { jumpToMapPos(x, y) { calls.jump.push([x, y]); return Promise.resolve(); } };
  env.win.cc.slgMapCameraManager = {
    cameraMoveToPos(w) { calls.cam.push('cameraMoveToPos'); return Promise.resolve(); },
    setFocusGrid(g) { calls.cam.push('setFocusGrid'); return Promise.resolve(); }
  };
  const ctx = bootHelper(env);
  const M = ctx.h.MobCampProto;
  M._cameraGuardArm('mob', 'm-g9');
  const pr = M.cameraGuardProbe();
  eq(pr.installed, true, 'M-G9-0 相机抑制已安装');
  eq(pr.suppressing, true, 'M-G9-0a 抑制窗口生效');
  eq(pr.cameraWrap, 'disabled', 'M-G9-0b 相机方法不再 blanket 包（cameraWrap=disabled）');
  // jumpToMyTown 形态：jumpToMapPos(mapGridX, mapGridY, 0, cb)（4 参，无 UiMapSearch 视图表）→ 必须放行
  env.win.cc.MapJumpUtils.jumpToMapPos(43, 471, 0);
  eq(calls.jump.length, 1, 'M-G9-1 抑制期间 jumpToMyTown 形态的 jumpToMapPos 照常执行（不拦）');
  eq(calls.jump[0].join(','), '43,471', 'M-G9-1a 跳的是主城格坐标');
  // 官方搜索回包自动跳图形态：第 6 参带 ['UILevelHUD','UiMapSearch'] → 拦
  env.win.cc.MapJumpUtils.jumpToMapPos(10, 20, 0.2, () => { }, true, ['UILevelHUD', 'UiMapSearch']);
  eq(calls.jump.length, 1, 'M-G9-2 UiMapSearch 自动跳图被拦（原函数未调）');
  ok(M.cameraGuardProbe().hitsBlocked >= 1, 'M-G9-2a hitsBlocked 累加');
  // findView('UiMapSearch') 仍返回假视图（官方 onMapSearch 因此跳过整块自动跳图）
  const fv = env.win.cc.ViewFactory.findView('UiMapSearch');
  eq(Array.isArray(fv) && fv.length, 1, 'M-G9-3 findView(UiMapSearch) 仍返回 1 条假视图');
  eq(calls.find.length, 0, 'M-G9-3a 被拦时原 findView 未调');
  env.win.cc.ViewFactory.findView('OtherView');
  eq(calls.find.join(','), 'OtherView', 'M-G9-4 其它视图名照常走原 findView');
  // 相机方法（城镇→大地图官方复位）不再被拦
  env.win.cc.slgMapCameraManager.cameraMoveToPos({ x: 1, y: 0, z: -1 });
  env.win.cc.slgMapCameraManager.setFocusGrid({ x: 43, y: 471 });
  eq(calls.cam.join(','), 'cameraMoveToPos,setFocusGrid', 'M-G9-5 抑制期间 cameraMoveToPos/setFocusGrid 照常执行');
}

console.log('\n----------------------------------------');
console.log('营地部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
