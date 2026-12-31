// 一键采集状态机：资源轮询 / 队列门禁 / 各种停止码
import fs from 'node:fs';
import { makeGameEnv, bootHelper } from './env.mjs';
import { findByAttr } from './harness.mjs';

const FRAG_18 = fs.readFileSync(new URL('../userscript/src/18-quick-gather.js', import.meta.url), 'utf8');
const FRAG_41 = fs.readFileSync(new URL('../userscript/src/41-mobcamp-reply-peek.js', import.meta.url), 'utf8');

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

const env = makeGameEnv();
const ctx = bootHelper(env);
const QG = ctx.h.QuickGather;
const ORDER = ['FOOD', 'WOOD', 'WATER', 'IRON'];
// 这套顶层 env/ctx 被 D / F 共用：官方出兵输入（容量 + CfgSoldier 运力 + 城内兵按等级）。
// 兵量给足（10 万）免得连派 4 队时被兵量卡住 —— 这些用例验的是队列/轮换/计时器。
const topKit = officialSoldierKit(env, ctx, { rows: { '11011': { lv: 1, count: 100000 } } });
function plan(over) {
  return QG.planTick(Object.assign({
    locked: false, protoOk: true, queue: { used: 1, limit: 6, remain: 5 },
    soldierTotal: 100, resOrder: ORDER, armyDatas: [], resLevel: 3, unMinedOnly: true
  }, over || {}));
}

// ---- 官方出兵口径的最小夹具 ----
// 真机 sendMarchMsg 要三样输入：总兵量上限 cap（rallyFormationCapacityExport）、CfgSoldier 每级运力
// （era → carry）、城内兵按等级的兵数（SoldierData 的 lv + count）。老用例只验队列/轮询/计时器，
// 不关心兵种细节，用它把「按官方口径能发出去」的输入备好；容量读不到时不发（这里就是给得出 cap）。
function officialSoldierKit(env, ctx, over) {
  const cfg = Object.assign({
    cap: 500,
    carryByEra: { 1: 1 },
    rows: { '11011': { lv: 1, count: 1000 } }
  }, over || {});
  const origCfg = env.win.cc.ConfigUtils;
  env.win.cc.ConfigUtils = {
    GetRawConfigById(table, id) { return origCfg.GetRawConfigById(table, id); },
    GetCfgRawList(table) {
      if (/Soldier/i.test(String(table))) {
        return Object.keys(cfg.carryByEra).map((era) => ({ id: Number(era), era: Number(era), carry: cfg.carryByEra[era] }));
      }
      return origCfg.GetCfgRawList ? origCfg.GetCfgRawList(table) : [];
    }
  };
  ctx.h.SearchSession.rallyFormationCapacityExport = () => ({
    cap: cfg.cap, via: 'test-kit',
    parts: { initialTroopCapacity: cfg.cap, heroSoldierCapacity: 0, troopUnitCapacityAddRatio: 0 }
  });
  const byLevelOf = (rows) => {
    const out = {};
    Object.keys(rows).forEach((k) => {
      const r = rows[k] || {};
      const lv = String(r.lv === undefined ? 0 : r.lv);
      out[lv] = (out[lv] || 0) + (Number(r.count) || 0);
    });
    return out;
  };
  return {
    cfg,
    rows: cfg.rows,
    citySoldierRows: () => cfg.rows,
    cityByLevel: () => byLevelOf(cfg.rows),
    byLevelOf,
    restore() { env.win.cc.ConfigUtils = origCfg; }
  };
}

console.log('\n=== A: 资源轮询 ===');
eq(QG.pickRes(ORDER, []).res, 'FOOD', 'A1 无采集队列 → 首个资源 FOOD');
eq(QG.pickRes(ORDER, [{ setoutType: 35, resType: 'FOOD' }]).res, 'WOOD', 'A2 FOOD 已在采集 → 下一个 WOOD');
eq(QG.pickRes(ORDER, [{ setoutType: 35, resType: 'FOOD' }, { setoutType: 35, resType: 'WOOD' }, { setoutType: 35, resType: 'WATER' }, { setoutType: 35, resType: 'IRON' }]).all, true, 'A3 四种都在采集 → all=true');
eq(QG.pickRes(ORDER, [{ setoutType: 11, resType: 'FOOD' }]).res, 'FOOD', 'A4 非采集队列（setoutType≠35）不算占用');

console.log('\n=== B: 门禁 ===');
eq(plan().action, 'search', 'B1 正常 → search');
eq(plan().resType, 'FOOD', 'B2 搜索首个资源');
eq(plan().level, 3, 'B3 使用配置等级');
eq(plan({ queue: { used: 6, limit: 6, remain: 0 } }).code, 'E_QUEUE_FULL', 'B4 队列满 → E_QUEUE_FULL');
eq(plan({ queue: { used: null, limit: null, remain: null } }).code, 'E_QUEUE_UNKNOWN', 'B5 队列未知 → E_QUEUE_UNKNOWN');
eq(plan({ soldierTotal: 0 }).code, 'E_NO_SOLDIER', 'B6 无兵 → E_NO_SOLDIER');
eq(plan({ locked: true }).code, 'E_LOCKED', 'B7 锁定 → E_LOCKED');
eq(plan({ protoOk: false, protoMissing: 'CgMapSearch' }).code, 'E_PROTO', 'B8 缺协议 → E_PROTO');
eq(plan({ armyDatas: ORDER.map((r) => ({ setoutType: 35, resType: r })) }).code, 'E_ALL_GATHERING', 'B9 四种都在采集 → E_ALL_GATHERING');
eq(plan({ queue: { used: 6, limit: 6, remain: 0 } }).action, 'stop', 'B10 停止类错误 action=stop');
eq(plan().action, 'search', 'B11 正常时 action=search（由调用方发包）');

console.log('\n=== D: 发包 / 分配 / 确认（注入 deps）===');
{
  const sent = [];
  const timers = [];
  const deps = {
    queue: { used: 1, limit: 6, remain: 5, via: 'stub' },
    armyDatas: [],
    soldierTotal: () => 1000,
    protoOk: () => true,
    protoMissing: () => '',
    sendSearch: (res, level, unMined) => { sent.push({ name: 'CgMapSearch', res, level, unMined }); return { ok: true }; },
    sendSetout: (target, soldiers, heroes) => { sent.push({ name: 'CgArmySetout', target, soldiers, heroes }); return { ok: true }; },
    availableSoldiers: () => ({ '11011': 1000, '11012': 1000, '11013': 1000 }),
    capacity: () => 500,
    citySoldierRows: topKit.citySoldierRows, cityByLevel: topKit.cityByLevel,
    pickHeroes: () => ['h1', 'h2', 'h3'],
    setTimer: (fn, ms) => { timers.push(ms); return timers.length; },
    cancelTimer: () => { }
  };
  ctx.runtime.config.quickGather = { resLevel: 3, unMinedOnly: true, resOrder: ORDER, searchCacheTtlMs: 10000, searchGapMs: 1500, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000, pollMs: 3000 };
  QG._reset();
  QG.setDeps(deps);
  QG.start(deps);
  eq(sent[0] && sent[0].name, 'CgMapSearch', 'D1 首个包是 CgMapSearch');
  eq([sent[0].res, sent[0].level, sent[0].unMined].join('/'), 'FOOD/3/true', 'D2 搜索参数 = 首个资源 / 配置等级 / 未开采');
  QG.onSearchResult([{ x: 10, y: 20, nodeId: 900001, level: 5 }], deps);
  const setout = sent.filter((x) => x.name === 'CgArmySetout')[0];
  ok(!!setout, 'D3 搜索到目标后发 CgArmySetout');
  eq(setout && setout.target.x + ',' + setout.target.y, '10,20', 'D4 出征坐标 = 搜索结果');
  ok(setout && Object.keys(setout.soldiers).length > 0, 'D5 带士兵');
  ok(setout && setout.heroes.length === 3, 'D6 带 3 名武将');
  eq(QG.state().sent, 1, 'D7 出征成功即计入已派路数（不等回包）');
  ok(QG.state().phase === 'done' || QG.state().phase === 'idle', 'D7b 出征后不阻塞在等待确认（同步续派）');
  eq(QG.onVisibleData('900001', 900001, deps).ok, false, 'D7c 不再依赖可见数据确认（无 wait-confirm 阶段）');
  eq(QG.state().sent, 1, 'D8 已派路数保持 1');
  QG.stop('', deps);
  eq(QG.state().active, false, 'D9 停止后 active=false');
}

console.log('\n=== E: 搜索包 id / 回包归属 / 超时清理 ===');
{
  // E1：id 必须是 PsCurrency 枚举值（FOOD=3），不是资源名字符串。
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const M = ctx.h.MobCampProto;
  // 每个子用例从空 pending 开始：前一段的请求不能影响归属断言。
  const drain = () => { while (M._searchPending().length) M._attributePending(); };
  drain();
  M._searchThrottleReset();
  ctx.clearLogs();
  const r = M._quickSearchOf('res', 3, 'test-E1', 'FOOD', true);
  eq(r.ok, true, 'E1 搜索包发出');
  const pkt = env.sentPackets.filter((p) => p && p.pkt && p.pkt.type !== undefined).pop();
  eq(pkt && pkt.pkt.id, '3', 'E1 搜索包 id = PsCurrency.FOOD 枚举值 "3"');
  ok(pkt && pkt.pkt.id !== 'FOOD', 'E1 搜索包 id 不是资源名字符串 "FOOD"');
  const pendE1 = M._searchPending().pop();
  ok(!!pendE1 && pendE1.id === '3', 'E1 pending 记的 id=3（' + (pendE1 ? pendE1.id : 'none') + '）');
  drain();

  // E2：两个 owner 同时在途时，回包按 owner 归属（不是纯 FIFO，不能串号）。
  // quick 先发、camp 后发，但营寨回包（nodeType=6）先到：必须交给 camp，不是队首的 quick。
  const NEW_RES = env.win.sg.PsMapNodeType.NEW_RES = 5;
  M._searchThrottleReset();
  M._quickSearchOf('res', 3, 'test-E2-quick', 'FOOD', true);
  M._searchThrottleReset();
  M._sendSearchRequest('camp', 7, 'test-E2-camp');
  const pendList = M._searchPending();
  eq(pendList.length, 2, 'E2 两条请求同时在途');
  eq(pendList[0].owner, 'quick', 'E2 队首 owner=quick');
  eq(pendList[1].owner, 'camp', 'E2 队尾 owner=camp');
  env.state.nextReply = { nodeId: { nodeId: 555001, nodeType: 6 }, x: 11, y: 22 };
  M._handleSearchReply('bytes');
  eq(M._searchPending().length, 1, 'E2 回包消耗一条 pending');
  eq(M._searchPending()[0].owner, 'quick', 'E2 营寨回包归 camp，剩下的仍是 quick（没被队首误领）');
  // 再补一条资源回包（nodeType=NEW_RES）：归 quick，两条断言一起才能区分两个 owner。
  env.state.nextReply = { nodeId: { nodeId: 555003, nodeType: NEW_RES }, x: 12, y: 23 };
  M._handleSearchReply('bytes');
  eq(M._searchPending().length, 0, 'E2 资源回包消耗掉 quick 的 pending');

  // E3：请求方放弃后 pending 被清理，迟到回包不再被顺延认领。
  drain();
  M._searchThrottleReset();
  M._quickSearchOf('res', 3, 'test-E3-quick', 'FOOD', true);
  eq(M._searchPending().length, 1, 'E3 发出后 1 条在途');
  eq(M._releaseSearchPendingOf('quick', null), true, 'E3 放弃时摘掉自己的 pending');
  eq(M._searchPending().length, 0, 'E3 放弃后 pending 清空');
  M._searchThrottleReset();
  M._sendSearchRequest('camp', 7, 'test-E3-camp');
  eq(M._searchPending().length, 1, 'E3 营寨请求在途');
  ctx.clearLogs();
  // 迟到回包必须正是被放弃那条的 owner（资源 NEW_RES）：墓碑按 owner 相容才消费（阻塞-2），
  // 拿一条营寨回包(6) 来验「被吞掉」会验错东西——营寨回包本来就该归营寨。
  env.state.nextReply = { nodeId: { nodeId: 555002, nodeType: NEW_RES }, x: 33, y: 44 };
  M._handleSearchReply('bytes');
  const dropped = ctx.findLogs('mobcp/search-info').filter((l) => /abandoned/.test(String(l.msg)));
  eq(dropped.length, 1, 'E3 迟到回包按 abandoned 丢弃（有日志）');
  eq(M._searchPending().length, 1, 'E3 营寨的 pending 没有被迟到回包吃掉');
}

console.log('\n=== E4: 事件入口归属校验（阻塞-1）===');
{
  // 事件路径（Notifier 的 ON_MAP_SEARCH_RESULT / ON_MAP_ARMY_SETOUT）直接调用 noteSearchReply /
  // noteSetoutReply：外来 owner 的搜索回包、非 GATHER_NEW_RES(35) 的出征广播都不能推进采集。
  function qgEnv() {
    const env = makeGameEnv();
    const ctx = bootHelper(env);
    const kit = officialSoldierKit(env, ctx);
    const sent = [];
    const timers = [];
    const deps = {
      queue: { used: 0, limit: 6, remain: 5 }, queueOf: () => ({ used: 0, limit: 6, remain: 5 }),
      armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
      sendSearch: (res, level, unMined) => { sent.push({ name: 'CgMapSearch', res, level, unMined }); return { ok: true }; },
      sendSetout: (target, soldiers, heroes) => { sent.push({ name: 'CgArmySetout', target, soldiers, heroes }); return { ok: true }; },
      availableSoldiers: () => ({ '11011': 1000, '11012': 1000, '11013': 1000 }),
      capacity: () => 500,
      citySoldierRows: kit.citySoldierRows, cityByLevel: kit.cityByLevel,
      pickHeroes: () => ['h1', 'h2', 'h3'],
      setTimer: (fn, ms, id) => { timers.push({ fn, ms, id }); return timers.length; },
      cancelTimer: () => { },
      awaitSetoutReply: true
    };
    ctx.runtime.config.quickGather = {
      resLevel: 3, unMinedOnly: true, resOrder: ORDER, maxPerRun: null,
      pollMs: 3000, searchGapMs: 1500, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000
    };
    const QG = ctx.h.QuickGather;
    QG._reset();
    QG.setDeps(deps);
    QG.start(deps);
    return { env, ctx, QG, M: ctx.h.MobCampProto, deps, sent, timers };
  }

  // ① 外来 owner（营寨 6）的搜索回包不能推进一键采集
  {
    const a = qgEnv();
    eq(a.QG.state().phase, 'wait-result', 'E4-1 一键采集在等自己的搜索回包');
    a.ctx.clearLogs();
    const r1 = a.QG.noteSearchReply({ nodeId: { nodeId: 777001, nodeType: 6 }, x: 33, y: 44 });
    eq(r1, false, 'E4-1a 营寨 owner（nodeType=6）的搜索回包不被一键采集认领');
    eq(a.QG.state().phase, 'wait-result', 'E4-1b 相位不变（仍在等自己的回包）');
    ok(!!a.QG.state().pendingSearch, 'E4-1c pendingSearch 仍保留');
    eq(a.sent.filter((s) => s.name === 'CgArmySetout').length, 0, 'E4-1d 不发 GATHER_NEW_RES 出征包');
    const ign = a.ctx.findLogs('quickgather/reply-ignored').pop();
    ok(!!ign, 'E4-1e 写 quickgather/reply-ignored 节流日志');
    eq((ign.fields || {}).ignored, true, 'E4-1f 日志字段 ignored=true');
    eq((ign.fields || {}).why, 'owner-camp', 'E4-1g 日志 why=owner-camp');
    eq((ign.fields || {}).nodeType, 6, 'E4-1h 日志带 nodeType=6');

    // ② 归属判不出（回包没有 nodeId/nodeType）同样拒绝
    const r1b = a.QG.noteSearchReply({ x: 5, y: 6 });
    eq(r1b, false, 'E4-2 判不出归属的搜索回包同样不认领');
    eq(a.QG.state().phase, 'wait-result', 'E4-2b 相位仍不变');

    // ③ 归 quick 的资源回包（枚举读不到时兜底 NEW_RES=15）正常推进
    const r2 = a.QG.noteSearchReply({ nodeId: { nodeId: 777002, nodeType: 15 }, x: 40, y: 50 });
    eq(r2, true, 'E4-3 归 quick 的资源回包（nodeType=15 兜底）被认领');
    eq(a.QG.state().phase, 'wait-setout-reply', 'E4-3b 发出采集出征后进入等待确认');
    eq(a.QG.state().sent, 0, 'E4-3c 尚未确认，sent 仍为 0');

    // ④ setoutType=11（集结加入广播）不能当出征确认
    const sentBefore = a.QG.state().sent;
    a.ctx.clearLogs();
    const r3 = a.QG.noteSetoutReply({ msg: { setoutType: 11, code: 0 } });
    eq(r3, false, 'E4-4 setoutType=11 的集结加入广播不确认一键采集出征');
    eq(a.QG.state().phase, 'wait-setout-reply', 'E4-4b 仍在等确认（相位不变）');
    eq(a.QG.state().sent, sentBefore, 'E4-4c sent 不变');
    const ignS = a.ctx.findLogs('quickgather/reply-ignored').filter((l) => (l.fields || {}).via === 'noteSetoutReply').pop();
    ok(!!ignS && ignS.fields.why === 'setoutType-mismatch', 'E4-4d 写 quickgather/reply-ignored（why=setoutType-mismatch）');
    eq((ignS.fields || {}).expectSetoutType, 35, 'E4-4e 日志带期望枚举 expectSetoutType=35');

    // ⑤ GATHER_NEW_RES(35) 正常确认
    const r4 = a.QG.noteSetoutReply({ msg: { setoutType: 35, code: 0 } });
    eq(r4, true, 'E4-5 setoutType=35（GATHER_NEW_RES）正常确认');
    eq(a.QG.state().sent, sentBefore + 1, 'E4-5b 确认后 sent +1');
  }

  // ⑥ 营寨回包走 MsgBus 路径也进不来一键采集：41 归属成 camp，quick 保持原状
  {
    const a = qgEnv();
    a.env.state.nextReply = { nodeId: { nodeId: 999001, nodeType: 6 }, x: 1, y: 2 };
    const claimed = a.M._handleSearchReply('bytes');
    eq(claimed, false, 'E4-6 孤儿营寨回包不被认领（handleSearchReply 返回 false）');
    eq(a.QG.state().phase, 'wait-result', 'E4-6b 一键采集相位不变（没被别人的回包推进）');
    eq(a.sent.filter((s) => s.name === 'CgArmySetout').length, 0, 'E4-6c 不发采集出征包');
  }

  // ⑦ 事件绑定路径（bindGameEvents）与上面共用同一套校验
  {
    const a = qgEnv();
    const listeners = {};
    a.QG.bindGameEvents({ listen(name, fn) { listeners[name] = fn; } });
    ok(typeof listeners['ON_MAP_SEARCH_RESULT'] === 'function', 'E4-7 绑定 ON_MAP_SEARCH_RESULT 事件');
    ok(typeof listeners['ON_MAP_ARMY_SETOUT'] === 'function', 'E4-7b 绑定 ON_MAP_ARMY_SETOUT 事件');
    listeners['ON_MAP_SEARCH_RESULT']({ nodeId: { nodeId: 777003, nodeType: 6 }, x: 9, y: 9 });
    eq(a.QG.state().phase, 'wait-result', 'E4-7c 事件入口的外来回包不推进');
    listeners['ON_MAP_SEARCH_RESULT']({ nodeId: { nodeId: 777004, nodeType: 15 }, x: 9, y: 9 });
    eq(a.QG.state().phase, 'wait-setout-reply', 'E4-7d 事件入口的 quick 回包正常推进');
    listeners['ON_MAP_ARMY_SETOUT']({ setoutType: 11, code: 0 });
    eq(a.QG.state().phase, 'wait-setout-reply', 'E4-7e 事件入口的 setoutType=11 不确认');
    listeners['ON_MAP_ARMY_SETOUT']({ setoutType: 35, code: 0 });
    eq(a.QG.state().sent, 1, 'E4-7f 事件入口的 setoutType=35 确认（sent=1）');
  }

  // ⑧ seq 交叉核验：pendingSearch.seq 必须在 41 的 pending/墓碑里对应一条 owner=quick 的请求
  {
    const a = qgEnv();
    a.QG.state().pendingSearch.seq = 987654;   // 指向一条不存在的请求
    a.ctx.clearLogs();
    const rb = a.QG.noteSearchReply({ nodeId: { nodeId: 777005, nodeType: 15 }, x: 1, y: 1 });
    eq(rb, false, 'E4-8 pendingSearch.seq 命中不了 quick 请求 → 不认领');
    const ign = a.ctx.findLogs('quickgather/reply-ignored').pop();
    eq((ign && ign.fields || {}).why, 'seq-not-quick', 'E4-8b 日志 why=seq-not-quick');
    eq(a.QG.state().phase, 'wait-result', 'E4-8c 相位不变');
    // 换成真实的 quick 请求 seq（41 的 pending 归属）后正常认领
    a.M._searchThrottleReset();
    const qs = a.M._quickSearchOf('res', 3, 'E4-8-quick', 'FOOD', true);
    eq(qs.ok, true, 'E4-8d 真实 quick 搜索请求发出');
    ok(typeof qs.seq === 'number' && qs.seq > 0, 'E4-8e 搜索请求带 seq（事件入口核验要用）');
    a.QG.state().pendingSearch.seq = qs.seq;
    const r2 = a.QG.noteSearchReply({ nodeId: { nodeId: 777006, nodeType: 15 }, x: 2, y: 2 });
    eq(r2, true, 'E4-8f seq 命中 quick pending → 正常认领');
    eq(a.QG.state().phase, 'wait-setout-reply', 'E4-8g 认领后进入等待确认');
  }
}

