// 马车（caravan）：caravanId 实时路线缓存 / 金色 quality===5 筛选 / 地图清单筛选 / 直达动态坐标与越界拒绝
import { makeGameEnv, bootHelper } from './env.mjs';
import { findByAttr, clearCreated } from './harness.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }
function near(a, b, eps, name) { ok(typeof a === 'number' && Math.abs(a - b) <= eps, name + ' (|' + a + ' - ' + b + '| <= ' + eps + ')'); }

// ---------- DOM 工具 ----------
function walk(el, fn) { if (!el) return; fn(el); (el.children || []).forEach((c) => walk(c, fn)); }
function descendants(el) { const out = []; walk(el, (n) => { if (n !== el) out.push(n); }); return out; }
function attrOf(el, name) { return el && el.attrs && Object.prototype.hasOwnProperty.call(el.attrs, name) ? String(el.attrs[name]) : null; }
function selectProfile(ctx) {
  const profileSel = findByAttr('data-sgbh-profile-select')[0];
  if (profileSel) profileSel.value = '900001';
  ctx.h.UiPanel.refreshSettingsControls();
}

const NOW = 1700000000000;

// 可控时钟（Date.now + new Date() 都走这里）
function makeClock(startMs) {
  let t = startMs;
  class FakeDate extends Date {
    constructor(...args) { if (args.length === 0) super(t); else super(...args); }
    static now() { return t; }
  }
  return { FakeDate, advance(ms) { t += ms; }, set(ms) { t = ms; }, now() { return t; } };
}

// 真机口径的马车路线（PsMapArmy：只有 remainTime/totalTime，没有 endTime/startTime）
const ROUTE_ARMY = { startX: 10, startY: 10, endX: 30, endY: 30, remainTime: 100, totalTime: 200000 };
const CAR_ID = '3806900000352278';
const QUALITY_LANG = { '1': '普通', '2': '优秀', '3': '精良', '4': '史诗', '5': '金色' };

// ---------- 马车环境 ----------
function caravanEnv(opt) {
  const o = opt || {};
  const env = makeGameEnv();
  env.sg.CgCaravanTradeArmy = function CgCaravanTradeArmy() {};
  env.sg.CgAllianceCaravanTradeArmy = function CgAllianceCaravanTradeArmy() {};
  env.sg.CgTradeDetailInfo = function CgTradeDetailInfo() {};
  env.sg.GcCaravanTradeArmy = function GcCaravanTradeArmy() {};
  env.sg.GcAllianceCaravanTradeArmy = function GcAllianceCaravanTradeArmy() {};
  env.sg.GcTradeDetailInfo = function GcTradeDetailInfo() {};
  env.win.cc.Int64 = function Int64(v) { this.v = String(v); };
  env.MsgMgr.regMsgHandler = function () { return true; };
  env.win.cc.CommonData.instance.serverCurrTime = o.now === undefined ? NOW : o.now;
  env.win.cc.director = { getScene: () => ({ name: 'slg_worldmap' }) };
  const rows = o.qualityRows || { '115': 5, '114': 4, '113': 3, '112': 2, '111': 1 };
  const origGetRaw = env.win.cc.ConfigUtils.GetRawConfigById.bind(env.win.cc.ConfigUtils);
  env.win.cc.ConfigUtils.GetRawConfigById = (table, id) => {
    if (String(table) === 'CfgCaravanList') {
      const q = rows[String(id)];
      return (q === undefined) ? { id: String(id), quality: 5 } : { id: String(id), quality: q };
    }
    return origGetRaw(table, id);
  };
  env.win.cc.ConfigUtils.GetLangContent = (key) => {
    const m = /^caravan_Quality0(\d)$/.exec(String(key));
    if (!m) return key;
    return QUALITY_LANG[m[1]] || key;
  };
  const msgs = { guild_1: o.guild || [], world_1: o.world || [] };
  env.win.cc.ChatMgr = {
    getInstance() {
      return {
        messageCtrl: { getMessagesOfChannel: (cid) => msgs[cid] || [] },
        channelCtrl: {
          getAllChannels: () => [{ channelId: 'guild_1', channelType: 'Guild' }, { channelId: 'world_1', channelType: 'World' }],
          cvtChannelIdToChannel: (id) => (/guild/.test(String(id)) ? 'Guild' : 'World')
        }
      };
    }
  };
  const wagons = o.wagons || [];
  env.win.cc.DeliverGoodsSysManager = {
    instance: {
      otherWagonDatas: wagons,
      getOtherWagonDatas() { return wagons; },
      getAllianceWagonDatas() { return o.alliance === undefined ? null : o.alliance; },
      requestOtherGoodsWagonDatas() { return true; }
    }
  };
  return env;
}

// =====================================================================
console.log('\n=== C-A: 路线快照按 caravanId 存，remainTime 反推 endT / startT ===');
{
  const clock = makeClock(NOW);
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  const C = ctx.h.CaravanProto;

  // ① armyMarchOf：remainTime 反推 endT / startT
  const m = C._armyMarchOf(ROUTE_ARMY, ROUTE_ARMY);
  eq(m.endT, NOW + 100000, 'A1 remainTime*1000 → endT = nowServerMs + 100000');
  eq(m.totalT, 200000, 'A1 totalT = 200000');
  eq(m.startT, NOW - 100000, 'A1 startT = endT - totalT');
  ok(/remainTime/.test(String(m.src)), 'A1 src 标 remainTime（' + m.src + '）');

  // ratio 与真机日志同口径（1 - remainTime*1000/totalTime ≈ .9227）
  const armyReal = { startX: 0, startY: 0, endX: 100, endY: 100, remainTime: 180, totalTime: 2325545 };
  const gReal = C._armyCurrentGridOf(armyReal, armyReal);
  near(gReal.ratio, 1 - 180000 / 2325545, 1e-9, 'A1 ratio = 1 - remainTime*1000/totalTime');
  near(gReal.ratio, 0.922737448280785, 0.001, 'A1 与真机日志 computed ratio .9227 同口径');
  eq(gReal.via, 'interp+MapUtils', 'A1 真机口径 via=interp+MapUtils');

  // 常量：静态点 TTL / 路线宽限 / 路线最短 TTL
  eq(C._LOC.CACHE_TTL_MS, 20000, 'A1 _LOC.CACHE_TTL_MS=20000（无 route 静态点回退 TTL）');
  eq(C._LOC.ROUTE_END_GRACE_MS, 120000, 'A1 _LOC.ROUTE_END_GRACE_MS=120000（endT 锚点宽限）');
  eq(C._LOC.ROUTE_MIN_TTL_MS, 600000, 'A1 _LOC.ROUTE_MIN_TTL_MS=600000（路线最短 TTL）');
}

// =====================================================================
console.log('\n=== C-B: 回包存 route，随时间沿路线前进（10s / 60s / 到终点 / 过期删除） ===');
{
  const clock = makeClock(NOW);
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  const C = ctx.h.CaravanProto;

  env.state.nextReply = { caravanId: CAR_ID, status: 0, serverId: 38069, mapArmy: ROUTE_ARMY };
  const res = C._handleLocReply('personal', [1, 2, 3], 'GcCaravanTradeArmy');
  eq(res.caravanId, CAR_ID, 'B1 回包解析 caravanId');
  eq(res.keyedBy, 'caravanId', 'B1 日志标 keyedBy=caravanId');
  eq(res.routeSaved, true, 'B1 routeSaved=true');
  eq(res.routeEndT, NOW + 100000, 'B1 日志 routeEndT = now+remainTime');
  eq(res.routeTotalT, 200000, 'B1 日志 routeTotalT=200000');
  eq(res.routeRemainingSec, 100, 'B1 日志 routeRemainingSec=100');
  eq(res.computedX, 20, 'B1 positionAtReply x=20（ratio .5 起点 10→终点 30）');
  eq(res.computedY, 20, 'B1 positionAtReply y=20');
  near(res.ratio, 0.5, 1e-9, 'B1 ratio = 1 - 100*1000/200000 = .5');
  eq(res.moving, true, 'B1 moving=true（0<ratio<1）');
  ok(!!res.positionAtReply && res.positionAtReply.x === 20, 'B1 日志带 positionAtReply（回复瞬间坐标）');
  const ent = C._locState().cache[CAR_ID];
  ok(!!ent && !!ent.route, 'B1 缓存按 caravanId 存了 route 快照');
  eq(ent.keyedBy, 'caravanId', 'B1 缓存条目 keyedBy=caravanId');
  eq(typeof ent.route.endT, 'number', 'B1 route.endT 数值（endT 锚点）');

  // 隔 10s：沿路线前进（不是回复瞬间的 20,20）
  clock.set(NOW + 10000);
  env.win.cc.CommonData.instance.serverCurrTime = NOW + 10000;
  const g10 = C._locCacheGet(CAR_ID);
  ok(!!g10, 'B1 10s 后仍能读到位置');
  near(g10.ratio, 0.55, 1e-9, 'B1 10s 后 ratio=.55');
  eq(g10.x, 21, 'B1 10s 后 x=21（坐标随路线前进）');
  eq(g10.y, 21, 'B1 10s 后 y=21');
  eq(g10.isRoute, true, 'B1 命中路线（isRoute=true）');
  eq(g10.moving, true, 'B1 moving=true');
  eq(g10.keyedBy, 'caravanId', 'B1 命中按 caravanId');
  eq(g10.via, 'loc-query:interp+MapUtils', 'B1 via 保真（loc-query:interp+MapUtils）');

  // 隔 60s（远超旧 20s TTL）：位置继续前进，路线不丢
  clock.set(NOW + 60000);
  env.win.cc.CommonData.instance.serverCurrTime = NOW + 60000;
  const g60 = C._locCacheGet(CAR_ID);
  ok(!!g60, 'B1 60s 后路线仍有效（不因 20s 过期）');
  near(g60.ratio, 0.8, 1e-9, 'B1 60s 后 ratio=.8');
  eq(g60.x, 26, 'B1 60s 后 x=26');
  eq(g60.y, 26, 'B1 60s 后 y=26');

  // 到达终点：ratio=1，位置钉在终点（不丢）
  clock.set(NOW + 150000);
  env.win.cc.CommonData.instance.serverCurrTime = NOW + 150000;
  const gArr = C._locCacheGet(CAR_ID);
  ok(!!gArr, 'B1 过终点后仍能读到（endT + 120s 宽限）');
  eq(gArr.ratio, 1, 'B1 到终点 ratio 夹到 1');
  eq(gArr.x, 30, 'B1 到终点 x=30');
  eq(gArr.y, 30, 'B1 到终点 y=30');
  eq(gArr.moving, false, 'B1 到终点 moving=false');
  eq(gArr.routeRemainingSec, 0, 'B1 到终点 routeRemainingSec=0（不为负）');

  // 本地时间隔 11 分钟（>10min）但服务器时间还在路线窗口内 → 路线仍有效
  clock.set(NOW + 700000);
  ok(!!C._locCacheGet(CAR_ID), 'B1 本地 11 分钟后路线仍有效（服务器未超 endT+120s）');

  // 服务器也超出 endT+120s → 过期删除
  env.win.cc.CommonData.instance.serverCurrTime = NOW + 660000;
  eq(C._locCacheGet(CAR_ID), null, 'B1 过期后返回 null');
  eq(C._locState().cache[CAR_ID], undefined, 'B1 过期条目被删除');

  // 无 route 的静态点：短 TTL（20s）回退
  clock.set(NOW);
  env.win.cc.CommonData.instance.serverCurrTime = NOW;
  C._locCachePut('static-1', 5, 6, 'old-point', 0.3, 'personal');
  const s0 = C._locCacheGet('static-1');
  ok(!!s0 && s0.x === 5 && s0.y === 6, 'B1 无 route 静态点可读（x=5,y=6）');
  eq(s0.isRoute, false, 'B1 静态点 isRoute=false');
  eq(s0.moving, false, 'B1 静态点 moving=false');
  clock.set(NOW + 21000);
  eq(C._locCacheGet('static-1'), null, 'B1 静态点 20s TTL 后过期');
}

// =====================================================================
console.log('\n=== C-C: status!=0 清掉旧路线；wagon.mapArmy 也按 caravanId 存 route 并随时间前进 ===');
{
  const clock = makeClock(NOW);
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  const C = ctx.h.CaravanProto;

  env.state.nextReply = { caravanId: CAR_ID, status: 0, serverId: 38069, mapArmy: ROUTE_ARMY };
  C._handleLocReply('personal', [1], 'GcCaravanTradeArmy');
  ok(!!C._locState().cache[CAR_ID], 'C1 先存下路线');

  env.state.nextReply = { caravanId: CAR_ID, status: 1, serverId: 38069 };
  const res2 = C._handleLocReply('personal', [1], 'GcCaravanTradeArmy');
  eq(res2.routeCleared, true, 'C1 status=1 标 routeCleared=true');
  eq(res2.routeSaved, false, 'C1 status=1 routeSaved=false');
  eq(C._locState().cache[CAR_ID], undefined, 'C1 status!=0 时清掉该 caravanId 的旧路线');
  eq(C._locCacheGet(CAR_ID), null, 'C1 清掉后读不到位置');

  // 列表里带 mapArmy 的 wagon → 也按 caravanId 存 route
  const wagons = [{ id: CAR_ID, trade: { id: CAR_ID, metaId: 115, bePlunderCount: 0 }, mapArmy: ROUTE_ARMY, personalRobLimit: 2, personalRobCount: 0, armyType: '' }];
  const env2 = caravanEnv({ now: NOW, wagons });
  const ctx2 = bootHelper(env2, null, { Date: clock.FakeDate });
  const C2 = ctx2.h.CaravanProto;
  const rows = C2.protoCandidates('c-c1');
  const row = rows.filter((x) => String(x.caravanId) === CAR_ID)[0];
  ok(!!row, 'C1 mapArmy 候选行存在');
  eq(row.x, 20, 'C1 mapArmy 行 x 由 route 算出（ratio .5 → 20）');
  eq(row.y, 20, 'C1 mapArmy 行 y=20');
  ok(/wagon-mapArmy/.test(String(row.posVia)), 'C1 posVia 标 wagon-mapArmy（' + row.posVia + '）');
  eq(row.keyedBy, 'caravanId', 'C1 候选行标 keyedBy=caravanId');
  eq(row.moving, true, 'C1 候选行 moving=true');
  near(row.ratio, 0.5, 1e-9, 'C1 候选行 ratio=.5');
  ok(!!C2._locState().cache[CAR_ID].route, 'C1 wagon-mapArmy 也按 caravanId 存了 route');
  clock.set(NOW + 10000);
  env2.win.cc.CommonData.instance.serverCurrTime = NOW + 10000;
  const row2 = C2.protoCandidates('c-c1b').filter((x) => String(x.caravanId) === CAR_ID)[0];
  eq(row2.x, 21, 'C1 10s 后候选行坐标跟着路线前进（x=21）');
}

