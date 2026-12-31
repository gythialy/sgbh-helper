// 自动召唤孙策/华佗 + 自动集结攻打（52e / 52f / 61 / 63）
// 独立运行态（SummonRally.start/stop/toggle + 'summon-rally.session' 定时任务），与 rally / 地图会话无关。
// 覆盖：目标行解析与道具映射、道具为 0 停止、体力不足停止、Boss 在位直接发起集结、
// 等 Boss 窗口只重发 1 次、发包字段（setoutType 90 / nodeType 32 / timeMetaId '-1' / 3 武将 / 只用 1 个预设）、
// 页面隐藏保持状态 / 锁定自动停止 / 未开始不发包、只读探针零发包、串行门闸、
// 总览页「召唤集结（孙策/华佗）」卡（开始/停止按钮 + 内联确认块 + 状态行 + 提示行 + 只读明细）、
// 集结页设置卡（只有两个单选 + 一行只读状态）。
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

// 只取某个子树内的节点（多次 refresh 会重建 DOM，旧树会留在 harness 的 created 里）
function descendantsOf(root) {
  const out = [];
  (function walk(e) {
    if (!e) return;
    out.push(e);
    (e.children || []).forEach(walk);
  })(root);
  return out;
}
function byAttrIn(root, name) {
  return descendantsOf(root).filter((e) => e.attrs && Object.prototype.hasOwnProperty.call(e.attrs, name));
}
function textOf(root) {
  return descendantsOf(root).map((e) => String(e.textContent || '')).join('|');
}

// ---- 配置表夹具：七擒孟获活动分组（孙策 / 华佗 / 孟获 三行）----
const PEG_ROWS = [
  { id: 9001, bossId: 7001, rewardHero: 501, summonItem: 81001, startSeason: 1 },
  { id: 9002, bossId: 7002, rewardHero: 502, summonItem: 81002, startSeason: 1 },
  { id: 9003, bossId: 7003, rewardHero: 503, summonItem: 81003, startSeason: 2 }
];
const WORLD_BOSS_ROWS = {
  7001: { id: 7001, name: 'boss_sc', energyCost: 5 },
  7002: { id: 7002, name: 'boss_hua', energyCost: 5 },
  7003: { id: 7003, name: 'boss_mh', energyCost: 5 }
};
const HERO_ROWS = {
  501: { id: 501, lName: 'hero_sc' },
  502: { id: 502, lName: 'hero_hua' },
  503: { id: 503, lName: 'hero_mh' }
};
const ITEM_ROWS = {
  81001: { id: 81001, name: 'item_sc' },
  81002: { id: 81002, name: 'item_hua' },
  81003: { id: 81003, name: 'item_mh' }
};
const LANG = {
  boss_sc: '孙策', boss_hua: '华佗', boss_mh: '孟获',
  hero_sc: '孙策', hero_hua: '华佗', hero_mh: '孟获',
  item_sc: '孙策召唤令', item_hua: '华佗召唤令', item_mh: '孟获召唤令'
};
const SOLDIER_ROWS = {
  '11011': { id: 11011, type: 1, name: '步兵' },
  '11012': { id: 11012, type: 2, name: '骑兵' },
  '11013': { id: 11013, type: 3, name: '弓兵' }
};

function presetOf(g, p, heroes, sid, count) {
  const id = String(sid);
  return {
    groupId: String(g), presetId: String(p), presetKey: g + '|' + p, heroIds: heroes.slice(), heroNames: heroes.map(() => '甲'),
    soldiers: { [id]: count }, soldierDetails: [{ id, name: '盾兵', count }], presetSoldierCount: count
  };
}
const P_ONE = presetOf(4, 1, ['2304', '2305', '3402'], '11013', 500);
const P_TWO = presetOf(4, 2, ['2101', '2104', '2105'], '11013', 300);

function boot(opt) {
  const o = opt || {};
  clearCreated();
  const env = makeGameEnv();
  // 七擒孟获的协议面：召唤结构体 + 两个枚举（值照官方：RALLY_SEVEN_CAPTURE=90 / SEVEN_CATCH_MH=32）
  env.win.sg.CgSummonSevenCapture = class CgSummonSevenCapture {};
  env.win.sg.PsArmyType.RALLY_SEVEN_CAPTURE = 90;
  env.win.sg.PsMapNodeType.SEVEN_CATCH_MH = 32;
  env.win.cc.MsgType.CgSummonSevenCapture = 7211;
  env.win.cc.Int64 = class Int64 { constructor(v) { this.v = String(v); } };
  const cu0 = env.win.cc.ConfigUtils;
  env.win.cc.ConfigUtils = {
    GetRawConfigById(table, id) {
      const t = String(table || ''); const k = String(id);
      if (/PveEventGroup/i.test(t)) return PEG_ROWS.filter((r) => String(r.id) === k)[0] || null;
      if (/WorldBoss/i.test(t)) return WORLD_BOSS_ROWS[k] || null;
      if (/HeroN/i.test(t)) return HERO_ROWS[k] || null;
      if (/Item/i.test(t)) return ITEM_ROWS[k] || null;
      if (/soldier/i.test(t)) return SOLDIER_ROWS[k] || null;
      return cu0.GetRawConfigById(table, id);
    },
    GetCfgRawList(table) {
      const t = String(table || '');
      if (/PveEventGroup/i.test(t)) return PEG_ROWS.slice();
      if (/soldier/i.test(t)) return Object.keys(SOLDIER_ROWS).map((k) => SOLDIER_ROWS[k]);
      return cu0.GetCfgRawList(table);
    },
    GetLangContent(raw) { return LANG[String(raw)] || String(raw); },
    GetLangCustom(raw) { return LANG[String(raw)] || String(raw); }
  };
  // 行囊：BagData.data.getItemCountByMetaId
  const items = Object.assign({ '81001': 3, '81002': 1, '81003': 0 }, o.items || {});
  if (o.noBag !== true) {
    env.win.cc.BagData = { data: { getItemCountByMetaId(id) { return Number(items[String(id)] || 0); } } };
  }
  // MengHuoData.Ins：Boss 在位与坐标
  const hud = { x: 0, y: 0 };
  if (o.boss) { hud.x = o.boss.x; hud.y = o.boss.y; }
  env.win.cc.MengHuoData = {
    Ins: {
      isHaveBoss() { return !!(hud.x > 0 && hud.y > 0); },
      getBossPos() { return { x: hud.x, y: hud.y }; }
    }
  };
  // 网格 occupyData（MapSevenCatchMHData 复核用）
  env.win.cc.MapGridContent = {
    instance: {
      getGrid() {
        if (o.grid === 'none') return null;
        const occ = o.occupyData || null;
        // 官方七擒首领节点 meta.rallyTime（'|' 分隔）→ massConfigId/timeMetaId 取第一个；
        // 未显式给的测试夹具默认补 503|504，除非 occ.meta 已存在（用于测缺失场景）。
        const occ2 = (occ && typeof occ === 'object' && !occ.meta)
          ? Object.assign({}, occ, { meta: { rallyTime: '503|504' } })
          : occ;
        return { occupyData: occ2 };
      }
    }
  };
  // 联盟战代理（该点是否已有集结）：常驻，protoProxy() 拿到同一个对象
  const px = { rally: !!o.rallyExists, massDatas: o.massDatas || [] };
  env.win.cc.AllianceWarProxy = {
    isRally() { return px.rally; },
    massDatas: px.massDatas,
    autoRallyInfo: { heroInfo: [], soldierMap: {} }
  };
  const cd = env.win.cc.CommonData.instance;
  cd.serverCurrTime = NOW;
  cd.maxMarchNum = (o.limit === undefined) ? 60 : o.limit;
  cd.curMarchNum = o.curMarch || 0;
  cd.citySoldiersData = o.soldiers || { '11013': 900 };
  cd.stamina = (o.stamina === undefined) ? 120 : o.stamina;
  const ctx = bootHelper(env, (w, h) => {
    const p = h.runtime.config.profiles['900001'];
    p.rally.protocolJoin.enabled = false;
    p.rally.normalJoin = { enabled: false, targetTypes: [], heroRallyHeroIds: [], presetKey: '' };
    p.rally.summonRally = {
      targetBossId: (o.target === undefined) ? '7001' : o.target,
      presetKey: (o.presetKey === undefined) ? P_ONE.presetKey : o.presetKey
    };
    h.runtime.rallyLocalCache = {
      _pid: '900001', at: Date.now(), source: 'stub',
      presets: o.presets || [P_ONE, P_TWO], follows: [], followNames: {}
    };
    h.runtime.config.defaultProfile = p;
  });
  const rt = ctx.runtime;
  const SR = ctx.h.SearchSession.SummonRally;
  // 与 rally / 地图会话完全无关：两者都保持空，本功能照样能跑
  rt.searchSession = null;
  rt.searchSessionRally = null;
  rt.locked = false;
  try { if (typeof ctx.w.__sgbhRefreshSummonRally === 'function') ctx.w.__sgbhRefreshSummonRally(); } catch (eR) { }
  return {
    env, ctx, h: ctx.h, rt, S: ctx.h.SearchSession, SR, hud, items, px,
    prof: rt.config.profiles['900001'],
    // 只读查询包（官方今日集结次数 CgAutoRallyDetail 6853 等）与本功能无关，断言时排除
    sends(key) {
      const RO = [6853, 6854, 700, 701];
      return env.sentPackets.filter((p) => (key === undefined)
        ? RO.indexOf(Number(p.key)) === -1
        : p.key === key);
    },
    logs(tag) { return ctx.findLogs(tag); },
    // 点「开始」（start 内部会立刻跑一拍，与 MobCampProto.start 同款）
    startAndTick() {
      var r = SR.start('test');
      return { started: SR.isRunning(), out: r.out || { sent: false, skip: '', stopped: false } };
    },
    tick() { return SR.maybe(null, { source: 'test' }); }
  };
}

