// Shared stub environment for testing MobCampProto / treasure display layer.
import { loadHelper, makeEl } from './harness.mjs';

export function makeGameEnv() {
  const calls = {
    cameraMove: [], setFocusGrid: [], onlyMove: [], jump: [], sendMsg: [], logs: []
  };

  const camMgr = {
    currentCamera: {
      node: { position: { x: 100, y: 0, z: -50 } },
      orthoHeight: 2.6
    },
    cameraMoveToPos(worldPos, bl, zoom, dur, cb, curve) {
      calls.cameraMove.push({ worldPos: { ...worldPos }, bl, zoom, dur, curve });
      // 模拟镜头移动：currentCamera 跟着变（currentCamera=null 的用例只记录调用）
      if (this.currentCamera && this.currentCamera.node) {
        this.currentCamera.node.position = { x: worldPos.x, y: worldPos.y || 0, z: worldPos.z };
      }
      return Promise.resolve();
    },
    setFocusGrid(v) { calls.setFocusGrid.push(v); },
    onlyMoveCameraToPosImmediately(worldPos, bl) {
      calls.onlyMove.push({ worldPos: { ...worldPos }, bl });
      this.currentCamera.node.position = { x: worldPos.x, y: worldPos.y || 0, z: worldPos.z };
    }
  };

  const jumpUtils = {
    getCameraOrthoHeight() { return camMgr.currentCamera ? camMgr.currentCamera.orthoHeight : null; },
    jumpToMapPos(x, y, z, cb, flag, ortho, curve) {
      calls.jump.push({ x, y, z, flag, ortho, curve });
      return Promise.resolve();
    }
  };

  const grid = { occupyData: null };
  const MapGridContent = { instance: { getGrid(x, y) { return grid; } } };

  const MapUtils = {
    gridPosToWorldPos(x, y) { return { x: x + 0.5, y: 0, z: -(y + 0.5) }; },
    worldPosToGridPos(w) { return { x: Math.floor(w.x), y: Math.floor(-w.z) }; }
  };

  const worldBossRows = {
    100507: { id: 100507, rallyTime: '301|302', rallyCost: 18, energyCost: 5, power: 123456, level: 7, name: '山贼营寨Lv7' },
    201: { id: 201, rallyTime: '301|302', rallyCost: 25, energyCost: 5, power: 90000, level: 7, name: '山贼营寨Lv7(兜底)' },
    202: { id: 202, rallyTime: '301|303', rallyCost: 25, energyCost: 5, power: 91000, level: 7, name: '山贼营寨Lv7(兜底2)' }
  };
  const ConfigUtils = {
    GetRawConfigById(table, id) {
      const row = worldBossRows[String(id)];
      return row || null;
    },
    GetCfgRawList(table) { return Object.keys(worldBossRows).map((k) => worldBossRows[k]); }
  };

  const sentPackets = [];
  // 官方 MsgMgr.regMsgHandler(msg, handler, scope) 委托给 Notifier.listen：
  //   · 累加登记（不是「后注册覆盖先注册」），同一条消息可以有多个监听者；
  //   · 同一 (scope, handler 源文本) 重复登记被去重（官方按 handler.toString() 判定）；
  //   · unregMsgHandler(msg, handler, scope) 摘掉对应登记（MsgBus.off 摘空时要靠它解绑）；
  //   · 触发时依序调用同一个 msgKey 的全部监听，某个抛错不影响后面的监听（官方吞异常）。
  // msgHandlers[key] 仍保持「一个函数」的形态：内部依序触发全部监听，既有用例的调用点不用改。
  const msgListeners = {};
  const msgHandlers = {};
  const msgHandlerCalls = [];
  function msgScopeKeyOf(scope) { return (scope === null || scope === undefined) ? '' : String(scope); }
  function msgSigOf(scope, handler) {
    return msgScopeKeyOf(scope) + '|' + (typeof handler === 'function' ? handler.toString() : String(handler));
  }
  function msgListenersOf(key) {
    const k = String(key);
    return msgListeners[k] || (msgListeners[k] = []);
  }
  function msgTrigger(key, bytes) {
    const k = String(key);
    const list = (msgListeners[k] || []).slice();
    msgHandlerCalls.push({ key: k, listeners: list.length });
    let err = '';
    const results = [];
    list.forEach((x) => {
      try {
        results.push(x.handler.call(x.scope === null || x.scope === undefined ? undefined : x.scope, bytes));
      } catch (e) {
        // 官方 Notifier 对单个监听者的异常不做中断：后面的监听者照常被调用。
        err = err || String((e && e.message) || e);
      }
    });
    return { count: list.length, err, results };
  }
  function msgBindOf(key) {
    const k = String(key);
    return function (bytes) { return msgTrigger(k, bytes); };
  }
  function msgReg(key, handler, scope) {
    const k = String(key);
    const list = msgListenersOf(k);
    const sig = msgSigOf(scope, handler);
    if (!list.some((x) => x.sig === sig)) list.push({ scope: scope, handler, sig });
    msgHandlers[k] = msgBindOf(k);
  }
  function msgUnreg(key, handler, scope) {
    const k = String(key);
    const list = msgListeners[k];
    if (!list || list.length === 0) return 0;
    const sig = msgSigOf(scope, handler);
    const kept = list.filter((x) => !(x.handler === handler || x.sig === sig));
    const removed = list.length - kept.length;
    if (kept.length === 0) { delete msgListeners[k]; delete msgHandlers[k]; }
    else { msgListeners[k] = kept; }
    return removed;
  }
  const MsgMgr = {
    sendMsg(pkt, key) { sentPackets.push({ pkt, key }); calls.sendMsg.push({ key, setoutType: pkt && pkt.setoutType, timeMetaId: pkt && pkt.timeMetaId }); },
    regMsgHandler(key, cb, scope) { msgReg(key, cb, scope); },
    unregMsgHandler(key, cb, scope) { return msgUnreg(key, cb, scope); }
  };

  class CgArmySetout {}
  class CgMapSearch {}
  class CgMapSearchInfo {}

  const state = { nextReply: null };
  const NetUtils = {
    UnpackageThriftMessageFromBytesArray(bytes, cls) {
      return state.nextReply;
    }
  };

  class GcMapSearch {}
  // GcMapSearchInfo(316)：搜索信息回包（等级上限 / 可攻击等级）。少了它 mobUnpack 只会报 no-sg-class。
  class GcMapSearchInfo {}
  class GcArmySetout {}
  class CgAutoRallyDetail {}
  class GcAutoRallyDetail {}
  class GcAntiquePitRob {}
  class GcAntiquePitHelp {}
  class GcAntiquePitReward {}

  const sg = {
    CgArmySetout, CgMapSearch, CgMapSearchInfo, GcMapSearch, GcMapSearchInfo, GcArmySetout, CgAutoRallyDetail, GcAutoRallyDetail, GcAntiquePitRob, GcAntiquePitHelp, GcAntiquePitReward,
    // 0.2.18：补官方枚举值（吕布集结 = PsArmyType.RALLY_ALLIANCE_BOSS(77) /
    // PsMapNodeType.ALLIANCE_BOSS(31)），供 protoIsLvBuMass 分类器断言用。
    PsArmyType: { ATTACK: 1, WORLD_BOSS_ATTACK: 19, RALLY_ALLIANCE_BOSS: 77, CITY_JOIN: 11 },
    PsMapNodeType: { NPC: 2, WORLD_BOSS: 6, ALLIANCE_BOSS: 31, CITY: 1 },
    PsSearchType: { NPC: 1, WORLD_BOSS: 3 },
    // 官方 sendSearchResMsg 的 id 来源：FOOD=3, WOOD=4, COAL=5, IRON=6（COAL 即 WATER）。
    PsCurrency: { FOOD: 3, WOOD: 4, WATER: 5, COAL: 5, IRON: 6 }
  };

  const win = {
    sg,
    cc: {
      slgMapCameraManager: camMgr,
      MapGridContent,
      MapUtils,
      MapJumpUtils: jumpUtils,
      ConfigUtils,
      MsgMgr,
      NetUtils,
      MsgType: { CgMapSearch: 313, GcMapSearch: 314, CgMapSearchInfo: 315, GcMapSearchInfo: 316, CgArmySetout: 411, GcArmySetout: 417, GcNoticeInfo: 1160, CgAutoRallyDetail: 6853, GcAutoRallyDetail: 6854, GcAntiquePitRob: 9807, GcAntiquePitHelp: 9805, GcAntiquePitReward: 9810 },
      CfgName: { WorldBoss: 'CfgWorldBoss' },
      CommonData: { instance: { stamina: 120 } }
    }
  };

  return {
    win, calls, camMgr, jumpUtils, grid, MapGridContent, MapUtils, ConfigUtils, sg, sentPackets, worldBossRows, MsgMgr, msgHandlers,
    // 官方累加语义的可观测面：按 msgKey 取当前登记的监听者数量 / 触发记录（断言「多个 handler 并存」用）。
    msgListeners, msgHandlerCalls,
    msgListenerCount(key) { return (msgListeners[String(key)] || []).length; },
    msgTrigger(key, bytes) { return msgTrigger(key, bytes); },
    NetUtils, state
  };
}