// =====================================================================
console.log('\n=== C-D: 聊天分享按 caravanId 合并（无 route → 坐标未知 + 只读查询；有 route → 动态覆盖） ===');
{
  const clock = makeClock(NOW);
  function cMsg() {
    return {
      gameType: 57, serverTime: Math.floor(NOW / 1000), senderName: '车队分享者',
      content: JSON.stringify({ title: '车队', quality: 3, gridX: 61, gridY: 62, caravanId: '5099', allianceId: '7777', metaId: '8801' })
    };
  }
  const env = caravanEnv({ now: NOW, guild: [cMsg()] });
  env.win.cc.AllianceData = { data: { allianceId: '9001', selfAllianceData: { id: '9001' } } };
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  const C = ctx.h.CaravanProto;

  env.sentPackets.length = 0;
  const rows = C.protoCandidates('c-d1');
  const chatRow = rows.filter((x) => String(x.caravanId) === '5099')[0];
  ok(!!chatRow, 'D1 聊天分享行并入候选（按 caravanId）');
  eq(chatRow.fromChat, true, 'D1 标 fromChat=true');
  eq(chatRow.x, null, 'D1 无 route → x 未知（不用分享时的旧坐标）');
  eq(chatRow.y, null, 'D1 无 route → y 未知');
  eq(chatRow.shareGridX, 61, 'D1 分享快照另存 shareGridX=61（不作实时位置）');
  eq(chatRow.shareGridY, 62, 'D1 分享快照另存 shareGridY=62');
  eq(chatRow.keyedBy, 'caravanId', 'D1 分享行 keyedBy=caravanId');
  const req = env.sentPackets.filter((p) => p.pkt && p.pkt.caravanId && String(p.pkt.caravanId.v) === '5099');
  ok(req.length >= 1, 'D1 无 route 的分享行按 caravanId 发了只读查询（' + env.sentPackets.length + ' 包）');
  eq(req[0] && req[0].key, 7033, 'D1 查询包 key=7033（CgCaravanTradeArmy）');
  ok(rows.every((r) => r && r.keyedBy === 'caravanId'), 'D1 全部候选统一 keyedBy=caravanId');
  ok(rows.every((r) => r.fromChat !== true || (r.x === null && r.y === null)), 'D1 聊天分享行无 route 时不算已知坐标');

  // 有 route 后：分享坐标被动态坐标覆盖
  C._locCachePutRoute('5099', { sx: 10, sy: 10, ex: 30, ey: 30, endT: NOW + 100000, totalT: 200000, startT: NOW - 100000, src: 'test' }, 'loc-query:interp+MapUtils', 'personal');
  const chatRow2 = C.protoCandidates('c-d2').filter((x) => String(x.caravanId) === '5099')[0];
  eq(chatRow2.x, 20, 'D1 有 route → x 用路线算出（20，不是分享的 61）');
  eq(chatRow2.y, 20, 'D1 有 route → y=20');
  eq(chatRow2.posKind, 'route', 'D1 有 route → posKind=route');
  eq(chatRow2.moving, true, 'D1 有 route → moving=true');
  eq(chatRow2.shareGridX, 61, 'D1 覆盖后仍留分享快照 shareGridX=61');
  eq(chatRow2.isRoute, true, 'D1 有 route → isRoute=true');

  // 时间推进后分享行坐标跟着走（每次重算，不是首次快照）
  clock.set(NOW + 60000);
  env.win.cc.CommonData.instance.serverCurrTime = NOW + 60000;
  const chatRow3 = C.protoCandidates('c-d3').filter((x) => String(x.caravanId) === '5099')[0];
  eq(chatRow3.x, 26, 'D1 60s 后分享行坐标跟着路线前进（x=26）');
  eq(chatRow3.y, 26, 'D1 60s 后 y=26');
}

// =====================================================================
console.log('\n=== C-E: 金色判定 —— quality === 5 才算金色（q4/q3 不是） ===');
{
  function wagon(id, metaId) {
    return { id: { valueOf: () => id }, mapArmy: { startX: 12, startY: 34, endX: 12, endY: 34, endTime: NOW + 60000, totalTime: 60000 }, trade: { metaId: { valueOf: () => Number(metaId) }, id: { valueOf: () => id }, bePlunderCount: 1 } };
  }
  const env = caravanEnv({
    now: NOW,
    wagons: [wagon('3806000000000115', 115), wagon('3806000000000114', 114), wagon('3806000000000113', 113), wagon('3806000000000112', 112), wagon('3806000000000111', 111)]
  });
  const ctx = bootHelper(env);
  const CP = ctx.h.CaravanProto;
  const PQ = ctx.h.PanelQueries;
  const raw = CP.protoCandidates('c-e1');
  eq(raw.length, 5, 'E1 protoCandidates 读到 5 条');
  const byMeta = {};
  raw.forEach((r) => { byMeta[String(r.metaId)] = r; });
  eq(byMeta['115'].quality, 5, 'E1 metaId 115 → quality 5');
  eq(byMeta['114'].quality, 4, 'E1 metaId 114 → quality 4（史诗，不是金色）');
  eq(byMeta['113'].quality, 3, 'E1 metaId 113 → quality 3');
  eq(byMeta['115'].legendary, true, 'E1 115 legendary=true');
  eq(byMeta['115'].gold, true, 'E1 115 gold=true');
  eq(byMeta['114'].legendary, false, 'E1 114 legendary=false（q>=4 不算金色）');
  eq(byMeta['114'].gold, false, 'E1 114 gold=false');
  eq(byMeta['113'].legendary, false, 'E1 113 legendary=false');
  ok(raw.every((r) => r.qualitySource === 'config'), 'E1 qualitySource=config（来自 CfgCaravanList）');
  eq(raw.filter((r) => r.legendary === true).length, 1, 'E1 legendaryCount=1（真实金色数）');
  eq(raw.filter((r) => r.gold === true).length, 1, 'E1 goldCount=1');
  ok(raw.every((r) => typeof r.quality === 'number'), 'E1 qualityKnownCount=5');
  const detSentE1 = Object.keys((CP._detailState() || {}).sentAt || {});
  eq(detSentE1.length, 1, 'E1 详情请求只发金色候选（1 条；非金色不请求详情）');
  ok(/115$/.test(detSentE1[0] || ''), 'E1 请求详情的就是 metaId 115 的金色马车', detSentE1);

  // 0.2.119 口径（用户：马车只要传奇）：computeCaravanTop5 只列 quality===5（proto 行还必须
  // legendary===true）—— 5 条候选里只留 1 条传奇；数量仍不设上限，排序 proto 优先 → quality 降序。
  const top = PQ.computeCaravanTop5(true);
  eq(top.length, 1, 'E1 只保留传奇：5 条候选里只列 1 条传奇（史诗/精良/优良/普通全不显示）');
  eq(top.map((t) => String(t.metaId)).join(','), '115', 'E1 留下的就是 metaId 115（quality===5）');
  eq(top.map((t) => t.quality).join(','), '5', 'E1 列出的 quality 全是 5');
  eq(String(top[0].metaId), '115', 'E1 首位是传奇（115）');
  eq(top[0].quality, 5, 'E1 候选 quality=5');
  eq(top[0].legendary, true, 'E1 传奇行带 legendary=true（proto 行两个字段一起认）');
  eq((top[0].labels || []).join(','), '金色', 'E1 proto labels 用配置品质名（金色）');
  eq(top[0].qualityLabel, '金色', 'E1 候选带 qualityLabel=金色');
  ok(top.every((t) => t.quality === 5), 'E1 清单只剩传奇：非传奇（4/3/2/1）一条都不在返回列表');
  ok(!top.some((t) => t.quality === 4 || t.quality === 3 || t.quality === 2 || t.quality === 1),
    'E1 史诗/精良/优良/普通都被过滤', top.map((t) => t.quality));
  const candTop = ctx.findLogs('caravan/candidates').pop();
  eq(candTop && candTop.fields.goldCount, 1, 'E1 日志 goldCount=1');
  eq(candTop && candTop.fields.total, 1, 'E1 日志 total = entries.length = 1（筛选后）');
  eq(candTop && candTop.fields.listed, 1, 'E1 日志 listed = 返回条数 = 1');
  eq(candTop && candTop.fields.limitedByTopN, false, 'E1 日志 limitedByTopN=false（不做数量截断）');
  eq(candTop && candTop.fields.topN, undefined, 'E1 日志不再输出 topN（无上限口径不误导）');
  eq(candTop && candTop.fields.legendaryOnly, true, 'E1 日志 legendaryOnly=true（口径写进日志）');
  eq(candTop && candTop.fields.minQuality, undefined, 'E1 日志不输出 minQuality（纯传奇口径）');
  eq(candTop && candTop.fields.discovered, 5, 'E1 日志 discovered=5（筛前发现 5 条）');
  eq(candTop && candTop.fields.filteredNonLegendary, 4, 'E1 日志 filteredNonLegendary=4（滤掉 4 条非传奇）');
  const mergeTop = ctx.findLogs('caravan/proto-merge').pop();
  eq(mergeTop && mergeTop.fields.protoKept, 1, 'E1 proto-merge protoKept=1（只留传奇）');
  eq(mergeTop && mergeTop.fields.totalMerged, 1, 'E1 proto-merge totalMerged=1（主值=筛选后）');
  eq(mergeTop && mergeTop.fields.discovered, 5, 'E1 proto-merge discovered=5');
  eq(mergeTop && mergeTop.fields.filteredNonLegendary, 4, 'E1 proto-merge filteredNonLegendary=4');
  // 品质分布诊断：筛选前先按来源计数，已知非传奇与「quality 读不到(0)」分开记。
  const dE1 = ((mergeTop.fields.qualityDistBySource || {}).protoList) || {};
  eq([dE1['5'], dE1['4'], dE1['3'], dE1['2'], dE1['1']].join('/'), '1/1/1/1/1', 'E1 proto-merge qualityDistBySource.protoList 按品质计数 5/4/3/2/1 各 1');
  eq(dE1.unknown || 0, 0, 'E1 proto-merge 分布无 unknown 桶（5 条品质都读到了）');
  eq(mergeTop && mergeTop.fields.qualityProbe, undefined, 'E1 proto-merge 不再输出 qualityProbe（探针已删）');
  ok(!!((candTop.fields.qualityDistBySource || {}).protoList), 'E1 candidates qualityDistBySource 带 protoList 分布');
  eq(ctx.findLogs('caravan/verify').length, 0, 'E1 不再输出 caravan/verify 日志（与 caravan/candidates 重复）');
  eq(ctx.runtime.boardCounts.caravanTotal, 1, 'E1 boardCounts.caravanTotal = 1（筛选后）');
  eq(ctx.runtime.candidatesStore.caravan.length, 1, 'E1 candidatesStore.caravan 也只存传奇 1 条');

  // isGoldCaravan：已知 quality 必须严格 === 5
  const S = ctx.h.SearchSession;
  eq(S.isGoldCaravan({ quality: 4, qualitySource: 'cargo' }), false, 'E1 isGoldCaravan(cargo q4)=false');
  eq(S.isGoldCaravan({ quality: 5, qualitySource: 'cargo' }), true, 'E1 isGoldCaravan(cargo q5)=true');
  eq(S.isGoldCaravan({ quality: 4, qualitySource: 'proto' }), false, 'E1 isGoldCaravan(proto q4)=false');
  eq(S.isGoldCaravan({ quality: 4 }), false, 'E1 isGoldCaravan(数字 4)=false');
  eq(S.isGoldCaravan({ quality: 5 }), true, 'E1 isGoldCaravan(数字 5)=true');
  eq(S.isGoldCaravan({ labels: ['金色'] }), true, 'E1 isGoldCaravan(纯文本 金色，quality 未知)=true');
  eq(S.isGoldCaravan({ labels: ['史诗'], quality: 0 }), false, 'E1 isGoldCaravan(纯文本 史诗)=false');
  eq(S.isGoldCaravan({ labels: ['紫色'], quality: 4 }), false, 'E1 isGoldCaravan(已知 q4 + 紫色)=false');
  eq(S.isGoldCaravan(null), false, 'E1 isGoldCaravan(null)=false');
}

// =====================================================================
console.log('\n=== C-E2: 12 条候选（1 金 4 紫 …）→ 只列传奇（1 条；非传奇全过滤），日志主值=筛选后 ===');
{
  function wagon(id, metaId) {
    return { id: { valueOf: () => id }, mapArmy: { startX: 12, startY: 34, endX: 12, endY: 34, endTime: NOW + 60000, totalTime: 60000 }, trade: { metaId: { valueOf: () => Number(metaId) }, id: { valueOf: () => id }, bePlunderCount: 1 } };
  }
  // 12 条：1 金(5) + 4 紫(4) + 3 蓝(3) + 2 绿(2) + 2 白(1)
  const QUALITIES = { '1121': 5, '1122': 4, '1123': 4, '1124': 4, '1125': 4, '1126': 3, '1127': 3, '1128': 3, '1129': 2, '1130': 2, '1131': 1, '1132': 1 };
  const wagons = Object.keys(QUALITIES).map((m, i) => wagon('380600000001' + String(1121 + i), m));
  const env = caravanEnv({ now: NOW, wagons, qualityRows: QUALITIES });
  const ctx = bootHelper(env);
  const CP = ctx.h.CaravanProto;
  const PQ = ctx.h.PanelQueries;
  const raw = CP.protoCandidates('c-e2');
  eq(raw.length, 12, 'E2-1 protoCandidates 读到 12 条候选');
  const top = PQ.computeCaravanTop5(true);
  eq(top.length, 1, 'E2-2 只要传奇：12 条候选里只返回 1 条（11 条非传奇过滤掉，数量仍不设上限）');
  eq(top.map((t) => t.quality).join(','), '5', 'E2-3 返回的 quality 只有 5');
  eq(top.filter((t) => t.quality === 5).length, 1, 'E2-4 返回里传奇 1 条');
  eq(top.filter((t) => t.quality === 4).length, 0, 'E2-5 史诗(4) 全部被过滤');
  eq(top.filter((t) => t.quality < 4).length, 0, 'E2-5b 精良/优良/普通 全部被过滤');
  ok(top.every((t) => t.qualitySource === 'proto'), 'E2-6 proto 条目优先于文本条目（qualitySource=proto）');
  ok(top.every((t) => t.legendary === true), 'E2-6b 每条都带 legendary=true（proto 行两个字段一起认）');
  eq(ctx.runtime.boardCounts.caravanTotal, 1, 'E2-7 boardCounts.caravanTotal = 1（筛选后）');
  eq(ctx.runtime.candidatesStore.caravan.length, 1, 'E2-8 候选缓存只存传奇 1 条');
  const log = ctx.findLogs('caravan/candidates').pop();
  eq(log && log.fields.goldCount, 1, 'E2-9 goldCount=1');
  eq(log && log.fields.total, 1, 'E2-10 日志 total=1（筛选后）');
  eq(log && log.fields.listed, 1, 'E2-10b 日志 listed=1（列出的条数与 total 相同）');
  eq(log && log.fields.limitedByTopN, false, 'E2-10c 日志 limitedByTopN=false');
  eq(log && log.fields.discovered, 12, 'E2-10d 日志 discovered=12（筛前发现量，只作诊断）');
  eq(log && log.fields.filteredNonLegendary, 11, 'E2-10e 日志 filteredNonLegendary=11');
  eq(log && log.fields.legendaryOnly, true, 'E2-10f 日志 legendaryOnly=true');
  eq(log && log.fields.minQuality, undefined, 'E2-10f2 日志不输出 minQuality');
  ok((log && log.fields.items || []).length === 1, 'E2-10g 日志 items 明细也是筛选后的 1 条', (log && log.fields.items || []).length);
  // 详情请求仍只对传奇（既有策略，不变）
  const detSentE2 = Object.keys((CP._detailState() || {}).sentAt || {});
  eq(detSentE2.length, 1, 'E2-11 详情请求仍只发传奇候选（1 条）');
  ok(/121$/.test(detSentE2[0] || ''), 'E2-12 请求详情的仍是那条传奇马车', detSentE2);
  // 旧存档里的 caravan.topN=5 一律忽略（env 的档案配置里就带着 topN: 5）
  eq(ctx.runtime.config.profiles['900001'].caravan.topN, 5, 'E2-13 旧存档仍带 caravan.topN=5（场景前提）');
  eq(top.length, 1, 'E2-14 旧配置 caravan.topN=5 不生效：返回的是筛选后的 1 条（不是 5 条）');
}