console.log('\n=== SR-1: CfgPveEventGroup 全量行 → 首领 / 英雄 / 召唤道具映射 ===');
{
  const a = boot({});
  const rows = a.SR.rows();
  eq(rows.rows.length, 3, 'SR-1 读到 3 行活动分组（含后续赛季行）');
  const byBoss = {};
  rows.rows.forEach((r) => { byBoss[r.bossId] = r; });
  eq(byBoss['7001'].heroName, '孙策', 'SR-1b bossId=7001 → rewardHero 解析为「孙策」');
  eq(byBoss['7002'].heroName, '华佗', 'SR-1c bossId=7002 → rewardHero 解析为「华佗」');
  eq(byBoss['7001'].summonItem, '81001', 'SR-1d 孙策的召唤道具 = 81001');
  eq(byBoss['7002'].summonItem, '81002', 'SR-1e 华佗的召唤道具 = 81002');
  ok(byBoss['7001'].summonItem !== byBoss['7002'].summonItem, 'SR-1f 两个英雄的召唤道具不同（由 summonItem 天然区分）');
  const cfg = boot({ target: '7002' });
  const tgt = cfg.SR.targetOf(cfg.SR.cfgOf(cfg.prof));
  eq([tgt.ok, tgt.bossId, tgt.heroName, tgt.summonItem, tgt.itemName].join('/'), 'true/7002/华佗/81002/华佗召唤令',
    'SR-1g 选中华佗 → 道具 / 名称全部对齐');
  const none = boot({ target: '' });
  eq(none.SR.targetOf(none.SR.cfgOf(none.prof)).skip, 'target-not-selected', 'SR-1h 未选目标 → skip=target-not-selected');
}

console.log('\n=== SR-2: 召唤道具库存为 0 → 停止运行（item-empty）===');
{
  const a = boot({ items: { '81001': 0 } });
  const st = a.startAndTick();
  ok(a.SR.session().startedAt > 0, 'SR-2 「开始」能启动独立运行态（启动那一拍随即因库存 0 停下）');
  ok(a.logs('summon-rally/state').some((l) => /session started/.test(String(l.msg || ''))), 'SR-2a 记一条 session started 日志');
  eq([st.out.stopped, st.out.stopReason].join('/'), 'true/item-empty', 'SR-2b 库存 0 → 本功能停止，reason=item-empty');
  eq(a.sends().length, 0, 'SR-2c 库存 0 时一个包都不发');
  eq(a.SR.isRunning(), false, 'SR-2d 停止后 running=false');
  eq(a.h.Scheduler.has('summon-rally.session'), false, 'SR-2e 停止后定时任务被摘掉（清 timer）');
  const stopLogs = a.logs('summon-rally/stop');
  eq(stopLogs.length, 1, 'SR-2f 记一条 summon-rally/stop 日志');
  eq((stopLogs[0] || { fields: {} }).fields.reason, 'item-empty', 'SR-2g 日志 reason=item-empty');
  ok(/召唤令用完/.test(String(a.SR.session().lastHint || '')), 'SR-2h 写 hint（' + a.SR.session().lastHint + '）');
  eq(a.SR.state().phase, 'STOPPED', 'SR-2i phase=STOPPED');
  // 停止后继续 tick：不再尝试、也不刷屏
  const r2 = a.tick();
  eq(r2.skip, 'not-running', 'SR-2j 停止后 tick 直接 skip=not-running');
  eq(a.sends().length, 0, 'SR-2k 仍然 0 个包');
  eq(a.logs('summon-rally/stop').length, 1, 'SR-2l stop 日志只有 1 条（不刷屏）');
  // 用户重新点「开始」即可再试
  a.items['81001'] = 2;
  const st2 = a.startAndTick();
  eq([st2.out.sent, st2.out.sentKind].join('/'), 'true/summon', 'SR-2m 重新点「开始」后库存恢复 → 重新召唤');
  eq(a.SR.state().stopReason, '', 'SR-2n 重新开始时清掉上一轮的停止原因');
  // 不影响 rally / 地图查找会话
  eq([a.rt.searchSession, a.rt.searchSessionRally].join('/'), '/', 'SR-2o 本功能不碰 rally / 地图查找会话');
}

console.log('\n=== SR-3: 库存 >0 且 Boss 不在位 → 发 1 个召唤包（CgSummonSevenCapture 7211）===');
{
  const a = boot({});
  const out = a.startAndTick().out;
  eq([out.sent, out.sentKind, out.msgType].join('/'), 'true/summon/7211', 'SR-3 发出召唤包，协议号 7211');
  const pkts = a.sends(7211);
  eq(pkts.length, 1, 'SR-3b 恰好 1 个召唤包');
  eq(String(pkts[0].pkt.itemMetaId), '81001', 'SR-3c pkt.itemMetaId = 目标行的 summonItem');
  eq(typeof pkts[0].pkt.itemMetaId, 'string', 'SR-3c2 pkt.itemMetaId 是字符串（thrift writeString 要求，真机 20030005 曾因数字报错）');
  ok(/CgSummonSevenCapture/.test(String(out.sendVia)), 'SR-3d 走 MsgMgr.sendMsg(CgSummonSevenCapture)（' + out.sendVia + '）');
  eq(a.SR.state().phase, 'WAIT_BOSS', 'SR-3e phase=WAIT_BOSS');
  const sendLog = a.logs('summon-rally/send').filter((l) => l.fields.kind === 'summon');
  eq(sendLog.length, 1, 'SR-3f 记一条 summon-rally/send(kind=summon)');
  eq(sendLog[0].fields.heroName, '孙策', 'SR-3g 日志带出目标英雄名');
}