console.log('\n=== F: 官方 4 队上限 + 资源轮换（maxPerRun=null 取当时 remain，但不是可连发 remain 队）===');
{
  const mk = (remain) => {
    const timers = [];
    const searched = [];
    const setouts = [];
    const deps = {
      queue: { used: 0, limit: 6, remain }, queueOf: () => ({ used: 0, limit: 6, remain }),
      armyDatas: [], armyDatasOf: () => [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
      sendSearch: (res) => { searched.push(String(res)); return { ok: true }; },
      sendSetout: (t) => { setouts.push(t); return { ok: true }; },
      availableSoldiers: () => ({ '11011': 1000 }), capacity: () => 500,
      citySoldierRows: topKit.citySoldierRows, cityByLevel: topKit.cityByLevel,
      pickHeroes: () => ['h1', 'h2', 'h3'],
      setTimer: (fn, ms) => { timers.push(ms); return timers.length; }, cancelTimer: () => { }
    };
    ctx.runtime.config.quickGather = { resLevel: 3, unMinedOnly: true, resOrder: ORDER, maxPerRun: null, pollMs: 3000, searchGapMs: 1500, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000 };
    QG._reset();
    QG.setDeps(deps);
    return { deps, timers, searched, setouts };
  };
  // remain=6：官方 checkQuickGatherCondition 到 4 支采集队就收工 —— 只派 4 队（四类各 1），
  // 不再「可连发 remain 队」（旧断言 sent=6 已按官方口径改）。
  const r6 = mk(6);
  QG.start(r6.deps);
  for (let i = 0; i < 8; i++) {
    if (!QG.state().active) break;
    QG.onSearchResult([{ x: 10 + i, y: 20, nodeId: 900000 + i }], r6.deps);
    QG.tick(r6.deps);   // 官方在出征回包后再 quickGatherRes()：这里同步走一拍
  }
  eq(QG.state().sent, 4, 'F1 remain=6 也只派 4 队（官方 4 采集队上限，不再可连发 remain 队）');
  eq(r6.searched.join(','), 'FOOD,WOOD,WATER,IRON', 'F1b 四队资源轮换 FOOD→WOOD→WATER→IRON（不是 4 连 FOOD）');
  eq(r6.setouts.length, 4, 'F1c 只发了 4 个 CgArmySetout（第 5 队不再发）');
  eq(QG.state().lastCode, 'E_ALL_GATHERING', 'F2 到 4 队上限 → 正常完结码 E_ALL_GATHERING');
  eq(QG.state().active, false, 'F2b 4 队后本轮结束（active=false）');
  eq(QG.state().skipped, 0, 'F2c 正常派满 4 队 skipped=0（不把正常完结记成失败）');
  eq(QG.stateText(), '四种资源都已在采集 · 已派 4 路', 'F2d 正常完结状态行只写提示 + 已派路数');
  ok(QG.stateText().indexOf('E_ALL_GATHERING') === -1, 'F2e 状态行不挂「上次 E_ALL_GATHERING」错误码', QG.stateText());
  const finLog = ctx.findLogs('quickgather/run').filter((l) => /quick gather finished/.test(String(l.msg))).pop();
  eq(((finLog || {}).fields || {}).sentRes.join(','), 'FOOD,WOOD,WATER,IRON', 'F2f 收尾日志记下本轮已派的四类资源（sentRes）');
  eq(((finLog || {}).fields || {}).normalEnd, true, 'F2g 收尾日志标 normalEnd=true（正常完结不是错误）');
  eq(QG.state().sentRes.length, 0, 'F2h stop 清空 sentRes（下一轮重新记）');
  // remain=3：队列只剩 3 位 → 派 3 队（remain 先到上限）
  const r3 = mk(3);
  QG.start(r3.deps);
  for (let i = 0; i < 8; i++) {
    if (!QG.state().active) break;
    QG.onSearchResult([{ x: 10 + i, y: 20, nodeId: 900100 + i }], r3.deps);
    QG.tick(r3.deps);
  }
  eq(QG.state().sent, 3, 'F3 remain=3 → 派 3 队（remain 比 4 队上限先到）');
  eq(r3.searched.join(','), 'FOOD,WOOD,WATER', 'F3b 3 队同样是不同资源类型');
  eq(QG.state().lastCode, '', 'F3c 发满 remain 是正常结束（无终态码）');
  // remain=0：一队都不发。
  const r0 = mk(0);
  QG.start(r0.deps);
  QG.onSearchResult([{ x: 10, y: 20, nodeId: 900001 }], r0.deps);
  eq(QG.state().sent, 0, 'F4 remain=0 → 不发');
  // remain 未知（null）：不发，也不当成 4。
  const rU = mk(null);
  QG.start(rU.deps);
  QG.onSearchResult([{ x: 10, y: 20, nodeId: 900002 }], rU.deps);
  eq(QG.state().sent, 0, 'F5 remain 未知 → 不发（不兜底 4）');
}

console.log('\n=== F2: 已有采集队（armyDatas.armyType/resMetaId）跳过 busy 资源 + 有效采集队数封顶 4 ===');
{
  // 官方 quickGatherRes：遍历 armyDatas（armyType===GATHER_NEW_RES），用
  // CfgNewResRefresh[resMetaId].type 反查资源类型（PsCurrency）并跳过同类型的搜索。
  // 真机日志 5 连 FOOD 的根因：旧实现只读 setoutType（armyDatas 上是 armyType）→ busy 恒空。
  const envF2 = makeGameEnv();
  const origCfgF2 = envF2.win.cc.ConfigUtils;
  envF2.win.cc.ConfigUtils = {
    GetRawConfigById(table, id) {
      // PsCurrency：FOOD=3 / WOOD=4 / WATER=5 / IRON=6（env 默认枚举）
      if (/NewResRefresh/i.test(String(table))) {
        if (String(id) === '9001') return { id: '9001', type: 3 };   // FOOD
        if (String(id) === '9002') return { id: '9002', type: 4 };   // WOOD
        return null;
      }
      return origCfgF2.GetRawConfigById(table, id);
    },
    GetCfgRawList(t) { return origCfgF2.GetCfgRawList ? origCfgF2.GetCfgRawList(t) : []; }
  };
  const ctxF2 = bootHelper(envF2);
  const QG2 = ctxF2.h.QuickGather;
  // 官方出兵输入（容量 + CfgSoldier 运力 + 城内兵按等级）：本段只验资源轮换/队数上限。
  const kitF2 = officialSoldierKit(envF2, ctxF2, { rows: { '11011': { lv: 1, count: 100000 } } });
  ctxF2.runtime.config.quickGather = { resLevel: 7, unMinedOnly: true, resOrder: ORDER, maxPerRun: null, pollMs: 3000, searchGapMs: 0, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000 };

  // ① resMetaId → CfgNewResRefresh.type → PsCurrency 名称
  eq(QG2._resTypeOfMeta('9001'), 'FOOD', 'F2-1 resMetaId 9001 → CfgNewResRefresh.type=3 → FOOD');
  eq(QG2._resTypeOfMeta('9002'), 'WOOD', 'F2-2 resMetaId 9002 → type=4 → WOOD');
  // ② armyDatas 采集队统计：armyType（官方字段）与 setoutType（老快照）两种形态都读得到
  const sum1 = QG2._gatherSummaryOf([{ armyType: 35, resMetaId: '9001' }]);
  eq(sum1.count, 1, 'F2-3 armyDatas 里 armyType=GATHER_NEW_RES(35) 记为 1 支采集队');
  eq(sum1.busy.join(','), 'FOOD', 'F2-4 该采集队的资源类型读出 FOOD（busy）');
  ok(/armyType/.test(sum1.resVia) && /CfgNewResRefresh\.type/.test(sum1.resVia), 'F2-5 resVia 标出 armyType + CfgNewResRefresh.type 两个来源', sum1.resVia);
  const sum2 = QG2._gatherSummaryOf([{ setoutType: 35, resMetaId: '9002' }]);
  eq(sum2.busy.join(','), 'WOOD', 'F2-6 只有 setoutType=35 的老快照也认（busy=WOOD）');
  eq(QG2._gatherSummaryOf([{ armyType: 11, resMetaId: '9001' }]).count, 0, 'F2-7 armyType≠35（集结加入）不算采集队');
  eq(QG2._gatherSummaryOf([{ armyType: 35 }]).unknownRes, 1, 'F2-8 读不到资源类型的采集队记 unknownRes=1（不瞎猜）');
  // ③ 有效采集队数 = armyDatas 现有 + 本轮已派未反映（多重集差额，不重复计）
  eq(QG2._gatherEffectiveOf([], ['FOOD', 'FOOD'], null).effective, 2, 'F2-9 0 现有 + 本轮已派 2 路 FOOD → 有效 2 队');
  eq(QG2._gatherEffectiveOf([{ armyType: 35, resMetaId: '9001' }], ['FOOD'], { byRes: { FOOD: 1 } }).effective, 2,
    'F2-10 基线 1 支 FOOD + 本轮再派 FOOD：有效 2 队（差额，不重复计）');
  eq(QG2._gatherEffectiveOf([{ armyType: 35, resMetaId: '9001' }], [], null).effective, 1, 'F2-11 只有现有采集队 → 有效 1 队');
  // armyDatas 已把本轮派的队写回去（2 支 FOOD，基线 1）：仍算 2 队，不是 3 队
  eq(QG2._gatherEffectiveOf([{ armyType: 35, resMetaId: '9001' }, { armyType: 35, resMetaId: '9001' }], ['FOOD'], { byRes: { FOOD: 1 } }).effective, 2,
    'F2-12 本轮已反映到 armyDatas → 差额为 0，不重复计数（2 队）');
  // ④ 已有 1 支 FOOD 在采集：本轮只发 WOOD/WATER/IRON 3 队后正常收工
  const searched2 = [];
  const setouts2 = [];
  const armyDatas2 = [{ armyType: 35, resMetaId: '9001' }];
  const deps2 = {
    queue: { used: 1, limit: 6, remain: 5, via: 'test-F2' }, queueOf: () => ({ used: 1, limit: 6, remain: 5, via: 'test-F2' }),
    armyDatas: armyDatas2, armyDatasOf: () => armyDatas2,
    soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: (res) => { searched2.push(String(res)); return { ok: true }; },
    sendSetout: (t) => { setouts2.push({ x: t.x, y: t.y }); return { ok: true }; },
    availableSoldiers: () => ({ '11011': 1000 }), capacity: () => 500,
    citySoldierRows: kitF2.citySoldierRows, cityByLevel: kitF2.cityByLevel,
    pickHeroes: () => ['h1', 'h2', 'h3'],
    setTimer: () => 1, cancelTimer: () => { }
  };
  QG2._reset();
  QG2.setDeps(deps2);
  ctxF2.clearLogs();
  QG2.start(deps2);
  eq(searched2.join(','), 'WOOD', 'F2-13 已有 FOOD 在采集 → 首个搜索跳到 WOOD（不再 5 连 FOOD）');
  for (let i = 0; i < 8; i++) {
    if (!QG2.state().active) break;
    QG2.onSearchResult([{ x: 100 + i, y: 200 + i, nodeId: 910000 + i }], deps2);
    QG2.tick(deps2);
  }
  eq(searched2.join(','), 'WOOD,WATER,IRON', 'F2-14 已有 1 支 FOOD → 依次 WOOD/WATER/IRON（共 3 队）');
  eq(QG2.state().sent, 3, 'F2-15 有效采集队数 = 1 现有 + 3 本轮 = 4 → 只派 3 队');
  eq(setouts2.length, 3, 'F2-16 只发 3 个出征包');
  eq(QG2.state().lastCode, 'E_ALL_GATHERING', 'F2-17 到 4 队 → 正常完结码 E_ALL_GATHERING');
  eq(QG2.state().skipped, 0, 'F2-18 skipped=0（正常完结不是失败）');
  eq(QG2.stateText(), '四种资源都已在采集 · 已派 3 路', 'F2-19 状态行逐字：四种资源都已在采集 · 已派 3 路');
  const searchLogs2 = ctxF2.findLogs('quickgather/search').filter((l) => l.msg === 'quick gather search');
  eq(searchLogs2.length, 3, 'F2-20 quickgather/search 记了 3 次搜索发起');
  const f0 = (searchLogs2[0] && searchLogs2[0].fields) || {};
  eq(f0.resVia, 'armyType+CfgNewResRefresh.type', 'F2-21 搜索日志带 resVia（armyType+CfgNewResRefresh.type）');
  eq((f0.busy || []).join(','), 'FOOD', 'F2-22 搜索日志带 busy=[FOOD]');
  eq(f0.resCount, 1, 'F2-23 搜索日志带 resCount=1（当前有效采集队数）');
  const f1 = (searchLogs2[1] && searchLogs2[1].fields) || {};
  eq((f1.busy || []).join(','), 'FOOD,WOOD', 'F2-24 第二队时 busy=FOOD,WOOD（本轮已派未反映也算 busy）');
  eq(f1.resCount, 2, 'F2-25 第二队时 resCount=2');

  // ⑤ 0 现有 + 5 余位：发 FOOD/WOOD/WATER/IRON 各 1（共 4）后停，不是 5 连 FOOD
  const searched3 = [];
  const deps3 = {
    queue: { used: 1, limit: 6, remain: 5, via: 'test-F2b' }, queueOf: () => ({ used: 1, limit: 6, remain: 5, via: 'test-F2b' }),
    armyDatas: [], armyDatasOf: () => [],
    soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: (res) => { searched3.push(String(res)); return { ok: true }; },
    sendSetout: () => ({ ok: true }),
    availableSoldiers: () => ({ '11011': 1000 }), capacity: () => 500,
    citySoldierRows: kitF2.citySoldierRows, cityByLevel: kitF2.cityByLevel,
    pickHeroes: () => ['h1', 'h2', 'h3'],
    setTimer: () => 1, cancelTimer: () => { }
  };
  QG2._reset();
  QG2.setDeps(deps3);
  QG2.start(deps3);
  for (let i = 0; i < 8; i++) {
    if (!QG2.state().active) break;
    QG2.onSearchResult([{ x: 300 + i, y: 400 + i, nodeId: 920000 + i }], deps3);
    QG2.tick(deps3);
  }
  eq(searched3.join(','), 'FOOD,WOOD,WATER,IRON', 'F2-26 0 现有 + 5 余位 → 四类各发 1 队（不是 5 连 FOOD）');
  eq(QG2.state().sent, 4, 'F2-27 共派 4 队后正常收工');
  eq(QG2.state().lastCode, 'E_ALL_GATHERING', 'F2-28 停止码 E_ALL_GATHERING');
  ok(QG2.stateText().indexOf('E_ALL_GATHERING') === -1, 'F2-29 状态行不挂错误码', QG2.stateText());

  // ⑥ 队列满优先于 4 队上限（原有规则保留：队列 remain=0 → E_QUEUE_FULL）
  const deps4 = Object.assign({}, deps3, {
    queue: { used: 6, limit: 6, remain: 0, via: 'test-F2c' }, queueOf: () => ({ used: 6, limit: 6, remain: 0, via: 'test-F2c' })
  });
  QG2._reset();
  QG2.setDeps(deps4);
  QG2.start(deps4);
  eq(QG2.state().lastCode, 'E_QUEUE_FULL', 'F2-30 队列满 → E_QUEUE_FULL（先于 4 队上限判定）');
  eq(QG2.state().sent, 0, 'F2-31 队列满一队都不发');
  ctxF2.runtime.config.quickGather = { resLevel: 3, unMinedOnly: true, resOrder: ORDER, maxPerRun: null, pollMs: 3000, searchGapMs: 1500, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000 };
  QG._reset();
}

console.log('\n=== G: 失败不冷却，直接换下一个资源类型；全试完停止并提示 ===');
{
  // 每个类型搜一次都没有结果 → 四次搜索覆盖四种类型后停止（不是 10s 冷却 + 重试同一类型）。
  const sent = [];
  const timers = [];
  const deps = {
    queue: { used: 0, limit: 6, remain: 5 }, queueOf: () => ({ used: 0, limit: 6, remain: 5 }),
    armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: (res) => { sent.push(res); return { ok: true }; }, sendSetout: () => ({ ok: true }),
    setTimer: (fn, ms) => { timers.push(ms); return timers.length; }, cancelTimer: () => { }
  };
  ctx.runtime.config.quickGather = { resLevel: 3, unMinedOnly: true, resOrder: ORDER, maxPerRun: null, pollMs: 3000, searchGapMs: 1500, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000 };
  QG._reset();
  QG.setDeps(deps);
  QG.start(deps);
  for (let i = 0; i < 8 && QG.state().active; i++) QG.onSearchResult([], deps);
  eq(sent.join(','), 'FOOD,WOOD,WATER,IRON', 'G1 空结果按顺序换下一个类型（四种各一次）');
  eq(QG.state().active, false, 'G2 四种都试完 → 停止本轮');
  eq(QG.state().lastCode, 'E_NO_TARGET', 'G3 停止码 E_NO_TARGET');
  ok(QG.textOf('E_NO_TARGET').indexOf('没有找到符合要求的资源点') !== -1, 'G4 提示文案说明「没有找到符合要求的资源点」');
  ok(!timers.includes(10000), 'G5 没有 10s 冷却计时器');
}

console.log('\n=== S: 状态行按 QP-02（复合模板，缺字段省略、不写「未知」）===');
{
  const envS = makeGameEnv();
  const ctxS = bootHelper(envS);
  const QGS = ctxS.h.QuickGather;
  const SS = ctxS.h.SearchSession;
  ctxS.runtime.config.quickGather = { resLevel: 3, unMinedOnly: true, resOrder: ORDER, maxPerRun: null, pollMs: 3000, searchGapMs: 1500, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000 };
  QGS._reset();
  const idle0 = QGS.stateText();
  // QP-02：资源/等级/余队/上次 全都读不到 → 只留「空闲」（旧口径「空闲 · 未知 Lv未知 · 余 未知 队 · 上次 未知」已废）。
  eq(idle0, '空闲', 'S1 QP-02 空闲行缺字段全部省略 → 只剩「空闲」');
  eq(idle0.indexOf('未知'), -1, 'S1a QP-02 空闲行不再写「未知」', idle0);
  ok(idle0.indexOf('未运行') === -1, 'S1b 空闲状态行不出现「未运行」', idle0);

  // 跑一轮（resType / level 有值）后无错误码停止 → 空闲行带资源与等级，余队/上次仍读不到 → 省略
  const sentS = [];
  const depsS = {
    queue: { used: 1, limit: 6, remain: 5, via: 'stub' },
    armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: (res, level) => { sentS.push(String(res) + '/' + String(level)); return { ok: true }; },
    sendSetout: () => ({ ok: true }),
    availableSoldiers: () => null, capacity: () => null, pickHeroes: () => [],
    setTimer: () => 1, cancelTimer: () => { }
  };
  QGS.setDeps(depsS);
  QGS.start(depsS);
  QGS.stop('', depsS);
  const idle1 = QGS.stateText();
  eq(idle1, '空闲 · 食物 Lv3', 'S2 QP-02 有资源/等级后停止 → 「空闲 · FOOD Lv3」（余队读不到就省略整段）');
  ok(idle1.indexOf('未知') === -1, 'S2a QP-02 空闲行不写「未知」', idle1);
  ok(idle1.indexOf('未运行') === -1, 'S2b 停止后的空闲行也不出现「未运行」', idle1);
  eq(QGS.state().active, false, 'S2c 停止后 active=false');
  eq(sentS.join(','), 'FOOD/3', 'S2d 该轮只发了一次搜索（FOOD Lv3）');

  // 余队读得到时补回「余 {n} 队」段（段序固定：资源 → 余队 → 上次）
  const realRemain = SS._rallyMarchQueueOf;
  SS._rallyMarchQueueOf = () => ({ used: 4, limit: 6, remain: 2, via: 'test-S3' });
  const idle2 = QGS.stateText();
  eq(idle2, '空闲 · 食物 Lv3 · 余 2 队', 'S3 QP-02 余队读得到 → 「空闲 · FOOD Lv3 · 余 2 队」（§3.1 示例形态）');
  // 上次有结果码时补「上次 {结果码}」
  QGS.state().lastCode = 'OK';
  eq(QGS.stateText(), '空闲 · 食物 Lv3 · 余 2 队 · 上次 成功', 'S3b QP-02 上次=成功 追加在末段');
  // 只有余队、没有资源/等级/上次 → 仍按段序，不补占位
  QGS.state().lastCode = '';
  QGS.state().resType = ''; QGS.state().level = null;
  eq(QGS.stateText(), '空闲 · 余 2 队', 'S3c QP-02 只有余队时只写余队段（不写「未知」）');
  QGS.stop('', depsS);
  SS._rallyMarchQueueOf = realRemain;
}

console.log('\n=== S4: 运行中阶段行（QP-02 复合模板：阶段词表 6 个）===');
{
  const envS4 = makeGameEnv();
  const ctxS4 = bootHelper(envS4);
  const QGS4 = ctxS4.h.QuickGather;
  const SS4 = ctxS4.h.SearchSession;
  ctxS4.runtime.config.quickGather = { resLevel: 12, unMinedOnly: true, resOrder: ORDER, maxPerRun: 3, pollMs: 3000, searchGapMs: 1500, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000 };
  const realRemain4 = SS4._rallyMarchQueueOf;
  SS4._rallyMarchQueueOf = () => ({ used: 4, limit: 6, remain: 2, via: 'test-S4' });
  const deps4 = {
    queue: { used: 0, limit: 6, remain: 6, via: 'stub' },
    armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: () => ({ ok: true }), sendSetout: () => ({ ok: true }),
    availableSoldiers: () => null, capacity: () => null, pickHeroes: () => [],
    setTimer: () => 1, cancelTimer: () => { }
  };
  QGS4._reset();
  QGS4.setDeps(deps4);
  QGS4.start(deps4);                    // 发搜索 → phase=wait-result
  const st4 = QGS4.state();
  eq(QGS4.stateText(), '等待搜索结果 · 食物 Lv12 · 已派 0 路 · 余 2 队',
    'S4-1 等待搜索结果阶段：{阶段} · {资源} Lv{等级} · 已派 {k} 路 · 余 {n} 队');
  st4.phase = 'search';
  eq(QGS4.stateText(), '搜索中 · 食物 Lv12 · 已派 0 路 · 余 2 队', 'S4-2 搜索中阶段行');
  st4.phase = 'jump';
  eq(QGS4.stateText(), '跳转目标 · 食物 Lv12 · 已派 0 路 · 余 2 队', 'S4-3 跳转目标阶段行');
  st4.phase = 'setout';
  eq(QGS4.stateText(), '出征中 · 食物 Lv12 · 已派 0 路 · 余 2 队', 'S4-4 出征中阶段行');
  st4.phase = 'wait-setout-reply';
  eq(QGS4.stateText(), '等待出征结果 · 食物 Lv12 · 已派 0 路 · 余 2 队', 'S4-5 等待出征回包阶段行');
  // 「已派出」阶段：Designer 必改-1 —— 段首是「已派出」，尾段已有「已派 k 路」，
  // 旧实现再拼一遍「已派出 k 路」就是「已派出 3 路 · 已派 3 路」（重复）。
  st4.phase = 'done';
  st4.sent = 3;
  eq(QGS4.stateText(), '已派出 · 食物 Lv12 · 已派 3 路 · 余 2 队',
    'S4-6 已派出阶段逐字：已派出 · 食物 Lv12 · 已派 3 路 · 余 2 队（不重复「已派」）');
  ok(QGS4.stateText().indexOf('已派出 3 路') === -1, 'S4-7 已派出阶段不再出现「已派出 3 路 · 已派 3 路」重复', QGS4.stateText());
  // 缺字段省略：资源读不到时不留空段
  st4.resType = ''; st4.level = null;
  eq(QGS4.stateText(), '已派出 · 已派 3 路 · 余 2 队', 'S4-8 资源/等级读不到 → 整段省略（不写「未知」/「undefined」）');
  QGS4.stop('', deps4);
  SS4._rallyMarchQueueOf = realRemain4;
}

console.log('\n=== S5: 错误终态（textOf + 尾段）与 QP-08 冷却行 ===');
{
  const envS5 = makeGameEnv();
  const ctxS5 = bootHelper(envS5);
  const QGS5 = ctxS5.h.QuickGather;
  const SS5 = ctxS5.h.SearchSession;
  ctxS5.runtime.config.quickGather = { resLevel: 3, unMinedOnly: true, resOrder: ORDER, maxPerRun: null, pollMs: 3000, searchGapMs: 1500, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000 };
  const realRemain5 = SS5._rallyMarchQueueOf;
  SS5._rallyMarchQueueOf = () => ({ used: 6, limit: 6, remain: 0, via: 'test-S5' });
  const deps5 = {
    queue: { used: 6, limit: 6, remain: 0, via: 'stub' },
    armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: () => ({ ok: true }), sendSetout: () => ({ ok: true }),
    availableSoldiers: () => null, capacity: () => null, pickHeroes: () => [],
    setTimer: () => 1, cancelTimer: () => { }
  };
  QGS5._reset();
  QGS5.setDeps(deps5);
  QGS5.start(deps5);                    // 队列满 → stop('E_QUEUE_FULL')
  eq(QGS5.state().active, false, 'S5-0 队列满 → 已停止');
  eq(QGS5.stateText(), '行军队列已满 · 已派 0 路',
    'S5-1 E_QUEUE_FULL 终态 = textOf + 尾段（· 已派 k 路 · 上次 {code}）');
  QGS5.state().lastCode = 'E_NO_TARGET';
  eq(QGS5.stateText(), '没有找到符合要求的资源点 · 已派 0 路', 'S5-2 E_NO_TARGET 终态文案 + 尾段');
  QGS5.state().lastCode = 'E_PROTO';
  eq(QGS5.stateText(), '功能暂不可用 · 已派 0 路', 'S5-3 E_PROTO 终态文案 + 尾段');
  QGS5.state().lastCode = 'E_CONFIRM_TIMEOUT';
  eq(QGS5.stateText(), '等待确认超时 · 已派 0 路', 'S5-4 E_CONFIRM_TIMEOUT 终态文案 + 尾段');
  // textOf 词表与文档对齐
  eq(QGS5.textOf('E_QUEUE_FULL'), '行军队列已满', 'S5-5 textOf(E_QUEUE_FULL)=行军队列已满');
  eq(QGS5.textOf('E_NO_TARGET'), '没有找到符合要求的资源点', 'S5-6 textOf(E_NO_TARGET)=没有找到符合要求的资源点');
  eq(QGS5.textOf('E_PROTO'), '功能暂不可用', 'S5-7 textOf(E_PROTO)=功能暂不可用');
  eq(QGS5.textOf('E_CONFIRM_TIMEOUT'), '等待确认超时', 'S5-8 textOf(E_CONFIRM_TIMEOUT)=等待确认超时');
  eq(QGS5.textOf('E_SETOUT_REJECTED'), '出征被拒绝 · 冷却中', 'S5-9 textOf(E_SETOUT_REJECTED)=出征被拒绝 · 冷却中');
  eq(QGS5.textOf('E_LOCKED'), '已锁定 · 仅可查看', 'S5-10 textOf(E_LOCKED)=已锁定 · 仅可查看');
  // QP-08：冷却期状态行逐字固定，不拼「· 已派 / 上次」尾段
  QGS5.state().lastCode = 'E_SETOUT_REJECTED';
  QGS5.state().cooldownUntil = Date.now() + 60000;
  eq(QGS5.stateText(), '出征被拒绝 · 冷却中', 'S5-11 QP-08 冷却期状态行逐字「出征被拒绝 · 冷却中」');
  ok(QGS5.stateText().indexOf('已派') === -1 && QGS5.stateText().indexOf('上次') === -1,
    'S5-12 QP-08 冷却期状态行不拼「已派 / 上次」尾段', QGS5.stateText());
  QGS5.state().cooldownUntil = 0;
  eq(QGS5.stateText(), '出征被拒绝 · 冷却中', 'S5-13 冷却行本身（无尾段）与冷却中一致（逐字固定）');
  SS5._rallyMarchQueueOf = realRemain5;
}

console.log('\n=== S6: 运行态不写终态行（设计 §3.1：四种类型都试完才算终态）===');
{
  // 探针复现：FOOD 空结果之后仍在等下一个类型的搜索结果（active=true, phase=wait-result），
  // 状态行必须走运行态复合模板；随后 WOOD 命中并出征成功，也不得残留上一轮的 E_NO_TARGET。
  const envS6 = makeGameEnv();
  const ctxS6 = bootHelper(envS6);
  const QGS6 = ctxS6.h.QuickGather;
  const SS6 = ctxS6.h.SearchSession;
  const kitS6 = officialSoldierKit(envS6, ctxS6);
  ctxS6.runtime.config.quickGather = {
    resLevel: 5, unMinedOnly: true, resOrder: ORDER, maxPerRun: null,
    pollMs: 3000, searchGapMs: 1500, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000
  };
  const realRemain6 = SS6._rallyMarchQueueOf;
  SS6._rallyMarchQueueOf = () => ({ used: 1, limit: 6, remain: 5, via: 'test-S6' });
  const sent6 = [];
  const deps6 = {
    queue: { used: 1, limit: 6, remain: 5, via: 'stub' }, queueOf: () => ({ used: 1, limit: 6, remain: 5, via: 'stub' }),
    armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: (res, level) => { sent6.push(String(res) + '/' + String(level)); return { ok: true }; },
    sendSetout: () => ({ ok: true }),
    availableSoldiers: () => ({ '11011': 1000 }), capacity: () => 500,
    citySoldierRows: kitS6.citySoldierRows, cityByLevel: kitS6.cityByLevel,
    pickHeroes: () => ['h1', 'h2', 'h3'],
    setTimer: () => 1, cancelTimer: () => { }
  };
  QGS6._reset();
  QGS6.setDeps(deps6);
  QGS6.start(deps6);
  eq(sent6.join(','), 'FOOD/5', 'S6-1 启动后首个搜索 FOOD');

  // ---- FOOD 空结果 → 换 WOOD 继续跑：不写终态行 ----
  QGS6.noteSearchReply({ nodeId: { nodeId: '', nodeType: 15 } }, { owner: 'quick', via: 'pending' });
  eq(QGS6.state().active, true, 'S6-2 FOOD 空结果后仍在运行（active=true）');
  eq(QGS6.state().phase, 'wait-result', 'S6-3 换 WOOD 后在等搜索结果（phase=wait-result）');
  eq(QGS6.state().resType, 'WOOD', 'S6-4 换到下一个资源类型 WOOD');
  eq(sent6.join(','), 'FOOD/5,WOOD/5', 'S6-5 继续搜索 WOOD（四种没试完不终止）');
  const stFail = QGS6.stateText();
  eq(stFail, '等待搜索结果 · 木材 Lv5 · 已派 0 路 · 余 5 队',
    'S6-6 运行态走复合模板（不写「没有找到符合要求的资源点」终态行）');
  ok(stFail.indexOf('没有找到符合要求的资源点') === -1, 'S6-7 运行态不出现 E_NO_TARGET 终态文案', stFail);
  ok(stFail.indexOf('E_NO_TARGET') === -1 && stFail.indexOf('上次') === -1,
    'S6-8 运行态状态行不带「上次 E_NO_TARGET」残留', stFail);
  eq(QGS6.state().lastCode, '', 'S6-9 换类型时清掉上一轮错误码（与 QP-08 清 lastCode 同口径）');
  eq(QGS6.state().lastMissCode, 'E_NO_TARGET', 'S6-10 诊断字段保留上一轮错误码 lastMissCode=E_NO_TARGET');

  // ---- WOOD 命中并出征成功：状态行是「已派出」行，不残留上一轮失败 ----
  QGS6.onSearchResult([{ x: 10, y: 20, nodeId: 900001 }], deps6);
  eq(QGS6.state().sent, 1, 'S6-11 WOOD 命中后派出 1 路（sent=1）');
  eq(QGS6.state().phase, 'done', 'S6-12 出征后阶段是 done（已派出）');
  const stSent = QGS6.stateText();
  eq(stSent, '已派出 · 木材 Lv5 · 已派 1 路 · 余 5 队', 'S6-13 成功出征后状态行是「已派出」复合模板行');
  ok(stSent.indexOf('E_NO_TARGET') === -1 && stSent.indexOf('没有找到符合要求的资源点') === -1,
    'S6-14 成功后不残留上一轮的 E_NO_TARGET 文案', stSent);
  QGS6.stop('', deps6);
  SS6._rallyMarchQueueOf = realRemain6;
}

console.log('\n=== S7: 四种资源类型全空才落成 E_NO_TARGET 终态行 ===');
{
  const envS7 = makeGameEnv();
  const ctxS7 = bootHelper(envS7);
  const kitS7 = officialSoldierKit(envS7, ctxS7);
  const QGS7 = ctxS7.h.QuickGather;
  ctxS7.runtime.config.quickGather = {
    resLevel: 5, unMinedOnly: true, resOrder: ORDER, maxPerRun: null,
    pollMs: 3000, searchGapMs: 1500, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000
  };
  const sent7 = [];
  const deps7 = {
    queue: { used: 1, limit: 6, remain: 5, via: 'stub' }, queueOf: () => ({ used: 1, limit: 6, remain: 5, via: 'stub' }),
    armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: (res, level) => { sent7.push(String(res) + '/' + String(level)); return { ok: true }; },
    sendSetout: () => ({ ok: true }),
    availableSoldiers: () => ({ '11011': 1000 }), capacity: () => 500,
    citySoldierRows: kitS7.citySoldierRows, cityByLevel: kitS7.cityByLevel,
    pickHeroes: () => ['h1', 'h2', 'h3'],
    setTimer: () => 1, cancelTimer: () => { }
  };
  QGS7._reset();
  QGS7.setDeps(deps7);
  QGS7.start(deps7);
  // 前三次空结果都还在跑（换下一个类型），不得提前写终态行
  for (let i = 0; i < 3; i++) {
    QGS7.onSearchResult([], deps7);
    eq(QGS7.state().active, true, 'S7-' + (i + 1) + 'a 第 ' + (i + 1) + ' 个类型空结果 → 仍在运行');
    ok(QGS7.stateText().indexOf('没有找到符合要求的资源点') === -1,
      'S7-' + (i + 1) + 'b 试完前 ' + (i + 1) + ' 个类型时状态行不是终态行', QGS7.stateText());
  }
  eq(sent7.join(','), 'FOOD/5,WOOD/5,WATER/5,IRON/5', 'S7-4 四种类型各搜一次后换无可换');
  // 第四个类型也空 → 四种全试完 → 才是终态
  QGS7.onSearchResult([], deps7);
  eq(QGS7.state().active, false, 'S7-5 四种类型全空 → 停止本轮');
  eq(QGS7.state().lastCode, 'E_NO_TARGET', 'S7-6 停止码 E_NO_TARGET');
  eq(QGS7.stateText(), '没有找到符合要求的资源点 · 已派 0 路',
    'S7-7 四种类型全空才写 E_NO_TARGET 终态行（+ 已派 / 上次 尾段）');
}

console.log('\n=== QP08: 出征被拒 → 冷却内不搜索不出征 → 冷却后走下一个资源类型 ===');
{
  const envQ8 = makeGameEnv();
  const ctxQ8 = bootHelper(envQ8);
  const kitQ8 = officialSoldierKit(envQ8, ctxQ8);
  const QG8 = ctxQ8.h.QuickGather;
  ctxQ8.runtime.config.quickGather = {
    resLevel: 3, unMinedOnly: true, resOrder: ORDER, maxPerRun: null,
    pollMs: 3000, searchGapMs: 1500, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000
  };
  const sent8 = [];
  const timers8 = [];
  let setout8 = 0;
  const deps8 = {
    queue: { used: 0, limit: 6, remain: 5, via: 'stub' }, queueOf: () => ({ used: 0, limit: 6, remain: 5, via: 'stub' }),
    armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: (res, level) => { sent8.push(String(res) + '/' + String(level)); return { ok: true }; },
    sendSetout: () => { setout8++; return { ok: false, err: 'setout-rejected' }; },
    availableSoldiers: () => ({ '11011': 1000 }), capacity: () => 500,
    citySoldierRows: kitQ8.citySoldierRows, cityByLevel: kitQ8.cityByLevel,
    pickHeroes: () => ['h1', 'h2', 'h3'],
    setTimer: (fn, ms, idOpt) => { timers8.push({ fn, ms, idOpt: String(idOpt || '') }); return timers8.length; },
    cancelTimer: () => { }
  };
  QG8._reset();
  QG8.setDeps(deps8);
  QG8.start(deps8);
  eq(sent8.join(','), 'FOOD/3', 'QP08-1 第一次搜索 FOOD');
  // 搜索命中目标 → 出征被服务端拒绝
  QG8.onSearchResult([{ x: 10, y: 20, nodeId: 900001 }], deps8);
  eq(setout8, 1, 'QP08-2 目标跳到后确实发了出征包（1 次）');
  eq(QG8.state().lastCode, 'E_SETOUT_REJECTED', 'QP08-3 出征被拒 → 记 lastCode=E_SETOUT_REJECTED');
  eq(QG8.state().skipped, 1, 'QP08-4 skipped +1');
  eq(QG8.state().sent, 0, 'QP08-5 被拒不计数 sent');
  ok(QG8.state().cooldownUntil > Date.now(), 'QP08-6 进入冷却（cooldownUntil 在未来）');
  eq(QG8.stateText(), '出征被拒绝 · 冷却中', 'QP08-7 冷却期状态行逐字「出征被拒绝 · 冷却中」');
  const cool = timers8.filter((t) => t.idOpt === 'quickGather.reject-cooldown').pop();
  ok(!!cool && cool.ms === 60000, 'QP08-8 冷却计时器 60000ms（rejectCooldownMs）', cool && cool.ms);
  // 冷却期内即便被唤起也不发起搜索、不出征
  const before = sent8.length;
  const tickInCool = QG8.tick(deps8);
  eq(tickInCool.action, 'cooldown', 'QP08-9 冷却期内 tick 返回 cooldown（不搜索）');
  eq(sent8.length, before, 'QP08-10 冷却期内不发起搜索');
  eq(QG8.stateText(), '出征被拒绝 · 冷却中', 'QP08-11 冷却期内状态行不变');
  // 冷却结束：下一轮必须从下一个资源类型（WOOD）开始，不重复打 FOOD
  QG8.state().cooldownUntil = Date.now() - 1;
  QG8.tick(deps8);
  eq(sent8.join(','), 'FOOD/3,WOOD/3', 'QP08-12 冷却结束后从下一个资源类型 WOOD 开始（不重复 FOOD）');
  eq(QG8.state().resType, 'WOOD', 'QP08-13 冷却后 resType=WOOD');
  eq(QG8.state().lastCode, '', 'QP08-14 冷却结束后清掉冷却态错误码（状态行回到正常阶段行）');
  eq(QG8.state().triedRes.join(','), 'FOOD', 'QP08-15 被拒的 FOOD 记进 triedRes（本轮不再重试同一类型）');
  ok(QG8.stateText().indexOf('出征被拒绝') === -1, 'QP08-16 冷却结束后状态行不再是冷却行', QG8.stateText());
  eq(QG8.stateText(), '等待搜索结果 · 木材 Lv3 · 已派 0 路', 'QP08-17 冷却后状态行回到「等待搜索结果 · WOOD Lv3 …」');
  QG8.stop('', deps8);
  eq(QG8.state().cooldownUntil, 0, 'QP08-18 stop 清掉冷却标记');

  // 出征回包 code 非 0 的拒绝也走同一条 QP-08 路径（不打「已派 / 上次」尾段，进冷却 + 下一类型）
  {
    const envR = makeGameEnv();
    const ctxR = bootHelper(envR);
    const kitR = officialSoldierKit(envR, ctxR);
    const QGR = ctxR.h.QuickGather;
    const sentR = [];
    const depsR = {
      queue: { used: 0, limit: 6, remain: 5, via: 'stub' }, queueOf: () => ({ used: 0, limit: 6, remain: 5, via: 'stub' }),
      armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
      sendSearch: (res, level) => { sentR.push(String(res) + '/' + String(level)); return { ok: true }; },
      sendSetout: () => ({ ok: true }),
      availableSoldiers: () => ({ '11011': 1000 }), capacity: () => 500,
      citySoldierRows: kitR.citySoldierRows, cityByLevel: kitR.cityByLevel,
      pickHeroes: () => ['h1', 'h2', 'h3'],
      setTimer: () => 1, cancelTimer: () => { }, awaitSetoutReply: true
    };
    ctxR.runtime.config.quickGather = {
      resLevel: 3, unMinedOnly: true, resOrder: ORDER, maxPerRun: null,
      pollMs: 3000, searchGapMs: 1500, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000
    };
    QGR._reset();
    QGR.setDeps(depsR);
    QGR.start(depsR);
    eq(QGR.noteSearchReply({ nodeId: { nodeId: 777002, nodeType: 15 }, x: 40, y: 50 }), true, 'QP08-19 资源回包被认领');
    eq(QGR.state().phase, 'wait-setout-reply', 'QP08-20 等待出征回包确认');
    eq(QGR.noteSetoutReply({ msg: { setoutType: 35, code: 7 } }), true, 'QP08-21 回包 code≠0 的出征被拒被处理');
    eq(QGR.state().lastCode, 'E_SETOUT_REJECTED', 'QP08-22 回包被拒 → lastCode=E_SETOUT_REJECTED');
    ok(QGR.state().cooldownUntil > Date.now(), 'QP08-23 回包被拒也进冷却（QP-08）');
    eq(QGR.state().sent, 0, 'QP08-24 被拒不计数 sent');
    eq(QGR.stateText(), '出征被拒绝 · 冷却中', 'QP08-25 回包被拒的冷却期状态行同样逐字');
    QGR.state().cooldownUntil = Date.now() - 1;
    QGR.tick(depsR);
    eq(sentR.join(','), 'FOOD/3,WOOD/3', 'QP08-26 回包被拒冷却后同样走下一个资源类型 WOOD');
    QGR.stop('', depsR);
  }
}

console.log('\n=== QR: quick 归属回包在「没在等」时丢弃（不喂营寨管线，不造伪候选）===');
{
  const envQ = makeGameEnv();
  const ctxQ = bootHelper(envQ);
  const kitQ = officialSoldierKit(envQ, ctxQ);
  const MQ = ctxQ.h.MobCampProto;
  const QGQ = ctxQ.h.QuickGather;
  ctxQ.runtime.config.quickGather = {
    resLevel: 3, unMinedOnly: true, resOrder: ORDER, maxPerRun: null,
    pollMs: 3000, searchGapMs: 0, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000
  };
  const NEW_RES = envQ.win.sg.PsMapNodeType.NEW_RES = 5;
  ctxQ.runtime.candidatesStore.mobHunt = [];
  ctxQ.runtime.candidatesStore.campRaid = [];
  // 与 66-ui-overview-cards 的 sendSearch 同一条路径：走 41 的 quick 搜索通道并把 seq 带回来。
  const sentQ = [];
  const makeDeps = () => ({
    queue: { used: 0, limit: 6, remain: 5, via: 'stub' }, queueOf: () => ({ used: 0, limit: 6, remain: 5, via: 'stub' }),
    armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: (res, level, unMined) => {
      sentQ.push(String(res) + '/' + String(level));
      const qr = MQ._quickSearchOf('res', level, 'quick-gather', res, unMined);
      return (qr && qr.ok) ? { ok: true, seq: (qr.seq || 0) } : { ok: false, err: (qr && (qr.skipped || qr.err)) || 'send-failed' };
    },
    sendSetout: () => ({ ok: true }),
    availableSoldiers: () => ({ '11011': 1000 }), capacity: () => 500,
    citySoldierRows: kitQ.citySoldierRows, cityByLevel: kitQ.cityByLevel,
    pickHeroes: () => ['h1', 'h2', 'h3'],
    setTimer: () => 1, cancelTimer: () => { }
  });
  QGQ._reset();
  MQ._searchThrottleReset();
  ctxQ.clearLogs();
  const depsQ = makeDeps();
  QGQ.setDeps(depsQ);
  QGQ.start(depsQ);

  // ---- seq 端到端：41 发请求给 seq → 66 的 sendSearch 回传 → 18 存进 pendingSearch.seq ----
  const pend41 = MQ._searchPending().filter((p) => p.owner === 'quick').pop();
  ok(!!pend41 && typeof pend41.seq === 'number' && pend41.seq > 0, 'QR-1 41 的 quick pending 带 seq（' + (pend41 && pend41.seq) + '）');
  eq(QGQ.state().pendingSearch.seq, pend41.seq,
    'QR-2 端到端：41 的 seq → sendSearch 回传 → 18 存进 pendingSearch.seq（改 null 时这条断言必失败）');
  eq(MQ._quickReplyOwnerOk({ nodeId: { nodeId: 1, nodeType: NEW_RES } }, QGQ.state().pendingSearch.seq).ok, true,
    'QR-3 用存下来的 seq 过 41 归属核验（nodeType=NEW_RES）');
  eq(MQ._quickReplyOwnerOk({ nodeId: { nodeId: 1, nodeType: NEW_RES } }, QGQ.state().pendingSearch.seq + 9999).ok, false,
    'QR-4 换一个不存在的 seq → 归属核验拒绝（why=seq-not-quick）');

  // ---- A：stop() 必须把自己那条 quick pending 摘掉（留墓碑），不能留给 5s TTL ----
  eq(MQ._searchPending().length, 1, 'QR-5 搜索在途 → 41 有 1 条 quick pending');
  ctxQ.clearLogs();
  QGQ.stop('', depsQ);
  eq(QGQ.state().pendingSearch, null, 'QR-6 stop 清掉本地 pendingSearch');
  eq(MQ._searchPending().length, 0, 'QR-7 stop 同时向 41 释放 quick pending（不留在途 5s TTL）');
  eq((MQ._searchRtOf().abandoned || []).length, 1, 'QR-8 释放留墓碑（abandoned=1，迟到回包按 abandoned 丢弃）');
  eq((MQ._searchRtOf().abandoned || [])[0].owner, 'quick', 'QR-9 墓碑 owner=quick');
  ok(ctxQ.findLogs('quickgather/run').some((l) => /released pending search/.test(String(l.msg)) && (l.fields || {}).released === true),
    'QR-10 stop 释放 pending 留痕（quickgather/run released pending search, released=true）');
  // 迟到回包（nodeType=NEW_RES）→ 丢弃，绝不生成流寇/营寨候选
  ctxQ.clearLogs();
  envQ.state.nextReply = { nodeId: { nodeId: 888001, nodeType: NEW_RES }, x: 700, y: 150 };
  MQ._handleSearchReply('bytes');
  eq(ctxQ.runtime.candidatesStore.mobHunt.length, 0, 'QR-11 stop 后的迟到资源回包不写 mobHunt 伪流寇候选');
  eq(ctxQ.runtime.candidatesStore.campRaid.length, 0, 'QR-12 也不写 campRaid 候选');
  eq(ctxQ.findLogs('mobcp/mob-search-result').filter((l) => /search result/.test(String(l.msg))).length, 0,
    'QR-13 不写 mob/search-result「流寇 search result」日志（没喂营寨管线）');
  ok(ctxQ.findLogs('mobcp/search-info').some((l) => /abandoned/.test(String(l.msg))), 'QR-14 迟到回包按 abandoned 丢弃并留痕');

  // ---- B：quick 请求在途但 QuickGather 没在等（未启动 / 已停）→ 回包丢弃、留痕、pending 被清 ----
  MQ._searchThrottleReset();
  ctxQ.clearLogs();
  const qOnly = MQ._quickSearchOf('res', 3, 'quick-gather', 'FOOD', true);
  eq(qOnly.ok, true, 'QR-15 quick 请求在途（QuickGather 未运行）');
  eq(MQ._searchPending().length, 1, 'QR-16 41 有 1 条 quick pending 在途');
  const cands0 = JSON.stringify(ctxQ.runtime.candidatesStore.mobHunt);
  const claimedQ = MQ._handleSearchReply('bytes');
  eq(claimedQ, true, 'QR-17 归属成 quick 的回包被认领丢弃（不再落到营寨管线）');
  eq(JSON.stringify(ctxQ.runtime.candidatesStore.mobHunt), cands0, 'QR-18 mobHunt 不新增候选（无 nodeType=15 的伪流寇）');
  eq(ctxQ.runtime.candidatesStore.mobHunt.length, 0, 'QR-19 mobHunt 仍是 0 条');
  eq(ctxQ.findLogs('mobcp/mob-search-result').filter((l) => /search result/.test(String(l.msg))).length, 0,
    'QR-20 没有 mob/search-result 伪候选日志');
  eq(MQ._searchPending().length, 0, 'QR-21 quick pending 被消费（不再占位）');
  const dropLog = ctxQ.findLogs('quickgather/reply-ignored').filter((l) => (l.fields || {}).why === 'not-waiting').pop();
  ok(!!dropLog, 'QR-22 丢弃留痕：quickgather/reply-ignored why=not-waiting');
  eq((dropLog && dropLog.fields || {}).discarded, true, 'QR-23 日志字段 discarded=true');
  eq((dropLog && dropLog.fields || {}).nodeType, NEW_RES, 'QR-24 日志带 nodeType=5（NEW_RES）');
  // 技能还原：同一路径下营寨管线一旦被喂到，mobHunt 会多出一条 nodeType=15 的候选 —— 该情形必须不再发生
  eq(ctxQ.runtime.candidatesStore.mobHunt.filter((r) => r && r.nodeType === NEW_RES).length, 0,
    'QR-25 mobHunt 里没有 nodeType=NEW_RES(15) 的伪流寇候选');
  MQ._searchThrottleReset();
}

console.log('\n=== QRE: 事件入口 + 枚举读不到 + 未等待 → 丢弃留痕且不抛错（必须修-1）===');
{
  // 「未等待 + 事件入口 + PsMapNodeType.NEW_RES 读不到」：兜底 NEW_RES=15 判归属，
  // 必须写 quickgather/reply-ignored 且不抛 ReferenceError。旧实现引用了未定义的
  // GATHER_NEW_RES_NODE_TYPE_FALLBACK，异常被 bindGameEvents 的 try/catch 静默吞掉，
  // 本该写的丢弃日志一条都不落 —— QRE-3 / QRE-7 就是为这条路径上的标识符兜的。
  const envE = makeGameEnv();
  delete envE.win.sg.PsMapNodeType.NEW_RES;
  const ctxE = bootHelper(envE);
  const QGE = ctxE.h.QuickGather;
  QGE._reset();
  const listeners = {};
  eq(QGE.bindGameEvents({ listen(name, fn) { listeners[name] = fn; } }), true, 'QRE-1 事件监听绑定成功');
  ctxE.clearLogs();
  let threw = null;
  try {
    listeners['ON_MAP_SEARCH_RESULT']({ nodeId: { nodeId: 660101, nodeType: 15 }, x: 3, y: 4 });
  } catch (e) { threw = e; }
  eq(threw, null, 'QRE-2 事件入口未等待丢弃不抛错');
  const drop = ctxE.findLogs('quickgather/reply-ignored')
    .filter((l) => (l.fields || {}).why === 'not-waiting' && (l.fields || {}).via === 'event').pop();
  ok(!!drop, 'QRE-3 事件入口未等待丢弃写 quickgather/reply-ignored（why=not-waiting, via=event；标识符写错时必失败）');
  eq((drop && drop.fields || {}).discarded, true, 'QRE-4 日志字段 discarded=true');
  eq((drop && drop.fields || {}).nodeType, 15, 'QRE-5 日志字段 nodeType=15');
  eq((drop && drop.fields || {}).expectNodeType, 15, 'QRE-6 日志字段 expectNodeType=15（枚举读不到 → 协议常量兜底）');

  // 直接调 noteSearchReply（不经 bindGameEvents 的 try/catch）同样不得抛错，且只记一条
  const envE2 = makeGameEnv();
  delete envE2.win.sg.PsMapNodeType.NEW_RES;
  const ctxE2 = bootHelper(envE2);
  const QGE2 = ctxE2.h.QuickGather;
  QGE2._reset();
  let threw2 = null;
  try { QGE2.noteSearchReply({ nodeId: { nodeId: 660102, nodeType: 15 }, x: 5, y: 6 }); } catch (e2) { threw2 = e2; }
  eq(threw2, null, 'QRE-7 未等待 + 枚举读不到时 noteSearchReply 直接调用也不抛 ReferenceError');
  eq(ctxE2.findLogs('quickgather/reply-ignored').filter((l) => (l.fields || {}).why === 'not-waiting').length, 1,
    'QRE-8 丢弃只留 1 条日志（不重复记）');
  // 事件入口的 nodeType 不是 NEW_RES（流寇 2）→ 是别人的回包，不留丢弃痕
  ctxE2.clearLogs();
  QGE2.noteSearchReply({ nodeId: { nodeId: 660103, nodeType: 2 }, x: 7, y: 8 });
  eq(ctxE2.findLogs('quickgather/reply-ignored').length, 0, 'QRE-9 nodeType=NPC(2) 的事件回包不写丢弃日志（不属 quick）');
}

console.log('\n=== QR66: 66 的 sendSearch 回传 seq → 18 存 → 41 归属核验（真 UI 端到端）===');
{
  // 不走测试自造的 deps：点一次卡上的「开始采集」，用 66-ui-overview-cards 真实 qgDeps()。
  // 这样 41 发请求拿到的 seq 必须经 66 的 sendSearch 回传、被 18 存进 pendingSearch.seq，
  // 任何一环丢 seq（回传不带 / 不存）都会让这条断言失败。
  const env66 = makeGameEnv();
  env66.win.sg.PsSearchType = Object.assign({}, env66.win.sg.PsSearchType, { New_Res: 5 });
  env66.win.sg.PsArmyType = Object.assign({}, env66.win.sg.PsArmyType, { GATHER_NEW_RES: 35 });
  env66.win.sg.PsMapNodeType = Object.assign({}, env66.win.sg.PsMapNodeType, { NEW_RES: 15 });
  const ctx66 = bootHelper(env66);
  ctx66.runtime.config.quickGather = {
    resLevel: 3, unMinedOnly: true, resOrder: ORDER, maxPerRun: null,
    pollMs: 3000, searchGapMs: 0, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000
  };
  env66.win.cc.CommonData.instance.stamina = 500;
  env66.win.cc.CommonData.instance.citySoldiersData = { '1': { count: 5000 } };
  // 队列：limit 走 getMarchQueueNumData().maxNum，已用走 curMarchNum（unlockNum 会被当成已用数）。
  env66.win.cc.SLGUIUtils = { getMarchQueueNumData() { return { maxNum: 6 }; }, curMarchNum: 0 };
  env66.win.ME = { heroSystem: { getAllHasHero() { return [{ id: 2304, heroesStates: 0, heroStates: 0, state: 1 }]; } } };
  const M66 = ctx66.h.MobCampProto;
  const QG66 = ctx66.h.QuickGather;
  QG66._reset();
  M66._searchThrottleReset();
  // created 是跨 bootHelper 累积的：取最后一个（本 env66 新渲染的那张卡）。
  const toggle66 = findByAttr('data-sgbh-quick-gather-toggle').pop();
  ok(!!toggle66, 'QR66-1 找到一键采集 -toggle');
  toggle66.click();
  eq(QG66.state().active, true, 'QR66-2 点「开始采集」→ 会话启动（走 66 真实 qgDeps）');
  const pend66 = M66._searchPending().filter((p) => p.owner === 'quick').pop();
  ok(!!pend66 && typeof pend66.seq === 'number' && pend66.seq > 0, 'QR66-3 66 的 sendSearch 真发出了 quick 搜索（41 pending 带 seq）');
  ok(typeof QG66.state().pendingSearch.seq === 'number' && QG66.state().pendingSearch.seq > 0,
    'QR66-4 pendingSearch.seq 是真实 seq（不是测试手塞的）',
    QG66.state().pendingSearch && QG66.state().pendingSearch.seq);
  eq(QG66.state().pendingSearch.seq, pend66 && pend66.seq,
    'QR66-5 端到端：41 的 seq → 66 sendSearch 回传 → 18 存进 pendingSearch.seq（改 null 时必失败）');
  eq(M66._quickReplyOwnerOk({ nodeId: { nodeId: 660001, nodeType: 15 } }, QG66.state().pendingSearch.seq).ok, true,
    'QR66-6 这条 seq 在 41 的归属核验里确实指向 quick 请求');
  eq(M66._quickReplyOwnerOk({ nodeId: { nodeId: 660001, nodeType: 15 } }, null).ok, true,
    'QR66-7 seq 传 null 时核验只按 nodeType 通过 —— 所以 seq 必须由链路自己带上，QR66-5 才查得出来');
  // 回包按这条链路回来：归 quick、推进采集（不是喂给营寨管线）
  env66.state.nextReply = { nodeId: { nodeId: 660002, nodeType: 15 }, x: 700, y: 150 };
  ctx66.clearLogs();
  eq(M66._handleSearchReply('bytes'), true, 'QR66-8 资源回包由 quick 认领');
  eq(ctx66.runtime.candidatesStore.mobHunt.length, 0, 'QR66-9 不产生伪流寇候选');
  ok(ctx66.findLogs('quickgather/search').some((l) => /quick gather search reply/.test(String(l.msg))),
    'QR66-10 走了 quick 的搜索回包分支（quickgather/search quick gather search reply）');
  toggle66.click();
  eq(QG66.state().active, false, 'QR66-11 再点一次停止 → 会话停止');
}

console.log('\n=== RB: 同一搜索回包经两个入口只消费一次（不重复发队、不误报 not-waiting）===');
{
  // 真机日志的顺序：事件入口（ON_MAP_SEARCH_RESULT）先消费并推进，41 的 MsgBus 归属路径
  // 随后又拿到同一份回包 → 旧实现写 quickgather/search reply attribution consumed:false +
  // quickgather/reply-ignored not-waiting，看着像出错（其实这一队已经发出去了）。
  function rbEnv() {
    const envRB = makeGameEnv();
    envRB.win.sg.PsSearchType = Object.assign({}, envRB.win.sg.PsSearchType, { New_Res: 5 });
    envRB.win.sg.PsArmyType = Object.assign({}, envRB.win.sg.PsArmyType, { GATHER_NEW_RES: 35, CITY_JOIN: 11 });
    envRB.win.sg.PsMapNodeType = Object.assign({}, envRB.win.sg.PsMapNodeType, { NEW_RES: 15 });
    const ctxRB = bootHelper(envRB);
    const MRB = ctxRB.h.MobCampProto;
    const QRB = ctxRB.h.QuickGather;
    ctxRB.runtime.config.quickGather = {
      resLevel: 7, unMinedOnly: true, resOrder: ORDER, maxPerRun: null,
      pollMs: 3000, searchGapMs: 0, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000
    };
    const setoutsRB = [];
    const depsRB = {
      queue: { used: 1, limit: 6, remain: 5, via: 'test-RB' }, queueOf: () => ({ used: 1, limit: 6, remain: 5, via: 'test-RB' }),
      armyDatas: [], armyDatasOf: () => [],
      soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
      sendSearch: (res, level, unMined) => {
        const qr = MRB._quickSearchOf('res', level, 'quick-gather', res, unMined);
        return (qr && qr.ok) ? { ok: true, seq: (qr.seq || 0) } : { ok: false, err: (qr && (qr.skipped || qr.err)) || 'send-failed' };
      },
      sendSetout: (t) => { setoutsRB.push({ x: t.x, y: t.y }); return { ok: true }; },
      // 网格读不到时按 deps.capacity 取目标携带量（官方 capacity 兜底路径），便于同步走到出征
      capacity: () => 8400000,
      allocSoldiers: () => ({ map: { '11011': 100 }, total: 100, via: 'stub' }),
      availableSoldiers: () => ({ '11011': 1000 }), pickHeroes: () => ['h1', 'h2', 'h3'],
      setTimer: () => 1, cancelTimer: () => { }
    };
    const listeners = {};
    QRB._reset();
    MRB._searchThrottleReset();
    QRB.bindGameEvents({ listen(n, f) { listeners[n] = f; } });
    QRB.setDeps(depsRB);
    QRB.start(depsRB);
    return { envRB, ctxRB, MRB, QRB, depsRB, setoutsRB, listeners };
  }
  const REPLY = { nodeId: { nodeId: 930001, nodeType: 15 }, x: 675, y: 165 };

  // ---- ① 事件入口先消费，MsgBus 入口随后拿到同一份回包（真机顺序）----
  {
    const a = rbEnv();
    const pendRB = a.MRB._searchPending().filter((p) => p.owner === 'quick').pop();
    ok(!!pendRB && pendRB.seq > 0, 'RB-1 41 里挂着 1 条 quick pending（带 seq）');
    eq(a.QRB.state().pendingSearch.seq, pendRB.seq, 'RB-2 18 的 pendingSearch.seq 与 41 的 pending 一致');
    a.ctxRB.clearLogs();
    a.listeners['ON_MAP_SEARCH_RESULT'](REPLY);
    eq(a.QRB.state().pendingSearch, null, 'RB-3 事件入口消费了回包（pendingSearch 清空）');
    eq(a.setoutsRB.length, 1, 'RB-4 事件入口消费后派出 1 队');
    eq(a.QRB.state().sent, 1, 'RB-5 sent=1');
    eq(a.MRB._searchPending().filter((p) => p.owner === 'quick').length, 1,
      'RB-6 事件入口不动 41 的 pending（两条线各自记账）→ 同一份回包还会从 MsgBus 入口来一次');
    a.ctxRB.clearLogs();
    a.envRB.state.nextReply = REPLY;
    eq(a.MRB._handleSearchReply('bytes'), true, 'RB-7 MsgBus 入口拿到同一份回包仍归 quick（不喂营寨管线）');
    eq(a.MRB._searchPending().filter((p) => p.owner === 'quick').length, 0, 'RB-8 41 的 quick pending 被摘掉（不再占位）');
    eq(a.setoutsRB.length, 1, 'RB-9 同一份回包只发 1 队（第二个入口不再派队）');
    eq(a.QRB.state().sent, 1, 'RB-10 sent 仍是 1（没有重复计数）');
    eq(a.ctxRB.findLogs('quickgather/reply-ignored').length, 0, 'RB-11 不再写 quickgather/reply-ignored（消除 not-waiting 误报）');
    eq(a.ctxRB.findLogs('mobcp/search-info').filter((l) => /abandoned/.test(String(l.msg))).length, 0,
      'RB-12 也没有把这条回包当迟到回包丢弃');
    const attr = a.ctxRB.findLogs('quickgather/search')
      .filter((l) => /quick search reply attribution/.test(String(l.msg))).pop();
    ok(!!attr, 'RB-13 41 仍记一条归属日志（quickgather/search attribution）');
    eq((attr && attr.fields || {}).consumed, true, 'RB-14 归属日志 consumed=true（旧实现是 false）');
    eq((attr && attr.fields || {}).resType, '3', 'RB-15 归属日志仍带 resType=3（PsCurrency.FOOD）');
    // 已消费的第二次经过只写 debug（旧实现写 reply-ignored not-waiting，看着像出错）
    const dup = a.ctxRB.findLogs('quickgather/search')
      .filter((l) => /already consumed \(duplicate entry\)/.test(String(l.msg))).pop();
    ok(!!dup && dup.level === 'debug', 'RB-16 二次经过只写 debug（already consumed (duplicate entry)）', dup && dup.level);
    eq((dup && dup.fields || {}).consumed, true, 'RB-17 duplicate 日志 consumed=true');
    eq((dup && dup.fields || {}).duplicate, true, 'RB-18 duplicate 日志 duplicate=true');
    eq((dup && dup.fields || {}).alreadyConsumed, true, 'RB-19 duplicate 日志 alreadyConsumed=true');
    eq((dup && dup.fields || {}).via, 'pending', 'RB-20 duplicate 日志 via=pending（记录是 41 那条线来的）');
    eq((dup && dup.fields || {}).pendingSeq, pendRB.seq, 'RB-21 duplicate 日志带 pendingSeq（就是那条已被消费的请求）');

    // ③ 真正的外来回包（不同 nodeId/坐标）仍必须丢弃留痕（不能因为窗口把真丢弃吞掉）
    a.ctxRB.clearLogs();
    a.listeners['ON_MAP_SEARCH_RESULT']({ nodeId: { nodeId: 939999, nodeType: 15 }, x: 111, y: 222 });
    const genIgn = a.ctxRB.findLogs('quickgather/reply-ignored')
      .filter((l) => (l.fields || {}).why === 'not-waiting').pop();
    ok(!!genIgn, 'RB-22 真正的外来 NEW_RES 回包仍写 quickgather/reply-ignored（丢弃留痕）');
    eq((genIgn && genIgn.fields || {}).discarded, true, 'RB-23 外来回包日志 discarded=true');
    eq((genIgn && genIgn.fields || {}).via, 'event', 'RB-24 外来回包日志 via=event');
    eq(a.setoutsRB.length, 1, 'RB-25 外来回包不触发出征（仍 1 队）');
  }

  // ---- ② 反序：MsgBus 入口先消费，事件入口随后拿到同一份回包 ----
  {
    const b = rbEnv();
    const pendB = b.MRB._searchPending().filter((p) => p.owner === 'quick').pop();
    ok(!!pendB && pendB.seq > 0, 'RB-26 41 里有 1 条 quick pending');
    b.ctxRB.clearLogs();
    b.envRB.state.nextReply = { nodeId: { nodeId: 930002, nodeType: 15 }, x: 640, y: 210 };
    eq(b.MRB._handleSearchReply('bytes'), true, 'RB-27 MsgBus 入口先消费（归 quick）');
    eq(b.setoutsRB.length, 1, 'RB-28 派 1 队');
    eq(b.QRB.state().sent, 1, 'RB-29 sent=1');
    const attrB = b.ctxRB.findLogs('quickgather/search')
      .filter((l) => /quick search reply attribution/.test(String(l.msg))).pop();
    eq((attrB && attrB.fields || {}).consumed, true, 'RB-30 第一条入口自己消费（consumed=true）');
    // 事件入口随后拿到同一份回包（同 nodeId/坐标，没有 seq）
    b.ctxRB.clearLogs();
    b.listeners['ON_MAP_SEARCH_RESULT']({ nodeId: { nodeId: 930002, nodeType: 15 }, x: 640, y: 210 });
    eq(b.ctxRB.findLogs('quickgather/reply-ignored').length, 0, 'RB-31 事件入口二次经过不写 reply-ignored（按报文身份认已消费）');
    eq(b.setoutsRB.length, 1, 'RB-32 仍只发 1 队（事件入口不重复推进）');
    eq(b.QRB.state().sent, 1, 'RB-33 sent 不重复计数');
    const dupB = b.ctxRB.findLogs('quickgather/search')
      .filter((l) => /already consumed \(duplicate entry\)/.test(String(l.msg))).pop();
    ok(!!dupB && dupB.level === 'debug', 'RB-34 反序的二次经过也只写 debug', dupB && dupB.level);
    eq((dupB && dupB.fields || {}).via, 'event', 'RB-35 反序 duplicate 日志 via=event（事件入口那次）');
    // 真正的外来回包（不同坐标）照样留痕
    b.ctxRB.clearLogs();
    b.listeners['ON_MAP_SEARCH_RESULT']({ nodeId: { nodeId: 930000003, nodeType: 15 }, x: 999, y: 888 });
    ok(b.ctxRB.findLogs('quickgather/reply-ignored').some((l) => (l.fields || {}).why === 'not-waiting'),
      'RB-36 反序时的外来回包仍写 reply-ignored（丢弃留痕不丢）');
    eq(b.setoutsRB.length, 1, 'RB-37 外来回包不触发出征');
  }
}

console.log('\n=== M1: active=true 不落「空闲」行（退避 / 重试窗口）+ E_QUEUE_UNKNOWN 走 stop ===');
{
  // Designer 阻塞 M-1：active=true 时卡片按钮是「停止」，状态行却落成空闲行 —— 同屏矛盾。
  // 新口径（design §3.1 / spec §4.6）：空闲行只在 active===false 时出现；运行态**段首恒为阶段词**
  // （退避 / 重试窗口没有阶段词时回落到已登记的「等待搜索结果」，不新增词表）。
  const STAGE_WORDS = ['搜索中', '等待搜索结果', '跳转目标', '出征中', '等待出征结果', '已派出'];
  const idleActiveRows = [];
  const cfgM1 = (over) => Object.assign({
    resLevel: 12, unMinedOnly: true, resOrder: ORDER, maxPerRun: null,
    pollMs: 3000, searchGapMs: 0, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000
  }, over || {});

  // ---- M1-A：E_NO_CARRY 退避窗口（5s），走真实卡片（66 的 qgDeps）验「状态行 ↔ 按钮」不矛盾 ----
  {
    const envA = makeGameEnv();
    envA.win.sg.PsSearchType = Object.assign({}, envA.win.sg.PsSearchType, { New_Res: 5 });
    envA.win.sg.PsArmyType = Object.assign({}, envA.win.sg.PsArmyType, { GATHER_NEW_RES: 35 });
    envA.win.sg.PsMapNodeType = Object.assign({}, envA.win.sg.PsMapNodeType, { NEW_RES: 15 });
    const ctxA = bootHelper(envA);
    ctxA.runtime.config.quickGather = cfgM1();
    envA.win.cc.CommonData.instance.stamina = 500;
    envA.win.cc.CommonData.instance.citySoldiersData = { '1': { count: 5000 } };
    envA.win.cc.SLGUIUtils = { getMarchQueueNumData() { return { maxNum: 6 }; }, curMarchNum: 1 };
    envA.win.ME = { heroSystem: { getAllHasHero() { return [{ id: 2304, heroesStates: 0, heroStates: 0, state: 1 }]; } } };
    const MA = ctxA.h.MobCampProto;
    const QGA = ctxA.h.QuickGather;
    const SSA = ctxA.h.SearchSession;
    const realRemainA = SSA._rallyMarchQueueOf;
    SSA._rallyMarchQueueOf = () => ({ used: 1, limit: 6, remain: 5, via: 'test-M1A' });
    QGA._reset();
    MA._searchThrottleReset();
    const toggleA = findByAttr('data-sgbh-quick-gather-toggle').pop();
    ok(!!toggleA, 'M1-A1 找到一键采集 -toggle');
    toggleA.click();
    eq(QGA.state().active, true, 'M1-A2 点「开始采集」→ active=true');
    eq(QGA.state().phase, 'wait-result', 'M1-A3 搜索在途（phase=wait-result）');
    // 回包到达：命中目标 → 读网格（stub 的 occupyData 为空）→ 携带量读不到 → E_NO_CARRY 退避重试
    envA.state.nextReply = { nodeId: { nodeId: 900001, nodeType: 15 }, x: 10, y: 20 };
    MA._handleSearchReply('bytes');
    // 官方在跳转回调里 scheduleOnce(onQuickGatherJumpDelay, .3) 才读网格；stub 里的 Scheduler
    // 延时不会自己推进，这里把 jumpReady 置位后调用同一个 onQuickGatherMapUpdate 入口。
    if (QGA.state().phase === 'jump') {
      if (QGA.state().target) QGA.state().target.jumpReady = true;
      QGA.onQuickGatherMapUpdate();
    }
    eq(QGA.state().phase, 'idle', 'M1-A4 携带量读不到 → phase=idle（退避等下一拍）');
    eq(QGA.state().active, true, 'M1-A5 退避窗口内仍在运行（active=true）');
    // 与 nextResAfterMiss 同口径：重试/退避码只进诊断字段 lastMissCode，不进 lastCode。
    // 旧断言写的是 lastCode==='E_NO_CARRY'（会把「上次 E_NO_CARRY」挂到运行态状态行上）。
    eq(QGA.state().lastCode, '', 'M1-A6 退避窗口 lastCode 为空（重试码不进状态行的「上次」段）');
    eq(QGA.state().lastMissCode, 'E_NO_CARRY', 'M1-A6b 退避窗口诊断字段记 lastMissCode=E_NO_CARRY');
    const rowA = '等待搜索结果 · 食物 Lv12 · 已派 0 路 · 余 5 队';
    eq(QGA.stateText(), rowA, 'M1-A7 E_NO_CARRY 退避窗口状态行逐字（阶段词开头，不拼「上次」段）');
    ok(QGA.stateText().indexOf('E_NO_CARRY') === -1, 'M1-A7b 退避窗口状态行不出现 E_NO_CARRY（未落终态）', QGA.stateText());
    ok(QGA.stateText().indexOf('空闲') === -1, 'M1-A8 active=true 时状态行不出现「空闲」', QGA.stateText());
    idleActiveRows.push(QGA.stateText());
    // 同一时刻卡片：按钮是「停止」，状态行与 stateText() 同源（旧实现这里是「空闲 · …」+「停止」同屏矛盾）
    ctxA.h.UiPanel.refreshSettingsControls();
    eq(toggleA.textContent, '停止', 'M1-A9 退避窗口内卡片按钮是「停止」');
    const stateA = findByAttr('data-sgbh-quick-gather-state').pop();
    eq(stateA && stateA.textContent, rowA, 'M1-A10 卡片 -state 逐字等于状态行（与按钮「停止」一致）');
    ok(String(stateA && stateA.textContent).indexOf('空闲') === -1, 'M1-A11 卡片 -state 不出现「空闲」', stateA && stateA.textContent);
    // 退避重试：等到下一拍仍跑（不是终态）；只有 stop 才落终态行
    eq(QGA.state().noCarryStreak, 1, 'M1-A12 携带量未知连续计 1 次（退避第一档 5s）');
    QGA.stop('E_NO_CARRY', null);
    eq(QGA.stateText(), '未获取到目标可携带量 · 已派 0 路',
      'M1-A13 真正停止后才落 E_NO_CARRY 终态行（errorStateText）');
    SSA._rallyMarchQueueOf = realRemainA;
  }

  // ---- M1-B：搜索发包失败 → 1s 重试窗口 ----
  {
    const envB = makeGameEnv();
    const ctxB = bootHelper(envB);
    const QB = ctxB.h.QuickGather;
    const SSB = ctxB.h.SearchSession;
    ctxB.runtime.config.quickGather = cfgM1();
    const realRemainB = SSB._rallyMarchQueueOf;
    SSB._rallyMarchQueueOf = () => ({ used: 1, limit: 6, remain: 5, via: 'test-M1B' });
    const timersB = [];
    const depsB = {
      queue: { used: 1, limit: 6, remain: 5 }, queueOf: () => ({ used: 1, limit: 6, remain: 5 }),
      armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
      sendSearch: () => ({ ok: false, err: 'send-failed' }), sendSetout: () => ({ ok: true }),
      availableSoldiers: () => null, capacity: () => null, pickHeroes: () => [],
      setTimer: (fn, ms, id) => { timersB.push({ fn, ms, id: String(id || '') }); return timersB.length; },
      cancelTimer: () => { }
    };
    QB._reset();
    QB.setDeps(depsB);
    QB.start(depsB);
    eq(QB.state().active, true, 'M1-B1 发包失败后仍在运行（active=true）');
    eq(QB.state().phase, 'idle', 'M1-B2 发包失败 → phase=idle（1s 后重试）');
    ok(timersB.some((t) => t.ms === 1000), 'M1-B3 发包失败重试计时器 1000ms');
    const rowB = QB.stateText();
    eq(rowB, '等待搜索结果 · 食物 Lv12 · 已派 0 路 · 余 5 队',
      'M1-B4 发包失败重试窗口状态行逐字（阶段词 + 复合模板，无「上次」段）');
    ok(rowB.indexOf('空闲') === -1, 'M1-B5 发包失败重试窗口状态行不出现「空闲」', rowB);
    idleActiveRows.push(rowB);
    QB.stop('', depsB);
    SSB._rallyMarchQueueOf = realRemainB;
  }

  // ---- M1-C：E_TARGET_GONE → 1s 重试窗口 ----
  {
    const envC = makeGameEnv();
    const ctxC = bootHelper(envC);
    const QC = ctxC.h.QuickGather;
    const SSC = ctxC.h.SearchSession;
    ctxC.runtime.config.quickGather = cfgM1();
    const realRemainC = SSC._rallyMarchQueueOf;
    SSC._rallyMarchQueueOf = () => ({ used: 1, limit: 6, remain: 5, via: 'test-M1C' });
    // 格子上是别人的占据（uid ≠ 目标 nodeId）→ 官方 i.uid===e.nodeId 不成立 → E_TARGET_GONE
    envC.grid.occupyData = { uid: 777777, metaId: '1', resReversed: 1 };
    const timersC = [];
    const depsC = {
      queue: { used: 1, limit: 6, remain: 5 }, queueOf: () => ({ used: 1, limit: 6, remain: 5 }),
      armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
      sendSearch: () => ({ ok: true }), sendSetout: () => ({ ok: true }),
      availableSoldiers: () => null, capacity: () => 500, pickHeroes: () => [],
      setTimer: (fn, ms, id) => { timersC.push({ fn, ms, id: String(id || '') }); return timersC.length; },
      cancelTimer: () => { }
    };
    QC._reset();
    QC.setDeps(depsC);
    QC.start(depsC);
    QC.onSearchResult([{ x: 10, y: 20, nodeId: 900001 }], depsC);   // 无 jumpToPos → 立刻读网格
    eq(QC.state().phase, 'idle', 'M1-C1 目标被占 → phase=idle（1s 重试）');
    // 与 nextResAfterMiss 同口径：1s 重试窗口不是终态，码只进 lastMissCode（旧断言写 lastCode）。
    eq(QC.state().lastCode, '', 'M1-C2 重试窗口 lastCode 为空（重试码不进「上次」段）');
    eq(QC.state().lastMissCode, 'E_TARGET_GONE', 'M1-C2b 诊断字段记 lastMissCode=E_TARGET_GONE');
    eq(QC.state().active, true, 'M1-C3 重试窗口内仍在运行（active=true）');
    ok(timersC.some((t) => t.ms === 1000), 'M1-C4 目标被占重试计时器 1000ms');
    const rowC = QC.stateText();
    eq(rowC, '等待搜索结果 · 食物 Lv12 · 已派 0 路 · 余 5 队',
      'M1-C5 E_TARGET_GONE 重试窗口状态行逐字（阶段词 + 复合模板，不拼「上次」段）');
    ok(rowC.indexOf('E_TARGET_GONE') === -1, 'M1-C5b 重试窗口状态行不出现 E_TARGET_GONE（未落终态）', rowC);
    ok(rowC.indexOf('空闲') === -1, 'M1-C6 E_TARGET_GONE 重试窗口状态行不出现「空闲」', rowC);
    idleActiveRows.push(rowC);
    QC.stop('', depsC);
    SSC._rallyMarchQueueOf = realRemainC;
  }

  // ---- M1-D：E_NO_SOLDIER → 3s 重试窗口（同一档 idle-active，一并覆盖）----
  {
    const envD = makeGameEnv();
    const ctxD = bootHelper(envD);
    const QD = ctxD.h.QuickGather;
    const SSD = ctxD.h.SearchSession;
    ctxD.runtime.config.quickGather = cfgM1();
    const realRemainD = SSD._rallyMarchQueueOf;
    SSD._rallyMarchQueueOf = () => ({ used: 1, limit: 6, remain: 5, via: 'test-M1D' });
    const timersD = [];
    const depsD = {
      queue: { used: 1, limit: 6, remain: 5 }, queueOf: () => ({ used: 1, limit: 6, remain: 5 }),
      armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
      sendSearch: () => ({ ok: true }), sendSetout: () => ({ ok: true }),
      availableSoldiers: () => null, capacity: () => 500,
      // 0.2.119：空武将池现在是「本地停 E_NO_TEAM」，不再是走到分配才 E_NO_SOLDIER ——
      // 本用例验的是「分不到兵」的 3s 重试窗口，所以给 1 名可用武将、兵额为空。
      pickHeroes: () => ['h1'],
      setTimer: (fn, ms, id) => { timersD.push({ fn, ms, id: String(id || '') }); return timersD.length; },
      cancelTimer: () => { }
    };
    QD._reset();
    QD.setDeps(depsD);
    QD.start(depsD);
    QD.onSearchResult([{ x: 10, y: 20, nodeId: 900001 }], depsD);
    eq(QD.state().lastCode, 'E_NO_SOLDIER', 'M1-D1 分不到兵 → lastCode=E_NO_SOLDIER');
    eq(QD.state().active, true, 'M1-D2 分兵失败窗口内仍在运行（active=true）');
    ok(timersD.some((t) => t.ms === 3000), 'M1-D3 分兵失败重试计时器 3000ms');
    const rowD = QD.stateText();
    eq(rowD, '等待搜索结果 · 食物 Lv12 · 已派 0 路 · 余 5 队 · 上次 主城没有可出征兵力',
      'M1-D4 E_NO_SOLDIER 重试窗口状态行逐字');
    ok(rowD.indexOf('空闲') === -1, 'M1-D5 E_NO_SOLDIER 重试窗口状态行不出现「空闲」', rowD);
    idleActiveRows.push(rowD);
    QD.stop('', depsD);
    SSD._rallyMarchQueueOf = realRemainD;
  }

  // 四个 idle-active 窗口的段首既是已登记阶段词（不新增词表），又都是同一个兜底词。
  idleActiveRows.forEach((r, i) => {
    const head = String(r).split(' · ')[0];
    ok(STAGE_WORDS.indexOf(head) !== -1, 'M1-S' + (i + 1) + 'a 运行态段首属于已登记的 6 个阶段词（' + head + '）');
    eq(head, '等待搜索结果', 'M1-S' + (i + 1) + 'b idle-active 窗口段首回落「等待搜索结果」（不新增阶段词）');
    ok(String(r).indexOf('空闲') === -1, 'M1-S' + (i + 1) + 'c 四个窗口都不是空闲行', r);
  });

  // ---- M1-E：maxPerRun=null 且 remain 读不到 → stop('E_QUEUE_UNKNOWN')（不再 active 空转）----
  {
    const envE = makeGameEnv();
    const ctxE = bootHelper(envE);
    const QE = ctxE.h.QuickGather;
    ctxE.runtime.config.quickGather = cfgM1();
    const timersE = [];
    const depsE = {
      // limit / used 读得到，remain 读不到 → maxPerRun=null 的上限（= remain）unknown
      queue: { used: 1, limit: 6, remain: null }, queueOf: () => ({ used: 1, limit: 6, remain: null }),
      armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
      sendSearch: () => ({ ok: true }), sendSetout: () => ({ ok: true }),
      availableSoldiers: () => null, capacity: () => null, pickHeroes: () => [],
      setTimer: (fn, ms, id) => { timersE.push({ fn, ms, id: String(id || '') }); return timersE.length; },
      cancelTimer: () => { }
    };
    QE._reset();
    QE.setDeps(depsE);
    ctxE.clearLogs();
    QE.start(depsE);
    eq(QE.state().active, false, 'M1-E1 remain 读不到 → 停止（旧实现 active 保持 true）');
    eq(QE.state().lastCode, 'E_QUEUE_UNKNOWN', 'M1-E2 停止码 E_QUEUE_UNKNOWN');
    eq(QE.stateText(), '无法确认行军队列，已暂停 · 已派 0 路',
      'M1-E3 终态行逐字：无法确认行军队列，已暂停 · 已派 0 路');
    ok(QE.stateText().indexOf('空闲') === -1, 'M1-E4 终态行不是空闲行（旧实现是「空闲 · 余 5 队 · 上次 E_QUEUE_UNKNOWN」）', QE.stateText());
    const warnE = ctxE.findLogs('quickgather/run')
      .filter((l) => l.level === 'warn' && (l.fields || {}).code === 'E_QUEUE_UNKNOWN');
    eq(warnE.length, 1, 'M1-E5 写 1 条 WARN（quickgather/run, code=E_QUEUE_UNKNOWN）');
    eq(timersE.length, 0, 'M1-E6 不再排下一拍（本轮终止，不再重试）');
    eq(QE.tick(depsE).action, 'idle', 'M1-E7 停止后 tick 直接返回 idle');
    eq(QE.stateText(), '无法确认行军队列，已暂停 · 已派 0 路',
      'M1-E8 终止后状态行保持终态行（不回到空闲行）');
    // 反过来：remain 读得到时 maxPerRun=null 照旧发（没有被这次改动误伤）
    const timersE2 = [];
    const depsE2 = Object.assign({}, depsE, {
      queue: { used: 1, limit: 6, remain: 3 }, queueOf: () => ({ used: 1, limit: 6, remain: 3 }),
      sendSearch: () => ({ ok: true }),
      setTimer: (fn, ms, id) => { timersE2.push({ fn, ms, id: String(id || '') }); return timersE2.length; }
    });
    QE._reset();
    QE.setDeps(depsE2);
    QE.start(depsE2);
    eq(QE.state().active, true, 'M1-E9 remain 读得到 → 照旧开始（不被 E_QUEUE_UNKNOWN 误停）');
    eq(QE.state().phase, 'wait-result', 'M1-E10 remain=3 → 正常发搜索并等回包');
    QE.stop('', depsE2);
  }

  // ---- M1-F（0.2.118：启用开关与确认块已删除）：卡片上只剩「开始采集 / 停止」一枚按钮，
  // 点第二次即终止本轮（清定时器、摘在途 pending、迟到回包不触发出征），不写任何 enabled 配置 ----
  {
    const envF = makeGameEnv();
    envF.win.sg.PsSearchType = Object.assign({}, envF.win.sg.PsSearchType, { New_Res: 5 });
    envF.win.sg.PsArmyType = Object.assign({}, envF.win.sg.PsArmyType, { GATHER_NEW_RES: 35 });
    envF.win.sg.PsMapNodeType = Object.assign({}, envF.win.sg.PsMapNodeType, { NEW_RES: 15 });
    const ctxF = bootHelper(envF);
    ctxF.runtime.config.quickGather = cfgM1();
    envF.win.cc.CommonData.instance.stamina = 500;
    envF.win.cc.CommonData.instance.citySoldiersData = { '1': { count: 5000 } };
    envF.win.cc.SLGUIUtils = { getMarchQueueNumData() { return { maxNum: 6 }; }, curMarchNum: 1 };
    envF.win.ME = { heroSystem: { getAllHasHero() { return [{ id: 2304, heroesStates: 0, heroStates: 0, state: 1 }]; } } };
    const MF = ctxF.h.MobCampProto;
    const QF = ctxF.h.QuickGather;
    const SSF = ctxF.h.SearchSession;
    const SF = ctxF.h.Scheduler;
    const realRemainF = SSF._rallyMarchQueueOf;
    SSF._rallyMarchQueueOf = () => ({ used: 1, limit: 6, remain: 5, via: 'test-M1F' });
    QF._reset();
    MF._searchThrottleReset();
    ctxF.h.UiPanel.refreshSettingsControls();
    const toggleF = findByAttr('data-sgbh-quick-gather-toggle').pop();
    const stateF = findByAttr('data-sgbh-quick-gather-state').pop();
    ok(!!toggleF && !!stateF, 'M1-F1 找到真实卡片 -toggle / -state');
    toggleF.click();
    eq(QF.state().active, true, 'M1-F3 点「开始采集」→ active=true');
    eq(QF.state().phase, 'wait-result', 'M1-F4 搜索在途（phase=wait-result）');
    eq(toggleF.textContent, '停止', 'M1-F5 运行中按钮文案是「停止」');
    eq(SF.has('quickGather.search-timeout'), true, 'M1-F6 运行中调度器里排着下一拍（quickGather.search-timeout）');
    // 41 的 quick pending = 在途的 CgMapSearch；quickgather/search 的 search 日志 = 已发起的搜索次数。
    const pendingQF = () => MF._searchPending().filter((p) => (p.owner || '') === 'quick').length;
    const searchSentF = () => ctxF.findLogs('quickgather/search')
      .filter((l) => l.msg === 'quick gather search').length;
    eq(pendingQF(), 1, 'M1-F7 运行中 41 里挂着 1 条 quick 在途搜索（CgMapSearch 已发）');
    eq(searchSentF(), 1, 'M1-F7b 运行中 quickgather/search 记了 1 次搜索发起');
    ok(!Object.prototype.hasOwnProperty.call(ctxF.runtime.config.quickGather, 'enabled'),
      'M1-F7c 启动不写 enabled 配置（字段已从配置里移除）');
    // 再点一次 = 停止（旧的「取消勾选 -enable」路径已不存在）
    toggleF.click();
    eq(QF.state().active, false, 'M1-F9 再点一次即终止本轮（active=false）');
    eq(QF.state().lastCode, '', 'M1-F10 不是失败终态：无终态码（lastCode 空串）');
    eq(QF.state().phase, 'idle', 'M1-F11 终止后 phase 回 idle');
    eq(QF.state().timer, null, 'M1-F12 终止后清掉在途定时器（run.timer=null）');
    eq(SF.has('quickGather.search-timeout'), false, 'M1-F13 终止后调度器不再排后续 tick（search-timeout 已摘）');
    eq(stateF.textContent, QF.stateText(), 'M1-F14 卡片状态行与 stateText() 同源');
    ok(stateF.textContent.indexOf('空闲') === 0, 'M1-F15 停止后状态行回到空闲行（QP-02）', stateF.textContent);
    eq(toggleF.textContent, '开始', 'M1-F16 按钮文案回「开始」');
    eq(toggleF.disabled, false, 'M1-F17 停止后按钮仍可用（无启用开关门禁，随时可再开一轮）');
    eq(toggleF.title, '', 'M1-F18 停止后 title 空串');
    eq(QF.tick().action, 'idle', 'M1-F19 终止后再 tick 直接 idle（不再搜）');
    eq(pendingQF(), 0, 'M1-F20 在途的 quick pending 已被 stop 摘掉（不再占着搜索队列）');
    eq(searchSentF(), 1, 'M1-F20b 终止后不再发新的 CgMapSearch（搜索发起次数仍为 1）');
    // 迟到的回包不得推进本轮（在途 pending 已被 stop 摘掉、active=false）
    envF.state.nextReply = { nodeId: { nodeId: 900001, nodeType: 15 }, x: 10, y: 20 };
    MF._handleSearchReply('bytes');
    eq(envF.sentPackets.filter((p) => p.key === 'CgArmySetout').length, 0,
      'M1-F21 停止后迟到回包不触发出征（CgArmySetout 计数 0）');
    eq(QF.state().active, false, 'M1-F22 迟到回包后仍是停止态（active=false）');
    // 再点一次「开始采集」：直接又能开新一轮（没有未开启门禁）
    toggleF.click();
    eq(QF.state().active, true, 'M1-F23 再点「开始采集」直接启动新一轮（无启用开关门禁）');
    toggleF.click();
    eq(QF.state().active, false, 'M1-F24 再点一次又停（开始/停止同一枚按钮）');
    SSF._rallyMarchQueueOf = realRemainF;
  }

  // ---- M1-G（0.2.118：no-occupy + streak 重置）：上一次 E_NO_CARRY 连败停掉后重新开始，
  // 新一次 start 必须把 noCarryStreak 归零（退避从 5s 起算，而不是继承上一轮的 4/5 次直接停）；
  // 另外非运行态带历史终态时状态行照旧显示终态行（没有「未开启」屏蔽层了）----
  {
    const envG = makeGameEnv();
    envG.win.sg.PsSearchType = Object.assign({}, envG.win.sg.PsSearchType, { New_Res: 5 });
    envG.win.sg.PsArmyType = Object.assign({}, envG.win.sg.PsArmyType, { GATHER_NEW_RES: 35 });
    envG.win.sg.PsMapNodeType = Object.assign({}, envG.win.sg.PsMapNodeType, { NEW_RES: 15 });
    const ctxG = bootHelper(envG);
    ctxG.runtime.config.quickGather = cfgM1();
    envG.win.cc.CommonData.instance.stamina = 500;
    envG.win.cc.CommonData.instance.citySoldiersData = { '1': { count: 5000 } };
    envG.win.cc.SLGUIUtils = { getMarchQueueNumData() { return { maxNum: 6 }; }, curMarchNum: 1 };
    envG.win.ME = { heroSystem: { getAllHasHero() { return [{ id: 2304, heroesStates: 0, heroStates: 0, state: 1 }]; } } };
    const QG = ctxG.h.QuickGather;
    const SSG = ctxG.h.SearchSession;
    const realRemainG = SSG._rallyMarchQueueOf;
    SSG._rallyMarchQueueOf = () => ({ used: 1, limit: 6, remain: 5, via: 'test-M1G' });
    const timersG = [];
    const depsG = {
      queue: { used: 1, limit: 6, remain: 5, via: 'test-M1G' }, queueOf: () => ({ used: 1, limit: 6, remain: 5, via: 'test-M1G' }),
      armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
      sendSearch: () => ({ ok: true }), sendSetout: () => ({ ok: true }),
      availableSoldiers: () => null, capacity: () => null, pickHeroes: () => [],
      setTimer: (fn, ms, id) => { timersG.push({ fn, ms, id: String(id || '') }); return timersG.length; },
      cancelTimer: () => { }
    };
    QG._reset();
    QG.setDeps(depsG);
    // 连续 4 次「读不到携带量」→ 第 4 次（超过 3 档退避）落 E_NO_CARRY 终态并停
    QG.start(depsG);
    for (let i = 0; i < 6 && QG.state().active !== false; i++) {
      QG.onSearchResult([{ x: 10, y: 20, nodeId: 900001 + i }], depsG);
    }
    eq(QG.state().active, false, 'M1-G1 连续无携带量 → 本轮停止（E_NO_CARRY）');
    eq(QG.state().lastCode, 'E_NO_CARRY', 'M1-G2 停轮码 E_NO_CARRY');
    const streakAfterFail = QG.state().noCarryStreak;
    ok(streakAfterFail >= 3, 'M1-G3 上一轮连败计数累积（' + streakAfterFail + '）');
    // 非运行态带历史终态：卡片状态行照旧显示终态行（没有「未开启」屏蔽层了）
    ctxG.h.UiPanel.refreshSettingsControls();
    const toggleG = findByAttr('data-sgbh-quick-gather-toggle').pop();
    const stateG = findByAttr('data-sgbh-quick-gather-state').pop();
    ok(!!toggleG && !!stateG, 'M1-G3b 找到真实卡片 -toggle / -state');
    eq(stateG.textContent, QG.stateText(), 'M1-G3c 非运行态 -state = QuickGather.stateText()（同一套模板）');
    eq(stateG.textContent, '未获取到目标可携带量 · 已派 0 路',
      'M1-G3d 终态行逐字：textOf(E_NO_CARRY) + 已派 / 上次 尾段');
    eq(toggleG.disabled, false, 'M1-G3e 非运行态（未锁定/协议齐）-toggle 仍可用');
    eq(toggleG.textContent, '开始', 'M1-G3f 按钮文案「开始」');
    ok(stateG.textContent.indexOf('未开启') === -1, 'M1-G3g 状态行不再出现「未开启」（启用开关已删）', stateG.textContent);
    // 新一轮 start：streak 归零
    timersG.length = 0;
    QG.start(depsG);
    eq(QG.state().noCarryStreak, 0, 'M1-G4 新一次 start 把 noCarryStreak 归零（不继承上一轮）');
    eq(QG.state().active, true, 'M1-G5 新一次 start 正常在跑');
    eq(QG.state().lastCode, '', 'M1-G6 新一次 start 清掉上一轮终态码');
    // 第一拍无携带量 → 只退避 5000ms（不是继承旧次数后直接 stop）
    QG.onSearchResult([{ x: 10, y: 20, nodeId: 900002 }], depsG);
    eq(QG.state().noCarryStreak, 1, 'M1-G7 新一次首次失败 streak=1');
    ok(timersG.some((t) => t.ms === 5000), 'M1-G8 新一次首次失败退避 5000ms（不是直接停）',
      timersG.map((t) => t.ms));
    eq(QG.state().active, true, 'M1-G9 首次失败仍在运行（退避重试）');
    QG.stop('', depsG);
    SSG._rallyMarchQueueOf = realRemainG;
  }
}

console.log('\n=== Q: 41 pending 丢弃的节流桶（quickgather/reply-ignored|pending|not-waiting）===');
{
  // 节流键字面量：41 写自己的槽位（via=pending），18 的事件入口写 `|<via>|<why>`（via=event）。
  // 两者共用同一个节流表（12 的 logThrottleOk），键必须分桶，否则先写的一方会吞掉另一方的记录。
  eq((FRAG_41.match(/quickgather\/reply-ignored\|pending\|not-waiting/g) || []).length, 1,
    'Q1 41 节流键字面量 quickgather/reply-ignored|pending|not-waiting 恰好一处');
  eq(FRAG_18.indexOf('quickgather/reply-ignored|pending|not-waiting'), -1,
    'Q1b 18 不写 41 的桶（18 事件入口用 quickgather/reply-ignored|event|not-waiting）');
  ok(/logThrottleOk\('quickgather\/reply-ignored\|' \+ v \+ '\|' \+ w/.test(FRAG_18),
    'Q1c 18 的事件桶键形如 quickgather/reply-ignored|{via}|{why}（与 41 的键同构但不同桶）');

  // 行为：quick 有在途搜索（41 记的 pending owner=quick），但一键采集没在等（已停止/换类型）→
  // 41 丢弃这条回包并写自己的桶，字段齐全（旧实现与 18 共用桶，字段会被 18 那条吞掉）。
  {
    const envQ = makeGameEnv();
    envQ.win.sg.PsMapNodeType.NEW_RES = 15;
    const ctxQ = bootHelper(envQ);
    const MQ = ctxQ.h.MobCampProto;
    const QGQ = ctxQ.h.QuickGather;
    QGQ._reset();                                   // 不在等（active=false / phase=idle）
    MQ._searchThrottleReset();
    const qsQ = MQ._quickSearchOf('res', 3, 'Q2', 'FOOD', true);
    eq(qsQ.ok, true, 'Q2 41 记下一条 owner=quick 的在途搜索');
    envQ.state.nextReply = { nodeId: { nodeId: 777101, nodeType: 15 }, x: 3, y: 4 };
    ctxQ.clearLogs();
    eq(MQ._handleSearchReply('bytes'), true, 'Q3 带 quick 标记的回包仍被 41 认领（丢弃也算认领，不喂营寨）');
    const dropQ = ctxQ.findLogs('quickgather/reply-ignored').pop();
    ok(!!dropQ, 'Q3b 写 quickgather/reply-ignored（41 的 pending 桶）');
    const fq = (dropQ || {}).fields || {};
    eq(fq.via, 'pending', 'Q4 日志 via=pending（41 的桶）');
    eq(fq.why, 'not-waiting', 'Q4b 日志 why=not-waiting');
    eq(fq.owner, 'quick', 'Q4c 日志 owner=quick');
    eq([fq.ignored, fq.discarded].join('/'), 'true/true', 'Q4d 日志 ignored/discarded 都是 true');
    eq(fq.nodeType, 15, 'Q4e 日志 nodeType=15（NEW_RES）');
    eq(fq.expectNodeType, 15, 'Q4f 日志 expectNodeType=15');
    ok(typeof fq.pendingSeq === 'number' && fq.pendingSeq > 0, 'Q4g 日志带 pendingSeq（不再是 null）', fq.pendingSeq);
    eq([fq.resType, fq.level].join('/'), '3/3', 'Q4h 日志带 resType=3（PsCurrency.FOOD）与 level=3');
    eq(fq.cameraMoved, false, 'Q4i 日志 cameraMoved=false');
    eq(QGQ.state().active, false, 'Q5 一键采集没被这条回包推进（仍非运行态）');

    // 互不吞（反向）：同一个 3s 窗口内，41 的 pending 桶写过之后，18 的事件桶照常还能写。
    ctxQ.clearLogs();
    QGQ.noteSearchReply({ nodeId: { nodeId: 777102, nodeType: 15 }, x: 1, y: 2 });   // 事件入口（无 owner 归属）
    const evQ = ctxQ.findLogs('quickgather/reply-ignored').filter((l) => (l.fields || {}).via === 'event').pop();
    ok(!!evQ && (evQ.fields || {}).why === 'not-waiting', 'Q6 41 写完后 18 的事件桶仍写（互不吞）',
      (evQ && evQ.fields) || null);
    eq((evQ && evQ.fields || {}).why, 'not-waiting', 'Q6b 18 事件桶 why=not-waiting');
    // 41 的桶只受自己的 3s 窗口约束：窗口内第二次丢弃不再写（证明上面那条是 41 自己压的，不是被 18 吞了）。
    ctxQ.clearLogs();
    MQ._searchThrottleReset();
    eq(MQ._quickSearchOf('res', 3, 'Q7', 'WOOD', true).ok, true, 'Q7 再记一条 owner=quick 在途搜索');
    envQ.state.nextReply = { nodeId: { nodeId: 777103, nodeType: 15 }, x: 5, y: 6 };
    eq(MQ._handleSearchReply('bytes'), true, 'Q7b 第二条 quick 回包仍被 41 认领（丢弃）');
    eq(ctxQ.findLogs('quickgather/reply-ignored').length, 0, 'Q7c 3s 窗口内 41 的桶自己节流（不再写第二条）');
  }
  // 互不吞（正向，新沙盒＝新节流表）：18 的事件桶先写，41 的 pending 桶在窗口内仍能写。
  {
    const envQ2 = makeGameEnv();
    envQ2.win.sg.PsMapNodeType.NEW_RES = 15;
    const ctxQ2 = bootHelper(envQ2);
    const MQ2 = ctxQ2.h.MobCampProto;
    const QGQ2 = ctxQ2.h.QuickGather;
    QGQ2._reset();
    MQ2._searchThrottleReset();
    ctxQ2.clearLogs();
    QGQ2.noteSearchReply({ nodeId: { nodeId: 777104, nodeType: 15 }, x: 1, y: 2 });   // 先写 18 的事件桶
    ok(ctxQ2.findLogs('quickgather/reply-ignored').some((l) => (l.fields || {}).via === 'event'),
      'Q8 18 的事件桶先写（同一 key 的 event 槽）');
    eq(MQ2._quickSearchOf('res', 3, 'Q8', 'WOOD', true).ok, true, 'Q8b 记一条 owner=quick 在途搜索');
    ctxQ2.clearLogs();
    envQ2.state.nextReply = { nodeId: { nodeId: 777105, nodeType: 15 }, x: 5, y: 6 };
    eq(MQ2._handleSearchReply('bytes'), true, 'Q8c quick 回包被 41 认领（丢弃）');
    const dropQ2 = ctxQ2.findLogs('quickgather/reply-ignored').filter((l) => (l.fields || {}).via === 'pending').pop();
    ok(!!dropQ2, 'Q9 18 写完事件桶后 41 的 pending 桶仍能写（分桶生效）',
      ctxQ2.findLogs('quickgather/reply-ignored').map((l) => (l.fields || {}).via));
    eq((dropQ2 && dropQ2.fields || {}).resType, '4', 'Q9b 41 的桶记 resType=4（PsCurrency.WOOD）');
    eq((dropQ2 && dropQ2.fields || {}).level, 3, 'Q9c 41 的桶记 level=3');
  }
}

console.log('\n=== B2: 资源等级上限按官方滑块公式（非 K 7 / K 服 8 / K 服 season≥3 → 9）===');
{
  // 官方 UiMapSearch：let n = 7; if (SeasonMgr.instance.getIsInKServer()) n = (ZFSeasonMgr.instance.getCurZFSeasonId() >= 3 ? 9 : 8)
  function mk(season) {
    const env = makeGameEnv();
    if (season) {
      function SeasonMgrCls() { }
      SeasonMgrCls.instance = { getIsInKServer() { return season.inK; } };
      function ZFSeasonMgrCls() { }
      ZFSeasonMgrCls.instance = { getCurZFSeasonId() { return season.id; } };
      env.win.System = {
        'chunks:///_virtual/SeasonMgr.ts': { SeasonMgr: SeasonMgrCls },
        'chunks:///_virtual/ZFSeasonMgr.ts': { ZFSeasonMgr: ZFSeasonMgrCls },
        get(k) { return this[k] || null; }
      };
    }
    const ctx = bootHelper(env);
    return { env, ctx, QG: ctx.h.QuickGather };
  }
  const a = mk({ inK: true, id: 3 });
  eq(a.QG.levelLimitOf().max, 9, 'B2-1 K 服且 season=3 → 9');
  eq(a.QG.levelLimitOf().via, 'official-slider:kvk:3', 'B2-2 via=official-slider:kvk:3');
  eq(a.QG.levelLimitOf().zfSeasonId, 3, 'B2-3 带出赛季号 zfSeasonId=3');
  const a5 = mk({ inK: true, id: 5 });
  eq(a5.QG.levelLimitOf().max, 9, 'B2-4 K 服且 season=5（≥3）→ 9');
  const b = mk({ inK: true, id: 2 });
  eq(b.QG.levelLimitOf().max, 8, 'B2-5 K 服 season=2（<3）→ 8');
  eq(b.QG.levelLimitOf().via, 'official-slider:kvk:2', 'B2-6 via=official-slider:kvk:2');
  const c = mk({ inK: true, id: null });
  eq(c.QG.levelLimitOf().max, 8, 'B2-7 K 服但赛季读不到 → 8（>=3 不成立）');
  ok(/season-unknown/.test(String(c.QG.levelLimitOf().via)), 'B2-8 via 标出赛季读不到', c.QG.levelLimitOf().via);
  const d = mk({ inK: false, id: 5 });
  eq(d.QG.levelLimitOf().max, 7, 'B2-9 非 K 服（即使赛季 5）→ 7');
  eq(d.QG.levelLimitOf().via, 'official-slider:non-kvk', 'B2-10 via=official-slider:non-kvk');
  const e = mk(null);
  eq(e.QG.levelLimitOf().max, 7, 'B2-11 读不到 K 状态（没有 SeasonMgr 导出）→ 7');
  eq(e.QG.levelLimitOf().via, 'official-default7', 'B2-12 via=official-default7');
  // 旧口径残留：MobCampProto.searchLevelLimit('mob') 只给流寇搜索用，不再决定资源上限
  e.ctx.h.MobCampProto.searchLevelLimit = () => ({ max: 35, via: 'GcMapSearchInfo(limit)' });
  eq(e.QG.levelLimitOf().max, 7, 'B2-13 searchLevelLimit 的 35 不再影响资源上限');
  eq(e.QG.levelLimitOf().via, 'official-default7', 'B2-14 via 仍是官方公式来源');
  // 导出形态二：sysExport 直接返回实例（没有 .instance，只有方法本身）
  function mkFlat(season) {
    const env = makeGameEnv();
    env.win.System = {
      'chunks:///_virtual/SeasonMgr.ts': { SeasonMgr: { getIsInKServer() { return season.inK; } } },
      'chunks:///_virtual/ZFSeasonMgr.ts': { ZFSeasonMgr: { getCurZFSeasonId() { return season.id; } } },
      get(k) { return this[k] || null; }
    };
    const ctx = bootHelper(env);
    return ctx.h.QuickGather;
  }
  eq(mkFlat({ inK: true, id: 4 }).levelLimitOf().max, 9, 'B2-15 导出直接是（实例化过的）对象时同样读到 9');
  eq(mkFlat({ inK: false, id: 4 }).levelLimitOf().max, 7, 'B2-16 导出直接是对象 + 非 K → 7');
}

console.log('\n=== C2: 网格读取走 sysExport 的 MapGridContent（cc 侧缺失也能继续出征）+ 无 occupy 仍是 E_NO_CARRY ===');
{
  // ① cc 没有 MapGridContent，但 sysExportOfTop 能拿到带 getGrid/occupyData 的 MapGridContent：
  //    _occupyOf 必须读到 occupyData，onQuickGatherMapUpdate 继续走到 sendMarchMsg（发 CgArmySetout）。
  const env = makeGameEnv();
  delete env.win.cc.MapGridContent;
  const gridHit = { occupyData: { uid: '900001', metaId: 1060000002, resReversed: 1 } };
  function MapGridContentCls() { }
  MapGridContentCls.instance = { getGrid(x, y) { return (x === 10 && y === 20) ? gridHit : null; } };
  env.win.System = {
    'chunks:///_virtual/MapGridContent.ts': { MapGridContent: MapGridContentCls },
    get(k) { return this[k] || null; }
  };
  const origCfg = env.win.cc.ConfigUtils;
  env.win.cc.ConfigUtils = {
    GetRawConfigById(table, id) {
      if (/NewResRefresh/i.test(String(table))) return { type: 4 };
      if (/ResInfo/i.test(String(table))) return { resCarry: 50 };
      return origCfg.GetRawConfigById(table, id);
    },
    GetCfgRawList(table) { return origCfg.GetCfgRawList ? origCfg.GetCfgRawList(table) : []; }
  };
  const ctx = bootHelper(env);
  const QG = ctx.h.QuickGather;
  const SS = ctx.h.SearchSession;
  const realRemain = SS._rallyMarchQueueOf;
  SS._rallyMarchQueueOf = () => ({ used: 1, limit: 6, remain: 5, via: 'test-C2' });
  const occ = QG._occupyOf(10, 20);
  eq(occ && occ.uid, '900001', 'C2-1 cc 无 MapGridContent 时 _occupyOf 仍经 sysExport 读到 occupyData');
  eq(QG._gridMgrOf() && typeof QG._gridMgrOf().getGrid, 'function', 'C2-2 网格管理器来自 sysExport 的 MapGridContent');
  const sent = [];
  const deps = {
    queue: { used: 1, limit: 6, remain: 5, via: 'test-C2' }, queueOf: () => ({ used: 1, limit: 6, remain: 5, via: 'test-C2' }),
    armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: () => ({ ok: true }),
    sendSetout: (target, soldiers) => { sent.push({ target, soldiers }); return { ok: true }; },
    allocSoldiers: () => ({ map: { '11011': 100 }, total: 100, via: 'stub' }),
    availableSoldiers: () => ({ '11011': 1000 }), capacity: () => null,
    pickHeroes: () => ['h1', 'h2'], setTimer: () => 1, cancelTimer: () => { }
  };
  QG._reset();
  QG.setDeps(deps);
  QG.start(deps);
  QG.onSearchResult([{ x: 10, y: 20, nodeId: 900001 }], deps);
  eq(sent.length, 1, 'C2-3 命中网格后继续到 sendMarchMsg 发出 CgArmySetout（修复前 no-occupy → E_NO_CARRY）');
  eq(sent[0] && sent[0].target && sent[0].target.x + ',' + sent[0].target.y, '10,20', 'C2-4 出征坐标 = 目标格');
  eq(QG.state().noCarryStreak, 0, 'C2-5 读到 occupyData → noCarryStreak 不累积');
  eq(QG.state().sent, 1, 'C2-6 sent=1');
  QG.stop('', deps);

  // ② 两处都读不到 occupyData → 仍是 E_NO_CARRY（换资源类型 / 退避重试，不静默成功）
  const env2 = makeGameEnv();
  delete env2.win.cc.MapGridContent;
  env2.win.cc.MapGridContent = { instance: { getGrid() { return null; } } };
  const ctx2 = bootHelper(env2);
  const QG2 = ctx2.h.QuickGather;
  const SS2 = ctx2.h.SearchSession;
  const realRemain2 = SS2._rallyMarchQueueOf;
  SS2._rallyMarchQueueOf = () => ({ used: 1, limit: 6, remain: 5, via: 'test-C2b' });
  const timers2 = [];
  const deps2 = {
    queue: { used: 1, limit: 6, remain: 5, via: 'test-C2b' }, queueOf: () => ({ used: 1, limit: 6, remain: 5, via: 'test-C2b' }),
    armyDatas: [], soldierTotal: () => 1000, protoOk: () => true, protoMissing: () => '',
    sendSearch: () => ({ ok: true }), sendSetout: () => ({ ok: true }),
    availableSoldiers: () => null, capacity: () => null, pickHeroes: () => [],
    setTimer: (fn, ms, id) => { timers2.push({ ms, id: String(id || '') }); return timers2.length; }, cancelTimer: () => { }
  };
  QG2._reset();
  QG2.setDeps(deps2);
  eq(QG2._occupyOf(10, 20), null, 'C2-7 网格读不到 → _occupyOf 返回 null');
  QG2.start(deps2);
  QG2.onSearchResult([{ x: 10, y: 20, nodeId: 900001 }], deps2);
  eq(QG2.state().noCarryStreak, 1, 'C2-8 无 occupy → noCarryStreak=1');
  eq(QG2.state().lastMissCode, 'E_NO_CARRY', 'C2-9 诊断字段 lastMissCode=E_NO_CARRY');
  ok(timers2.some((t) => t.ms === 5000 && t.id === 'quickGather.no-carry-retry'), 'C2-10 首档退避 5000ms（quickGather.no-carry-retry）',
    timers2.map((t) => t.ms + ':' + t.id));
  eq(QG2.state().active, true, 'C2-11 仍在运行（退避重试，不是终态）');
  QG2.stop('E_NO_CARRY', deps2);
  eq(QG2.stateText(), '未获取到目标可携带量 · 已派 0 路', 'C2-12 stop 后才落 E_NO_CARRY 终态行');
  SS._rallyMarchQueueOf = realRemain;
  SS2._rallyMarchQueueOf = realRemain2;
}

console.log('\n=== QG9: 派队计算 —— 武将排除（本轮已派 + 已在行军）/ 士兵净额 / 队列余位快照 ===');
{
  // 用户反馈「没足够的队伍」：官方 UiMapSearch.quickGatherRes 是**回包驱动**的（onArmySetout 回包到了
  // 客户端状态已刷新才派下一队），我们不等回包就续派，就必须自己记账：
  //   · 武将：本轮已派 + 当前已在行军的排除（同一组武将不复用）→ 0 人可派就本地停 E_NO_TEAM（不发游戏必拒的包）；
  //   · 士兵：本轮已派但还没反映的量按净额扣掉（已反映不双扣、未反映不超用）；
  //   · 队列余位：开局快照 - 本轮已派（服务端没来及扣时也不超过开局余位）。
  // 这里不走 Mock 框架：真实 51b 选将（SearchSession._rallyDefaultHeroesOf）+ 18 的 _heroExcludeIdsOf，
  // 与 66-ui-overview-cards 的 qgDeps().pickHeroes 同一条链路。

  // 造一个「有武将/有城内兵」的假游戏环境；武将按 troopsId 互不相同（官方的槽位去重靠它）。
  function heroEnv(heroList, over) {
    const env = makeGameEnv();
    const byId = {};
    heroList.forEach((h) => { byId[String(h.id)] = { id: String(h.id), troopsId: (h.troopsId === undefined ? ('T' + h.id) : h.troopsId) }; });
    const origCfg = env.win.cc.ConfigUtils;
    env.win.cc.ConfigUtils = {
      GetRawConfigById(table, id) {
        if (/HeroN/i.test(String(table))) return byId[String(id)] || null;
        return origCfg.GetRawConfigById(table, id);
      },
      GetCfgRawList(t) { return origCfg.GetCfgRawList ? origCfg.GetCfgRawList(t) : []; }
    };
    env.win.ME = {
      heroSystem: {
        getAllHasHero() {
          return heroList.map((h) => ({
            id: h.id,
            heroStates: (h.heroStates === undefined ? 0 : h.heroStates),
            battlePower: (h.power === undefined ? 100 : h.power)
          }));
        }
      }
    };
    const ctx = bootHelper(env);
    // 官方出兵输入：容量 500 / 城内兵 10 万（lv1，CfgSoldier era=1 carry=1）。
    const kit = officialSoldierKit(env, ctx, { cap: 500, carryByEra: { 1: 1 }, rows: { '11011': { lv: 1, count: 100000 } } });
    ctx.runtime.config.quickGather = Object.assign({
      resLevel: 3, unMinedOnly: true, resOrder: ORDER, maxPerRun: null,
      pollMs: 3000, searchGapMs: 0, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000
    }, over || {});
    return { env, ctx, QG: ctx.h.QuickGather, SS: ctx.h.SearchSession, kit };
  }
  function heroDeps(t, over) {
    const setouts = [];
    const searched = [];
    const deps = Object.assign({
      queue: { used: 1, limit: 6, remain: 5, via: 'test-QG9' },
      queueOf: () => ({ used: 1, limit: 6, remain: 5, via: 'test-QG9' }),
      armyDatas: [], armyDatasOf: () => [],
      soldierTotal: () => 1000000, protoOk: () => true, protoMissing: () => '',
      sendSearch: (res) => { searched.push(String(res)); return { ok: true }; },
      sendSetout: (target, soldiers, heroes) => {
        setouts.push({ x: target.x, y: target.y, heroes: (heroes || []).slice(), soldiers: soldiers });
        return { ok: true };
      },
      availableSoldiers: () => ({ '11011': 100000 }),
      capacity: () => 500,
      citySoldierRows: t.kit.citySoldierRows, cityByLevel: t.kit.cityByLevel,
      // 与 66 的 qgDeps().pickHeroes 同一条链路：18 的排除集 → 51b 的 getDefaultHeroFormation 复刻。
      pickHeroes: () => {
        const dh = t.SS._rallyDefaultHeroesOf(t.QG._heroExcludeIdsOf());
        return (dh && dh.ids) ? dh.ids.slice() : [];
      },
      setTimer: () => 1, cancelTimer: () => { }
    }, over || {});
    return { deps, setouts, searched };
  }
  // 一拍：先拍一拍搜索（若停在 done/idle）→ 等回包 → 命中目标 → 出征尝试。
  function qgStep(t, deps, i) {
    if (!t.QG.state().active) return 'inactive';
    if (t.QG.state().phase !== 'wait-result') t.QG.tick(deps);
    if (!t.QG.state().active) return 'stopped';
    if (t.QG.state().phase !== 'wait-result') return 'no-search';
    t.QG.onSearchResult([{ x: 10 + i, y: 20 + i, nodeId: 930000 + i }], deps);
    return t.QG.state().active ? 'ran' : 'stopped';
  }
  const nineHeroes = () => {
    const arr = [];
    for (let i = 1; i <= 9; i++) arr.push({ id: 4100 + i, power: 100 * i });
    return arr;
  };
  const allHeroesOf = (setouts) => setouts.reduce((acc, s) => acc.concat(s.heroes), []);

  // ---- ① 9 名可用武将 → 连续 3 队互不重叠；第 4 队无可用武将 → 本地停 E_NO_TEAM，不发必拒的包 ----
  {
    const t = heroEnv(nineHeroes());
    const { deps, setouts } = heroDeps(t);
    t.QG._reset();
    t.QG.setDeps(deps);
    t.ctx.clearLogs();
    t.QG.start(deps);
    for (let i = 0; i < 3; i++) qgStep(t, deps, i);
    eq(t.QG.state().sentHeroIds.join(','), '4101,4102,4103,4104,4105,4106,4107,4108,4109',
      'QG9-1k sentHeroIds 记满本轮已派的 9 名武将');
    ok(t.QG.state().active, 'QG9-1k2 3 队后仍在跑（还没到 4 队上限、也没到 8 人名用完）');
    for (let i = 3; i < 6; i++) qgStep(t, deps, i);
    eq(setouts.length, 3, 'QG9-1a 9 名可用武将 → 只派 3 队（每队 3 人）');
    eq(setouts.map((s) => s.heroes.length).join(','), '3,3,3', 'QG9-1b 每队 3 名武将');
    ok(setouts.every((s) => s.heroes.length > 0), 'QG9-1c 没有发空武将的 CgArmySetout（不发给游戏必拒的包）');
    const used = allHeroesOf(setouts);
    eq(new Set(used).size, 9, 'QG9-1d 三队共 9 名武将、互不重叠（不是 5 连发同一组）');
    eq(setouts[0].heroes.join(','), '4101,4102,4103', 'QG9-1e 第 1 队取最强可用 3 人（4101,4102,4103）');
    eq(setouts[1].heroes.join(','), '4104,4105,4106', 'QG9-1f 第 2 队排除已派 3 人 → 4104,4105,4106');
    eq(setouts[2].heroes.join(','), '4107,4108,4109', 'QG9-1g 第 3 队 → 4107,4108,4109');
    eq(t.QG.state().sent, 3, 'QG9-1h sent=3');
    eq(t.QG.state().active, false, 'QG9-1i 第 4 队无可用武将 → 本轮已停止（不再发）');
    eq(t.QG.state().lastCode, 'E_NO_TEAM', 'QG9-1j 停止码 E_NO_TEAM');
    eq(t.QG.stateText(), '没有足够的可用队伍 · 已派 3 路',
      'QG9-1l E_NO_TEAM 终态行 = 文案 + 已派 / 上次 尾段（与 E_ALL_GATHERING 的正常完结区分）');
    eq(t.QG.textOf('E_NO_TEAM'), '没有足够的可用队伍', 'QG9-1m textOf(E_NO_TEAM)=没有足够的可用队伍');
    eq(t.QG.CODES.E_NO_TEAM, 'E_NO_TEAM', 'QG9-1n CODES 里有 E_NO_TEAM');
    ok(t.QG.stateText().indexOf('四种资源都已在采集') === -1, 'QG9-1o E_NO_TEAM 不写成正常完结文案', t.QG.stateText());
    const noTeam = t.ctx.findLogs('quickgather/send')
      .filter((l) => /no available heroes/.test(String(l.msg))).pop();
    ok(!!noTeam, 'QG9-1p 记一条 quickgather/send（no available heroes）');
    eq(((noTeam || {}).fields || {}).code, 'E_NO_TEAM', 'QG9-1q 日志带 code=E_NO_TEAM');
    eq(((noTeam || {}).fields || {}).heroPoolSize, 9, 'QG9-1r 日志带 heroPoolSize=9');
    eq(((noTeam || {}).fields || {}).heroesExcluded, 9, 'QG9-1s 日志带 heroesExcluded=9（9 名都已被本轮派出）');
    eq(((noTeam || {}).fields || {}).heroesSentReserved, 9, 'QG9-1t 日志带 heroesSentReserved=9');
    eq(((noTeam || {}).fields || {}).sent, 3, 'QG9-1u 日志带 sent=3');
    // 第 4 队那次真的没发包：setouts 恒 3、且没有空 heroes 的包
    eq(t.ctx.findLogs('quickgather/send').filter((l) => /quick gather setout/.test(String(l.msg)) && (l.fields || {}).ok === true).length,
      3, 'QG9-1v 只发了 3 个成功的 CgArmySetout');
    eq(t.QG.state().sentHeroIds.length, 0, 'QG9-1w stop 清空 sentHeroIds（下一轮从干净状态开始）');
    const finLog = t.ctx.findLogs('quickgather/run').filter((l) => /quick gather finished/.test(String(l.msg))).pop();
    eq(((finLog || {}).fields || {}).code, 'E_NO_TEAM', 'QG9-1x 收尾日志记 code=E_NO_TEAM');
    eq((((finLog || {}).fields || {}).sentHeroes || []).length, 9, 'QG9-1y 收尾日志记下本轮已派的 9 名武将');
    eq(((finLog || {}).fields || {}).queueBudget, 5, 'QG9-1z 收尾日志记 queueBudget=5');
  }

  // ---- ② armyDatas 里已在行军的武将也排除（heros / heroIds / heroes 三种字段都认）----
  {
    const t = heroEnv(nineHeroes());
    const marching = [
      { marchData: { heros: [4101, 4102] } },
      { heroIds: ['4103'] },
      { heroes: [{ heroId: '4104' }] }
    ];
    const { deps, setouts } = heroDeps(t, { armyDatas: marching, armyDatasOf: () => marching });
    t.QG._reset();
    t.QG.setDeps(deps);
    t.QG.start(deps);
    const excl = t.QG._heroExcludeIdsOf();
    eq(excl.join(','), '4101,4102,4103,4104', 'QG9-2a _heroExcludeIdsOf 读出 armyDatas 里在行军的武将（heros/heroIds/heroes）');
    for (let i = 0; i < 4; i++) qgStep(t, deps, i);
    eq(setouts.length, 2, 'QG9-2b 已被 4 名武将占用 → 只剩 5 人可用（1 队 3 人 + 1 队 2 人）');
    eq(setouts[0].heroes.join(','), '4105,4106,4107', 'QG9-2c 第 1 队跳过在行军的 4101-4104');
    eq(setouts[1].heroes.join(','), '4108,4109', 'QG9-2d 第 2 队用剩下的 2 人（与官方一致：非 0 即发）');
    eq(t.QG.state().lastCode, 'E_NO_TEAM', 'QG9-2e 再往后无可用武将 → E_NO_TEAM');
    // 停轮后 sentHeroIds 已清（排除集回到只剩在行军的 4 人）；派出期间它是 9 人
    eq(t.QG._heroExcludeIdsOf().join(','), '4101,4102,4103,4104',
      'QG9-2f 停轮后排除集只剩在行军的 4 人（sentHeroIds 已清）');
  }

  // ---- ③ 6 名可用武将 → 2 队；2 名 → 取 2 人发出（官方非 0 即发）；heroStates≠0 的不参与 ----
  {
    const t6 = heroEnv(nineHeroes().slice(0, 6));
    const d6 = heroDeps(t6);
    t6.QG._reset();
    t6.QG.setDeps(d6.deps);
    t6.QG.start(d6.deps);
    for (let i = 0; i < 5; i++) qgStep(t6, d6.deps, i);
    eq(d6.setouts.length, 2, 'QG9-3a 6 名可用武将 → 2 队');
    eq(new Set(allHeroesOf(d6.setouts)).size, 6, 'QG9-3b 两队 6 名武将互不重叠');
    eq(t6.QG.state().lastCode, 'E_NO_TEAM', 'QG9-3c 第 3 队无可用武将 → E_NO_TEAM');

    const t2 = heroEnv(nineHeroes().slice(0, 2));
    const d2 = heroDeps(t2);
    t2.QG._reset();
    t2.QG.setDeps(d2.deps);
    t2.QG.start(d2.deps);
    for (let i = 0; i < 4; i++) qgStep(t2, d2.deps, i);
    eq(d2.setouts.length, 1, 'QG9-3d 只有 2 名可用武将 → 只派 1 队（非 0 即发，不硬凑第 3 人）');
    eq(d2.setouts[0].heroes.join(','), '4101,4102', 'QG9-3e 该队 2 名武将');
    eq(t2.QG.state().lastCode, 'E_NO_TEAM', 'QG9-3f 之后无可用武将 → E_NO_TEAM（不复用）');

    // heroStates != 0（出征/驻守/疲劳等）不参与选将：9 人里 3 人状态非 0 → 只剩 6 人
    const mixed = nineHeroes();
    mixed[0].heroStates = 1; mixed[1].heroStates = 3; mixed[2].heroStates = 2;
    const tm = heroEnv(mixed);
    const dm = heroDeps(tm);
    tm.QG._reset();
    tm.QG.setDeps(dm.deps);
    tm.QG.start(dm.deps);
    eq(tm.QG._heroPoolSizeOf(), 6, 'QG9-3g heroStates≠0 的 3 人不计入武将池（池大小 6）');
    for (let i = 0; i < 5; i++) qgStep(tm, dm.deps, i);
    eq(dm.setouts.length, 2, 'QG9-3h 只剩 6 人 → 2 队');
    eq(allHeroesOf(dm.setouts).join(','), '4104,4105,4106,4107,4108,4109',
      'QG9-3i 3 名 heroStates≠0 的武将从未被选中');
  }

  // ---- ④ 士兵净额：服务端还没更新（citySoldierRows 一直是旧值）也不重复用同一批兵 ----
  {
    // 官方口径：容量（总兵量上限）350 由测试桩给出；城内兵按**真实等级** lv=1，
    // CfgSoldier era=1 → carry=1 来自 heroEnv 的夹具；其余全走真实分配/摊派函数。
    function soldierEnv(baseRows, over) {
      const t = heroEnv(nineHeroes(), over);
      const origCapExport = t.SS.rallyFormationCapacityExport;
      t.SS.rallyFormationCapacityExport = () => ({
        cap: 350, via: 'test-QG9-cap',
        parts: { initialTroopCapacity: 350, heroSoldierCapacity: 0, troopUnitCapacityAddRatio: 0 }
      });
      const state = { rows: JSON.parse(JSON.stringify(baseRows)) };
      const mk = (extra) => heroDeps(t, Object.assign({
        citySoldierRows: () => state.rows,
        cityByLevel: () => {
          const out = {};
          Object.keys(state.rows).forEach((k) => {
            const r = state.rows[k] || {};
            const lv = String(r.lv === undefined ? 0 : r.lv);
            out[lv] = (out[lv] || 0) + (Number(r.count) || 0);
          });
          return out;
        }
      }, extra || {}));
      return { t, state, mk, restore: () => { t.SS.rallyFormationCapacityExport = origCapExport; } };
    }

    // ① 兵量 500（400 + 100 = 一队容量 350 + 余 150），服务端一直不更新：
    //    第 1 队带走 350（容量上限），第 2 队只能拿净剩余的 150，第 3 队 E_NO_SOLDIER
    const s1 = soldierEnv({ '11011': { lv: 1, count: 400 }, '11012': { lv: 1, count: 100 } });
    const d1 = s1.mk();
    s1.t.QG._reset();
    s1.t.QG.setDeps(d1.deps);
    s1.t.ctx.clearLogs();
    s1.t.QG.start(d1.deps);
    qgStep(s1.t, d1.deps, 0);
    eq(s1.t.QG.state().sent, 1, 'QG9-4a 第 1 队发出（sent=1）');
    const sum1 = Object.values((d1.setouts[0] || {}).soldiers || {}).reduce((a, b) => a + b, 0);
    eq(sum1, 350, 'QG9-4b 第 1 队按净额摊派并被各兵种可用量夹住（250 + 100 = 350）');
    eq(JSON.stringify(s1.t.QG.state().sentSoldiersByMeta), JSON.stringify({ '11011': 250, '11012': 100 }),
      'QG9-4c 已派兵按兵种入账（sentSoldiersByMeta={11011:250,11012:100}）');
    qgStep(s1.t, d1.deps, 1);
    eq(s1.t.QG.state().sent, 2, 'QG9-4d 第 2 队也能发出（服务端没更新也不超用）');
    eq(JSON.stringify((d1.setouts[1] || {}).soldiers), JSON.stringify({ '11011': 150 }),
      'QG9-4e 第 2 队只用净剩余 150（11011），不重复用已派的 11012(100) 与 11011(250)');
    const allocLogs1 = s1.t.ctx.findLogs('quickgather/alloc').filter((l) => l.msg === 'quick gather allocated');
    const f2 = (allocLogs1[1] || {}).fields || {};
    eq(f2.soldierTotal, 150, 'QG9-4f 第 2 队 alloc 日志 soldierTotal=150（净额）');
    eq(f2.soldiersNetTotal, 150, 'QG9-4g 第 2 队 alloc 日志 soldiersNetTotal=150');
    eq(f2.soldiersReservedPending, 350, 'QG9-4h 第 2 队 alloc 日志 soldiersReservedPending=350（已派未反映的预留）');
    eq(f2.soldiersReflected, 0, 'QG9-4i 第 2 队 alloc 日志 soldiersReflected=0（服务端还没反映）');
    eq(f2.heroesSentReserved, 3, 'QG9-4j 第 2 队 alloc 日志 heroesSentReserved=3（第 1 队那 3 名武将）');
    eq(f2.heroesExcluded, 3, 'QG9-4k 第 2 队 alloc 日志 heroesExcluded=3');
    eq(f2.heroPoolSize, 9, 'QG9-4l 第 2 队 alloc 日志 heroPoolSize=9');
    eq(f2.queueBudget, 5, 'QG9-4m 第 2 队 alloc 日志 queueBudget=5（开局余位快照）');
    eq(f2.queueBudgetLeft, 4, 'QG9-4n 第 2 队 alloc 日志 queueBudgetLeft=4（快照 5 - 已派 1，本队还没入账）');
    eq(((allocLogs1[1] || {}).fields || {}).heroes.join(','), '4104,4105,4106', 'QG9-4o 第 2 队 alloc 日志 heroes 是第 2 组武将');
    // 第 3 队：兵用完 → E_NO_SOLDIER，不发必拒的包
    qgStep(s1.t, d1.deps, 2);
    qgStep(s1.t, d1.deps, 3);
    eq(s1.t.QG.state().lastCode, 'E_NO_SOLDIER', 'QG9-4p 兵用尽 → lastCode=E_NO_SOLDIER');
    eq(s1.t.QG.state().sent, 2, 'QG9-4q 兵用尽后 sent 仍为 2（没多发一队）');
    eq(d1.setouts.length, 2, 'QG9-4r 只发了 2 个 CgArmySetout（没发游戏必拒的包）');
    s1.restore();

    // ② 服务端已把兵扣掉（current 减少）：不双重扣，不会误判成没兵
    const s2 = soldierEnv({ '11011': { lv: 1, count: 400 }, '11012': { lv: 1, count: 100 } });
    const d2 = s2.mk();
    s2.t.QG._reset();
    s2.t.QG.setDeps(d2.deps);
    s2.t.QG.start(d2.deps);
    qgStep(s2.t, d2.deps, 0);
    eq(Object.values((d2.setouts[0] || {}).soldiers || {}).reduce((a, b) => a + b, 0), 350, 'QG9-4s 第 1 队 350 兵');
    // 服务端把已派的 250/100 扣掉了 → current = 150 / 0
    s2.state.rows = { '11011': { lv: 1, count: 150 }, '11012': { lv: 1, count: 0 } };
    qgStep(s2.t, d2.deps, 1);
    eq(s2.t.QG.state().sent, 2, 'QG9-4t 服务端已扣减时第 2 队照发（不双扣）');
    eq(JSON.stringify((d2.setouts[1] || {}).soldiers), JSON.stringify({ '11011': 150 }),
      'QG9-4u 第 2 队带走剩余的 150（若双扣会算成 0 而误停）');
    const f2b = (s2.t.ctx.findLogs('quickgather/alloc').filter((l) => l.msg === 'quick gather allocated')[1] || {}).fields || {};
    eq(f2b.soldiersReflected, 350, 'QG9-4v alloc 日志 soldiersReflected=350（服务端已反映的部分）');
    eq(f2b.soldiersReservedPending, 0, 'QG9-4w alloc 日志 soldiersReservedPending=0（没有未反映的预留）');
    s2.restore();

    // ③ 兵量只够 1 队（350）：第 2 队 E_NO_SOLDIER、不发
    const s3 = soldierEnv({ '11011': { lv: 1, count: 350 } });
    const d3 = s3.mk();
    s3.t.QG._reset();
    s3.t.QG.setDeps(d3.deps);
    s3.t.QG.start(d3.deps);
    for (let i = 0; i < 4; i++) qgStep(s3.t, d3.deps, i);
    eq(d3.setouts.length, 1, 'QG9-4x 兵只够 1 队 → 只发 1 队（第 2 队不发）');
    eq(s3.t.QG.state().lastCode, 'E_NO_SOLDIER', 'QG9-4y 第 2 队 E_NO_SOLDIER（不是重复用同一批兵）');
    eq(s3.t.QG.state().sent, 1, 'QG9-4z sent=1');
    s3.restore();
  }

  // ---- ⑤ 队列余位快照：开局 remain=1，之后 remain 一直是 1（服务端没扣）→ 发 1 队就停 ----
  {
    const fixedQueue = (remain) => ({
      queue: { used: 6 - remain, limit: 6, remain: remain, via: 'test-QG9-q' },
      queueOf: () => ({ used: 6 - remain, limit: 6, remain: remain, via: 'test-QG9-q' })
    });
    const t1 = heroEnv(nineHeroes());
    const d1 = heroDeps(t1, fixedQueue(1));
    t1.QG._reset();
    t1.QG.setDeps(d1.deps);
    t1.QG.start(d1.deps);
    eq(t1.QG.state().queueBudget, 1, 'QG9-5a start 快照队列余位 queueBudget=1');
    for (let i = 0; i < 5; i++) qgStep(t1, d1.deps, i);
    eq(d1.setouts.length, 1, 'QG9-5b remain 一直是 1（服务端没更新）→ 只发 1 队（第 2 队必须不发）');
    eq(t1.QG.state().sent, 1, 'QG9-5c sent=1');
    eq(t1.QG.state().active, false, 'QG9-5d 发满本轮余位快照 → 本轮结束');
    eq(t1.QG.state().lastCode, '', 'QG9-5e 发满余位是正常收工（无终态码）');
    eq(t1.QG.state().queueBudget, null, 'QG9-5f stop 清掉 queueBudget（下一轮重新快照）');

    const t2 = heroEnv(nineHeroes());
    const d2 = heroDeps(t2, fixedQueue(2));
    t2.QG._reset();
    t2.QG.setDeps(d2.deps);
    t2.QG.start(d2.deps);
    for (let i = 0; i < 5; i++) qgStep(t2, d2.deps, i);
    eq(d2.setouts.length, 2, 'QG9-5g remain=2 → 发 2 队后停（服务端没更新也只 2 队）');
    eq(t2.QG.state().sent, 2, 'QG9-5h sent=2');
    eq(t2.QG.state().lastCode, '', 'QG9-5i 发满 2 队是正常收工');

    // 回归：余位足够时仍是官方 4 队上限 + 四类资源轮换（12 名武将 → 4 队不重将）
    const twelve = nineHeroes().concat([{ id: 4110, power: 10 }, { id: 4111, power: 20 }, { id: 4112, power: 30 }]);
    const t3 = heroEnv(twelve);
    const d3 = heroDeps(t3, fixedQueue(6));
    t3.QG._reset();
    t3.QG.setDeps(d3.deps);
    t3.QG.start(d3.deps);
    for (let i = 0; i < 8; i++) qgStep(t3, d3.deps, i);
    eq(d3.setouts.length, 4, 'QG9-5j remain=6 → 官方 4 队上限仍然生效（只发 4 队）');
    eq(d3.searched.join(','), 'FOOD,WOOD,WATER,IRON', 'QG9-5k 四类资源轮换回归（FOOD→WOOD→WATER→IRON）');
    eq(new Set(allHeroesOf(d3.setouts)).size, 12, 'QG9-5l 4 队 12 名武将互不重叠');
    eq(t3.QG.state().lastCode, 'E_ALL_GATHERING', 'QG9-5m 到 4 队仍是正常完结 E_ALL_GATHERING');
  }

  // ---- ⑥ 发包失败/被拒：不入预留（武将可复用、兵不扣），不影响后续（按 reject 冷却走下一类型）----
  {
    const t = heroEnv(nineHeroes());
    let fail = true;
    const { deps, setouts } = heroDeps(t, {
      sendSetout: (target, soldiers, heroes) => {
        if (fail) return { ok: false, err: 'setout-rejected' };
        setouts.push({ x: target.x, y: target.y, heroes: (heroes || []).slice(), soldiers: soldiers });
        return { ok: true };
      }
    });
    t.QG._reset();
    t.QG.setDeps(deps);
    t.QG.start(deps);
    qgStep(t, deps, 0);
    eq(t.QG.state().sent, 0, 'QG9-6a 发包失败不计入 sent');
    eq(t.QG.state().lastCode, 'E_SETOUT_REJECTED', 'QG9-6b 进 QP-08 冷却（E_SETOUT_REJECTED）');
    eq(t.QG.state().sentHeroIds.length, 0, 'QG9-6c 失败那次不把武将记进预留（sentHeroIds 空）');
    eq(JSON.stringify(t.QG.state().sentSoldiersByMeta), '{}', 'QG9-6d 失败那次不扣兵（sentSoldiersByMeta 空）');
    ok(t.QG._heroExcludeIdsOf().indexOf('4101') === -1, 'QG9-6e 失败那次的武将仍在可用池里（排除集不含 4101）',
      t.QG._heroExcludeIdsOf());
    // 冷却结束 → 从下一个资源类型 WOOD 继续，且仍能用 4101-4103（失败没占用）
    t.QG.state().cooldownUntil = Date.now() - 1;
    fail = false;
    t.QG.tick(deps);
    eq(t.QG.state().resType, 'WOOD', 'QG9-6f 冷却后走下一个资源类型 WOOD');
    t.QG.onSearchResult([{ x: 30, y: 40, nodeId: 930010 }], deps);
    eq(setouts.length, 1, 'QG9-6g 冷却后正常发出一队');
    eq(setouts[0].heroes.join(','), '4101,4102,4103', 'QG9-6h 失败那次的 3 名武将仍是最强可用（没被误占）');
    eq(t.QG.state().sentHeroIds.join(','), '4101,4102,4103', 'QG9-6i 成功后才入账 sentHeroIds');
    t.QG.stop('', deps);
    // sendSetout 抛错同样不入账（不抛到调用方）
    const t2 = heroEnv(nineHeroes());
    const d2 = heroDeps(t2, {
      sendSetout: () => { throw new Error('boom'); }
    });
    t2.QG._reset();
    t2.QG.setDeps(d2.deps);
    t2.QG.start(d2.deps);
    let threw = null;
    try { qgStep(t2, d2.deps, 0); } catch (e) { threw = e; }
    eq(threw, null, 'QG9-6j sendSetout 抛错不冒出（异常被吞）');
    eq(t2.QG.state().sent, 0, 'QG9-6k 抛错那次不计入 sent');
    eq(t2.QG.state().sentHeroIds.length, 0, 'QG9-6l 抛错那次不占武将');
    t2.QG.stop('', d2.deps);
  }
}

console.log('\n=== QG10: 官方 getResCollectDefaultAllocation / getSoldierFormation（容量上限 + 等级运力 + 不跨级摊派）===');
{
  // 官方 sendMarchMsg 的三样输入（真机）：
  //   · capacity（总兵量上限）= initialTroopCapacity + getHeroSoldierCapacity(heroes) * (1+ratio)
  //   · 城内兵 = getSoldierData(false, AUTORECOMMEDSETOUT)：Map(soldierMetaId → {count, lv})
  //   · CfgSoldier[era === 兵等级].carry = 该级单兵运力
  // 旧实现把「可用兵总数」当无上限、把全部兵压成 0 级、运力一律按 1 → 日志出现
  // soldierTotal 1173481 ≫ capacity 149410，游戏回「没足够的队伍」。这里按官方口径逐条验。
  function cfgSoldierRows(carryByEra) {
    return Object.keys(carryByEra).map((era) => ({ id: Number(era), era: Number(era), carry: carryByEra[era] }));
  }
  function realEnv(o0) {
    const o = o0 || {};
    const env = makeGameEnv();
    env.win.sg.PsSearchType = Object.assign({}, env.win.sg.PsSearchType, { New_Res: 5 });
    env.win.sg.PsArmyType = Object.assign({}, env.win.sg.PsArmyType, { GATHER_NEW_RES: 35 });
    env.win.sg.PsMapNodeType = Object.assign({}, env.win.sg.PsMapNodeType, { NEW_RES: 15 });
    // 城内兵：Map(soldierMetaId → {soldierMetaId, count, lv})，每条带自己的兵等级。
    const soldierMap = new Map();
    Object.keys(o.soldiers || {}).forEach((id) => {
      const s = o.soldiers[id] || {};
      soldierMap.set(String(id), { soldierMetaId: Number(id), count: s.count, lv: s.lv });
    });
    env.win.cc.CommonData.instance.citySoldiersData = soldierMap;
    const origCfg = env.win.cc.ConfigUtils;
    const rowsCfg = cfgSoldierRows(o.carryByEra || { 1: 10, 2: 40, 3: 100, 4: 250 });
    env.win.cc.ConfigUtils = {
      GetRawConfigById(table, id) {
        if (/NewResRefresh/i.test(String(table))) return { id: String(id), type: 3 };
        if (/ResInfo/i.test(String(table))) return { id: String(id), resCarry: 8.4 };
        return origCfg.GetRawConfigById(table, id);
      },
      GetCfgRawList(table) {
        if (/Soldier/i.test(String(table))) return rowsCfg;
        return origCfg.GetCfgRawList ? origCfg.GetCfgRawList(table) : [];
      }
    };
    env.win.cc.SLGUIUtils = { getMarchQueueNumData() { return { maxNum: 6 }; }, curMarchNum: 0 };
    const heroCount = o.heroCount === undefined ? 12 : o.heroCount;
    const heroes = [];
    for (let i = 1; i <= heroCount; i++) heroes.push({ id: 4100 + i, heroStates: 0 });
    env.win.ME = { heroSystem: { getAllHasHero() { return heroes; } } };
    const ctx = bootHelper(env);
    ctx.runtime.config.quickGather = {
      resLevel: 3, unMinedOnly: true, resOrder: ORDER, maxPerRun: null,
      pollMs: 3000, searchGapMs: 0, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000
    };
    return { env, ctx, QG: ctx.h.QuickGather, SS: ctx.h.SearchSession, soldierMap };
  }
  // 最近一个 CgArmySetout(411) 带的 soldiers（包没发出时返回 {}，让断言继续跑完）。
  function sentSoldiersOf(env) {
    const p = env.sentPackets.filter((x) => x.key === 411).pop();
    return (p && p.pkt && p.pkt.soldiers) || {};
  }
  // 点一次卡片「开始采集」：把 66 的真实 qgDeps() 装进 18（cityByLevel / citySoldierRows / pickHeroes / sendSetout）。
  function withReal66Deps(t) {
    const toggle = findByAttr('data-sgbh-quick-gather-toggle').pop();
    ok(!!toggle, 'QG10-0a 找到一键采集 -toggle（真实 66 qgDeps 入口）');
    toggle.click();
    return toggle;
  }

  // ---- ① 容量是硬上限：旧日志场景（城内兵 1173481 / capacity 149410 / targetCarry 8.4M）----
  {
    const t = realEnv({
      soldiers: { '11011': { count: 200000, lv: 1 }, '11012': { count: 200000, lv: 1 },
        '11021': { count: 350000, lv: 2 }, '11031': { count: 250000, lv: 3 }, '11041': { count: 173481, lv: 4 } },
      carryByEra: { 1: 10, 2: 40, 3: 100, 4: 250 }
    });
    t.ctx.h.SearchSession.rallyFormationCapacityExport = () => ({
      cap: 149410, via: 'test-cap(QG10)',
      parts: { initialTroopCapacity: 149410, heroSoldierCapacity: 0, troopUnitCapacityAddRatio: 0 }
    });
    withReal66Deps(t);
    t.ctx.clearLogs();
    const r = t.QG.sendMarchMsg(10, 20, 8400000, { resType: 'FOOD', resCarry: 8.4, resReversed: 1000000, metaId: '' });
    ok(r && r.ok, 'QG10-1a 真实 66 qgDeps 下发出一队 CgArmySetout');
    const pkt = t.env.sentPackets.filter((p) => p.key === 411).pop();
    const sent = (pkt && pkt.pkt && pkt.pkt.soldiers) || {};
    const sentTotal = Object.values(sent).reduce((a, b) => a + b, 0);
    eq(sentTotal, 149410, 'QG10-1b 派出的兵数 = capacity(149410)（旧实现是 1173481：远超容量）');
    ok(sentTotal <= 149410, 'QG10-1c 总兵数 ≤ capacity');
    const lf = ((t.ctx.findLogs('quickgather/alloc').filter((l) => l.msg === 'quick gather allocated').pop() || {}).fields) || {};
    eq(lf.capacity, 149410, 'QG10-1d alloc 日志带 capacity=149410');
    eq(lf.soldierTotal, 149410, 'QG10-1e alloc 日志 soldierTotal=149410（实际派出总兵，不超容量）');
    eq(lf.capacityOverSoldiers, false, 'QG10-1f alloc 日志 capacityOverSoldiers=false（没超容）');
    eq(lf.carryTarget, 8400000, 'QG10-1g alloc 日志 carryTarget=8400000（目标携带量）');
    ok(lf.carryGot >= 8400000 && lf.carryGot < 8400000 + 250,
      'QG10-1h alloc 日志 carryGot 用真运力算（约等于目标 8.4M，不是 149410=按 carry 1 算的）', lf.carryGot);
    ok(!!lf.allocationByLv && lf.allocationByLv['2'] > 0 && lf.allocationByLv['3'] > 0,
      'QG10-1i alloc 日志带 allocationByLv（按兵等级的分配，样例）', lf.allocationByLv);
    ok(/asc-swap/.test(String(lf.allocationVia)), 'QG10-1j 分配走官方反向补 + 换兵分支（asc-swap）', lf.allocationVia);
    eq(lf.allocationTotal, 149410, 'QG10-1k alloc 日志 allocationTotal=149410');
    ok(/Soldier/.test(String(lf.carryVia)) || String(lf.carryVia).length > 0, 'QG10-1l alloc 日志带 carryVia（CfgSoldier 运力来源）', lf.carryVia);
    const sl = ((t.ctx.findLogs('quickgather/send').filter((l) => l.msg === 'quick gather setout').pop() || {}).fields) || {};
    eq(sl.capacity, 149410, 'QG10-1m send 日志带 capacity=149410');
    eq(sl.soldierTotal, 149410, 'QG10-1n send 日志带 soldierTotal=149410');
    eq(sl.carryTarget, 8400000, 'QG10-1o send 日志带 carryTarget=8400000');
    ok(sl.carryGot >= 8400000, 'QG10-1p send 日志带 carryGot（≈ 目标运力，不是按 carry 1 算的）', sl.carryGot);
    ok(!!sl.allocationByLv && sl.allocationByLv['3'] > 0, 'QG10-1q send 日志带 allocationByLv', sl.allocationByLv);

    // 连续第 2 队：服务端没扣（城内兵还是 1173481）→ 净额扣掉已派的 149410，照样不超过容量
    t.ctx.clearLogs();
    const r2 = t.QG.sendMarchMsg(11, 21, 8400000, { resType: 'FOOD', resCarry: 8.4, resReversed: 1000000, metaId: '' });
    ok(r2 && r2.ok, 'QG10-2a 第 2 队也能发出');
    const lf2 = ((t.ctx.findLogs('quickgather/alloc').filter((l) => l.msg === 'quick gather allocated').pop() || {}).fields) || {};
    eq(lf2.soldierTotal, 149410, 'QG10-2b 第 2 队照样装到容量上限 149410');
    eq(lf2.soldiersReservedPending, 149410, 'QG10-2c 第 2 队净额扣掉第 1 队未反映的 149410');
    eq(lf2.soldiersNetTotal, 1173481 - 149410, 'QG10-2d 第 2 队净额 = 城内兵总数 - 已派 149410');
    const cum = Object.values(t.QG.state().sentSoldiersByMeta).reduce((a, b) => a + b, 0);
    eq(cum, 149410 * 2, 'QG10-2e 已派兵按兵种累加 = 两队的 149410×2');
  }

  // ---- ② 容量足够 + 总运力 ≤ targetCarry → 官方首分支：全带上 ----
  {
    const t = realEnv({
      soldiers: { '11011': { count: 600, lv: 1 }, '11021': { count: 400, lv: 2 } },
      carryByEra: { 1: 10, 2: 10 }
    });
    t.ctx.h.SearchSession.rallyFormationCapacityExport = () => ({
      cap: 5000, via: 'test-cap(QG10-2)', parts: { initialTroopCapacity: 5000, heroSoldierCapacity: 0, troopUnitCapacityAddRatio: 0 }
    });
    withReal66Deps(t);
    t.ctx.clearLogs();
    // 总运力 = 1000 * 10 = 10000 ≤ targetCarry 8400000 → 首分支把两个等级的兵全带上
    const r = t.QG.sendMarchMsg(10, 20, 8400000, { resType: 'FOOD', resCarry: 8.4, resReversed: 1000000, metaId: '' });
    ok(r && r.ok, 'QG10-3a 容量富余时发出');
    const pkt = t.env.sentPackets.filter((p) => p.key === 411).pop();
    const sent = (pkt && pkt.pkt && pkt.pkt.soldiers) || {};
    eq(Object.values(sent).reduce((a, b) => a + b, 0), 1000, 'QG10-3b 总运力 ≤ 目标携带量 → 全部 1000 兵都带上（官方首分支）');
    eq(sent['11011'], 600, 'QG10-3c lv1 的兵 600 全带');
    eq(sent['11021'], 400, 'QG10-3d lv2 的兵 400 全带');
    const lf = ((t.ctx.findLogs('quickgather/alloc').filter((l) => l.msg === 'quick gather allocated').pop() || {}).fields) || {};
    ok(/desc-capacity/.test(String(lf.allocationVia)), 'QG10-3e 首分支 via=desc-capacity', lf.allocationVia);
    eq(lf.carryGot, 10000, 'QG10-3f carryGot = 1000×10（用 CfgSoldier.carry 算，不是按 1 算的 1000）');
    // 容量不足时（cap=300）→ 只带 300，且优先高运力（这里同级 carry 相同，按数量顺序）
    t.ctx.h.SearchSession.rallyFormationCapacityExport = () => ({
      cap: 300, via: 'test-cap(QG10-2b)', parts: { initialTroopCapacity: 300, heroSoldierCapacity: 0, troopUnitCapacityAddRatio: 0 }
    });
    t.QG._reset();
    withReal66Deps(t);
    t.ctx.clearLogs();
    t.QG.sendMarchMsg(12, 22, 8400000, { resType: 'FOOD', resCarry: 8.4, resReversed: 1000000, metaId: '' });
    const pkt2 = t.env.sentPackets.filter((p) => p.key === 411).pop();
    const sent2 = (pkt2 && pkt2.pkt && pkt2.pkt.soldiers) || {};
    eq(Object.values(sent2).reduce((a, b) => a + b, 0), 300, 'QG10-3g 容量只有 300 → 只带 300 兵（旧的「全带」会带 1000）');
  }

  // ---- ③ 反向补分支（asc-fill）：容量富余但总运力超目标 → 从低运力起补，刚好到目标 ----
  {
    const t = realEnv({ soldiers: { '11011': { count: 1, lv: 1 } }, carryByEra: { 1: 10, 2: 100 } });
    const a = t.SS._rallyResCollectAllocationOf(25, 1000, { '1': 10, '2': 10 });
    eq(a.via, 'asc-fill', 'QG10-4a 总运力超目标 → 走官方第二段（升序补到目标）asc-fill');
    eq(a.total, 3, 'QG10-4b 只带 3 个 lv1 兵（运力 30 ≥ 目标 25），不是 10 个 lv2 兵（1000）');
    eq(a.carryGot, 30, 'QG10-4c carryGot=30（10×3）');
    ok(a.total <= 1000, 'QG10-4d 总兵数 ≤ capacity');

    // ---- ④ 换兵分支（asc-swap）：容量用尽仍不够目标 → 低运力换高运力补运力差 ----
    const b = t.SS._rallyResCollectAllocationOf(60, 3, { '1': 3, '2': 1 });
    eq(b.via, 'asc-swap', 'QG10-5a 容量用尽且运力不足 → 走官方换兵分支 asc-swap');
    eq(b.total, 3, 'QG10-5b 换兵不改兵数（仍 3 = capacity）');
    eq(b.map['1'], 2, 'QG10-5c 换成 2 个 lv1 兵');
    eq(b.map['2'], 1, 'QG10-5d 换上 1 个 lv2 兵（carry 100）');
    eq(b.carryGot, 120, 'QG10-5e 换兵后总运力 2×10 + 1×100 = 120（≥ 目标 60）');
  }

  // ---- ⑤ 运力读不到就不给该等级（绝不默认 carry=1）；capacity 读不到直接空分配 ----
  {
    const t = realEnv({ soldiers: { '11011': { count: 1, lv: 1 } }, carryByEra: { 1: 10 } });
    const a = t.SS._rallyResCollectAllocationOf(8400000, 1000, { '1': 100, '2': 100 });
    eq(a.total, 100, 'QG10-6a 只有 lv1 有 CfgSoldier 行 → 只带 lv1 的 100 兵（lv2 无 carry → 不给）');
    eq(a.map['2'], undefined, 'QG10-6b lv2 没被分配（不默认 carry=1 硬塞）');
    ok(Array.isArray(a.dropped) && a.dropped.some((x) => x.level === 2 && x.reason === 'no-carry'),
      'QG10-6c 诊断记下 lv2 因 no-carry 被丢', a.dropped);
    eq(a.carryGot, 1000, 'QG10-6d carryGot=100×10');
    const none = t.SS._rallyResCollectAllocationOf(8400000, 1000, { '7': 100, '8': 100 });
    eq(none.total, 0, 'QG10-6e 全部等级都没有 carry 行 → 一个兵都不给');
    eq(none.via, 'no-rows', 'QG10-6f via=no-rows（诊断）');
    // capacity 不可读 / <= 0 → 空分配（绝不拿「可用兵全带上」当无限容量）
    const capNull = t.SS._rallyResCollectAllocationOf(8400000, null, { '1': 100 });
    eq(capNull.total, 0, 'QG10-6g capacity=null → 空分配');
    eq(capNull.via, 'capacity-unknown', 'QG10-6h via=capacity-unknown');
    eq(capNull.capacity, null, 'QG10-6i capacity 字段保持 null');
    eq(t.SS._rallyResCollectAllocationOf(8400000, 0, { '1': 100 }).total, 0, 'QG10-6j capacity=0 → 空分配');
    eq(t.SS._rallyResCollectAllocationOf(0, 1000, { '1': 100 }).total, 0, 'QG10-6k targetCarry<=0 → 空分配');
  }

  // ---- ⑥ 城内兵按等级汇总：用每条 SoldierData 自己的 lv（不是全压成 0）----
  {
    const t = realEnv({
      soldiers: { '11011': { count: 400, lv: 1 }, '11012': { count: 100, lv: 1 },
        '11021': { count: 350, lv: 2 }, '11031': { count: 250, lv: 3 }, '11041': { count: 173481, lv: 4 } }
    });
    const byLv = t.SS._rallyCitySoldiersByLevelOf();
    eq(byLv.total, 400 + 100 + 350 + 250 + 173481, 'QG10-7a total = 各兵种之和 174581');
    eq(byLv.byLevel['1'], 500, 'QG10-7b lv1 汇总 400+100=500（同一等级多兵种合并）');
    eq(byLv.byLevel['2'], 350, 'QG10-7c lv2=350');
    eq(byLv.byLevel['3'], 250, 'QG10-7d lv3=250');
    eq(byLv.byLevel['4'], 173481, 'QG10-7e lv4=173481');
    eq(byLv.byLevel['0'], undefined, 'QG10-7f 没有任何兵被压成 0 级（旧实现 byLevel[0]=174581）');
    ok(/SoldierData\.lv/.test(String(byLv.lvSource)), 'QG10-7g lvSource 标出等级来源=SoldierData.lv', byLv.lvSource);
    // 66 的 citySoldierRows 也必须带真实 lv（否则 18 的等级表全是 0 级、分配直接空）
    const toggle = withReal66Deps(t);
    ok(!!toggle, 'QG10-7h 66 卡片已渲染');
    t.ctx.h.SearchSession.rallyFormationCapacityExport = () => ({
      cap: 500, via: 'test-cap(QG10-7)', parts: { initialTroopCapacity: 500, heroSoldierCapacity: 0, troopUnitCapacityAddRatio: 0 }
    });
    const r7 = t.QG.sendMarchMsg(10, 20, 8400000, { resType: 'FOOD', resCarry: 8.4, resReversed: 1000000, metaId: '' });
    ok(r7 && r7.ok, 'QG10-7i 66 的 citySoldierRows/cityByLevel 带真实等级 → 能算出分配并发出去');
    const la = t.QG.state().lastAlloc || {};
    eq(la.capacity, 500, 'QG10-7j lastAlloc 记下 capacity=500');
    ok(la.allocationByLv && Object.keys(la.allocationByLv).every((k) => k !== '0'),
      'QG10-7k lastAlloc 的 allocationByLv 用的是真实兵等级（没有 0 级）', la.allocationByLv);
  }

  // ---- ⑦ getSoldierFormation：只发给同等级的兵种、不超各兵种可用量、不跨等级 ----
  {
    const t = realEnv({ soldiers: { '11011': { count: 1, lv: 1 } }, carryByEra: { 1: 10 } });
    const rows = {
      '11011': { lv: 1, count: 100 },
      '11012': { lv: 1, count: 50 },
      '11013': { lv: 1, count: 10 },
      '11021': { lv: 2, count: 30 },
      '11031': { lv: 3, count: 200 }
    };
    const f = t.SS._rallySoldierFormationOf({ '1': 120, '2': 100, '4': 5 }, rows);
    eq(Object.values(f).reduce((a, b) => a + b, 0), 150, 'QG10-8a lv1 摊满 120 + lv2 只有 30（不超可用）→ 150');
    eq(f['11011'], 60, 'QG10-8b lv1 里最富余的 11011 拿到 60（均分后继续补余量）');
    eq(f['11012'], 50, 'QG10-8c 11012 拿满自己的 50（不超可用量）');
    eq(f['11013'], 10, 'QG10-8d 11013 拿满自己的 10');
    eq(f['11021'], 30, 'QG10-8e lv2 只有 30 个可用兵 → 只发 30（额度 100 但兵不够）');
    eq(f['11031'], undefined, 'QG10-8f lv3 没分配额度 → 一个都不发（不把别的等级的兵发出去）');
    ok(Object.keys(f).every((k) => rows[k] && f[k] <= rows[k].count), 'QG10-8g 每个兵种都不超过自己的可用 count', f);
    ok(!Object.keys(f).some((k) => k === '11021' ? false : k === '11031'), 'QG10-8h 不跨等级：lv3 的 11031 从未出现');
    // 分配里有 lv4 但没有 lv4 的兵 → 不发别的等级顶替
    ok(Object.keys(f).every((k) => String(k).indexOf('1101') === 0 ? true : k === '11021'), 'QG10-8i 结果只含 lv1/lv2 的兵种');
    // 没有 lv 字段的老数据按 0 级兜底
    const f0 = t.SS._rallySoldierFormationOf({ '0': 7, '1': 9 }, { '99': { count: 20 }, '11011': { lv: 1, count: 20 } });
    eq(f0['99'], 7, 'QG10-8j 读不到 lv 的兵种按 0 级兜底（分到 lv0 的 7）');
    eq(f0['11011'], 9, 'QG10-8h lv1 的 9 个只给 lv1 的 11011');
    eq(Object.values(f0).reduce((a, b) => a + b, 0), 16, 'QG10-8i 总数 7 + 9 = 16');
  }

  // ---- ⑧ 连续多队：净额按真实分配扣减，兵不够就停（不发）----
  {
    const t = realEnv({
      soldiers: { '11011': { count: 600, lv: 1 }, '11021': { count: 400, lv: 2 } },
      carryByEra: { 1: 10, 2: 40 }
    });
    t.ctx.h.SearchSession.rallyFormationCapacityExport = () => ({
      cap: 400, via: 'test-cap(QG10-9)', parts: { initialTroopCapacity: 400, heroSoldierCapacity: 0, troopUnitCapacityAddRatio: 0 }
    });
    withReal66Deps(t);
    t.ctx.clearLogs();
    // 第 1 队：容量 400，lv2 运力高 → 先装 lv2 的 400
    const r1 = t.QG.sendMarchMsg(10, 20, 8400000, { resType: 'FOOD', resCarry: 8.4, resReversed: 1000000, metaId: '' });
    ok(r1 && r1.ok, 'QG10-9a 第 1 队发出');
    const p1 = sentSoldiersOf(t.env);
    eq(JSON.stringify(p1), JSON.stringify({ '11021': 400 }), 'QG10-9b 第 1 队按运力先带 lv2 的 400（carry 40 > 10）');
    // 第 2 队：城内兵状态未更新（还是 600/400）→ 净额只剩 lv1 600
    const r2 = t.QG.sendMarchMsg(11, 21, 8400000, { resType: 'WOOD', resCarry: 8.4, resReversed: 1000000, metaId: '' });
    ok(r2 && r2.ok, 'QG10-9c 第 2 队发出（城内兵没更新也不重复用）');
    const p2 = sentSoldiersOf(t.env);
    eq(JSON.stringify(p2), JSON.stringify({ '11011': 400 }), 'QG10-9d 第 2 队只用 lv1 的 400（lv2 已派完）');
    // 第 3 队：净额只剩 lv1 的 200 → 只发 200
    const r3 = t.QG.sendMarchMsg(12, 22, 8400000, { resType: 'WATER', resCarry: 8.4, resReversed: 1000000, metaId: '' });
    ok(r3 && r3.ok, 'QG10-9e 第 3 队发出');
    const p3 = sentSoldiersOf(t.env);
    eq(JSON.stringify(p3), JSON.stringify({ '11011': 200 }), 'QG10-9f 第 3 队只带剩余的 200（容量 400 但兵只剩 200）');
    // 第 4 队：没兵了 → E_NO_SOLDIER、不发包
    const nBefore = t.env.sentPackets.filter((p) => p.key === 411).length;
    t.ctx.clearLogs();
    const r4 = t.QG.sendMarchMsg(13, 23, 8400000, { resType: 'IRON', resCarry: 8.4, resReversed: 1000000, metaId: '' });
    eq(t.env.sentPackets.filter((p) => p.key === 411).length, nBefore, 'QG10-9g 兵用尽 → 不发 CgArmySetout');
    eq(r4 && r4.reason, 'E_NO_SOLDIER', 'QG10-9h 兵用尽 → E_NO_SOLDIER');
    const lf4 = ((t.ctx.findLogs('quickgather/alloc').filter((l) => l.msg === 'quick gather allocated').pop() || {}).fields) || {};
    eq(lf4.soldierTotal, 0, 'QG10-9i 兵用尽那次的 alloc 日志 soldierTotal=0');
    ok(/official-alloc-empty|no-rows/.test(String(lf4.via)), 'QG10-9j via 说明空分配的原因', lf4.via);
    eq(JSON.stringify(t.QG.state().sentSoldiersByMeta), JSON.stringify({ '11011': 600, '11021': 400 }),
      'QG10-9k 三队共派出 lv1 600 + lv2 400（按兵种入账合计 = 城内兵总量）');
  }

  // ---- ⑨ capacity 读不到 → 不发并停（不再拿「可用兵全带上」当无限容量）----
  {
    const t = realEnv({ soldiers: { '11011': { count: 5000, lv: 1 } }, carryByEra: { 1: 10 } });
    t.ctx.h.SearchSession.rallyFormationCapacityExport = () => ({ cap: null, via: 'incomplete', parts: null });
    withReal66Deps(t);
    t.ctx.clearLogs();
    const r = t.QG.sendMarchMsg(10, 20, 8400000, { resType: 'FOOD', resCarry: 8.4, resReversed: 1000000, metaId: '' });
    eq(t.env.sentPackets.filter((p) => p.key === 411).length, 0, 'QG10-10a capacity 读不到 → 一个 CgArmySetout 都不发');
    eq(r && r.reason, 'E_NO_SOLDIER', 'QG10-10b capacity 读不到 → 停（E_NO_SOLDIER）');
    const lf = ((t.ctx.findLogs('quickgather/alloc').filter((l) => l.msg === 'quick gather allocated').pop() || {}).fields) || {};
    eq(lf.capacity, null, 'QG10-10c alloc 日志 capacity=null');
    eq(lf.via, 'capacity-unknown', 'QG10-10d alloc 日志 via=capacity-unknown');
    eq(lf.capacityVia, 'incomplete', 'QG10-10e alloc 日志带 capacityVia=incomplete（诊断容量为什么读不到）');
    eq(lf.soldierTotal, 0, 'QG10-10f alloc 日志 soldierTotal=0（没有乱带兵）');
  }
}

console.log('\n=== C: 文案 ===');
ok(QG.textOf('E_QUEUE_FULL').length > 0, 'C1 错误码有中文文案');
eq(QG.textOf('UNKNOWN_CODE'), '', 'C2 未知码返回空文案');

console.log('\n----------------------------------------');
console.log('一键采集部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