export function bootHelper(gameEnv, mutate, globals) {
  // 0.2.23：第三个参数 globals 让测试注入伪计时器（setTimeout/setInterval/Date），
  // 用于「10s tick 频率」这类不能真等 10s 的断言（旧调用方式 bootHelper(env, mutate) 不受影响）。
  const w = loadHelper(globals || {});
  const h = w.__sgbhHelper;
  const runtime = h.runtime;
  // 注入逻辑窗口 + 解锁 + 配置档案
  runtime.discovered = { logicWin: gameEnv.win, canvasEl: makeEl('canvas'), root: null, frames: [] };
  // 停掉 FrameDiscovery 轮询：stub 环境没有真实 frames，否则每次轮询都会把 discovered.logicWin 置空。
  try { if (runtime.framePollTimer !== null) clearInterval(runtime.framePollTimer); } catch (e0) { /* ignore */ }
  try { runtime.framePollTimer = null; } catch (e1) { /* ignore */ }
  try { if (runtime.samplerTimer !== null) clearInterval(runtime.samplerTimer); } catch (e2) { /* ignore */ }
  try { runtime.samplerTimer = null; } catch (e3) { /* ignore */ }
  try { if (runtime.identityTimer !== null) clearInterval(runtime.identityTimer); } catch (e4) { /* ignore */ }
  try { runtime.identityTimer = null; } catch (e5) { /* ignore */ }
  try { if (runtime.identityRetryTimer !== null) clearInterval(runtime.identityRetryTimer); } catch (e6) { /* ignore */ }
  try { runtime.identityRetryTimer = null; } catch (e7) { /* ignore */ }
  try { if (runtime.logTimer !== null) clearInterval(runtime.logTimer); } catch (e8) { /* ignore */ }
  try { runtime.logTimer = null; } catch (e9) { /* ignore */ }
  // 调度器迁移后，原来靠清 runtime 字段停掉的周期任务要同时从调度器移除。
  try { if (h.Scheduler) { h.Scheduler.remove('discovery.frame-poll'); h.Scheduler.remove('map.sampler'); h.Scheduler.remove('identity.initial-retry'); } } catch (e10) { /* ignore */ }
  runtime.locked = false;
  runtime.lockReason = '';
  runtime.currentProfileId = '900001';
  runtime.verifiedCandidate = null;
  runtime.config = {
    logLevel: 'DEBUG',
    profiles: {
      '900001': {
        masterEnabled: true,
        mobHunt: { enabled: true, autoExecute: true, level: 7, presetIds: ['p1'] },
        campRaid: { enabled: true, autoExecute: true, level: 7, presetIds: ['p1'] },
        treasure: {
          enabled: true,
          protect: { enabled: true, autoExecute: false, radius: 200, marginMultiple: 1.5, dailyLimit: 3 },
          rob: { enabled: true, autoExecute: false, valueKeywords: [], reserveCount: 0, dailyLimit: 3 },
          autoCollectOwn: false, autoProtectAlly: false
        },
        caravan: { enabled: false, topN: 5 },
        rally: { enabled: false, autoJoin: false, minRemainSec: 0, maxRemainSec: null, pollMs: 5000, minBonusPercent: null, manualOverride: {}, protocolJoin: { enabled: false, allowedPresetKeys: [], strongestPresetKey: '' } },
        wheel: { enabled: true, step: 30 }
      }
    }
  };
  if (typeof mutate === 'function') mutate(w, h);
  // 日志捕获（不依赖 Logger 内部结构）
  const logs = [];
  const origInfo = h.Logger.info.bind(h.Logger);
  const origWarn = h.Logger.warn.bind(h.Logger);
  const origDebug = h.Logger.debug.bind(h.Logger);
  // 0.2.113（PD-07）：verbose 是不入缓冲的明细输出，捕获层同样留一份，行为断言才看得到。
  const origVerbose = (typeof h.Logger.verbose === 'function') ? h.Logger.verbose.bind(h.Logger) : null;
  h.Logger.info = (tag, msg, fields) => { logs.push({ level: 'info', tag, msg, fields }); return origInfo(tag, msg, fields); };
  h.Logger.warn = (tag, msg, fields) => { logs.push({ level: 'warn', tag, msg, fields }); return origWarn(tag, msg, fields); };
  h.Logger.debug = (tag, msg, fields) => { logs.push({ level: 'debug', tag, msg, fields }); return origDebug(tag, msg, fields); };
  if (origVerbose) {
    h.Logger.verbose = (tag, msg, fields) => { logs.push({ level: 'verbose', tag, msg, fields }); return origVerbose(tag, msg, fields); };
  }
  return {
    w, h, runtime, logs,
    findLogs(tag) { return logs.filter((l) => l.tag === tag); },
    clearLogs() { logs.length = 0; }
  };
}

export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