console.log('\n=== SR-4: 串行门闸 —— 等 Boss 窗口内连打 5 拍仍只 1 个召唤包 ===');
{
  const a = boot({});
  a.startAndTick();
  for (let i = 0; i < 4; i++) a.tick();
  eq(a.sends(7211).length, 1, 'SR-4 连打 5 拍仍只 1 个召唤包（等待窗 + inFlight 门闸）');
  eq(a.tick().skip, 'waiting-boss', 'SR-4b 窗口内跳过原因 = waiting-boss');
}

console.log('\n=== SR-5: 已召唤未出现 —— 等 Boss 窗口过期只重发 1 次 ===');
{
  const a = boot({});
  a.startAndTick();
  eq(a.sends(7211).length, 1, 'SR-5 第 1 次召唤');
  a.SR.state().waitUntil = Date.now() - 1;
  a.tick();
  eq(a.sends(7211).length, 2, 'SR-5b 窗口过期后重发 1 次（累计 2 个召唤包）');
  a.SR.state().waitUntil = Date.now() - 1;
  const r3 = a.tick();
  eq(a.sends(7211).length, 2, 'SR-5c 再超时不再重发（仍 2 个）');
  eq(r3.skip, 'boss-not-appeared', 'SR-5d skip=boss-not-appeared');
  eq(a.SR.state().phase, 'COOLDOWN', 'SR-5e phase=COOLDOWN');
  ok(a.logs('summon-rally/wait').length >= 1, 'SR-5f 记 summon-rally/wait 日志');
}

console.log('\n=== SR-6: 体力不足 → 停止运行（stamina-insufficient）；读不到只 skip ===');
{
  const a = boot({ stamina: 1 });
  const out = a.startAndTick().out;
  eq([out.stopped, out.stopReason].join('/'), 'true/stamina-insufficient', 'SR-6 体力 1 < 消耗 5 → 停止，reason=stamina-insufficient');
  eq(a.sends().length, 0, 'SR-6b 体力不足一个包都不发');
  eq(a.logs('summon-rally/stop')[0].fields.reason, 'stamina-insufficient', 'SR-6c stop 日志 reason 一致');
  eq(a.SR.isRunning(), false, 'SR-6d running=false');
  eq(a.h.Scheduler.has('summon-rally.session'), false, 'SR-6e 定时任务被摘掉');
  ok(/体力不足/.test(String(a.SR.session().lastHint || '')), 'SR-6f 写 hint（' + a.SR.session().lastHint + '）');
  eq(a.tick().skip, 'not-running', 'SR-6g 停止后下一拍 skip=not-running');

  // 体力读不到：保守不发，但不停止运行
  const b = boot({});
  b.env.win.cc.CommonData.instance.stamina = undefined;
  const rb = b.startAndTick().out;
  eq([rb.sent, rb.stopped, rb.skip].join('/'), 'false/false/stamina-unknown', 'SR-6h 体力读不到 → skip=stamina-unknown（不停止）');
  eq(b.SR.isRunning(), true, 'SR-6i 体力读不到时仍在运行（下一拍再看）');
  eq(b.SR.state().phase === 'STOPPED', false, 'SR-6j phase 不是 STOPPED');

  // 消耗读不到：同样保守不发
  const c = boot({});
  c.env.win.cc.ConfigUtils = {
    GetRawConfigById(t, id) {
      if (/WorldBoss/i.test(String(t))) return { id: Number(id), name: 'boss_sc' };
      return PEG_ROWS.filter((r) => String(r.id) === String(id))[0] || null;
    },
    GetCfgRawList(t) { return /PveEventGroup/i.test(String(t)) ? PEG_ROWS.slice() : []; },
    GetLangContent(v) { return LANG[String(v)] || String(v); },
    GetLangCustom(v) { return LANG[String(v)] || String(v); }
  };
  const rc = c.startAndTick().out;
  eq([rc.sent, rc.skip].join('/'), 'false/stamina-unknown', 'SR-6k energyCost 读不到 → 保守不发（skip=stamina-unknown）');
  eq(c.sends().length, 0, 'SR-6l 消耗读不到时 0 个包');
}

console.log('\n=== SR-7: Boss 在位 → 跳过召唤，直接发起集结（发包字段）===');
{
  const a = boot({
    boss: { x: 101, y: 202 },
    occupyData: { nodeType: 32, metaId: '7001', _name: 'boss_sc' }
  });
  const r = a.startAndTick().out;
  eq(a.sends(7211).length, 0, 'SR-7 Boss 在位 → 一个召唤包都不发');
  eq([r.sent, r.sentKind].join('/'), 'true/launch', 'SR-7b 直接发集结包');
  const pkts = a.sends(411);
  eq(pkts.length, 1, 'SR-7c 恰好 1 个 CgArmySetout(411)');
  const pk = pkts[0].pkt;
  eq(pk.setoutType, 90, 'SR-7d setoutType = RALLY_SEVEN_CAPTURE(90)');
  eq(pk.nodeType, 32, 'SR-7e nodeType = SEVEN_CATCH_MH(32)');
  eq(pk.timeMetaId, '503', "SR-7f timeMetaId = '503'（官方 targetNodeData.meta.rallyTime.split('|')[0]）");
  eq(pk.x + ',' + pk.y, '101,202', 'SR-7g x/y = Boss 坐标');
  eq(pk.heroes.length, 3, 'SR-7h heroes 3 人');
  eq(pk.heroes.join(','), P_ONE.heroIds.join(','), 'SR-7i heroes 来自所选的唯一预设队伍');
  eq(pk.isTrusteeship, false, 'SR-7j isTrusteeship=false');
  eq(pk.enableRallyRecommend, false, 'SR-7k enableRallyRecommend=false');
  eq(pk.hideInfo, 0, 'SR-7l hideInfo=0');
  eq(String(pk.rallyId && pk.rallyId.v), '0', 'SR-7m rallyId=Int64(0)');
  eq(a.SR.state().phase, 'WAIT_SETOUT', 'SR-7n phase=WAIT_SETOUT');
  const llog = a.logs('summon-rally/send').filter((l) => l.fields.kind === 'launch');
  eq(llog.length, 1, 'SR-7o 记一条 summon-rally/send(kind=launch)');
  eq([llog[0].fields.setoutType, llog[0].fields.nodeType, llog[0].fields.timeMetaId].join('/'), '90/32/503',
    'SR-7p 日志记下三个关键字段');
  eq(llog[0].fields.presetKey, P_ONE.presetKey, 'SR-7q 日志记下所用 presetKey');
}

console.log('\n=== SR-8: 只选一队（单值 presetKey），不补队 ===');
{
  const none = boot({ boss: { x: 101, y: 202 }, occupyData: { nodeType: 32, metaId: '7001' }, presetKey: '' });
  const rn = none.SR.start('test');
  eq(rn.ok, false, 'SR-8 未选预设时「开始」被挡下（blocked）');
  ok(/未选出征预设队伍/.test(String(rn.blocked || '')), 'SR-8a 挡下原因指向集结页选队（' + rn.blocked + '）');

  const blk = boot({ boss: { x: 101, y: 202 }, occupyData: { nodeType: 32, metaId: '7001' }, presetKey: '' });
  eq(blk.SR.blockOf().disabled, true, 'SR-8b presetKey 空 → blockOf 禁用');
  // 直接把 presetKey 置空绕过 start 的门禁，验证状态机自己的跳过原因
  blk.prof.rally.summonRally.presetKey = '';
  blk.SR.session().running = true;
  const rout = blk.tick();
  eq([rout.sent, rout.skip].join('/'), 'false/preset-not-selected', 'SR-8c 状态机里 presetKey 空 → skip=preset-not-selected');
  eq(blk.sends(411).length, 0, 'SR-8d 未选预设时不发集结包');

  const missing = boot({ boss: { x: 101, y: 202 }, occupyData: { nodeType: 32, metaId: '7001' }, presetKey: '9|9' });
  eq(missing.startAndTick().out.skip, 'preset-missing', 'SR-8e presetKey 不在缓存 → skip=preset-missing');

  const two = boot({ boss: { x: 101, y: 202 }, occupyData: { nodeType: 32, metaId: '7001' }, presetKey: P_TWO.presetKey });
  two.startAndTick();
  const pk = two.sends(411)[0].pkt;
  eq(pk.heroes.join(','), P_TWO.heroIds.join(','), 'SR-8f 换成 P_TWO → heroes 就是 P_TWO 的 3 人');
  const soldiers = pk.soldiers && typeof pk.soldiers === 'object' ? pk.soldiers : {};
  const total = Object.keys(soldiers).reduce((s, k) => s + Number(soldiers[k] || 0), 0);
  ok(total > 0 && total <= 300, 'SR-8g soldiers 只来自该预设（' + total + ' ≤ 预设兵量 300，不补队）');
  eq(two.sends(411).length, 1, 'SR-8h 只发 1 个集结包（只选一队）');
}