// =====================================================================
console.log('\n=== C-E2b: 多个传奇（8 条 > 旧 topN=5）全部显示不截断 ===');
{
  function wagon(id, metaId) {
    return { id: { valueOf: () => id }, mapArmy: { startX: 12, startY: 34, endX: 12, endY: 34, endTime: NOW + 60000, totalTime: 60000 }, trade: { metaId: { valueOf: () => Number(metaId) }, id: { valueOf: () => id }, bePlunderCount: 1 } };
  }
  const QUALITIES = {};
  for (let i = 0; i < 8; i++) QUALITIES[String(1141 + i)] = 5;      // 8 条传奇
  QUALITIES['1151'] = 4; QUALITIES['1152'] = 3; QUALITIES['1153'] = 0; // 混入史诗/精良/品质未知
  const wagons = Object.keys(QUALITIES).map((m, i) => wagon('380600000002' + String(1141 + i), m));
  const env = caravanEnv({ now: NOW, wagons, qualityRows: QUALITIES });
  const ctx = bootHelper(env);
  const PQ = ctx.h.PanelQueries;
  const top = PQ.computeCaravanTop5(true);
  eq(top.length, 8, 'E2b-1 8 条传奇全部返回（不设上限、不被旧 topN=5 截断）');
  ok(top.every((t) => t.quality === 5 && t.legendary === true), 'E2b-2 返回的 8 条都是传奇（q5 + legendary）');
  eq(ctx.runtime.boardCounts.caravanTotal, 8, 'E2b-3 boardCounts.caravanTotal=8');
  eq(ctx.runtime.candidatesStore.caravan.length, 8, 'E2b-4 candidatesStore.caravan 也是 8 条');
  const log = ctx.findLogs('caravan/candidates').pop();
  eq(log && log.fields.discovered, 11, 'E2b-5 discovered=11（8 传奇 + 史诗 + 精良 + 未知）');
  eq(log && log.fields.filteredNonLegendary, 3, 'E2b-6 filteredNonLegendary=3（4/3/0 各 1 条被过滤）');
  eq(log && log.fields.listed, 8, 'E2b-7 listed=8');
  eq(log && log.fields.goldCount, 8, 'E2b-8 goldCount=8');
  eq(ctx.findLogs('caravan/verify').length, 0, 'E2b-9 不再输出 caravan/verify 日志（与 caravan/candidates 重复）');
  eq((log.fields.items || []).length, 8, 'E2b-9b 日志 items 样例最多 8 条（1 条/条，不影响 listed=8）');
  const dE2b = (log.fields.qualityDistBySource || {}).protoList || {};
  eq([dE2b['5'], dE2b['4'], dE2b['3'], dE2b.unknown].join('/'), '8/1/1/1', 'E2b-10 分布含 unknown 桶（8 传奇 + 史诗 + 精良 + 未知）');
  eq([dE2b['4'], dE2b['3']].join('/'), '1/1', 'E2b-11 分布里史诗 4 与精良 3 各 1 条（已知非传奇）');

}

// =====================================================================
console.log('\n=== C-MULTI: 多条同 metaId 的传奇马车不合并（协议、场景、地图登记表） ===');
{
  function wagon(id, metaId) {
    return { id: { valueOf: () => id }, mapArmy: { startX: 12, startY: 34, endX: 12, endY: 34, endTime: NOW + 60000, totalTime: 60000 }, trade: { metaId: { valueOf: () => Number(metaId) }, id: { valueOf: () => id }, bePlunderCount: 1 } };
  }
  const QUALITIES = { '115': 5 };
  const pWagons = ['380700000001001', '380700000001002', '380700000001003'].map((id) => wagon(id, '115'));
  const pEnv = caravanEnv({ now: NOW, wagons: pWagons, qualityRows: QUALITIES });
  const pCtx = bootHelper(pEnv);
  const pTop = pCtx.h.PanelQueries.computeCaravanTop5(true);
  eq(pTop.length, 3, 'MULTI1 协议列表 3 条同 metaId 传奇全部保留（按 caravanId 区分）');
  eq(pTop.map((t) => String(t.caravanId)).sort().join(','), ['380700000001001', '380700000001002', '380700000001003'].sort().join(','),
    'MULTI2 3 条传奇 caravanId 各不相同');
  ok(pTop.every((t) => t.quality === 5 && t.legendary === true), 'MULTI3 全部 quality=5 / legendary=true');
  const pLog = pCtx.findLogs('caravan/candidates').pop();
  eq(pLog && pLog.fields.listed, 3, 'MULTI4 日志 listed=3（数量不限）');
  eq(pLog && pLog.fields.goldCount, 3, 'MULTI5 日志 goldCount=3');

  // 场景两个节点：同 metaId 115、不同 caravanId / 不同节点
  const sEnv = caravanEnv({ now: NOW, qualityRows: QUALITIES });
  sEnv.win.cc.Label = function Label() { };
  function mkNode(name, opt) {
    const o = opt || {};
    const node = {
      name: name, activeInHierarchy: true, children: [], parent: o.parent || null, _components: o.components || [],
      getComponent(t) { if (t === sEnv.win.cc.Label) return o.label ? { string: o.label } : null; return null; },
      getChildByName(n) { return (node.children || []).filter((c) => c.name === n)[0] || null; }
    };
    if (o.parent) o.parent.children.push(node);
    return node;
  }
  const scene = mkNode('slg_worldmap', {});
  sEnv.win.cc.director = { getScene: () => scene };
  const layer = mkNode('MapLayer', { parent: scene });
  mkNode('caravan_team_1', { parent: layer, label: '传奇', components: [{ marchData: { armyType: 'CARAVAN_TRADE', gridX: 101, gridY: 201, caravanPlunder: { trade: { id: 'scene-car-1', metaId: 115, bePlunderCount: 0 } } } }] });
  mkNode('caravan_team_2', { parent: layer, label: '传奇', components: [{ marchData: { armyType: 'CARAVAN_TRADE', gridX: 301, gridY: 401, caravanPlunder: { trade: { id: 'scene-car-2', metaId: 115, bePlunderCount: 0 } } } }] });
  const sCtx = bootHelper(sEnv);
  selectProfile(sCtx);
  sCtx.runtime.searchSession = null;
  sCtx.h.MapSampler.scanOnce();
  const regCars = [];
  sCtx.runtime.mapRegistry.forEach((v) => { if (v && v.type === 'caravan') regCars.push(v); });
  eq(regCars.length, 2, 'MULTI6 地图登记表 2 条同 metaId 传奇各自保留（不再按 metaId 合并）');
  eq(regCars.map((v) => String(v.instanceId)).sort().join(','), ['scene-car-1', 'scene-car-2'].sort().join(','),
    'MULTI7 地图登记表两条 instanceId 为真实 caravanId');
  const sTop = sCtx.h.PanelQueries.computeCaravanTop5(true);
  eq(sTop.length, 2, 'MULTI8 场景/清单 2 条同 metaId 传奇全部显示');
  eq(sTop.map((t) => String(t.caravanId)).sort().join(','), ['scene-car-1', 'scene-car-2'].sort().join(','),
    'MULTI9 清单两条 caravanId 各自保留');
  ok(sTop.every((t) => t.quality === 5 && t.legendary === true), 'MULTI10 场景传奇全部 quality=5');
}

// =====================================================================
console.log('\n=== C-ALLY: 同盟商队 alliancePlunder 是单个 struct，只产 1 条同盟条目 ===');
{
  // decode: GcCaravanPlunderList.alliancePlunder 是 [12, ut]（struct），不是数组；
  // 按对象字段枚举会把 roleInfo / items 之类的嵌套对象当成多辆商队（真机 7 条 unknown）。
  const allyBlob = {
    metaId: '9001',
    allianceId: 1486000000000084,
    bePlunderCount: 0,
    cdEndTime: 0,
    roleInfo: { allianceAliasName: '测试盟', name: '甲', head: 'h', headFrame: '', oServerId: 1 },
    items: { 0: { joinNum: 1 }, 1: { joinNum: 2 } }
  };
  const env = caravanEnv({ now: NOW, alliance: allyBlob, qualityRows: { '115': 5, '9001': 2 } });
  const ctx = bootHelper(env);
  const C = ctx.h.CaravanProto;
  const raw = C.protoCandidates('ally-test');
  const allyRows = raw.filter((r) => r && r.kind === 'alliance');
  eq(allyRows.length, 1, 'ALLY1 alliancePlunder 单个 struct 只产 1 条同盟条目（不按嵌套对象拆成多辆）');
  eq(allyRows[0] && allyRows[0].metaId, '9001', 'ALLY2 同盟条目 metaId=9001');
  eq(allyRows[0] && allyRows[0].quality, 2, 'ALLY3 同盟条目品质查到 2（CfgCaravanList 回退）');
  eq(allyRows[0] && allyRows[0].legendary, false, 'ALLY4 同盟条目非传奇');
}

// =====================================================================
console.log('\n=== C-QSYS: 地图登记表品质走 sys 模块 ConfigUtils 回退（真机 cc.ConfigUtils 取不到） ===');
{
  const env = caravanEnv({ now: NOW, qualityRows: { '115': 5 } });
  const cuStub = env.win.cc.ConfigUtils;
  delete env.win.cc.ConfigUtils;
  env.win.System = { 'chunks:///_virtual/config_utils2.ts': { ConfigUtils: cuStub } };
  env.win.cc.Label = function Label() { };
  function mkNodeS(name, opt) {
    const o = opt || {};
    const node = {
      name: name, activeInHierarchy: true, children: [], parent: o.parent || null, _components: o.components || [],
      getComponent(t) { if (t === env.win.cc.Label) return o.label ? { string: o.label } : null; return null; },
      getChildByName(n) { return (node.children || []).filter((c) => c.name === n)[0] || null; }
    };
    if (o.parent) o.parent.children.push(node);
    return node;
  }
  const scene = mkNodeS('slg_worldmap', {});
  env.win.cc.director = { getScene: () => scene };
  const layer = mkNodeS('MapLayer', { parent: scene });
  mkNodeS('caravan_team_sys', { parent: layer, label: '马车', components: [{ marchData: { armyType: 'CARAVAN_TRADE', gridX: 101, gridY: 201, caravanPlunder: { trade: { id: 'scene-car-sys', metaId: 115, bePlunderCount: 0 } } } }] });
  const ctx = bootHelper(env);
  selectProfile(ctx);
  ctx.runtime.searchSession = null;
  ctx.h.MapSampler.scanOnce();
  const regCars = [];
  ctx.runtime.mapRegistry.forEach((v) => { if (v && v.type === 'caravan') regCars.push(v); });
  eq(regCars.length, 1, 'QSYS1 地图登记表登记 1 条马车');
  const cs = regCars[0] && regCars[0].caravanStructured;
  eq(cs && cs.cargoQuality, 5, 'QSYS2 地图节点品质=5（cc.ConfigUtils 缺失时走 sys 模块回退）');
  const top = ctx.h.PanelQueries.computeCaravanTop5(true);
  eq(top.length, 1, 'QSYS3 登记表传奇进候选清单');
  eq(top[0] && top[0].quality, 5, 'QSYS4 候选品质=5');
}