console.log('\n=== SR-9: 行军队列满 / 已有集结 / 网格复核 ===');
{
  const full = boot({ boss: { x: 101, y: 202 }, occupyData: { nodeType: 32, metaId: '7001' }, limit: 2, curMarch: 2 });
  const rf = full.startAndTick().out;
  eq([rf.sent, rf.skip].join('/'), 'false/march-queue-full', 'SR-9 队列满 → skip=march-queue-full');
  eq(full.sends(411).length, 0, 'SR-9b 队列满时不发集结包');

  const exists = boot({
    boss: { x: 101, y: 202 }, occupyData: { nodeType: 32, metaId: '7001' }, rallyExists: true
  });
  const re = exists.startAndTick().out;
  eq([re.sent, re.skip].join('/'), 'false/boss-rally-exists', 'SR-9c 该点已有集结 → skip=boss-rally-exists');
  eq(exists.SR.state().phase, 'RALLY_ACTIVE', 'SR-9d 已有集结时进入 RALLY_ACTIVE');
  eq(exists.sends(411).length, 0, 'SR-9e 已有集结时不重复发起');

  const noGrid = boot({ boss: { x: 101, y: 202 }, grid: 'none' });
  const rg = noGrid.startAndTick().out;
  eq([rg.sent, rg.skip].join('/'), 'false/boss-unverified', 'SR-9f 网格读不到 → skip=boss-unverified');
  eq(noGrid.sends().length, 0, 'SR-9g 网格读不到时一个包都不发（既不召唤也不集结）');
  eq(noGrid.SR.state().phase, 'WAIT_BOSS', 'SR-9h 网格读不到时停在 WAIT_BOSS（等下一拍复核）');

  const wrongNode = boot({ boss: { x: 101, y: 202 }, occupyData: { nodeType: 1, metaId: '9999' } });
  eq(wrongNode.startAndTick().out.skip, 'boss-unverified', 'SR-9i 网格节点不匹配目标 → 仍判 boss-unverified');
  eq(wrongNode.sends().length, 0, 'SR-9j 节点不匹配时不发集结');
}

console.log('\n=== SR-10: 门禁 —— 页面隐藏保持状态 / 锁定自动停止 / 未开始不发包 ===');
{
  // 未点「开始」：一包都不发（没有启用开关，也没有别的入口）
  const idle = boot({});
  eq(idle.tick().skip, 'not-running', 'SR-10 未点「开始」→ skip=not-running');
  eq(idle.sends().length, 0, 'SR-10b 未开始时一个包都不发');

  // 页面隐藏：不发包，但保持状态（不停止、phase 不动）
  const hidden = boot({});
  hidden.SR.start('test');
  const sendsBefore = hidden.sends().length;
  hidden.ctx.w.document.hidden = true;
  const rh = hidden.tick();
  eq([rh.sent, rh.skip].join('/'), 'false/gui-gate', 'SR-10c 页面隐藏 → skip=gui-gate');
  eq(hidden.sends().length, sendsBefore, 'SR-10d 页面隐藏时不再发包');
  eq(hidden.SR.isRunning(), true, 'SR-10e 页面隐藏时保持运行态（回来接着走）');
  eq(hidden.h.Scheduler.has('summon-rally.session'), true, 'SR-10f 页面隐藏时任务仍在');
  hidden.ctx.w.document.hidden = false;
  ok(hidden.tick().skip === 'waiting-boss', 'SR-10g 页面恢复可见后不再被 gui-gate 拦（走等待窗：' + hidden.tick().skip + '）');

  // 锁定：自动停止并写 hint
  const locked = boot({});
  locked.SR.start('test');
  locked.rt.locked = true;
  eq(locked.SR.enforceGuards('panel-tick'), '已锁定', 'SR-10h 锁定 → enforceGuards 返回原因');
  eq(locked.SR.isRunning(), false, 'SR-10i 锁定 → 自动停止');
  eq(locked.h.Scheduler.has('summon-rally.session'), false, 'SR-10j 锁定 → 摘掉定时任务');
  ok(/已锁定/.test(String(locked.SR.session().lastHint || '')), 'SR-10k 锁定 → 写 hint（' + locked.SR.session().lastHint + '）');
  locked.rt.locked = false;
  eq(locked.SR.blockOf().disabled, false, 'SR-10l 解锁后（目标 / 预设都在）门禁解除');
  const locked2 = boot({});
  locked2.rt.locked = true;
  const rl = locked2.SR.start('test');
  eq(rl.ok, false, 'SR-10m 锁定态点「开始」被挡下');
  ok(/已锁定/.test(String(rl.blocked || '')), 'SR-10n 提示已锁定（' + rl.blocked + '）');
  eq(locked2.sends().length, 0, 'SR-10o 锁定态一个包都不发');

  // 总开关关闭：自动停止
  const off = boot({});
  off.SR.start('test');
  off.prof.masterEnabled = false;
  const og = off.SR.enforceGuards('panel-tick');
  eq(og, '总开关已停用', 'SR-10p masterEnabled=false → 自动停止');
  eq(off.SR.isRunning(), false, 'SR-10q 总开关关闭后 running=false');
}

console.log('\n=== SR-11: 重启防重复（持久化 sgbh_summon_rally_v1）===');
{
  const a = boot({});
  a.startAndTick();
  eq(a.sends(7211).length, 1, 'SR-11 先发 1 个召唤包');
  const rec = a.ctx.w.GM_getValue('sgbh_summon_rally_v1', null);
  ok(rec && String(rec.bossId) === '7001' && String(rec.phase) === 'WAIT_BOSS', 'SR-11b 落盘记录含 bossId / phase=WAIT_BOSS');
  ok(Number(rec.waitUntil) > Date.now(), 'SR-11c 落盘记录带等待窗截止时刻');
  // 模拟刷新页面：运行态与新 state 都是空的，但持久化记录还在
  a.SR.stop('', 'reload');
  a.SR.reset('reload');
  a.SR.session().running = true;
  const r = a.tick();
  eq([r.sent, r.skip].join('/'), 'false/summon-already-today', 'SR-11d 同一 dayKey + bossId 的等待窗内不重发召唤');
  eq(a.sends(7211).length, 1, 'SR-11e 重启后仍只有 1 个召唤包');
  const rec2 = a.ctx.w.GM_getValue('sgbh_summon_rally_v1', null);
  rec2.waitUntil = Date.now() - 1;
  a.ctx.w.GM_setValue('sgbh_summon_rally_v1', rec2);
  a.SR.reset('reload2');
  a.SR.session().running = true;
  eq(a.tick().sent, true, 'SR-11f 等待窗过期后重新召唤');
}

console.log('\n=== SR-12: 只读探针一个包都不发 + sendEnabled 由运行态判定 ===');
{
  const a = boot({ boss: { x: 101, y: 202 }, occupyData: { nodeType: 32, metaId: '7001', _name: 'boss_sc' } });
  const p = a.SR.probe('test');
  eq(p.readOnly, true, 'SR-12 探针 readOnly=true');
  eq(p.sent, false, 'SR-12b 探针 sent=false');
  eq(a.sends().length, 0, 'SR-12c 探针全程 0 个包（含召唤与集结）');
  eq([p.bossReady, p.bossId, p.heroName, p.summonItem, p.itemCount].join('/'), 'true/7001/孙策/81001/3',
    'SR-12d 探针读出 Boss 在位 / 目标 / 道具库存');
  eq([p.stamina, p.energyCost].join('/'), '120/5', 'SR-12e 探针读出体力与消耗');
  eq([p.presetFound, p.heroCount].join('/'), 'true/3', 'SR-12f 探针读出预设（3 武将）');
  ok(p.soldierTotal > 0, 'SR-12g 探针读出可派兵量（' + p.soldierTotal + '）');
  eq(p.sendEnabled, false, 'SR-12h 未点「开始」时探针 sendEnabled=false');
  eq(p.phase, 'IDLE', 'SR-12i 探针不动状态（phase 仍 IDLE）');
  ok(a.logs('summon-rally/probe').length >= 1, 'SR-12j 探针记一条 summon-rally/probe 日志');
  eq(a.S.SummonProto.PROTO_PENDING.sendEnabled, false, 'SR-12k 未运行时 PROTO_PENDING.sendEnabled=false');
  eq(a.S.SummonProto.PROTO_PENDING.list.join(','), 'CgSummonSevenCapture', 'SR-12l 待放开清单登记 CgSummonSevenCapture');
  a.SR.start('test');
  eq(a.S.SummonProto.PROTO_PENDING.sendEnabled, true, 'SR-12m 运行中 PROTO_PENDING.sendEnabled=true');
  eq(a.SR.probe('test', true).sendEnabled, true, 'SR-12n 运行中探针 sendEnabled=true');
  a.ctx.w.document.hidden = true;
  eq(a.SR.probe('test', true).sendEnabled, false, 'SR-12o 页面隐藏时 sendEnabled=false');
}

console.log('\n=== SR-13: 出征确认与 Boss 消失后的下一轮 ===');
{
  const a = boot({ boss: { x: 101, y: 202 }, occupyData: { nodeType: 32, metaId: '7001' } });
  a.startAndTick();
  eq(a.sends(411).length, 1, 'SR-13 已发 1 个集结包');
  a.px.rally = true;
  a.tick();
  eq(a.SR.state().phase, 'RALLY_ACTIVE', 'SR-13b 集结可见 → phase=RALLY_ACTIVE');
  const okLog = a.logs('summon-rally/launch-result').filter((l) => l.fields.ok === true);
  eq(okLog.length, 1, 'SR-13c 记一条 launch-result ok:true');
  eq(a.sends(411).length, 1, 'SR-13d 确认过程不重复发包');
  eq(a.tick().skip, 'rally-active', 'SR-13e 集结进行中 skip=rally-active');
  a.hud.x = -1; a.hud.y = -1;
  const rg = a.tick();
  eq(rg.skip, 'target-gone', 'SR-13f Boss 消失 → skip=target-gone');
  eq(a.SR.state().phase, 'COOLDOWN', 'SR-13g phase=COOLDOWN');
  ok(a.logs('summon-rally/target-gone').length >= 1, 'SR-13h 记 summon-rally/target-gone 日志');

  const b = boot({ boss: { x: 101, y: 202 }, occupyData: { nodeType: 32, metaId: '7001' } });
  b.startAndTick();
  b.tick();
  b.tick();
  b.tick();
  eq(b.SR.state().phase, 'WAIT_SETOUT', 'SR-13i0 等待窗内连续未变化 → 仍 WAIT_SETOUT（不再 3 拍提前判失败）');
  eq(b.sends(411).length, 1, 'SR-13i0b 等待窗内不重发');
  b.SR.state().waitUntil = Date.now() - 1;
  b.tick();
  eq(b.SR.state().phase, 'COOLDOWN', 'SR-13i 等待窗过期未确认 → 进冷却退避（不超时重发）');
  const failLog = b.logs('summon-rally/launch-result').filter((l) => l.fields.ok === false);
  ok(failLog.length >= 1, 'SR-13j 记一条 launch-result ok:false');
  eq(failLog[0].fields.reason, 'unaccepted', 'SR-13k 未确认原因 = unaccepted');
  eq(failLog[0].fields.noChange, 4, 'SR-13k2 noChange 记实际拍数 4（不再被提前清零）');
  eq(b.sends(411).length, 1, 'SR-13l 退避期间不再重发集结包');
  ok(b.tick().skip === 'cooldown' || b.SR.state().phase === 'COOLDOWN', 'SR-13m 退避期内保持跳过');
}