// =====================================================================
console.log('\n=== C-E3: 清单整份渲染（传奇 >5 条不截断 / 空 / 1 条回归 / 计数与 aria 正常） ===');
{
  function wagon(id, metaId) {
    return { id: { valueOf: () => id }, mapArmy: { startX: 12, startY: 34, endX: 12, endY: 34, endTime: NOW + 60000, totalTime: 60000 }, trade: { metaId: { valueOf: () => Number(metaId) }, id: { valueOf: () => id }, bePlunderCount: 1 } };
  }
  // 一次真实调用： wagons 给定 → 计算候选 → 渲染面板 → 拿清单 HTML。
  function renderWith(wagons, qualityRows) {
    clearCreated();
    const clock = makeClock(NOW);
    const env = caravanEnv({ now: NOW, wagons, qualityRows });
    const ctx = bootHelper(env, null, { Date: clock.FakeDate });
    selectProfile(ctx);
    ctx.runtime.searchSession = null;
    const list = ctx.h.PanelQueries.computeCaravanTop5(true);
    const listEl = findByAttr('data-sgbh-map-car-list')[0];
    return { ctx, list, html: String((listEl && listEl.innerHTML) || '') };
  }
  // 7 条传奇（>5，验不截断）+ 5 条非传奇（验过滤）
  const QUALITIES = { '1121': 5, '1122': 5, '1123': 5, '1124': 5, '1125': 5, '1126': 5, '1127': 5, '1128': 4, '1129': 4, '1130': 3, '1131': 2, '1132': 1 };
  const twelve = Object.keys(QUALITIES).map((m, i) => wagon('380600000001' + String(1121 + i), m));

  // ① 7 条传奇（>旧 topN=5）：清单整份渲染 7 张卡，非传奇一张都不渲染
  const big = renderWith(twelve, QUALITIES);
  eq(big.list.length, 7, 'E3-1 7 条传奇全部返回（不截断）');
  ok(/马车候选 \(7\)/.test(big.html), 'E3-2 清单计数 = 7（不再被 topN 卡在 5）', big.html.slice(0, 120));
  eq((big.html.match(/data-sgbh-caravan-delete=/g) || []).length, 7, 'E3-3 清单真的渲染了 7 张候选卡');
  ok(/data-sgbh-section-title="马车候选"/.test(big.html), 'E3-4 区段标题保留 data-sgbh-section-title="马车候选"（aria/计数锚点）');
  ok(/金色/.test(big.html), 'E3-5 传奇用品质名显示（金色）');
  ok(!/史诗/.test(big.html) && !/精良/.test(big.html), 'E3-5b 非传奇（史诗/精良）不在清单里');
  eq(big.ctx.runtime.boardCounts.caravanTotal, 7, 'E3-6 boardCounts.caravanTotal=7');
  eq(big.ctx.runtime.candidatesStore.caravan.length, 7, 'E3-7 candidatesStore.caravan 也是 7 条');
  eq((big.ctx.findLogs('caravan/candidates').pop() || {}).fields.listed, 7, 'E3-8 日志 listed=7');
  eq(big.ctx.findLogs('caravan/verify').length, 0, 'E3-9 不再输出 caravan/verify 日志（重复摘要已删）');

  // ② 1 条回归：不截断、计数 1、空态不出现
  const one = renderWith([twelve[0]], { '1121': 5 });
  eq(one.list.length, 1, 'E3-10 单条候选返回 1 条');
  ok(/马车候选 \(1\)/.test(one.html), 'E3-11 清单计数 = 1');
  eq((one.html.match(/data-sgbh-caravan-delete=/g) || []).length, 1, 'E3-12 清单渲染 1 张卡');
  ok(!/当前无候选/.test(one.html), 'E3-13 有候选时不显示空态文案');

  // ③ 空回归：0 条、计数 0、空态文案照旧
  const none = renderWith([], { '1121': 5 });
  eq(none.list.length, 0, 'E3-14 无候选时返回空数组');
  eq(none.ctx.runtime.boardCounts.caravanTotal, 0, 'E3-15 boardCounts.caravanTotal=0');
  ok(/马车候选 \(0\)/.test(none.html), 'E3-16 清单计数 = 0');
  ok(/当前无候选；勾选本次目标后点「开始」。/.test(none.html), 'E3-17 空态文案保持原样');
  eq((none.html.match(/title="id:/g) || []).length, 0, 'E3-18 空态不渲染任何候选卡');

  // ④ 只有非传奇：清单 0 条 + 空态文案（非传奇不显示）
  const onlyNon = renderWith([twelve[7], twelve[9]], { '1128': 4, '1130': 3 });
  eq(onlyNon.list.length, 0, 'E3-19 只有史诗/精良时返回 0 条（非传奇不显示）');
  ok(/马车候选 \(0\)/.test(onlyNon.html), 'E3-20 清单计数 = 0');
  ok(/当前无候选/.test(onlyNon.html), 'E3-21 走空态文案');
}

// =====================================================================
console.log('\n=== C-F: 渲染门禁只显示传奇（缓存里混进的非传奇不显示），且没有品质筛选控件 ===');
{
  clearCreated();
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env);
  const runtime = ctx.runtime;
  selectProfile(ctx);
  runtime.searchSession = null;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.candidatesStore.caravan = [
    { caravanId: 'c5', metaId: '115', quality: 5, qualitySource: 'proto', mapX: 10, mapY: 20, x: 10, y: 20, fromChat: false },
    { caravanId: 'c4', metaId: '114', quality: 4, qualitySource: 'proto', mapX: 30, mapY: 40, x: 30, y: 40, fromChat: false },
    { caravanId: 'c3', metaId: '113', quality: 3, qualitySource: 'proto', mapX: 50, mapY: 60, x: 50, y: 60, fromChat: false }
  ];
  ctx.h.PanelQueries.renderCandidatesPanel();
  const listEl = findByAttr('data-sgbh-map-car-list')[0];
  ok(!!listEl, 'F1 马车清单元素存在');
  const paneEl = findByAttr('data-sgbh-map-list-pane')[0];
  ok(!/筛选/.test(String((paneEl && paneEl.textContent) || '')), 'F1 马车页没有筛选行');
  const html = String(listEl.innerHTML || '');
  // 2026-12-28：渲染门禁只放传奇（q5），史诗 q4 / 精良 q3 不显示
  ok(/马车候选 \(1\)/.test(html), 'F1 清单只显示传奇 1 条（q4/q3 被渲染门禁挡掉）');
  ok(/金色/.test(html), 'F1 清单文案用品质名（金色）');
  ok(!/史诗/.test(html) && !/精良/.test(html), 'F1 q4/q3 不在马车清单里');
  eq((html.match(/data-sgbh-caravan-delete=/g) || []).length, 1, 'F1 只渲染了 1 张卡');
  ok(!/全部品质/.test(html), 'F1 没有全部品质选项');
}

// =====================================================================
console.log('\n=== C-S: 孙策/march 类节点不算马车（不再裸 /march/，且场景文本必须有真实马车结构） ===');
{
  clearCreated();
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env);
  const runtime = ctx.runtime;
  const PQ = ctx.h.PanelQueries;
  const MS = ctx.h.MapSampler;
  selectProfile(ctx);
  runtime.searchSession = null;

  // 假场景：手工拼节点树（activeInHierarchy + children + parent + getComponent(cc.Label) + _components）
  env.win.cc.Label = function Label() { };
  function mkNode(name, opt) {
    const o = opt || {};
    const node = {
      name: name,
      activeInHierarchy: true,
      children: [],
      parent: o.parent || null,
      _components: o.components || [],
      getComponent(t) {
        if (t === env.win.cc.Label) return o.label ? { string: o.label } : null;
        return null;
      },
      getChildByName(n) { return (node.children || []).filter((c) => c.name === n)[0] || null; }
    };
    if (o.parent) o.parent.children.push(node);
    return node;
  }
  const scene = mkNode('slg_worldmap', {});
  env.win.cc.director = { getScene: () => scene };
  const layer = mkNode('MapLayer', { parent: scene });

  // ① 孙策（特殊英雄目标）：路径带 mapMarch，但没有任何马车结构
  const sunce = mkNode('mapMarch_sunce_1', {
    parent: layer, label: '孙策', components: [{ marchData: { armyType: 1, gridX: 61, gridY: 62 } }]
  });
  mkNode('lab_state', { parent: sunce, label: '停留' });
  mkNode('lab_quality', { parent: sunce, label: '普通' });

  // ② 无结构的「马车」文本节点（节点名含马车 → 命中文案，但没有马车结构）
  const fakeWagonLabel = mkNode('马车_icon', { parent: layer, label: '马车' });
  mkNode('lab_state2', { parent: fakeWagonLabel, label: '停留' });
  mkNode('lab_quality2', { parent: fakeWagonLabel, label: '传奇' });   // 即使文本写「传奇」也不算马车

  // ③ 真马车（名字/路径命中 + marchData 有 caravanPlunder 结构）→ 配置 metaId 115 传奇
  const realCaravan = mkNode('caravan_team_1', {
    parent: layer, label: '传奇',
    components: [{ marchData: { armyType: 'CARAVAN_TRADE', gridX: 100, gridY: 200, caravanPlunder: { trade: { id: 'caravan-s-1', metaId: 115, bePlunderCount: 0 } } } }]
  });
  // ④ 只靠结构化马车数据命中的节点（名字里没有 caravan）：同盟马车，品质来自文本「史诗」→ 非传奇要过滤
  const structOnly = mkNode('mapArmy_7788', {
    parent: layer, label: '史诗',
    components: [{ marchData: { armyType: 'ALLIANCE_CARAVAN_TRADE', gridX: 300, gridY: 400, allianceCaravanPlunder: { metaId: 113, bePlunderCount: 1 } } }]
  });

  // 直接查采集器：孙策 march 节点（裸 march 已不在词表里）不被收；
  // 无结构的「马车」文本节点会被采集器看到（名字里就有「马车」），但进不了候选（结构门禁在下面）。
  const nodes = PQ._collectCaravanNodes({ scene: scene, cc: env.win.cc });
  const nodeNames = nodes.map((x) => String(x.node && x.node.name || ''));
  ok(nodeNames.indexOf('mapMarch_sunce_1') === -1, 'S1 孙策 march 节点不被收成马车节点（不再有裸 /march/）', nodeNames);
  ok(nodeNames.indexOf('马车_icon') !== -1, 'S2 名字里带「马车」的节点会被采集器看到（但结构门禁会挡掉，见 S8）', nodeNames);
  ok(nodeNames.indexOf('caravan_team_1') !== -1, 'S3 真马车节点（路径含 caravan）被收', nodeNames);
  ok(nodeNames.indexOf('mapArmy_7788') !== -1, 'S4 有 marchData.caravanPlunder/allianceCaravanPlunder 结构的节点被收（不是靠裸 march）', nodeNames);
  void sunce; void realCaravan; void structOnly;

  // 场景走 computeCaravanTop5：只剩真马车的传奇，孙策那个数组不进候选
  ctx.clearLogs();
  const top = PQ.computeCaravanTop5(true);
  const paths = top.map((t) => String(t.path || ''));
  eq(top.length, 1, 'S5 场景里只有 1 条传奇马车进候选（孙策/无结构文本/史诗马车都不算）');
  eq(top[0] && top[0].caravanId, 'caravan-s-1', 'S6 留下真马车 caravanId=caravan-s-1', top[0] && top[0].caravanId);
  ok(!/mapMarch/.test(paths.join('|')), 'S7 孙策（mapMarch）不在候选路径里', paths);
  ok(!/马车_icon/.test(paths.join('|')), 'S8 无结构的「马车」文本节点不在候选里', paths);
  ok(!/mapArmy_7788/.test(paths.join('|')), 'S9 同盟马车（史诗品质 q4）被「只要传奇」过滤', paths);
  eq(top[0] && top[0].quality, 5, 'S10 真马车 quality=5');
  ok(top[0] && (top[0].source === 'scene-walk' || top[0].source === 'protoList' || top[0].source === 'panel'), 'S11 来源是场景行', top[0] && top[0].source);
  const candLogsS = ctx.findLogs('caravan/candidates');
  const lastCandS = candLogsS[candLogsS.length - 1];
  eq(lastCandS && lastCandS.fields.panelSkipped, 3,
    'S12 无结构场景节点改为计数（panelSkipped=3：马车_icon 与它两个无结构子节点），不再逐节点刷 debug 日志');
  ok(!candLogsS.some((l) => /caravan panel node skipped/.test(String(l.msg))),
    'S12b 逐节点 debug 「caravan panel node skipped」已移除（真机 6 分钟 1348 条噪音）');
  const dPanelS = ((lastCandS.fields.qualityDistBySource || {}).panel) || {};
  eq(Object.keys(dPanelS).reduce((a, k) => a + dPanelS[k], 0), 2,
    'S12c 面板来源 2 条都先在分布里计数（过滤前）', dPanelS);
  eq(Object.keys(dPanelS).reduce((a, k) => a + dPanelS[k], 0), 2,
    'S12d 被滤掉的 2 条都在来源分布里（已知非传奇 / 质量未知可从 unknown 桶区分）');

  // ⑤ 22-map-sampler 侧同样不收孙策：march 节点名不在 NAME_RE / detectType 的马车词里
  runtime.mapRegistry.clear();
  MS.scanOnce();   // 还是上面那棵含孙策/march 节点的场景树
  const regTypes = [];
  runtime.mapRegistry.forEach((v) => { regTypes.push(String(v.type) + ':' + String(v.path || '')); });
  ok(!regTypes.some((x) => /^caravan:/.test(x) && /mapMarch/.test(x)), 'S13 map sampler 不把孙策 march 节点登记成 caravan', regTypes);
  ok(!regTypes.some((x) => /mapMarch/.test(x)), 'S14 map sampler 完全不登记 mapMarch 节点（NAME_RE 没有裸 march）', regTypes);

  // ⑥ 旧 registry 的错条目（品质未知/普通）不再显示；同批的传奇照常显示
  runtime.mapRegistry.clear();
  runtime.caravanSavedList = [];
  env.win.cc.director = { getScene: () => mkNode('slg_worldmap', {}) };   // 空场景：只看 registry 行
  runtime.mapRegistry.set('caravan|stale-unknown', {
    type: 'caravan', path: 'slg_worldmap/MapLayer/马车_x', name: '马车_x', labels: ['马车', '停留'],
    coords: [], firstSeen: NOW, lastSeen: Date.now(), instanceId: '', mapX: 1, mapY: 2, fields: {}, samples: []
  });
  runtime.mapRegistry.set('caravan|stale-normal', {
    type: 'caravan', path: 'slg_worldmap/MapLayer/马车_y', name: '马车_y', labels: ['马车', '停留', '普通'],
    coords: [], firstSeen: NOW, lastSeen: Date.now(), instanceId: '', mapX: 3, mapY: 4, fields: {}, samples: []
  });
  runtime.mapRegistry.set('caravan|legend', {
    type: 'caravan', path: 'slg_worldmap/MapLayer/马车_z', name: '马车_z', labels: ['马车', '传奇'],
    coords: [], firstSeen: NOW, lastSeen: Date.now(), instanceId: '', mapX: 5, mapY: 6, fields: {}, samples: []
  });
  const top6 = PQ.computeCaravanTop5(true);
  const paths6 = top6.map((t) => String(t.path || ''));
  eq(top6.length, 1, 'S15 旧 registry 的错条目（品质未知/普通）不再显示，只剩传奇 1 条', paths6);
  ok(/马车_z/.test(paths6.join('|')), 'S16 留下的是文本写「传奇」的那条 registry 行', paths6);
  eq(PQ._caravanLegendaryOf({ qualitySource: 'text', quality: 0, labels: ['马车'] }), false, 'S17 品质未知（0）不算传奇');
  eq(PQ._caravanLegendaryOf({ qualitySource: 'text', quality: 1, labels: ['普通'] }), false, 'S18 普通(1) 不算传奇');
  eq(PQ._caravanLegendaryOf({ qualitySource: 'text', quality: 4, labels: ['史诗'] }), false, 'S19 史诗(4) 不算传奇');
  eq(PQ._caravanLegendaryOf({ qualitySource: 'text', quality: 3, labels: ['精英'] }), false, 'S20 精英(3) 不算传奇');
  eq(PQ._caravanLegendaryOf({ qualitySource: 'text', quality: 5, labels: ['传奇'] }), true, 'S21 传奇(5) 算传奇');
  eq(PQ._caravanLegendaryOf({ qualitySource: 'proto', quality: 5, legendary: false }), false, 'S22 proto 行 legendary=false 不算传奇（两个字段一起认）');
  eq(PQ._caravanLegendaryOf({ qualitySource: 'proto', quality: 5, legendary: true }), true, 'S23 proto 行 legendary=true 且 quality=5 才算传奇');
  eq(PQ._caravanPanelStructuredOk(null, ''), false, 'S24 无结构（空 caravanStructured、无 caravanId）不算马车行');
  eq(PQ._caravanPanelStructuredOk({ metaId: '115' }, ''), true, 'S25 有 metaId 结构算马车行');
  eq(PQ._caravanPanelStructuredOk({ wagonCount: 2 }, ''), true, 'S26 有 wagonCount 结构算马车行');
  eq(PQ._caravanPanelStructuredOk(null, '3806900000352278'), true, 'S27 有 caravanId 算马车行');
  runtime.mapRegistry.clear();
  ctx.runtime.candidatesStore.caravan = [];
}

// =====================================================================
console.log('\n=== C-LF: 位置请求失败退避（status!=0 且无 caravanId 时按在途请求归属） ===');
{
  const clock = makeClock(NOW);
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  const C = ctx.h.CaravanProto;
  eq(C._LOC.FAIL_BACKOFF_MS, 60000, 'LF1 _LOC.FAIL_BACKOFF_MS=60000');
  const WID = 3807000000010101;
  const rowLf = () => ({ wagonId: String(WID), idRaw: WID, kind: 'personal', metaId: '115' });

  env.sentPackets.length = 0;
  const r1 = C._requestLocations([rowLf()], 'lf-1');
  eq(r1.sent, 1, 'LF2 首次位置请求发 1 包');
  eq(C._locState().lastReqId, String(WID), 'LF2 发送成功后记最近请求 id');

  // 真机 380***442 的情形：回包 status=1 且 caravanId 为空，invalidIds 记不上
  env.state.nextReply = { caravanId: '', status: 1 };
  const fail1 = C._handleLocReply('personal', [1], 'GcCaravanTradeArmy');
  eq(fail1.failBackoffMs, 60000, 'LF3 失败归属：failBackoffMs=60000');
  eq(fail1.failBackoffIdMask, '380***101', 'LF3 日志带 failBackoffIdMask（掩码 wagonId）');
  eq(C._locState().lastReqId, '', 'LF3 命中后清掉最近请求 id');
  eq(C._locState().failUntil[String(WID)], NOW + 60000, 'LF3 failUntil = now + 60000');

  clock.advance(5000);   // 已过 4s 的 id-gap：没有退避的话这里就会重发
  const r2 = C._requestLocations([rowLf()], 'lf-2');
  eq(r2.sent, 0, 'LF4 退避窗口内同 id 不再重发（sent=0）');
  eq(r2.reasons['fail-backoff'], 1, 'LF4 reasons 记 fail-backoff');
  eq(env.sentPackets.length, 1, 'LF4 没有多发包（累计仍 1 包）');

  clock.advance(60000);  // 退避到期
  const r3 = C._requestLocations([rowLf()], 'lf-3');
  eq(r3.sent, 1, 'LF5 退避到期后允许重发');
  env.state.nextReply = { caravanId: '', status: 1 };
  const fail2 = C._handleLocReply('personal', [1], 'GcCaravanTradeArmy');
  eq(fail2.failBackoffMs, 60000, 'LF5 再次失败仍按 60000 退避（固定窗口）');

  clock.advance(60000);
  const r4 = C._requestLocations([rowLf()], 'lf-4');
  eq(r4.sent, 1, 'LF6 退避结束后重发');
  env.state.nextReply = { caravanId: String(WID), status: 0, serverId: 38069, mapArmy: ROUTE_ARMY };
  const ok1 = C._handleLocReply('personal', [1], 'GcCaravanTradeArmy');
  eq(ok1.status, 0, 'LF6 回包 status=0');
  eq(C._locState().failUntil[String(WID)], undefined, 'LF6 成功回包清掉 failUntil');
  eq(C._locState().lastReqId, '', 'LF6 成功回包清掉最近请求 id');

  clock.advance(5000);
  const r5 = C._requestLocations([rowLf()], 'lf-5');
  eq(r5.sent, 1, 'LF6 退避清掉后同 id 恢复正常请求');
  env.state.nextReply = { caravanId: '', status: 1 };
  const fail3 = C._handleLocReply('personal', [1], 'GcCaravanTradeArmy');
  eq(fail3.failBackoffMs, 60000, 'LF7 清退避后重新按 60000 退避');
  C._resetLocCache('force');
  eq(C._locState().lastReqId, '', 'LF7 resetLocCache 清空 lastReqId');
  eq(Object.keys(C._locState().failUntil).length, 0, 'LF7 resetLocCache 清空 failUntil');
}

// =====================================================================
console.log('\n=== C-GRID: caravan-grid-x/y 对照只在不在途（非 moving）时记录 ===');
{
  const clock = makeClock(NOW);
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  const C = ctx.h.CaravanProto;
  const SC = C._serverCompare;
  const kinds = [];
  const origRec = SC.record;
  SC.record = function (kind, label, local, server, opt) {
    kinds.push(String(kind));
    return origRec(kind, label, local, server, opt);
  };
  const W1 = 3807000000010501;
  C._requestLocations([{ wagonId: String(W1), idRaw: W1, kind: 'personal', metaId: '115' }], 'grid-1');
  env.state.nextReply = { caravanId: String(W1), status: 0, serverId: 38069, mapArmy: ROUTE_ARMY };
  const mv = C._handleLocReply('personal', [1], 'GcCaravanTradeArmy');
  eq(mv.moving, true, 'GRID1 在途回包 moving=true（routeSaved）');
  ok(!kinds.some((k) => k === 'caravan-grid-x' || k === 'caravan-grid-y'), 'GRID2 在途（moving）不记录 caravan-grid 对照');
  clock.advance(1000);
  const W2 = 3807000000010502;
  C._requestLocations([{ wagonId: String(W2), idRaw: W2, kind: 'personal', metaId: '115' }], 'grid-2');
  env.state.nextReply = { caravanId: String(W2), status: 0, serverId: 38069, mapArmy: { startX: 10, startY: 10, endX: 30, endY: 30, remainTime: 0, totalTime: 1000 } };
  const st = C._handleLocReply('personal', [1], 'GcCaravanTradeArmy');
  eq(st.moving, false, 'GRID3 已到终点（ratio=1）回包 moving=false');
  ok(kinds.indexOf('caravan-grid-x') !== -1, 'GRID4 静态回包仍记录 caravan-grid-x 对照');
  SC.record = origRec;
}

// =====================================================================
console.log('\n=== C-G: 候选卡 —— 彩色分段标题 / 动态坐标 / 直达 / 移动中 / 坐标未知 ===');
{
  clearCreated();
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env);
  const runtime = ctx.runtime;
  const box = findByAttr('data-sgbh-map-car-list')[0];
  ok(!!box, 'G1 找到 data-sgbh-map-car-list');
  runtime.panels = runtime.panels || {};
  runtime.panels.mapCarListEl = box;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.candidatesStore.rally = [];
  runtime.candidatesStore.treasure = [];
  runtime.candidatesStore.caravan = [
    {
      caravanId: CAR_ID, instanceId: CAR_ID, quality: 5, qualitySource: 'proto', armyKind: 'personal',
      metaId: '115', roleName: '车主甲', rolePower: 19131138, heroesCount: null,
      mapX: 1155, mapY: 713, x: 1155, y: 713, predictedX: 1155, predictedY: 713,
      moving: true, ratio: 0.9227, posVia: 'loc-query:interp+MapUtils', posKind: 'route',
      remainRob: 2, bePlunderCount: 0, personalRobRemain: null, skipRob: false,
      source: 'protoList', path: 'protoList', lastSeen: Date.now(), labels: ['金色']
    },
    {
      caravanId: '3806900000348163', instanceId: '3806900000348163', quality: 5, qualitySource: 'proto', armyKind: 'alliance',
      metaId: '114', roleName: '', rolePower: null, heroesCount: null,
      mapX: null, mapY: null, x: null, y: null, predictedX: null, predictedY: null,
      moving: false, ratio: null, posVia: '', posKind: '',
      remainRob: 0, bePlunderCount: 1, personalRobRemain: null, skipRob: true,
      source: 'protoList', path: 'protoList', lastSeen: Date.now(), labels: ['史诗']
    }
  ];
  ctx.h.PanelQueries.renderCandidatesPanel();
  const html = String(box.innerHTML || '');
  ok(/个人 · 车主甲/.test(html), 'G1 标题含「个人 · 车主甲」（归属/类型 + detail roleName）');
  ok(/<span style="color:#38bdf8;">移动中<\/span>/.test(html), 'G1 状态彩色段「移动中」');
  ok(/<span style="color:#fbbf24;">金色<\/span>/.test(html), 'G1 品质彩色段「金色」');
  ok(/战力 19131138/.test(html), 'G1 标题含战力（detail rolePower）');
  ok(/data-sgbh-caravan-goto="1155,713"/.test(html), 'G1 坐标链接用动态坐标 1155,713');
  ok(/坐标 1155, 713/.test(html), 'G1 坐标链接文案');
  ok(/可掠夺 2 次/.test(html), 'G1 副行「可掠夺 2 次」');
  eq((html.match(/data-sgbh-caravan-goto=/g) || []).length, 1, 'G1 有坐标的卡只保留一处 data-sgbh-caravan-goto（坐标链接）');
  eq((html.match(/>直达<\/button>/g) || []).length, 0, 'G1 候选卡不再有「直达」按钮');
  ok(/坐标未知/.test(html), 'G1 无坐标卡显示「坐标未知」');
  ok(/<span style="color:#94a3b8;">位置未知<\/span>/.test(html), 'G1 无坐标卡状态段「位置未知」');
  ok(!/今日次数已用尽/.test(html), 'G1 无坐标卡 remainRob=0 不渲染次数文案（该类卡在候选计算时被过滤）');
  ok(/同盟/.test(html), 'G1 同盟归属文案');
  ok(/归属：个人 · 车主甲/.test(html), 'G1 卡片 title 用玩家可读信息（归属/状态/品质）');
  ok(!/posVia:|posKind:|metaId:|source:/.test(html), 'G1 卡片不再暴露内部诊断字段');
  runtime.candidatesStore.caravan = [];
}