console.log('\n=== SR-14: 集结页「自动召唤 + 集结（孙策 / 华佗）」设置卡（只读控件）===');
{
  const a = boot({});
  a.h.UiPanel.refreshSettingsControls();
  const cards = findByAttr('data-sgbh-summon-card');
  eq(cards.length, 1, 'SR-14 集结页出现 1 张自动召唤 + 集结卡');
  const card = cards[0];
  const npc = findByAttr('data-sgbh-npc-settings')[0];
  ok(!!npc && npc.parentNode === card.parentNode, 'SR-14b 与「自动打流寇 / 山贼营寨」卡同属集结页');
  const kids = (card.parentNode && card.parentNode.children) || [];
  eq(kids.indexOf(card) - kids.indexOf(npc), 1, 'SR-14c 卡紧接在流寇 / 山贼营寨卡之后');
  const joined = textOf(card);
  ok(/自动召唤 \+ 集结（孙策 \/ 华佗）/.test(joined), 'SR-14d 卡标题含「自动召唤 + 集结（孙策 / 华佗）」');
  ok(/开始\/停止/.test(joined) && /自动停止/.test(joined), 'SR-14e 说明写清动作与自动停止');
  ok(/总览页/.test(joined), 'SR-14f 说明写明运行由「总览页」那张卡的开始按钮控制');
  const bossRadios = byAttrIn(card, 'data-sgbh-summon-boss-option');
  eq(bossRadios.length, 3, 'SR-14g 目标英雄 3 个单选（来自 PveEventGroup 全量行）');
  bossRadios.forEach((r) => ok(r.type === 'radio', 'SR-14h 目标是 radio 单选（' + r.attrs['data-sgbh-summon-boss-option'] + '）'));
  ok(/孙策/.test(joined) && /华佗/.test(joined), 'SR-14i 选项标签含 rewardHero 的英雄名（孙策 / 华佗）');
  const b1 = bossRadios.filter((r) => r.attrs['data-sgbh-summon-boss-option'] === '7001')[0];
  eq(b1 && b1.checked, true, 'SR-14j 当前配置的目标（7001）处于选中态');
  const presetSel = byAttrIn(card, 'data-sgbh-summon-preset')[0];
  ok(!!presetSel && String(presetSel.tagName || '').toUpperCase() === 'SELECT', 'SR-14k 出征预设队伍是单个下拉框（select）');
  const presetOpts = presetSel ? presetSel.children.filter((n) => String(n.tagName || '').toUpperCase() === 'OPTION') : [];
  ok(presetOpts.length >= 3, 'SR-14k2 下拉含「不选择」+ 缓存里的预设（' + presetOpts.length + ' 项）');
  eq(presetOpts.length > 0 ? presetOpts[0].value : null, '', 'SR-14k3 首项 value 为空（不选择）');
  eq(presetOpts.length > 0 ? presetOpts[0].textContent : null, '不选择（不发起集结）', 'SR-14k4 首项文案 = 不选择（不发起集结）');
  ok(presetOpts.some((o) => o.value === P_ONE.presetKey), 'SR-14k5 选项含配置里的第一支预设');
  eq(presetSel ? presetSel.value : null, P_ONE.presetKey, 'SR-14m 下拉当前值就是配置里的 presetKey');
  ok(!byAttrIn(card, 'data-sgbh-summon-preset').some((n) => String(n.tagName || '').toUpperCase() === 'INPUT'),
    'SR-14m2 不再渲染出征预设 radio（全卡无旧的预设单选）');
  const status = byAttrIn(card, 'data-sgbh-summon-status')[0];
  ok(!!status, 'SR-14n 有一行只读状态（data-sgbh-summon-status）');
  const st = String(status.textContent || '');
  ok(/目标：孙策/.test(st), 'SR-14o 状态行含当前目标（' + st + '）');
  ok(/道具：3 个/.test(st), 'SR-14p 状态行含道具库存');
  ok(/体力：120 \/ 消耗 5/.test(st), 'SR-14q 状态行含体力与消耗');
  ok(/首领：不在位/.test(st), 'SR-14r 状态行含首领是否在位');
  const buttons = [];
  (function walk(e) {
    if (!e) return;
    if (String(e.tagName || '').toUpperCase() === 'BUTTON') buttons.push(e);
    (e.children || []).forEach(walk);
  })(card);
  eq(buttons.length, 0, 'SR-14s 卡内没有任何按钮（只能读，不发包）');
  eq(a.sends().length, 0, 'SR-14t 渲染设置卡不产生任何发包');

  const b2 = bossRadios.filter((r) => r.attrs['data-sgbh-summon-boss-option'] === '7002')[0];
  b2.checked = true;
  b2.dispatch('change');
  eq(String(a.prof.rally.summonRally.targetBossId), '7002', 'SR-14u 选中华佗 → 写 summonRally.targetBossId=7002');
  ok(a.logs('config/change').some((l) => l.fields.field === 'targetBossId' && l.fields.targetBossId === '7002'),
    'SR-14v 写 config/change 日志（field=targetBossId）');
  eq(a.SR.cfgOf(a.prof).presetKey, P_ONE.presetKey, 'SR-14w 改目标不动 presetKey（两个单选互相独立）');
  const sel2 = byAttrIn(findByAttr('data-sgbh-summon-card')[0], 'data-sgbh-summon-preset')[0];
  sel2.value = P_TWO.presetKey;
  sel2.dispatch('change');
  eq(String(a.prof.rally.summonRally.presetKey), P_TWO.presetKey, 'SR-14x 下拉选预设 → 写 summonRally.presetKey（单值）');
  eq(typeof a.SR.cfgOf(a.prof).presetKey, 'string', 'SR-14y presetKey 是单值字符串（不是数组）');
  const selClear = byAttrIn(findByAttr('data-sgbh-summon-card')[0], 'data-sgbh-summon-preset')[0];
  selClear.value = '';
  selClear.dispatch('change');
  eq(String(a.prof.rally.summonRally.presetKey), '', 'SR-14y2 下拉选「不选择」→ 清空 summonRally.presetKey');
  ok(a.logs('config/change').some((l) => l.fields.field === 'presetKey' && l.fields.cleared === true),
    'SR-14y3 清空选择日志 cleared:true');
  a.prof.rally.summonRally.presetKey = 'missing-preset-key';
  a.h.UiPanel.refreshSettingsControls();
  const selMiss = byAttrIn(findByAttr('data-sgbh-summon-card')[0], 'data-sgbh-summon-preset')[0];
  eq(selMiss.value, 'missing-preset-key', 'SR-14y4 已选 key 不在缓存时仍回填原值（不静默清空）');
  ok(selMiss.children.some((n) => String(n.tagName || '').toUpperCase() === 'OPTION' && /不可用/.test(String(n.textContent || ''))),
    'SR-14y5 缺失的已选预设补占位 option（提示刷新预设队伍）');
  a.rt.locked = true;
  a.h.UiPanel.refreshSettingsControls();
  const cardLocked = findByAttr('data-sgbh-summon-card')[0];
  const lockedCtl = byAttrIn(cardLocked, 'data-sgbh-summon-boss-option').concat(byAttrIn(cardLocked, 'data-sgbh-summon-preset'));
  ok(lockedCtl.length > 0 && lockedCtl.every((x) => x.disabled === true), 'SR-14z 锁定态下单选/下拉全部禁用（' + lockedCtl.length + ' 个）');
}

console.log('\n=== SR-15: 配置归一化（只有目标/预设 + 内部常量，没有开关）===');
{
  const a = boot({});
  const cfg = a.SR.cfgOf(a.prof);
  eq(Object.keys(cfg).sort().join(','), 'bossWaitMs,itemPollMs,launchCooldownMs,pollMs,presetKey,targetBossId',
    'SR-15 配置字段清单固定（无 enabled/autoSummon/autoLaunch/allowResummonSameDay）');
  ['enabled', 'autoSummon', 'autoLaunch', 'allowResummonSameDay'].forEach((k) => {
    eq(Object.prototype.hasOwnProperty.call(cfg, k), false, 'SR-15b 没有 ' + k + ' 字段');
  });
  eq(cfg.bossWaitMs, 8000, 'SR-15c bossWaitMs 默认 8000');
  eq([cfg.pollMs, cfg.launchCooldownMs, cfg.itemPollMs].join('/'), '3000/15000/30000', 'SR-15d 三个节拍/冷却默认值');
  a.prof.rally.summonRally = { targetBossId: ' 7002 ', presetKey: '  ' + P_TWO.presetKey + ' ', pollMs: 999999, bossWaitMs: 1, launchCooldownMs: 1, itemPollMs: 99999999 };
  const clamped = a.SR.cfgOf(a.prof);
  eq(clamped.targetBossId, '7002', 'SR-15e targetBossId 归一化 trim');
  eq(clamped.pollMs, 5000, 'SR-15f pollMs 夹到上限 5000');
  eq(clamped.bossWaitMs, 3000, 'SR-15g bossWaitMs 夹到下限 3000');
  eq(clamped.launchCooldownMs, 5000, 'SR-15h launchCooldownMs 夹到下限 5000');
  eq(clamped.itemPollMs, 300000, 'SR-15i itemPollMs 夹到上限 300000');
  eq(clamped.presetKey, P_TWO.presetKey, 'SR-15j presetKey 归一化 trim');
  a.prof.rally.summonRally = { targetBossId: '7001', presetKey: P_ONE.presetKey, enabled: false, autoSummon: false, autoLaunch: false };
  const leftover = a.SR.cfgOf(a.prof);
  eq(Object.prototype.hasOwnProperty.call(leftover, 'enabled'), false, 'SR-15k 旧存档的 enabled 一律丢弃');
  eq(a.startAndTick().out.sent, true, 'SR-15l 旧存档 enabled=false 也不拦（没有这个开关）');
}

console.log('\n=== SR-16: 独立运行态（start / stop / toggle + Scheduler 任务）===');
{
  const a = boot({});
  eq(a.SR.start('test').ok, true, 'SR-16 start() 成功');
  eq(a.SR.isRunning(), true, 'SR-16a running=true');
  ok(a.h.Scheduler.has('summon-rally.session'), 'SR-16b 注册定时任务 summon-rally.session');
  eq(a.h.Scheduler.list().filter((t) => /summon/i.test(String(t.id))).length, 1, 'SR-16c 只有一条本功能的任务（串行）');
  eq(a.SR.start('test').already, true, 'SR-16d 重复 start 直接返回 already（不重入）');
  eq(a.h.Scheduler.list().filter((t) => /summon/i.test(String(t.id))).length, 1, 'SR-16e 重复 start 不新增任务');
  eq(a.SR.stop('', 'manual').wasRunning, true, 'SR-16f stop() 报告 wasRunning');
  eq(a.SR.isRunning(), false, 'SR-16g stop 后 running=false');
  eq(a.h.Scheduler.has('summon-rally.session'), false, 'SR-16h stop 后定时任务被摘掉');
  eq(a.tick().skip, 'not-running', 'SR-16i 停止后 tick 不发包');
  eq(a.SR.toggle('panel-toggle').ok, true, 'SR-16j toggle 从停止态切到运行');
  eq(a.SR.isRunning(), true, 'SR-16k toggle 后 running=true');
  eq(a.SR.toggle('panel-toggle').ok, true, 'SR-16l toggle 再从运行态切回停止');
  eq(a.SR.isRunning(), false, 'SR-16m toggle 后 running=false');
  eq(a.h.Scheduler.has('summon-rally.session'), false, 'SR-16n toggle 停止后任务被摘掉');
}

console.log('\n=== SR-17: 总览页「召唤集结（孙策/华佗）」卡（开始/停止）===');
{
  const a = boot({});
  const cards = findByAttr('data-sgbh-summon-cand-card');
  eq(cards.length, 1, 'SR-17 总览页出现 1 张召唤集结卡');
  const card = cards[0];
  const camp = findByAttr('data-sgbh-camp-card')[0];
  ok(!!camp && camp.parentNode === card.parentNode, 'SR-17a 与流寇 / 山贼营寨候选卡同属总览页');
  const kids = (card.parentNode && card.parentNode.children) || [];
  eq(kids.indexOf(card) - kids.indexOf(camp), 1, 'SR-17b 行紧接在 camp-card 之后');
  eq((byAttrIn(card, 'data-sgbh-summon-cand-title')[0] || {}).textContent, '召唤集结', 'SR-17c 卡标题 = 召唤集结（不带括号后缀）');
  const btn = byAttrIn(card, 'data-sgbh-summon-cand-toggle')[0];
  ok(!!btn, 'SR-17d 有「开始」按钮（data-sgbh-summon-cand-toggle）');
  eq(btn.textContent, '开始', 'SR-17e 静止态按钮文案「开始」');
  btn.click();
  eq(a.SR.isRunning(), true, 'SR-17o 点「开始」直接启动运行态');
  eq(btn.textContent, '停止', 'SR-17q 运行中按钮变「停止」');
  eq(a.sends(7211).length, 1, 'SR-17r 启动即跑一拍（发出 1 个召唤包）');
  // 状态行 + 只读明细
  const statusEl = byAttrIn(card, 'data-sgbh-summon-cand-status')[0];
  const stText = String(statusEl.textContent || '');
  ok(/运行中/.test(stText), 'SR-17s 状态行显示运行中（' + stText + '）');
  ok(/运行中/.test(stText) && /目标 孙策/.test(stText) && /体力 120 \/ 消耗 5/.test(stText),
    'SR-17t 摘要行含运行中 / 目标 / 体力');
  const rows = byAttrIn(card, 'data-sgbh-summon-cand-list')[0];
  const rowEls = byAttrIn(rows, 'data-sgbh-summon-cand-row');
  eq(rowEls.length, 4, 'SR-17u 候选 / 状态列表 4 行');
  eq(rowEls.map((r) => r.attrs['data-sgbh-summon-cand-row']).join(','), 'target,item,stamina,boss', 'SR-17v 4 行分别是目标/道具/体力/首领');
  ok(/目标英雄：孙策/.test(String(rowEls[0].textContent || '')), 'SR-17w 第一行显示目标英雄（' + rowEls[0].textContent + '）');
  ok(/召唤道具：3 个（孙策召唤令）/.test(String(rowEls[1].textContent || '')), 'SR-17x 第二行显示道具库存与名称');
  ok(/体力：120 \/ 消耗 5/.test(String(rowEls[2].textContent || '')), 'SR-17x2 第三行显示体力');
  ok(/首领：不在位/.test(String(rowEls[3].textContent || '')), 'SR-17x3 第四行显示 Boss 是否在位');
  // 运行中再点「停止」：不确认、直接停
  btn.click();
  eq(a.SR.isRunning(), false, 'SR-17y 运行中点「停止」直接停（不需确认）');
  eq(btn.textContent, '开始', 'SR-17z 停止后按钮回到「开始」');
  eq(a.h.Scheduler.has('summon-rally.session'), false, 'SR-17z2 停止后定时任务被摘掉');
  // 未选目标时：按钮禁用 + 提示行给出去集结页选择的指引
  const b = boot({ target: '' });
  const bCard = findByAttr('data-sgbh-summon-cand-card')[0];
  const bBtn = byAttrIn(bCard, 'data-sgbh-summon-cand-toggle')[0];
  eq(bBtn.disabled, true, 'SR-17z3 未选目标时「开始」按钮禁用');
  const bHint = byAttrIn(bCard, 'data-sgbh-summon-cand-hint')[0];
  ok(/未选目标英雄/.test(String(bHint.textContent || '')), 'SR-17z4 提示行说明去集结页选目标（' + bHint.textContent + '）');
  eq(bHint.style.display, 'block', 'SR-17z5 提示行可见');
  eq(b.sends().length, 0, 'SR-17z6 未选目标时 0 个包');
  // 面板刷新回调：硬停后面板被通知重画
  const c = boot({ items: { '81001': 0 } });
  let notified = 0;
  const origNotify = c.ctx.w.__sgbhRefreshSummonRally;
  c.ctx.w.__sgbhRefreshSummonRally = function () { notified++; if (typeof origNotify === 'function') origNotify(); };
  c.startAndTick();
  ok(notified >= 1, 'SR-17z7 硬停后通知面板刷新（' + notified + ' 次）');
}