// =====================================================================
console.log('\n=== C-NOROB: 没有剩余掠夺次数的马车不进候选（显式 0/skipRob 过滤，未知保留；proto 行转发 remainRob） ===');
{
  clearCreated();
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env);
  selectProfile(ctx);
  const runtime = ctx.runtime;
  runtime.locked = false;
  runtime.searchSession = null;
  const base = { quality: 5, qualitySource: 'proto', legendary: true, labels: ['金色'], kind: 'personal', x: 10, y: 20, lastSeen: NOW };
  ctx.h.CaravanProto.protoCandidates = () => [
    Object.assign({ caravanId: 'norob-0', remainRob: 0, skipRob: true }, base),
    Object.assign({ caravanId: 'norob-1', remainRob: 2, skipRob: false }, base),
    Object.assign({ caravanId: 'norob-2', remainRob: null, personalRobRemain: 0 }, base),
    Object.assign({ caravanId: 'norob-3', remainRob: null }, base),
    Object.assign({ caravanId: 'norob-4', remainRob: null, personalRobRemain: 1 }, base)
  ];
  ctx.clearLogs();
  const top = ctx.h.PanelQueries.computeCaravanTop5(true);
  const ids = top.map((t) => String(t.caravanId)).sort().join(',');
  eq(ids, 'norob-1,norob-3,norob-4', 'NOROB1 remainRob=0 / skipRob / personalRobRemain=0 被过滤，次数未知与 >0 保留');
  const log = ctx.findLogs('caravan/candidates').pop() || {};
  eq((log.fields || {}).noRobFiltered, 2, 'NOROB2 日志记 noRobFiltered=2');
  eq(runtime.boardCounts.caravanTotal, 3, 'NOROB3 boardCounts.caravanTotal 只计过滤后 3 条');
  const html = String((findByAttr('data-sgbh-map-car-list')[0] || {}).innerHTML || '');
  ok(/可掠夺 2 次/.test(html), 'NOROB4 proto 行 remainRob=2 转发并显示「可掠夺 2 次」');
  ok(/剩余 1 次/.test(html), 'NOROB5 personalRobRemain=1 显示「剩余 1 次」');
  ok(!/norob-0|norob-2/.test(html), 'NOROB6 被过滤的两条不渲染');
}

console.log('\n=== C-PLEX: 已被掠夺满次数（2 次）的马车置灰排末尾，不隐藏 ===');
{
  clearCreated();
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env);
  selectProfile(ctx);
  const runtime = ctx.runtime;
  runtime.locked = false;
  runtime.searchSession = null;
  const base = { quality: 5, qualitySource: 'proto', legendary: true, labels: ['金色'], kind: 'personal', x: 10, y: 20, lastSeen: NOW };
  ctx.h.CaravanProto.protoCandidates = () => [
    Object.assign({ caravanId: 'pl-ex0', metaId: 'nonexistent-meta', bePlunderCount: 2 }, base),
    Object.assign({ caravanId: 'pl-ok1', metaId: 'nonexistent-meta', bePlunderCount: 1 }, base),
    Object.assign({ caravanId: 'pl-ok0', metaId: 'nonexistent-meta', bePlunderCount: 0 }, base)
  ];
  runtime.candidatesStore.caravan = [];
  runtime.candidatesStore.caravanInvalid = [];
  runtime.caravanInvalidList = [];
  ctx.h.PanelQueries.computeCaravanTop5(true);
  const inv = (runtime.candidatesStore.caravanInvalid || []).map((c) => String(c.caravanId));
  ok(inv.includes('pl-ex0'), 'PLX1 bePlunderCount=2 的马车进入置灰清单', inv);
  ok(!(runtime.candidatesStore.caravan || []).some((c) => String(c.caravanId) === 'pl-ex0'), 'PLX2 已被抢满的车不在有效区');
  const html = String((findByAttr('data-sgbh-map-car-list')[0] || {}).innerHTML || '');
  ok(/已被抢满/.test(html), 'PLX3 置灰行显示「已被抢满」');
  ok(html.indexOf('pl-ok0') < html.indexOf('pl-ex0') && html.indexOf('pl-ex0') > 0, 'PLX4 被抢满的车排在有效车之后（末尾置灰）');
  ctx.h.CaravanProto.protoCandidates = () => [
    { caravanId: 'pos-ok', quality: 5, legendary: true, mapX: 8, mapY: 9, lastSeen: NOW },
    { caravanId: 'no-pos', quality: 5, legendary: true, lastSeen: NOW }
  ];
  ctx.h.PanelQueries.computeCaravanTop5(true);
  ok(!(runtime.candidatesStore.caravan || []).some((c) => String(c.caravanId) === 'no-pos'), 'PLX5 无坐标马车不在有效区');
  ok((runtime.candidatesStore.caravanInvalid || []).some((c) => String(c.caravanId) === 'no-pos'), 'PLX6 无坐标马车进入置灰清单');
}

console.log('\n=== C-LOG: 候选日志按签名节流（相同快照 60s 心跳，不再每拍重复打印） ===');
{
  function wagon(id, metaId) {
    return { id: { valueOf: () => id }, mapArmy: { startX: 12, startY: 34, endX: 12, endY: 34, endTime: NOW + 60000, totalTime: 60000 }, trade: { metaId: { valueOf: () => Number(metaId) }, id: { valueOf: () => id }, bePlunderCount: 1 } };
  }
  const clock = makeClock(NOW);
  const env = caravanEnv({ now: NOW, wagons: [wagon('3806000000099001', '1121')], qualityRows: { '1121': 5 } });
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  selectProfile(ctx);
  ctx.clearLogs();
  const cnt = () => ctx.findLogs('caravan/candidates').length;
  ctx.h.PanelQueries.computeCaravanTop5(true);
  eq(cnt(), 1, 'CLOG1 首次计算写 1 条 caravan/candidates');
  clock.advance(5000);
  ctx.h.PanelQueries.computeCaravanTop5(true);
  eq(cnt(), 1, 'CLOG2 5s 后同一数据重算不重复写（旧实现 3s 节流后会再打一条）');
  clock.advance(56000);
  ctx.h.PanelQueries.computeCaravanTop5(true);
  eq(cnt(), 2, 'CLOG3 60s 心跳到期后补写 1 条');
}

console.log('\n=== C-G2: 3 行卡骨架新增字段（等级 / 倒计时 / 分享来源 / 本地缓存 / 0 值规则） ===');
{
  clearCreated();
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env);
  const runtime = ctx.runtime;
  const box = findByAttr('data-sgbh-map-car-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapCarListEl = box;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.candidatesStore.rally = [];
  runtime.candidatesStore.treasure = [];
  runtime.candidatesStore.caravan = [
    { caravanId: 'C-G2-1', instanceId: 'C-G2-1', quality: 5, qualitySource: 'proto', armyKind: 'personal', metaId: '115',
      roleName: '车主甲', rolePower: 100, roleLevel: 42, heroesCount: null,
      mapX: 100, mapY: 200, x: 100, y: 200, predictedX: 100, predictedY: 200, moving: true, ratio: 0.5,
      bePlunderCount: 0, personalRobRemain: 3,
      routeEndT: NOW + 200000, routeRemainingSec: 200, source: 'protoList', fromChat: true, chatChannel: 'alliance', senderName: '盟友甲', lastSeen: Date.now() },
    { caravanId: 'C-G2-2', instanceId: 'C-G2-2', quality: 5, qualitySource: 'proto', armyKind: 'alliance', metaId: '115',
      roleName: '', rolePower: null, roleLevel: null, heroesCount: 3,
      mapX: null, mapY: null, x: null, y: null, moving: false, ratio: null,
      remainRob: 0, bePlunderCount: 2, personalRobRemain: null, skipRob: true,
      source: 'saved', fromSaved: true, fromChat: true, chatChannel: 'alliance', senderName: '不应显示', lastSeen: Date.now() },
    { caravanId: 'C-G2-3', instanceId: 'C-G2-3', quality: 5, qualitySource: 'proto', armyKind: 'personal', metaId: '115',
      roleName: '车主丙', rolePower: null, roleLevel: null, heroesCount: null,
      mapX: null, mapY: null, x: null, y: null, moving: false, ratio: null,
      bePlunderCount: 0, personalRobRemain: 0, source: 'protoList', lastSeen: Date.now() }
  ];
  ctx.h.PanelQueries.renderCandidatesPanel();
  const html = String(box.innerHTML || '');
  ok(/等级 42/.test(html), 'G2a 马车卡显示等级 42（roleLevel）');
  ok(/队伍 3/.test(html), 'G2b 无战力回落队伍数');
  ok(/data-sgbh-caravan-remain="1"/.test(html) && /data-finish-ms="/.test(html) && /剩 00:03:20/.test(html), 'G2c 显示倒计时 剩 00:03:20（带 data-finish-ms）');
  ok(/盟友分享 · 盟友甲/.test(html), 'G2d 聊天分享来源 + 发送人');
  ok(/本地缓存/.test(html), 'G2e 快照条目标本地缓存');
  ok(!/已被掠夺 0 次/.test(html) && /已被掠夺 2 次/.test(html), 'G2f 已被掠夺 0 次不显示、2 次显示');
  ok(/剩余 3 次/.test(html), 'G2g personalRobRemain>0 显示「剩余 N 次」');
  ok(/货物：未获取到/.test(html), 'G2h 货物空兜底未获取到');
  ok(!/今日次数已用尽/.test(html), 'G2g2 remainRob=0 / personalRobRemain=0 不渲染次数文案');
  ok(!/剩余 0 次/.test(html), 'G2g3 不出现「剩余 0 次」');
  ok(!/不应显示/.test(html), 'G2l fromSaved 快照行不显示分享人');
  env.win.cc.CommonData.instance.serverCurrTime = NOW + 150000;
  ctx.h.PanelQueries.renderCandidatesPanel();
  const html2 = String(box.innerHTML || '');
  ok(/剩 00:00:50/.test(html2) && !/剩 00:03:20/.test(html2), 'G2c2 倒计时以绝对 routeEndT 为准：采样 150s 后再渲染显示 剩 00:00:50（不回跳）');
  const wrap = ctx.w.document.createElement('div');
  const sp = ctx.w.document.createElement('span');
  sp.setAttribute('data-sgbh-caravan-remain', '1');
  sp.setAttribute('data-finish-ms', String(NOW + 61000));
  sp.textContent = 'x';
  wrap.appendChild(sp);
  eq(ctx.h.PanelQueries.updateTreasureRemainTexts(wrap, NOW), 1, 'G2i tick 覆盖马车倒计时节点（改写 1 个）');
  eq(sp.textContent, '剩 00:01:01', 'G2j tick 文案按服务器时钟重算');
  eq(ctx.h.Scheduler.list().filter((t) => t.id === 'ui.treasure-remain-tick').length, 1, 'G2k tick 任务仍只 1 个');
  runtime.candidatesStore.caravan = [];
}

// =====================================================================
console.log('\n=== C-G2F: 只有相对 routeRemainingSec 的兜底（有 lastSeen 才显示；无 lastSeen 不显示） ===');
{
  clearCreated();
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env);
  const runtime = ctx.runtime;
  const box = findByAttr('data-sgbh-map-car-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapCarListEl = box;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.candidatesStore.rally = [];
  runtime.candidatesStore.treasure = [];
  runtime.candidatesStore.caravan = [
    { caravanId: 'C-G2-4', instanceId: 'C-G2-4', quality: 5, qualitySource: 'proto', armyKind: 'personal', metaId: '115',
      roleName: '车主丁', mapX: 10, mapY: 20, x: 10, y: 20, predictedX: 10, predictedY: 20, moving: true, ratio: 0.5,
      routeRemainingSec: 120, lastSeen: NOW, source: 'protoList' },
    { caravanId: 'C-G2-5', instanceId: 'C-G2-5', quality: 5, qualitySource: 'proto', armyKind: 'personal', metaId: '115',
      roleName: '车主戊', mapX: 30, mapY: 40, x: 30, y: 40, predictedX: 30, predictedY: 40, moving: true, ratio: 0.5,
      routeRemainingSec: 120, source: 'protoList' }
  ];
  ctx.h.PanelQueries.renderCandidatesPanel();
  const html = String(box.innerHTML || '');
  eq((html.match(/data-sgbh-caravan-remain="1"/g) || []).length, 1, 'G2F1 只有带 lastSeen 的相对倒计时渲染（无采样时刻的不渲染）');
  ok(/剩 00:02:00/.test(html), 'G2F2 相对 routeRemainingSec=120s + lastSeen=NOW → 剩 00:02:00');
  runtime.candidatesStore.caravan = [];
}

// =====================================================================
console.log('\n=== C-H: 直达 —— 用动态坐标（不是按钮属性快照）；越界/坐标未知拒绝 ===');
{
  const env = caravanEnv({ now: NOW });   // 无 map 边界来源 → bounds via=unknown，负坐标被拒
  const ctx = bootHelper(env);
  const PQ = ctx.h.PanelQueries;
  const runtime = ctx.runtime;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.candidatesStore.caravan = [
    { caravanId: 'cid-oob', quality: 5, mapX: -157, mapY: 671, x: -157, y: 671 },
    { caravanId: 'cid-ok', quality: 5, mapX: 423, mapY: 235, x: 423, y: 235 },
    { caravanId: 'cid-noxy', quality: 5 }
  ];

  ctx.clearLogs();
  env.calls.jump.length = 0;
  const g1 = PQ.caravanGoto(423, 235, 'cid-oob');
  eq(g1.jumped, false, 'H1 动态坐标越界 → 不跳');
  eq(g1.skipped, 'out-of-bounds', 'H1 skipped=out-of-bounds');
  eq(g1.posVia, 'dynamic:candidates-store', 'H1 用当前动态坐标（按钮属性坐标只是快照）');
  eq(env.calls.jump.length, 0, 'H1 越界不发游戏跳转');
  const gl1 = ctx.findLogs('caravan/goto').pop();
  ok(/skipped/.test(String(gl1.msg)) && gl1.fields.skipped === 'out-of-bounds', 'H1 写 caravan/goto skipped 日志');

  ctx.clearLogs();
  const g2 = PQ.caravanGoto(9999, 9999, 'cid-ok');
  eq(g2.jumped, true, 'H1 可读动态坐标（423,235）→ 用动态坐标跳');
  eq(g2.posVia, 'dynamic:candidates-store', 'H1 候选行快照标 dynamic:candidates-store');
  eq(g2.x, 423, 'H1 用动态 x=423（不是属性 9999）');
  eq(g2.y, 235, 'H1 用动态 y=235');
  eq(env.calls.jump.length, 1, 'H1 合法动态坐标发了 1 次跳转');

  // 路线缓存优先于滞后的候选行快照：长间隔后直达应按缓存重算位置跳过去
  const clockH = makeClock(NOW);
  const envH = caravanEnv({ now: NOW });
  const ctxH = bootHelper(envH, null, { Date: clockH.FakeDate });
  const CH = ctxH.h.CaravanProto;
  const PQH = ctxH.h.PanelQueries;
  const rtH = ctxH.runtime;
  envH.state.nextReply = { caravanId: 'cid-route', status: 0, serverId: 38069, mapArmy: { startX: 0, startY: 0, endX: 100, endY: 100, remainTime: 180, totalTime: 2325545 } };
  CH._handleLocReply('personal', [1], 'GcCaravanTradeArmy');
  rtH.candidatesStore = rtH.candidatesStore || {};
  rtH.candidatesStore.caravan = [{ caravanId: 'cid-route', quality: 5, x: 20, y: 20, mapX: 20, mapY: 20, ratio: 0.5, moving: true }];
  clockH.set(NOW + 60000);
  envH.win.cc.CommonData.instance.serverCurrTime = NOW + 60000;
  ctxH.clearLogs();
  envH.calls.jump.length = 0;
  const gRoute = PQH.caravanGoto(20, 20, 'cid-route');
  eq(gRoute.jumped, true, 'H2 路线缓存直达成功');
  ok(gRoute.posVia === 'dynamic:loc-query:interp+MapUtils', 'H2 posVia 标 dynamic:loc-query…（' + gRoute.posVia + '）');
  ok(gRoute.x > 20 && gRoute.y > 20, 'H2 用路线重算位置（x,y > 20，候选快照 20,20 滞后）(' + gRoute.x + ',' + gRoute.y + ')');
  eq(envH.calls.jump.length, 1, 'H2 发 1 次真实跳转');

  ctx.clearLogs();
  const g3 = PQ.caravanGoto(423, 235, 'cid-noxy');
  eq(g3.posVia, 'attr', 'H1 动态坐标未知 → 退回按钮属性坐标');
  eq(g3.jumped, true, 'H1 属性坐标合法 → 仍跳');

  ctx.clearLogs();
  const g4 = PQ.caravanGoto(NaN, NaN, 'cid-none');
  eq(g4.jumped, false, 'H1 坐标未知（NaN）→ 不跳');
  eq(g4.skipped, 'no-coords', 'H1 skipped=no-coords');
  ok(/skipped/.test(String(ctx.findLogs('caravan/goto').pop().msg)), 'H1 坐标未知写 caravan/goto skipped 日志');
  void attrOf; void descendants;
}

console.log('\n=== C-CARGO: 马车详情货物内容（resRewards/itemRewards 扣已掠夺） ===');
{
  const env = caravanEnv({ now: NOW });
  const origGetRaw = env.win.cc.ConfigUtils.GetRawConfigById.bind(env.win.cc.ConfigUtils);
  const origGetLang = env.win.cc.ConfigUtils.GetLangContent.bind(env.win.cc.ConfigUtils);
  env.win.cc.ConfigUtils.GetRawConfigById = (table, id) => {
    if (String(table) === 'CfgItem') {
      if (String(id) === '1001') return { name: 'ITEM_1001' };
      if (String(id) === '2001') return { name: 'ITEM_2001' };
    }
    return origGetRaw(table, id);
  };
  env.win.cc.ConfigUtils.GetLangContent = (k) => (k === 'ITEM_1001' ? '粮食' : (k === 'ITEM_2001' ? '精铁' : origGetLang(k)));
  const ctx = bootHelper(env);
  const C = ctx.h.CaravanProto;
  const PQ = ctx.h.PanelQueries;
  const runtime = ctx.runtime;
  env.win.cc.NetUtils = {
    UnpackageThriftMessageFromBytesArray() {
      return { trade: {
        id: { valueOf: () => CAR_ID }, roleName: '车主', allianceAliasName: '盟', rolePower: 1000,
        trade: {
          metaId: 115,
          resRewards: [{ metaId: '1001', count: 100 }],
          itemRewards: [{ metaId: '2001', count: 2 }],
          bePlunderResRewards: [{ metaId: '1001', count: 30 }],
          bePlunderItemRewards: [{ type: 0, count: 1 }]
        }
      } };
    }
  };
  const rep = C._handleDetailReply('x');
  eq(rep.ok, true, 'CARGO1 详情回包解析成功');
  // 资源奖励（resRewards metaId 1..4，去前导零后 1~2 位 → RewardTypeMap Resource）：走 ResStatistics 的 key 取语言文本
  env.win.cc.ConfigUtils.GetCfgRawList = (table) => (String(table) === 'CfgResStatistics'
    ? [{ currencyType: 1, key: 'RES_1' }, { currencyType: 2, key: 'RES_2' }]
    : origGetRaw(table, 0));
  env.win.cc.ConfigUtils.GetLangContent = (k) => (k === 'RES_1' ? '粮食' : (k === 'RES_2' ? '木材' : (k === 'ITEM_1001' ? '粮食' : (k === 'ITEM_2001' ? '精铁' : origGetLang(k)))));
  env.win.cc.NetUtils.UnpackageThriftMessageFromBytesArray = () => ({ trade: {
    id: { valueOf: () => CAR_ID }, roleName: '车主', allianceAliasName: '盟', rolePower: 1000,
    trade: {
      metaId: 115,
      resRewards: [{ metaId: '1', count: 480000 }, { metaId: 2, count: 240000 }],
      itemRewards: [{ metaId: '2001', count: 2 }],
      bePlunderResRewards: [{ metaId: '1', count: 80000 }],
      bePlunderItemRewards: [{ type: 0, count: 1 }]
    }
  } });
  const repRes = C._handleDetailReply('x');
  eq(repRes.cargoText, '粮食×400000 / 木材×240000 / 精铁×1', 'CARGO2b 资源奖励按 ResStatistics 名称解析，不再「未获取到」');
  env.win.cc.NetUtils.UnpackageThriftMessageFromBytesArray = () => ({ trade: {
    id: { valueOf: () => CAR_ID }, roleName: '车主', allianceAliasName: '盟', rolePower: 1000,
    trade: {
      metaId: 115,
      resRewards: [{ metaId: '1001', count: 100 }],
      itemRewards: [{ metaId: '2001', count: 2 }],
      bePlunderResRewards: [{ metaId: '1001', count: 30 }],
      bePlunderItemRewards: [{ type: 0, count: 1 }]
    }
  } });
  const rep2 = C._handleDetailReply('x');
  eq(rep2.cargoText, '粮食×70 / 精铁×1', 'CARGO2c 原 item 路径仍按 CfgItem 名称展示');
  eq(rep.cargoText, '粮食×70 / 精铁×1', 'CARGO2 货物内容按剩余数量展示（100-30 / 2-1）');
  eq(C._detailCacheGet(CAR_ID).cargoText, '粮食×70 / 精铁×1', 'CARGO3 货物写入详情缓存');
  const box = findByAttr('data-sgbh-map-car-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapCarListEl = box;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.candidatesStore.treasure = [];
  runtime.candidatesStore.rally = [];
  runtime.candidatesStore.caravan = [{ caravanId: CAR_ID, quality: 5, armyKind: 'personal', roleName: '车主', cargoText: rep.cargoText, mapX: 1, mapY: 2, x: 1, y: 2, source: 'protoList' }];
  PQ.renderCandidatesPanel();
  ok(/货物：粮食×70 \/ 精铁×1/.test(String(box.innerHTML || '')), 'CARGO4 候选卡显示货物内容');
  runtime.candidatesStore.caravan = [];
}

console.log('\n=== C-REL: 重新登录按检查结果清除旧马车 ===');
{
  const envA = caravanEnv({ now: NOW });
  const a = bootHelper(envA);
  a.runtime.currentProfileId = '900001';
  a.runtime.locked = false;
  a.runtime.mapRegistry.clear();
  a.runtime.candidatesStore.caravan = [{ mapX: 12, mapY: 34, caravanId: 'old-car-1', quality: 5, qualitySource: 'proto', legendary: true, labels: ['金色'], metaId: '115', lastSeen: NOW - 3600000, armyKind: 'personal', path: 'protoList', source: 'protoList' }];
  a.runtime._caravanListComputedPid = '900001';
  a.h.MapSampler._persistRegistry(true);
  const savedRaw = a.w.GM_getValue('sgbh_map_registry_v1', null);
  const envB = caravanEnv({ now: NOW });
  const b = bootHelper(envB, (w) => { if (savedRaw) w.GM_setValue('sgbh_map_registry_v1', savedRaw); });
  b.runtime.currentProfileId = '900001';
  b.runtime.locked = false;
  b.runtime.config.profiles['900001'].masterEnabled = true;
  b.h.CaravanProto.protoCandidates = () => [];
  b.h.MapSampler._restoreRegistry();
  eq(b.runtime.caravanSavedList.length, 1, 'REL-C1 旧马车候选快照随登记表恢复');
  ['old-car-1'].forEach((k) => b.h.CaravanProto._locCachePut(k, 12, 34, 'test-loc', 0, 'personal'));
  let top = b.h.PanelQueries.computeCaravanTop5(true);
  ok(top.some((c) => String(c.caravanId) === 'old-car-1'), 'REL-C2 未完成实时核对前旧马车保留在列表');
  // 未计算（如主开关关闭/锁定时）持久化不得用空候选覆盖旧快照
  const beforeEmptyPersist = b.runtime.caravanSavedList.slice();
  b.runtime.candidatesStore.caravan = [];
  b.runtime._caravanListComputedPid = null;
  b.h.MapSampler._persistRegistry(true);
  const keptSnap = (b.w.GM_getValue('sgbh_map_registry_v1', null) || {})['900001'] || {};
  eq(JSON.stringify((keptSnap.caravans || []).map((x) => x.caravanId)), JSON.stringify(beforeEmptyPersist.map((x) => x.caravanId)), 'REL-C2b 未计算候选时持久化保留旧快照');
  b.runtime.candidatesStore.caravan = top;
  b.runtime._caravanListComputedPid = '900001';
  // 锁定/未绑定状态不得覆盖快照
  b.runtime.candidatesStore.caravan = [];
  b.runtime.locked = true;
  b.runtime.currentProfileId = null;
  b.h.MapSampler._persistRegistry(true);
  b.runtime.locked = false;
  b.runtime.currentProfileId = '900001';
  const lockedSnap = (b.w.GM_getValue('sgbh_map_registry_v1', null) || {})['900001'] || {};
  eq((lockedSnap.caravans || []).map((x) => x.caravanId).join(','), 'old-car-1', 'REL-C2b2 锁定态持久化不清空旧快照');
  b.runtime.candidatesStore.caravan = top;
  b.runtime.caravanListVerifiedAt = NOW + 1000;
  b.runtime.caravanListCount = 0;
  top = b.h.PanelQueries.computeCaravanTop5(true);
  ok(top.some((c) => String(c.caravanId) === 'old-car-1'), 'REL-C2c 列表未成功读到时仅凭事件不判缺失');
  b.runtime.caravanListCount = 12;
  b.h.CaravanProto.protoCandidates = () => [{ caravanId: 'live-other', quality: 5, qualitySource: 'proto', legendary: true, labels: ['金色'], kind: 'personal', x: 1, y: 2, lastSeen: NOW }];
  top = b.h.PanelQueries.computeCaravanTop5(true);
  ok(top.some((c) => String(c.caravanId) === 'old-car-1'), 'REL-C2d 列表达到 12 条上限时缺失不判无效');
  b.runtime.caravanListCount = 1;
  b.runtime.caravanListParsedAt = NOW;
  top = b.h.PanelQueries.computeCaravanTop5(true);
  ok(top.some((c) => String(c.caravanId) === 'old-car-1'), 'REL-C2e 当次未成功解析列表时不按旧 count 判缺失');
  b.runtime.caravanListParsedAt = NOW + 1000;
  top = b.h.PanelQueries.computeCaravanTop5(true);
  ok(!top.some((c) => String(c.caravanId) === 'old-car-1'), 'REL-C3 新鲜列表核对后缺失才清除旧马车');
  ok(!b.runtime.mapRegistry.has('caravan|id:old-car-1'), 'REL-C4 清除同步移除登记表旧条目');
  // 位置回包 status != 0 作为明确的无效确认；但实时列表仍出现时不能被无效记录永久遮掉
  b.runtime.caravanListVerifiedAt = 0;
  b.runtime.caravanListCount = 0;
  b.h.CaravanProto.protoCandidates = () => [];
  b.runtime.caravanSavedList = [{ mapX: 12, mapY: 34, caravanId: 'old-car-2', quality: 5, qualitySource: 'proto', legendary: true, labels: ['金色'], metaId: '115', lastSeen: NOW, source: 'protoList' }];
  b.runtime.caravanInvalidIds = { 'old-car-2': NOW };
  b.h.CaravanProto._locCachePut('old-car-2', 12, 34, 'test-loc', 0, 'personal');
  top = b.h.PanelQueries.computeCaravanTop5(true);
  ok(!top.some((c) => String(c.caravanId) === 'old-car-2'), 'REL-C5 位置回包确认无效后清除旧马车');
  b.h.CaravanProto.protoCandidates = () => [{ caravanId: 'live-car-9', quality: 5, qualitySource: 'proto', legendary: true, labels: ['金色'], kind: 'personal', x: 3, y: 4 }];
  b.runtime.caravanInvalidIds = { 'live-car-9': NOW };
  top = b.h.PanelQueries.computeCaravanTop5(true);
  ok(top.some((c) => String(c.caravanId) === 'live-car-9'), 'REL-C5b 实时列表重新出现时无效记录不永久阻止');
  b.runtime.caravanSavedList = [];
  // 切换档案清空旧档案的列表校验状态
  b.runtime.caravanListVerifiedAt = NOW + 1000;
  b.runtime.caravanListCount = 5;
  b.runtime.caravanListParsedAt = NOW + 1000;
  b.runtime.caravanInvalidIds = { 'stale-id': NOW };
  b.runtime.currentProfileId = '900002';
  b.h.MapSampler._restoreRegistry();
  eq([b.runtime.caravanListVerifiedAt, b.runtime.caravanListCount, b.runtime.caravanListParsedAt, Object.keys(b.runtime.caravanInvalidIds).length].join('/'), '0/0/0/0', 'REL-C6 切档清空旧档列表校验状态与无效记录');
}

// =====================================================================
console.log('\n=== C-INV: 失效马车保留在清单末尾并置灰（与宝藏失效一致） ===');
{
  clearCreated();
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env);
  const runtime = ctx.runtime;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.mapRegistry.clear();
  runtime.caravanSavedList = [
    { caravanId: 'inv-ok', metaId: '115', quality: 5, qualitySource: 'proto', legendary: true, lastSeen: NOW, mapX: 10, mapY: 20, bePlunderCount: 0 },
    { caravanId: 'inv-gone', metaId: '115', quality: 5, qualitySource: 'proto', legendary: true, lastSeen: NOW, mapX: 30, mapY: 40, bePlunderCount: 0 }
  ];
  runtime.caravanInvalidIds = { 'inv-gone': NOW };
  const box = findByAttr('data-sgbh-map-car-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapCarListEl = box;
  ['inv-ok', 'inv-gone'].forEach((k) => ctx.h.CaravanProto._locCachePut(k, 12, 34, 'test-loc', 0, 'personal'));
  const top = ctx.h.PanelQueries.computeCaravanTop5(true);
  eq(top.map((c) => String(c.caravanId)).join(','), 'inv-ok', 'INV1 失效马车不进有效候选返回值');
  eq((runtime.candidatesStore.caravanInvalid || []).map((c) => String(c.caravanId)).join(','), 'inv-gone', 'INV2 失效马车进入 caravanInvalid 列表');
  const html = String(box.innerHTML || '');
  ok(/已失效/.test(html), 'INV3 失效卡片显示「已失效」');
  ok(/grayscale\(1\)/.test(html), 'INV4 失效卡片置灰（filter:grayscale(1)）');
  ok(html.indexOf('data-sgbh-caravan-delete="inv-ok"') < html.indexOf('data-sgbh-caravan-delete="inv-gone"'), 'INV5 失效排在有效之后');
  const log = ctx.findLogs('caravan/candidates').pop() || {};
  eq((log.fields || {}).invalidKept, 1, 'INV6 日志记 invalidKept=1');
  runtime.caravanSavedList = [];
  ctx.h.PanelQueries.computeCaravanTop5(true);
  eq((runtime.candidatesStore.caravanInvalid || []).length, 1, 'INV7 失效条目跨计算保留（仍灰显）');
  ctx.h.CaravanProto.protoCandidates = () => [{ caravanId: 'inv-gone', quality: 5, qualitySource: 'proto', legendary: true, labels: ['金色'], kind: 'personal', x: 3, y: 4, remainRob: 2 }];
  const top2 = ctx.h.PanelQueries.computeCaravanTop5(true);
  ok(top2.some((c) => String(c.caravanId) === 'inv-gone'), 'INV8 实时来源重新命中 → 恢复有效');
  eq((runtime.candidatesStore.caravanInvalid || []).length, 0, 'INV9 恢复有效后移出失效列表');
  ctx.h.PanelQueries.computeCaravanTop5(true);
  eq((runtime.candidatesStore.caravanInvalid || []).length, 0, 'INV10 恢复后再次计算仍不再灰显');
}

console.log('\n=== C-ITEMS: 12 条传奇候选（≥10）→ 日志 items 样例裁到前 8 条 ===');
{
  function wagon(id, metaId) {
    return { id: { valueOf: () => id }, mapArmy: { startX: 12, startY: 34, endX: 12, endY: 34, endTime: NOW + 60000, totalTime: 60000 }, trade: { metaId: { valueOf: () => Number(metaId) }, id: { valueOf: () => id }, bePlunderCount: 1 } };
  }
  // 12 条传奇：只有候选数超过 8 条，items 的 8 条上限才真正被触发（E2b 的 8 条候选回退到 12 也看不出来）。
  const QUALITIES = {};
  for (let i = 0; i < 12; i++) QUALITIES[String(1161 + i)] = 5;
  const wagons = Object.keys(QUALITIES).map((m, i) => wagon('380600000003' + String(1161 + i), m));
  const env = caravanEnv({ now: NOW, wagons, qualityRows: QUALITIES });
  const ctx = bootHelper(env);
  const top = ctx.h.PanelQueries.computeCaravanTop5(true);
  eq(top.length, 12, 'ITEMS1 12 条传奇全部返回（items 截断不影响清单）');
  const log = ctx.findLogs('caravan/candidates').pop();
  const items = (log && log.fields && log.fields.items) || [];
  eq(log && log.fields.listed, 12, 'ITEMS2 listed=12（条数以主值为准）');
  eq(items.length, 8, 'ITEMS3 日志 items 样例最多 8 条（12 条候选时裁到 8）');
  eq(items.map((x) => String(x.metaId)).join(','), top.slice(0, 8).map((t) => String(t.metaId || '')).join(','),
    'ITEMS4 items 是清单前 8 条的样例（顺序与清单一致）');
}

// =====================================================================
console.log('\n=== C-LRL: caravan/location-request 发送日志字段瘦身（静态常量不再输出，动态字段仍在） ===');
{
  const clock = makeClock(NOW);
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  const C = ctx.h.CaravanProto;
  const WID = 3807000000010201;
  ctx.clearLogs();
  const out = C._requestLocations([{ wagonId: String(WID), idRaw: WID, kind: 'personal', metaId: '115' }], 'lrl');
  eq(out.sent, 1, 'LRL1 位置请求发出 1 包（发送日志场景前提）');
  const sentLogs = ctx.findLogs('caravan/location-request').filter((l) => l.msg === 'caravan location request (read-only)');
  eq(sentLogs.length, 1, 'LRL2 出现 1 条发送日志');
  const f = (sentLogs[0] || {}).fields || {};
  // 静态常量（每轮都一样）已从发送日志删掉：回退会把这 5 个字段带回来。
  eq(f.idGapMs, undefined, 'LRL3 发送日志不输出静态常量 idGapMs');
  eq(f.globalGapMs, undefined, 'LRL4 发送日志不输出静态常量 globalGapMs');
  eq(f.maxPerRound, undefined, 'LRL5 发送日志不输出静态常量 maxPerRound');
  eq(f.readOnly, undefined, 'LRL6 发送日志不输出静态常量 readOnly');
  eq(f.cameraMoved, undefined, 'LRL7 发送日志不输出静态常量 cameraMoved');
  // 动态字段（每次发送都可能不同）必须保留。
  ok(typeof f.wagonIdMask === 'string' && f.wagonIdMask !== '' && f.wagonIdMask !== String(WID),
    'LRL8 动态字段 wagonIdMask 仍在且已掩码（' + f.wagonIdMask + '）');
  eq(f.metaId, '115', 'LRL9 动态字段 metaId 仍在');
  ok(typeof f.msgKey === 'number', 'LRL10 动态字段 msgKey 仍在（数值消息键）');
  eq(f.sent, 1, 'LRL11 动态字段 sent 仍在（当次计数=1）');
  eq(f.replies, 0, 'LRL12 动态字段 replies 仍在（初始回包计数=0）');
}

// =====================================================================
console.log('\n=== C-I64: 无 raw Int64 的位置请求按安全整数/hex 构造 caravanId ===');
{
  // 官方 int64.ts 的 setValue 把字符串按十六进制解析：把十进制串直接传构造器会被服务端拒包（status=1）。
  const clock = makeClock(NOW);
  const env = caravanEnv({ now: NOW });
  env.win.cc.Int64 = function Int64(v) { this.arg = v; this.v = String(v); };
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  const C = ctx.h.CaravanProto;
  env.sentPackets.length = 0;
  const R1 = '3807000000010301';
  const out1 = C._requestLocations([{ wagonId: R1, kind: 'personal', metaId: '115' }], 'i64-1');
  eq(out1.sent, 1, 'I64-1 无 raw id 的位置请求发出 1 包');
  const p1 = env.sentPackets[env.sentPackets.length - 1];
  const a1 = p1 && p1.pkt && p1.pkt.caravanId && p1.pkt.caravanId.arg;
  ok(typeof a1 === 'number', 'I64-2 <=2^53 的 id 以 number 传给 Int64 构造器（不是十进制字符串）', a1);
  eq(a1, Number(R1), 'I64-3 number 值与十进制 id 相等');
  clock.advance(1000);
  env.sentPackets.length = 0;
  const R2 = '9007199254740993';
  const out2 = C._requestLocations([{ wagonId: R2, kind: 'personal', metaId: '115' }], 'i64-2');
  eq(out2.sent, 1, 'I64-4 >2^53 的 id 也发 1 包');
  const p2 = env.sentPackets[env.sentPackets.length - 1];
  const a2 = p2 && p2.pkt && p2.pkt.caravanId && p2.pkt.caravanId.arg;
  ok(typeof a2 === 'string' && /^0x[0-9a-f]+$/.test(a2), 'I64-5 >2^53 的 id 传 0x 十六进制串', a2);
  eq(typeof a2 === 'string' ? BigInt(a2).toString() : '', R2, 'I64-6 0x 串按 BigInt 还原等于原 id');
  clock.advance(1000);
  env.sentPackets.length = 0;
  const rawObj = { raw: true };
  const R3 = '3807000000010303';
  C._requestLocations([{ wagonId: R3, idRaw: rawObj, kind: 'personal', metaId: '115' }], 'i64-3');
  const p3 = env.sentPackets[env.sentPackets.length - 1];
  eq(p3 && p3.pkt && p3.pkt.caravanId, rawObj, 'I64-7 有 raw Int64 时原样使用（不重建）');
}

// =====================================================================
console.log('\n=== C-RELOGIN: 重新登录后快照马车坐标自动刷新（缓存套用 / 主动请求 / 失效剔除） ===');
{
  const ID1 = '3807000000030001';
  const ID2 = '3807000000030002';
  const clock = makeClock(NOW);
  const env = caravanEnv({ now: NOW, qualityRows: { '115': 5 } });
  env.win.cc.director = { getScene: () => ({ name: 'slg_worldmap' }) };
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  const PQ = ctx.h.PanelQueries;
  const C = ctx.h.CaravanProto;
  ctx.runtime.currentProfileId = '900001';
  ctx.runtime.mapRegistry.clear();
  ctx.runtime.caravanSavedList = [
    { caravanId: ID1, metaId: '115', quality: 5, qualitySource: 'proto', legendary: true, lastSeen: NOW, mapX: 10, mapY: 20 },
    { caravanId: ID2, metaId: '115', quality: 5, qualitySource: 'proto', legendary: true, lastSeen: NOW, mapX: 30, mapY: 40 }
  ];
  env.sentPackets.length = 0;
  const top1 = PQ.computeCaravanTop5(true);
  eq(top1.length, 2, 'RL1 快照两辆传奇都进候选（重新登录后列表不清空）');
  const sentFirst = env.sentPackets.filter((p) => p && p.key === 7033).map((p) => String(p.pkt.caravanId && p.pkt.caravanId.v));
  eq(sentFirst.length, 1, 'RL2 无本次会话位置缓存的快照马车自动发位置请求（每轮 1 包）');
  clock.advance(1000);
  env.sentPackets.length = 0;
  PQ.computeCaravanTop5(true);
  const sentSecond = env.sentPackets.filter((p) => p && p.key === 7033).map((p) => String(p.pkt.caravanId && p.pkt.caravanId.v));
  eq(sentFirst.concat(sentSecond).sort().join(','), [ID1, ID2].sort().join(','), 'RL2b 两辆无缓存快照马车分轮全部发到位置请求');

  // 回包 status 0 → 写缓存 → 下一次计算套用到快照条目（坐标更新）
  C._locCachePut(ID1, 123, 456, 'loc-query');
  env.sentPackets.length = 0;
  const top2 = PQ.computeCaravanTop5(true);
  const e1 = top2.filter((x) => String(x.caravanId) === ID1)[0];
  eq(e1 && e1.x, 123, 'RL3 本次会话位置缓存套用到 saved 条目（x 更新）');
  eq(e1 && e1.y, 456, 'RL3 本次会话位置缓存套用到 saved 条目（y 更新）');
  eq(e1 && e1.posKind, 'query', 'RL4 posKind=query');
  ok(!env.sentPackets.some((p) => p && p.key === 7033 && String(p.pkt.caravanId && p.pkt.caravanId.v) === ID1),
    'RL5 已有位置缓存的快照马车不再重复请求');

  // 回包 status!=0 → 记失效 → 下一次计算剔除
  env.state.nextReply = { caravanId: ID2, status: 1 };
  const failR = C._handleLocReply('personal', [1], 'GcCaravanTradeArmy');
  eq(failR.status, 1, 'RL6 失效回包 status=1');
  const top3 = PQ.computeCaravanTop5(true);
  eq(top3.map((x) => String(x.caravanId)).join(','), ID1, 'RL7 失效快照马车被剔除，有效的那辆保留');

  // 位置缓存过期 / 清空：saved 条目的旧坐标不再当当前坐标，并且重新发位置请求
  clock.advance(120000);
  C._resetLocCache();
  env.sentPackets.length = 0;
  const top4 = PQ.computeCaravanTop5(true);
  const e4 = top4.filter((x) => String(x.caravanId) === ID1)[0] || null;
  eq(e4 && e4.mapX, null, 'RL8 位置缓存过期 → snapshot 条目不拿旧坐标当当前坐标（mapX 清空，界面显示位置未知）');
  ok(env.sentPackets.some((p) => p && p.key === 7033 && String(p.pkt.caravanId && p.pkt.caravanId.v) === ID1),
    'RL9 缓存过期后重新发位置请求（不再是一次性锁死）');
}

console.log('\n=== C-DEL: 马车候选单条删除（持久化抑制） ===');
{
  const IDA = '3807000000040001';
  const IDB = '3807000000040002';
  const env = caravanEnv({ now: NOW, qualityRows: { '115': 5 } });
  const ctx = bootHelper(env);
  ctx.runtime.currentProfileId = '900001';
  ctx.runtime.mapRegistry.clear();
  ctx.runtime.caravanSavedList = [
    { caravanId: IDA, metaId: '115', quality: 5, qualitySource: 'proto', legendary: true, lastSeen: NOW, mapX: 10, mapY: 20 },
    { caravanId: IDB, metaId: '115', quality: 5, qualitySource: 'proto', legendary: true, lastSeen: NOW, mapX: 30, mapY: 40 }
  ];
  const PQ = ctx.h.PanelQueries;
  const top1 = PQ.computeCaravanTop5(true);
  eq(top1.length, 2, 'CDEL1 删除前两辆传奇候选都在');
  ok(String((ctx.runtime.panels && ctx.runtime.panels.mapCarListEl ? ctx.runtime.panels.mapCarListEl.innerHTML : '')).indexOf('data-sgbh-caravan-delete="' + IDA + '"') !== -1,
    'CDEL2 候选卡片带 data-sgbh-caravan-delete 删除按钮（按 caravanId）');
  PQ._caravanDeleteSuppress(IDA);
  const top2 = PQ.computeCaravanTop5(true);
  eq(top2.map((x) => String(x.caravanId)).join(','), IDB, 'CDEL3 删除后该条不再进候选（抑制生效）');
  const rawDel = ctx.w.GM_getValue('sgbh_caravan_deleted_v1', null) || {};
  ok(rawDel['900001|' + IDA] > 0, 'CDEL4 删除写入持久化存储（key=profile|caravanId）');
  ctx.runtime.caravanSavedList = [
    { caravanId: IDA, metaId: '115', quality: 5, qualitySource: 'proto', legendary: true, lastSeen: NOW, mapX: 10, mapY: 20 }
  ];
  eq(ctx.h.PanelQueries.computeCaravanTop5(true).filter((x) => String(x.caravanId) === IDA).length, 0,
    'CDEL5 重新计算仍抑制（持久化读取生效）');
}

// =====================================================================
console.log('\n=== C-DEL2: 删除抑制只压旧残留；协议实时来源仍在的传奇恢复显示 ===');
{
  const IDX = '3807000000050001';
  const wagon = (id, roleId) => ({ id: { valueOf: () => id }, roleId: roleId, mapArmy: { startX: 12, startY: 34, endX: 12, endY: 34, endTime: NOW + 60000, totalTime: 60000 }, trade: { metaId: { valueOf: () => 115 }, id: { valueOf: () => id }, bePlunderCount: 0 } });
  const env = caravanEnv({ now: NOW, qualityRows: { '115': 5 }, wagons: [wagon(IDX, '900002')] });
  const ctx = bootHelper(env);
  ctx.runtime.currentProfileId = '900001';
  ctx.w.GM_setValue('sgbh_caravan_deleted_v1', { ['900001|' + IDX]: NOW });
  ctx.runtime.mapRegistry.clear();
  ctx.runtime.caravanSavedList = [];
  ctx.clearLogs();
  const top = ctx.h.PanelQueries.computeCaravanTop5(true);
  eq(top.filter((x) => String(x.caravanId) === IDX).length, 1, 'CDEL2a 协议实时来源仍在 → 删除抑制不再隐藏该传奇');
  const clog = ctx.findLogs('caravan/candidates').pop();
  eq(clog && clog.fields.deletedSuppressed, 0, 'CDEL2b deletedSuppressed=0（实时来源命中不计数）');
}

// =====================================================================
console.log('\n=== C-SCENE2: 场景视觉子节点向上回溯 marchData；空 id 行不发位置请求 ===');
{
  const QUALITIES = { '115': 5, '114': 4, '113': 3, '112': 2, '111': 1 };
  const sEnv = caravanEnv({ now: NOW, qualityRows: QUALITIES });
  sEnv.win.cc.Label = function Label() {};
  function mkNode(name, opt) {
    const o = opt || {};
    const node = {
      name: name, activeInHierarchy: true, children: [], parent: o.parent || null, _components: o.components || [],
      getComponent(t) { if (t === sEnv.win.cc.Label) return o.label ? { string: o.label } : null; return null; },
      getChildByName(n) { return (node.children || []).filter((c) => c.name === n)[0] || null; }
    };
    if (o.parent) o.parent.children.push(node);
    return node;
  }
  const scene = mkNode('slg_worldmap', {});
  sEnv.win.cc.director = { getScene: () => scene };
  const layer = mkNode('MapLayer', { parent: scene });
  // 实体节点挂 marchData；视觉子节点 mapWagon_5 本身没有组件
  const ent = mkNode('MapWorldMarchArmyEntity9001', { parent: layer, components: [{ marchData: { armyType: 'CARAVAN_TRADE', gridX: 500, gridY: 600, caravanPlunder: { trade: { id: 'scene-parent-1', metaId: 115, bePlunderCount: 0 } } } }] });
  mkNode('mapWagon_5', { parent: ent, label: '传奇' });
  // 只有 metaId、没有任何 id 的马车节点（旧实现会发 no-wagon-id 位置请求）
  const ent2 = mkNode('MapWorldMarchArmyEntity9002', { parent: layer, components: [{ marchData: { armyType: 'CARAVAN_TRADE', gridX: 700, gridY: 800, caravanPlunder: { trade: { metaId: 115, bePlunderCount: 0 } } } }] });
  mkNode('mapWagon_5', { parent: ent2, label: '传奇' });
  const sCtx = bootHelper(sEnv);
  selectProfile(sCtx);
  sCtx.runtime.searchSession = null;
  sCtx.runtime.mapRegistry.clear();
  sCtx.h.MapSampler.scanOnce();
  const reg = [];
  sCtx.runtime.mapRegistry.forEach((v) => { if (v && v.type === 'caravan') reg.push(v); });
  const hit = reg.filter((v) => v.caravanStructured && String(v.caravanStructured.caravanId) === 'scene-parent-1')[0];
  ok(!!hit, 'SCENE2a 视觉子节点 mapWagon_5 向上取到实体 marchData（caravanId=scene-parent-1）');
  eq(hit && hit.caravanStructured && hit.caravanStructured.cargoQuality, 5, 'SCENE2b 品质读到 5（不再 unknown）');
  const topS = sCtx.h.PanelQueries.computeCaravanTop5(true);
  eq(topS.filter((x) => String(x.caravanId) === 'scene-parent-1').length, 1, 'SCENE2c 场景传奇进候选');
  sCtx.clearLogs();
  sCtx.h.CaravanProto.protoCandidates('needloc-test');
  const lr = sCtx.findLogs('caravan/location-request');
  ok(!lr.some((l) => l.fields && l.fields.reasons && l.fields.reasons['no-wagon-id']), 'SCENE2d 无 id 场景行不再触发 no-wagon-id 位置请求');
}

// =====================================================================
console.log('\n=== C-SELF: 马车列表不显示自己的马车（归属 == 当前角色 id） ===');
{
  const SELF = '900001';
  // ① 协议（他人商队）行：ownerId 取 row.roleId（decode showOtherWagons 用 e[r].roleId）
  const wagon = (id, roleId) => ({ id: { valueOf: () => id }, roleId: roleId, mapArmy: { startX: 12, startY: 34, endX: 12, endY: 34, endTime: NOW + 60000, totalTime: 60000 }, trade: { metaId: { valueOf: () => 115 }, id: { valueOf: () => id }, bePlunderCount: 0 } });
  const env = caravanEnv({ now: NOW, qualityRows: { '115': 5 }, wagons: [wagon('3807000000020001', SELF), wagon('3807000000020002', '900002')] });
  const ctx = bootHelper(env);
  ctx.runtime.currentProfileId = SELF;
  const C = ctx.h.CaravanProto;
  const raw = C.protoCandidates('self-test');
  const personal = raw.filter((r) => r && r.kind === 'personal');
  eq(personal.length, 1, 'SELF1 协议行里自己的（roleId=self）被排除，只剩别人的 1 条');
  eq(String(personal[0] && personal[0].caravanId), '3807000000020002', 'SELF2 保留的是别人的那条');
  eq(String(personal[0] && personal[0].ownerId), '900002', 'SELF3 条目带 ownerId（别人的 id）');

  // ② 地图登记表 / 面板行：caravanStructured.ownerId 等于自己 → 不进候选（新环境，排除协议行的干扰）
  const env2 = caravanEnv({ now: NOW, qualityRows: { '115': 5 } });
  env2.win.cc.director = { getScene: () => ({ name: 'slg_worldmap' }) };
  const ctx2 = bootHelper(env2);
  ctx2.runtime.currentProfileId = SELF;
  const PQ2 = ctx2.h.PanelQueries;
  ctx2.runtime.mapRegistry.clear();
  ctx2.runtime.caravanSavedList = [];
  const seed = (key, id, owner) => {
    ctx2.runtime.mapRegistry.set(key, {
      type: 'caravan', path: 'slg_worldmap/MapLayer/马车_' + id, name: '马车_' + id, labels: ['马车'],
      coords: [], firstSeen: NOW, lastSeen: Date.now(), instanceId: id, mapX: 5, mapY: 6, fields: {}, samples: [],
      caravanStructured: { cargoQuality: 5, ownerId: owner }
    });
  };
  seed('caravan|self', '3807000000020003', SELF);
  seed('caravan|other', '3807000000020004', '900002');
  const top2 = PQ2.computeCaravanTop5(true);
  eq(top2.length, 1, 'SELF4 登记表里自己的马车被排除，只剩别人的 1 条');
  eq(String(top2[0] && top2[0].caravanId), '3807000000020004', 'SELF5 保留的是别人的那条');

  // ③ 存档快照（saved）同样按 ownerId 排除自己
  ctx2.runtime.mapRegistry.clear();
  ctx2.runtime.caravanSavedList = [
    { mapX: 12, mapY: 34, caravanId: '3807000000020005', ownerId: SELF, quality: 5, qualitySource: 'proto', legendary: true, lastSeen: NOW },
    { mapX: 12, mapY: 34, caravanId: '3807000000020006', ownerId: '900002', quality: 5, qualitySource: 'proto', legendary: true, lastSeen: NOW }
  ];
  ['3807000000020005','3807000000020006'].forEach(function(k){ ctx2.h.CaravanProto._locCachePut(k, 12, 34, 'test-loc', 0, 'personal'); });
    const top3 =PQ2.computeCaravanTop5(true);
  eq(top3.map((t) => String(t.caravanId)).join(','), '3807000000020006', 'SELF6 saved 快照里自己的被排除，别人的保留');

  // ④ 场景（map sampler）节点：caravanStructuredOf 读 md.ownerId，且自己的节点不进候选
  const env3 = caravanEnv({ now: NOW, qualityRows: { '115': 5 } });
  env3.win.cc.Label = function Label() { };
  const mkNode = (name, opt) => {
    const o = opt || {};
    const node = {
      name: name, activeInHierarchy: true, children: [], parent: o.parent || null, _components: o.components || [],
      getComponent(t) { if (t === env3.win.cc.Label) return o.label ? { string: o.label } : null; return null; },
      getChildByName(n) { return (node.children || []).filter((c) => c.name === n)[0] || null; }
    };
    if (o.parent) o.parent.children.push(node);
    return node;
  };
  const scene = mkNode('slg_worldmap', {});
  env3.win.cc.director = { getScene: () => scene };
  const layer = mkNode('MapLayer', { parent: scene });
  mkNode('caravan_self', { parent: layer, label: '马车', components: [{ marchData: { armyType: 'CARAVAN_TRADE', gridX: 11, gridY: 12, ownerId: 900001, caravanPlunder: { trade: { id: 'scene-self', metaId: 115, bePlunderCount: 0 } } } }] });
  mkNode('caravan_other', { parent: layer, label: '马车', components: [{ marchData: { armyType: 'CARAVAN_TRADE', gridX: 21, gridY: 22, ownerId: 900002, caravanPlunder: { trade: { id: 'scene-other', metaId: 115, bePlunderCount: 0 } } } }] });
  const ctx3 = bootHelper(env3);
  ctx3.runtime.currentProfileId = SELF;
  ctx3.runtime.searchSession = null;
  ctx3.h.MapSampler.scanOnce();
  const reg3 = [];
  ctx3.runtime.mapRegistry.forEach((v) => { if (v && v.type === 'caravan') reg3.push(v); });
  const selfReg = reg3.filter((v) => String(v.instanceId) === 'scene-self')[0];
  eq(selfReg && selfReg.caravanStructured && selfReg.caravanStructured.ownerId, SELF,
    'SELF7 caravanStructuredOf 读到了 md.ownerId（原始 id，不是掩码）');
  const top4 = ctx3.h.PanelQueries.computeCaravanTop5(true);
  eq(top4.map((t) => String(t.caravanId)).join(','), 'scene-other', 'SELF8 场景节点里自己的马车不进候选，别人的保留');
}

// =====================================================================
console.log('\n=== C-TH30: caravan/event-refresh 日志 30s 节流（窗口内不重复写，过窗后能再写） ===');
{
  const clock = makeClock(NOW);
  const env = caravanEnv({ now: NOW, qualityRows: { '115': 5 } });
  env.win.cc.director = { getScene: () => ({ name: 'slg_worldmap' }) };
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  const MS = ctx.h.MapSampler;
  ctx.runtime.searchSession = null;
  ctx.clearLogs();
  MS._caravanEventRefresh('GET_OTHER_GOODS_WAGON_DATAS');
  eq(ctx.findLogs('caravan/event-refresh').length, 1, 'TH30-1 首次事件刷新写一条日志');
  clock.advance(2000);   // 已过 1s 事件合并窗口，但仍在 30s 日志节流窗口内
  MS._caravanEventRefresh('GET_OTHER_GOODS_WAGON_DATAS');
  eq(ctx.findLogs('caravan/event-refresh').length, 1, 'TH30-2 30s 窗口内第二次触发不再写日志');
  clock.advance(29000);  // 距首次写入 31s
  MS._caravanEventRefresh('GET_OTHER_GOODS_WAGON_DATAS');
  eq(ctx.findLogs('caravan/event-refresh').length, 2, 'TH30-3 过 30s 后重新写一条日志');
}

// =====================================================================
console.log('\n=== C-TH30b: caravan/list-request 日志 30s 节流（10s 请求门已过但仍不写日志） ===');
{
  const clock = makeClock(NOW);
  const env = caravanEnv({ now: NOW });
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  const C = ctx.h.CaravanProto;
  ctx.clearLogs();
  eq(C.requestList('th-lr-1'), true, 'TH30b-1 首次列表请求发出（场景前提）');
  eq(ctx.findLogs('caravan/list-request').length, 1, 'TH30b-2 首次列表请求写一条日志');
  clock.advance(11000);  // 过了 10s 请求间隔，仍在 30s 日志节流窗口内
  eq(C.requestList('th-lr-2'), true, 'TH30b-3 过了请求间隔可以再次请求（场景前提）');
  eq(ctx.findLogs('caravan/list-request').length, 1, 'TH30b-4 30s 窗口内第二次请求不再写日志');
  clock.advance(20000);  // 距首次写入 31s
  eq(C.requestList('th-lr-3'), true, 'TH30b-5 过窗后请求仍发出');
  eq(ctx.findLogs('caravan/list-request').length, 2, 'TH30b-6 过 30s 后重新写一条日志');
}

// =====================================================================
console.log('\n=== C-MS10: map/sample 10s 节流，窗口内 added/updated 累计到下一次日志 ===');
{
  const clock = makeClock(NOW);
  const env = caravanEnv({ now: NOW, qualityRows: { '115': 5 } });
  env.win.cc.Label = function Label() { };
  function mkNode(name, opt) {
    const o = opt || {};
    const node = {
      name: name, activeInHierarchy: true, children: [], parent: o.parent || null, _components: o.components || [],
      getComponent(t) { if (t === env.win.cc.Label) return o.label ? { string: o.label } : null; return null; },
      getChildByName(n) { return (node.children || []).filter((c) => c.name === n)[0] || null; }
    };
    if (o.parent) o.parent.children.push(node);
    return node;
  }
  function caravanNode(name, parent, gridX, gridY, id) {
    return mkNode(name, {
      parent, label: '传奇',
      components: [{ marchData: { armyType: 'CARAVAN_TRADE', gridX, gridY, caravanPlunder: { trade: { id, metaId: 115, bePlunderCount: 0 } } } }]
    });
  }
  const scene = mkNode('slg_worldmap', {});
  env.win.cc.director = { getScene: () => scene };
  const layer = mkNode('MapLayer', { parent: scene });
  caravanNode('caravan_ms_1', layer, 101, 201, 'ms-car-1');
  caravanNode('caravan_ms_2', layer, 301, 401, 'ms-car-2');
  const ctx = bootHelper(env, null, { Date: clock.FakeDate });
  selectProfile(ctx);
  ctx.runtime.searchSession = null;
  ctx.clearLogs();
  const MS = ctx.h.MapSampler;
  MS.scanOnce();
  const l1 = ctx.findLogs('map/sample');
  eq(l1.length, 1, 'MS1 首次扫描写一条 map/sample');
  eq([l1[0].fields.added, l1[0].fields.updated].join('/'), '2/0', 'MS2 首次日志 added=2 / updated=0');
  // 窗口内两次扫描：新登记 1 条 + 既有条目更新两轮 → 累计，但不逐拍刷日志。
  caravanNode('caravan_ms_3', layer, 501, 601, 'ms-car-3');
  clock.advance(1000);
  MS.scanOnce();
  eq(ctx.findLogs('map/sample').length, 1, 'MS3 10s 窗口内再扫不写新日志');
  clock.advance(1000);
  MS.scanOnce();
  eq(ctx.findLogs('map/sample').length, 1, 'MS4 窗口未到时一直不写日志（累计到下一次）');
  clock.advance(9000);   // 距首次写入 11s，窗口打开
  MS.scanOnce();
  const l2 = ctx.findLogs('map/sample');
  eq(l2.length, 2, 'MS5 过 10s 后写第二条 map/sample');
  eq([l2[1].fields.added, l2[1].fields.updated].join('/'), '1/8', 'MS6 第二条是窗口内累计值 added=1 / updated=8（1 新登记 + 2+3+3 更新）');
}

console.log('\n----------------------------------------');
console.log('马车部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