console.log('\n=== SR-18: 「当日英雄集结次数 50/50」不再误拦自动召唤 / 发起（日志 run-my1jbf9r 回归）===');
{
  // 0.2.119 真机日志：hero_rally 官方计数 50（= 每日参与/加入英雄集结奖励次数，不是召唤令 /
  // 发起集结的上限）时，旧实现在发任何包之前就 skip=daily-limit，整段 0 个 summon-rally/send。
  // 这里把那份夹具固定下来：两个来源都满 50 也必须照常尝试，由服务端判定是否拒绝。
  const a = boot({});
  // 先累计本地 50 次，再放官方快照夹具（加入后会自动刷新官方详情，刷新会清掉旧缓存）。
  for (let i = 0; i < 50; i++) a.S._rallyDailyIncrement('hero_rally', Date.now());
  a.rt.rallyDailyOfficial = { at: Date.now(), counts: { alliance_camp: null, hero_rally: 50, zhujiu: null } };
  const local = a.S._rallyDailyLocalCounts();
  const off = a.S._rallyDailyOfficialCounts();
  eq(local.hero_rally, 50, 'SR-18a 夹具：本地 hero_rally 计数 50');
  eq(off.hero_rally, 50, 'SR-18b 夹具：官方 hero_rally 计数 50（rallyDailyOfficial 缓存）');
  // 回退基线：旧实现拿到的就是这个「已满」判定，才会去 skip=daily-limit
  eq(a.S._rallyDailyLimitReachedOf('hero_rally', local, off, Date.now()), true,
    'SR-18c 夹具：rallyDailyLimitReachedOf(hero_rally) 为 true（旧实现在此误拦）');
  const out = a.startAndTick().out;
  ok(out.skip !== 'daily-limit', 'SR-18d 次数满 50 也不再 skip=daily-limit（实际 skip=' + JSON.stringify(out.skip) + '）');
  eq([out.sent, out.msgType].join('/'), 'true/7211', 'SR-18e 次数满 50 仍发召唤包（CgSummonSevenCapture 7211）');
  eq(a.sends(7211).length, 1, 'SR-18f 恰好 1 个召唤包');
  eq(a.logs('summon-rally/skip').filter((l) => l.fields && l.fields.skip === 'daily-limit').length, 0,
    'SR-18g 日志无 summon-rally/skip daily-limit');
  eq(a.logs('summon-rally/send').length, 1, 'SR-18h 记了 1 条 summon-rally/send（0.2.119 日志里是 0 条）');
  eq(a.SR.state().phase, 'WAIT_BOSS', 'SR-18i 照常进召唤等待窗 phase=WAIT_BOSS');
}
{
  // Boss 在位：次数满 50 一样直接发集结（不受影响）
  const b = boot({
    boss: { x: 101, y: 202 },
    occupyData: { nodeType: 32, metaId: '7001', _name: 'boss_sc' }
  });
  for (let i = 0; i < 50; i++) b.S._rallyDailyIncrement('hero_rally', Date.now());
  b.rt.rallyDailyOfficial = { at: Date.now(), counts: { alliance_camp: null, hero_rally: 50, zhujiu: null } };
  eq(b.S._rallyDailyLimitReachedOf('hero_rally', b.S._rallyDailyLocalCounts(), b.S._rallyDailyOfficialCounts(), Date.now()), true,
    'SR-18j 夹具：Boss 在位这一路计数同样已满 50');
  const out = b.startAndTick().out;
  ok(out.skip !== 'daily-limit', 'SR-18k Boss 在位时次数满 50 也不 skip=daily-limit（实际 ' + JSON.stringify(out.skip) + '）');
  eq([out.sent, out.sentKind].join('/'), 'true/launch', 'SR-18l Boss 在位直接发集结（不受 50 次影响）');
  eq(b.sends(411).length, 1, 'SR-18m 恰好 1 个 CgArmySetout(411)');
  eq(b.sends(7211).length, 0, 'SR-18n 没有多余的召唤包');
  eq(b.logs('summon-rally/skip').filter((l) => l.fields && l.fields.skip === 'daily-limit').length, 0,
    'SR-18o 日志无 summon-rally/skip daily-limit');
}

console.log('\n=== SR-19: 1 名武将的预设也允许发起集结（官方 heroes 1–3 名） ===');
{
  const P_SINGLE = presetOf(6, 1, ['3402'], '11013', 500);
  const a = boot({
    boss: { x: 101, y: 202 },
    occupyData: { nodeType: 32, metaId: '7001', _name: 'boss_sc' },
    presets: [P_SINGLE], presetKey: P_SINGLE.presetKey
  });
  const out = a.startAndTick().out;
  ok(out.skip !== 'heroes-incomplete', 'SR-19a 1 武将预设不再 skip=heroes-incomplete（实际 ' + JSON.stringify(out.skip) + '）');
  eq([out.sent, out.sentKind].join('/'), 'true/launch', 'SR-19b 直接发起集结（发 411）');
  eq(a.sends(411).length, 1, 'SR-19c 恰好 1 个 CgArmySetout(411)');
  eq(a.sends(7211).length, 0, 'SR-19d Boss 在位 0 个召唤包');
  const pk = a.sends(411)[0].pkt;
  eq(pk.heroes.length, 1, 'SR-19e heroes 按预设只带 1 名武将');
  eq(String(pk.heroes[0]), '3402', 'SR-19f 武将来自预设');
  eq(pk.soldiers && Object.keys(pk.soldiers).length > 0, true, 'SR-19g 士兵仍然按预设派出');
  // 0 武将预设也允许发起（用户 2026-12-24：孙策集结队伍可以不上武将）
  const P_EMPTY = presetOf(6, 2, [], '11013', 500);
  const b = boot({
    boss: { x: 101, y: 202 },
    occupyData: { nodeType: 32, metaId: '7001', _name: 'boss_sc' },
    presets: [P_EMPTY], presetKey: P_EMPTY.presetKey
  });
  const out2 = b.startAndTick().out;
  eq([out2.sent, out2.skip].join('/'), 'true/', 'SR-19h 0 武将预设照常发起（不再 skip=heroes-incomplete）');
  eq(b.sends(411).length, 1, 'SR-19i 0 武将发 1 个 CgArmySetout(411)');
  const pk0 = b.sends(411)[0].pkt;
  eq(Array.isArray(pk0.heroes) && pk0.heroes.length === 0, true, 'SR-19j 0 武将时 pkt.heroes = 空数组（不上武将）');
  eq(pk0.soldiers && Object.keys(pk0.soldiers).length > 0, true, 'SR-19k 0 武将仍按预设派兵');
}

console.log('\n=== SR-20: 集结 timeMetaId 来自节点 meta.rallyTime；缺失不发（不再硬发 -1） ===');
{
  const a = boot({
    boss: { x: 101, y: 202 },
    occupyData: { nodeType: 32, metaId: '7001', _name: 'boss_sc', meta: { rallyTime: '612|613' } },
    presetKey: P_ONE.presetKey
  });
  const out = a.startAndTick().out;
  eq([out.sent, out.sentKind].join('/'), 'true/launch', 'SR-20a 有 meta.rallyTime 时正常发起');
  const pk = a.sends(411)[0].pkt;
  eq(pk.timeMetaId, '612', 'SR-20b timeMetaId 取 rallyTime 第一段 612');
  const slog = a.logs('summon-rally/send').filter((l) => l.fields.kind === 'launch')[0];
  eq(slog.fields.timeMetaId, '612', 'SR-20c 日志 timeMetaId=612');

  const b = boot({
    boss: { x: 101, y: 202 },
    occupyData: { nodeType: 32, metaId: '7001', _name: 'boss_sc', meta: {} },
    presetKey: P_ONE.presetKey
  });
  const out2 = b.startAndTick().out;
  eq([out2.sent, out2.skip].join('/'), 'false/time-meta-unresolved', 'SR-20f 节点无 rallyTime 且无兜底 → skip=time-meta-unresolved');
  eq(b.sends(411).length, 0, 'SR-20g 缺 timeMetaId 不发 411（绝不硬发 -1）');
  const skipLog = b.logs('summon-rally/skip').filter((l) => l.fields.skip === 'time-meta-unresolved');
  eq(skipLog.length, 1, 'SR-20h 记 summon-rally/skip time-meta-unresolved');
  eq(skipLog[0].fields.timeMetaId, '', 'SR-20i skip 日志带 timeMetaId 空');
}

console.log('\n=== SR-21: 召唤后 Boss 立刻出现 → 当拍即可发起（不共用召唤的 15s 冷却） ===');
{
  const a = boot({ boss: { x: 0, y: 0 }, occupyData: null, presetKey: P_ONE.presetKey });
  const s1 = a.startAndTick().out;
  eq([s1.sent, s1.sentKind].join('/'), 'true/summon', 'SR-21a 先发召唤包');
  eq(a.sends(411).length, 0, 'SR-21b 此刻未发集结包');
  a.hud.x = 101; a.hud.y = 202;
  a.env.win.cc.MapGridContent.instance.getGrid = () => ({
    occupyData: { nodeType: 32, metaId: '7001', _name: 'boss_sc', meta: { rallyTime: '503|504' } }
  });
  const s2 = a.tick();
  eq([s2.sent, s2.sentKind].join('/'), 'true/launch', 'SR-21c Boss 出现当拍直接发集结，不等 15s cooldown');
  eq(a.sends(411).length, 1, 'SR-21d 恰好 1 个 CgArmySetout');
  eq(a.sends(411)[0].pkt.timeMetaId, '503', 'SR-21e 集结 timeMetaId=503');
}

console.log('\n----------------------------------------');
console.log('自动召唤+集结部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
