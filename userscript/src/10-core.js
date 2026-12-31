  // ===== 启动探针 / 早期异常留痕 =====
  // 游戏自带定时器会清空 DevTools 控制台；脚本加载阶段（Logger/面板就绪前）的异常
  // 直接落到 localStorage + GM storage，下次打开面板或 DevTools 可读：
  //   localStorage['sgbh_boot_probe_v1'] / ['sgbh_boot_error_v1']
  (function () {
    function probeSwallow() { return false; }
    function writeProbe(key, val) {
      try { if (typeof GM_setValue === 'function') GM_setValue(key, val); } catch (e1) { probeSwallow(e1); }
      try {
        if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.setItem === 'function') {
          localStorage.setItem(key, JSON.stringify(val));
        }
      } catch (e2) { probeSwallow(e2); }
    }
    function truncTextProbeOf(s) { return String(s === null || s === undefined ? '' : s).slice(0, 1200); }
    try {
      var href = '';
      try { href = String((typeof location !== 'undefined' && location && location.href) ? location.href : ''); } catch (eH) { href = ''; }
      writeProbe('sgbh_boot_probe_v1', { at: Date.now(), href: href });
    } catch (eP) { probeSwallow(eP); }
    try {
      window.addEventListener('error', function (ev) {
        try {
          var e = ev && ev.error ? ev.error : null;
          writeProbe('sgbh_boot_error_v1', {
            at: Date.now(),
            message: String(ev && ev.message ? ev.message : (e && e.message ? e.message : 'error')),
            source: String(ev && ev.filename ? ev.filename : ''),
            line: (ev && typeof ev.lineno === 'number') ? ev.lineno : null,
            col: (ev && typeof ev.colno === 'number') ? ev.colno : null,
            stack: truncTextProbeOf(e && e.stack ? e.stack : '')
          });
        } catch (eW) { probeSwallow(eW); }
      }, true);
    } catch (eL1) { probeSwallow(eL1); }
    try {
      window.addEventListener('unhandledrejection', function (ev) {
        try {
          var r = ev && ev.reason ? ev.reason : null;
          writeProbe('sgbh_boot_error_v1', {
            at: Date.now(),
            message: 'unhandledrejection: ' + errMsgOf(r),
            source: '', line: null, col: null,
            stack: truncTextProbeOf(r && r.stack ? r.stack : '')
          });
        } catch (eW2) { probeSwallow(eW2); }
      }, true);
    } catch (eL2) { probeSwallow(eL2); }
  })();

  // ===== 统一消息总线 =====
  // 游戏 MsgMgr 的 regMsgHandler 委托给 Notifier.listen（累加登记、同一 handler 去重），
  // 所有模块一律通过这里登记：每个 key 只向 MsgMgr 注册一次（保证「每 key 只绑一次」），
  // 回包按登记顺序询问，谁认领（返回 true）谁处理，其余继续。
  // 该 key 的 handler 与观察者都被 off 摘空时，调用官方 unregMsgHandler 摘掉登记并复位 bound。
  // 观察者（observe）是第二类通道：每条回包都会被调用、不参与认领，用于广播型回包上
  // 多个模块都要留痕/转发的场景（谁先注册谁先认领不会再吃掉别人的那份）。
  var MsgBus = (function () {
    var byKey = {};
    var seq = 0;
    var logAt = {};
    // 处理器持续抛错不能每包一条 WARN：按 msgKey+owner 节流，被压掉的次数带进下一条。
    var HANDLER_ERR_GAP_MS = 5000;
    var handlerErrAt = {};
    var handlerErrMuted = {};
    function keyOf(k) { return String(k); }
    function throttled(k, gap, fn) {
      var now = Date.now();
      if (now - (logAt[k] || 0) < gap) return;
      logAt[k] = now;
      try { fn(); } catch (e) { }
    }
    var mgrResolver = null;
    function setMgrResolver(fn) { mgrResolver = (typeof fn === 'function') ? fn : null; }
    function ensureBound(msgKey, mmOpt) {
      var ent = byKey[keyOf(msgKey)];
      if (!ent || ent.bound) return !!(ent && ent.bound);
      var mm = mmOpt || null;
      if (!mm && mgrResolver) { try { mm = mgrResolver(); } catch (e0) { mm = null; } }
      if (!mm || typeof mm.regMsgHandler !== 'function') return false;
      try {
        // 登记到 MsgMgr 的那个回调要留引用：unregMsgHandler 按同一个引用摘除（官方按 handler 比对）。
        var cb = function (bytes) { dispatch(msgKey, bytes); };
        mm.regMsgHandler(msgKey, cb, null);
        ent.bound = true;
        ent.mgr = mm;
        ent.dispatch = cb;
        Logger.info('msg/bind', 'msg key bound', { msgKey: msgKey, handlers: ent.list.map(function (h) { return h.owner; }) });
        return true;
      } catch (e2) {
        ent.bindErr = truncText(errMsgOf(e2), 80);
        return false;
      }
    }
    // 官方 MsgMgr.unregMsgHandler(msg, handler, scope)（= Notifier.ignore）：handler 与观察者都摘空时
    // 把登记从 MsgMgr 上摘掉并复位 bound，下次 on 会重新登记（「每 key 只绑一次」语义不变）。
    // resolver 没提供 unregMsgHandler 时保持现状（不摘、bound 不复位），行为与改动前一致。
    function ensureUnbound(ent) {
      if (!ent || !ent.bound) return false;
      var mm = ent.mgr || null;
      if (!mm && mgrResolver) { try { mm = mgrResolver(); } catch (e0) { mm = null; } }
      if (!mm || typeof mm.unregMsgHandler !== 'function' || !ent.dispatch) return false;
      try {
        mm.unregMsgHandler(ent.key, ent.dispatch, null);
        ent.bound = false;
        ent.mgr = null;
        ent.dispatch = null;
        Logger.info('msg/bind', 'message key unbound', { msgKey: ent.key });
        return true;
      } catch (e2) {
        ent.unbindErr = truncText(errMsgOf(e2), 80);
        return false;
      }
    }
    function on(msgKey, owner, fn, mmOpt) {
      var k = keyOf(msgKey);
      var ent = byKey[k] || (byKey[k] = { key: msgKey, list: [], obs: [], bound: false, mgr: null, dispatch: null });
      // 同一 owner 只保留一个处理器（重试时替换旧闭包，不重复登记）。
      // 替换要写日志：静默换掉会让「谁在收这条回包」变得不可追。
      for (var i = 0; i < ent.list.length; i++) {
        if (ent.list[i].owner === owner) {
          Logger.info('msg/bind', 'handler replaced', { msgKey: msgKey, owner: String(owner), replacedSeq: ent.list[i].seq });
          ent.list[i].fn = fn;
          ent.list[i].seq = ++seq;
          return ensureBound(msgKey, mmOpt);
        }
      }
      ent.list.push({ owner: String(owner || ('h' + (++seq))), fn: fn, seq: ++seq });
      return ensureBound(msgKey, mmOpt);
    }
    // 观察者通道：与 on 同样的注册/替换/绑定语义，但每条回包都会被调用、返回值不影响分发。
    // 用于「谁认领都不该挡住我」的广播（417 GcArmySetout 的日志与一键采集确认）。
    function observe(msgKey, owner, fn, mmOpt) {
      var k = keyOf(msgKey);
      var ent = byKey[k] || (byKey[k] = { key: msgKey, list: [], obs: [], bound: false, mgr: null, dispatch: null });
      if (!ent.obs) ent.obs = [];
      for (var i = 0; i < ent.obs.length; i++) {
        if (ent.obs[i].owner === owner) {
          Logger.info('msg/bind', 'observer replaced', { msgKey: msgKey, owner: String(owner), replacedSeq: ent.obs[i].seq });
          ent.obs[i].fn = fn;
          ent.obs[i].seq = ++seq;
          return ensureBound(msgKey, mmOpt);
        }
      }
      ent.obs.push({ owner: String(owner || ('o' + (++seq))), fn: fn, seq: ++seq });
      return ensureBound(msgKey, mmOpt);
    }
    // 注销：owner 停用/换实现时摘掉自己的处理器与观察者，避免旧闭包继续吃回包。
    function off(msgKey, owner) {
      var ent = byKey[keyOf(msgKey)];
      if (!ent) return false;
      var own = String(owner || '');
      var kept = ent.list.filter(function (h) { return String(h.owner) !== own; });
      var obs = ent.obs || [];
      var keptObs = obs.filter(function (h) { return String(h.owner) !== own; });
      if (kept.length === ent.list.length && keptObs.length === obs.length) return false;
      ent.list = kept;
      ent.obs = keptObs;
      Logger.info('msg/bind', 'handler removed', {
        msgKey: msgKey, owner: own, remaining: ent.list.map(function (h) { return h.owner; }),
        observers: ent.obs.map(function (h) { return h.owner; })
      });
      // 这个 key 的 handler 与观察者都空了：一并从 MsgMgr 摘掉并复位 bound，
      // 否则「谁都不听了」的 key 仍占着 MsgMgr 上一条指向空列表的回调，下次 on 也不会重新登记。
      if (ent.list.length === 0 && ent.obs.length === 0) ensureUnbound(ent);
      return true;
    }
    function handlerErrorLog(msgKey, owner, e) {
      var k = keyOf(msgKey) + '|' + String(owner || '');
      var now = Date.now();
      if ((now - (handlerErrAt[k] || 0)) < HANDLER_ERR_GAP_MS) { handlerErrMuted[k] = (handlerErrMuted[k] || 0) + 1; return; }
      var muted = handlerErrMuted[k] || 0;
      handlerErrMuted[k] = 0;
      handlerErrAt[k] = now;
      Logger.warn('msg/handler-error', 'msg handler err', {
        msgKey: msgKey, owner: String(owner || ''), err: truncText(errMsgOf(e), 100),
        suppressed: muted, throttleMs: HANDLER_ERR_GAP_MS
      });
    }
    function dispatch(msgKey, bytes) {
      var ent = byKey[keyOf(msgKey)];
      var obsList = (ent && ent.obs) ? ent.obs : [];
      if (!ent || (!ent.list.length && !obsList.length)) {
        throttled('unclaimed:' + msgKey, 5000, function () { Logger.debug('msg/dispatch', 'reply with no handler', { msgKey: msgKey }); });
        return '';
      }
      // 观察者先跑：无论后面谁认领都必须收到（异常隔离，不影响认领链）。
      for (var oi = 0; oi < obsList.length; oi++) {
        var ob = obsList[oi];
        try { ob.fn(bytes); } catch (eo) { handlerErrorLog(msgKey, ob.owner, eo); }
      }
      var claimedBy = '';
      for (var i = 0; i < ent.list.length; i++) {
        var h = ent.list[i];
        var claimed = false;
        try { claimed = (h.fn(bytes) === true); } catch (e) { handlerErrorLog(msgKey, h.owner, e); }
        if (claimed) { claimedBy = h.owner; break; }
      }
      throttled('dispatch:' + msgKey + ':' + claimedBy, 3000, function () {
        Logger.debug('msg/dispatch', 'reply dispatched', {
          msgKey: msgKey, claimedBy: claimedBy || '(none)',
          handlers: ent.list.map(function (x) { return x.owner; }).slice(0, 8),
          observers: obsList.map(function (x) { return x.owner; }).slice(0, 8)
        });
      });
      return claimedBy;
    }
    function state() {
      return Object.keys(byKey).map(function (k) {
        return {
          msgKey: byKey[k].key, bound: byKey[k].bound,
          handlers: byKey[k].list.map(function (h) { return h.owner; }),
          observers: (byKey[k].obs || []).map(function (h) { return h.owner; }),
          // 绑定/注销失败时 catch 里记下的 err 简述（诊断用，成功时为空串）。
          bindErr: byKey[k].bindErr || '', unbindErr: byKey[k].unbindErr || ''
        };
      });
    }
    return { on: on, observe: observe, off: off, dispatch: dispatch, state: state, setMgrResolver: setMgrResolver };
  })();

  var SCRIPT_TAG = 'sgbh-helper';
  var CONFIG_KEY = 'sgbh_config_v1';
  var LOG_BUFFER_MAX = 4000;
  // 钉住条目的上限（75% 缓冲）：钉住 tag 灌满时也要给普通诊断日志留位置（否则被冲掉）。
  var LOG_PIN_MAX = 3000;
  var LOG_WARN_MAX = 1000;
  // PD-07（R-14）：这些 tag 的日志一次排查窗口内不被 INFO 挤掉（前缀匹配，含 sched/x 这类子 tag）。
  var LOG_PIN_TAGS = ['rally/proto-filter', 'rally/weak-probe', 'sched/', 'treasure/', 'rally/lvbu-launch', 'rally/proto-skip'];
  var LOG_VERBOSE_MAX = 60;
  var LOG_TRUNCATE = 80;
  var WALK_MAX_NODES = 30000;
  var LABEL_DEPTH_MAX = 6;
  var LABEL_TEXT_MAX = 60;
  var MAP_REGISTRY_MAX = 500;
  var MAP_SCAN_MS = 2500;
  var MAP_ACTIVE_MS = 600;
  var ACTION_RECHECK_MS = 1500;
  // 集结加入的确认结算窗口：GcArmySetout(417) 是广播，回包可能晚于 1.5s 的动作复查窗口才到；
  // 1.5s 就把等待摘掉会让迟到的 JOIN(11) 确认回包落空（等待已清、无人认领）。
  var JOIN_CONFIRM_SETTLE_MS = 5000;
  var SEARCH_REFRESH_MS = 15000;
  var SEARCH_REFRESH_MS_ACTIVE = 3000;
  var PROTO_JOIN_TARGET_DEFAULT = ['lvbu'];
  var PROTO_JOIN_TARGET_KEYS = ['lvbu', 'world_boss', 'explore_rally', 'seven_capture', 'pve_whisperer'];
  var NORMAL_JOIN_TARGET_KEYS = ['world_boss', 'explore_rally', 'seven_capture', 'pve_whisperer'];
  var NORMAL_JOIN_TARGET_DEFAULT = ['world_boss', 'explore_rally', 'seven_capture', 'pve_whisperer'];
  // 官方「自动加集结」（系统自带）的三种类型 + 脚本侧普通集结默认三类。
  // label 是 UI 文案（候选页集结监控卡与统计一律用这三个通用标签，不再动态替换成
  // 当前赛季首领名、也不加「（当前未开启）」后缀）；真实的目标首领筛选仍在设置页
  // 「特殊英雄集结（按目标首领）」，那里的选项从系统配置动态读取，源码不写死任何具体英雄名。
  var NORMAL_JOIN_TARGET_GROUPS = [
    { key: 'alliance_camp', label: '山贼营寨', keys: ['world_boss', 'explore_rally'] },
    { key: 'hero_rally', label: '英雄集结', keys: ['seven_capture'] },
    { key: 'zhujiu', label: '煮酒模式', keys: ['pve_whisperer'] }
  ];
  var RALLY_JOIN_REASON_ZH = {
    'no-normal-preset': '未勾选可用的预设队伍',
    'no-preset-soldiers': '所选预设没有可派士兵',
    'army-left-unknown': '本次集结带兵上限读不到',
    'army-left-zero': '本次集结带兵量已用尽',
    'no-soldier-map': '预设没有兵量数据',
    'incomplete-heroes': '预设武将不足三名',
    'empty-team-after-reserve': '保留最强后没有可用队伍',
    'hero-busy': '预设英雄正在出征/忙',
    'hero-missing': '预设英雄未找到',
    'hero-state-unknown': '预设英雄状态未知',
    'no-target-type': '未选择可参加的集结类型'
  };
  function rallyJoinReasonZhOf(code) {
    var c = (code === null || code === undefined) ? '' : String(code);
    if (!c) return '';
    return hasOwnOf(RALLY_JOIN_REASON_ZH, c) ? RALLY_JOIN_REASON_ZH[c] : c;
  }
  function rallyMaxTeamsTextOf(card) {
    var isLvbu = true;
    try {
      var sys386 = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._rallyJoinCardOf === 'function')
        ? SearchSession._rallyJoinCardOf(card === undefined ? 'lvbu' : card) : 'lvbu';
      isLvbu = (sys386 === 'lvbu');
    } catch (eCard) { isLvbu = true; }
    var limit = null;
    try {
      if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._rallyMaxJoinTeamsSystemOf === 'function') {
        var sys = SearchSession._rallyMaxJoinTeamsSystemOf();
        if (sys && typeof sys.limit === 'number' && isFinite(sys.limit)) limit = sys.limit;
      }
    } catch (e0) { limit = null; }
    if (limit === null) {
      var mq = runtime.rallyMarchQueue || null;
      if (mq && typeof mq.limit === 'number' && isFinite(mq.limit) && mq.used !== null && mq.used !== undefined) limit = mq.limit;
    }
    if (!isLvbu) {
      if (limit === null) return '队列上限未知';
      return '参与上限 ' + limit + ' 队（系统行军队列）';
    }
    var ownText = '最强队发起（1 独立名额）';
    if (limit === null) return '队列上限未知 + ' + ownText;
    return '参与盟友 ' + limit + ' 队（系统行军队列）+ ' + ownText;
  }
  var TREASURE_URGENT_MIN_MS = 400;
  var TICK_MIN_GAP_MS = 400;
  var TICK_FOLLOWUP_MIN_GAP_MS = 300;
  var SWEEP_COOLDOWN_MS = 60000;
  var SWEEP_EMPTY_MAX_COOLDOWN_MS = 300000;
  var SWEEP_STEP_WAIT_MS = 500;
  var SWEEP_STEP_TIMEOUT_MS = 2500;
  var SWEEP_STEP_CELLS_FALLBACK = 200;
  var SWEEP_MAX_STEPS = 9;
  var TREASURE_ACTION_GAP_MS = 2000;
  var BUTTON_CONFIRM_MS = 500;
  var BUTTON_CONFIRM_TIMES = 2;
  var BUTTON_OBSERVE_MS = 15000;
  var MAP_CELL_SIZE = 100;
  var TREASURE_DAILY_KEY = 'sgbh_treasure_daily_v1';
  // 集结每日参与计数（按档案 + 本地日期落盘）：非吕布三类各 50 次上限，吕布只计数不限次。
  var RALLY_DAILY_KEY = 'sgbh_rally_daily_v1';
  var RALLY_DAILY_LIMIT_NON_LVBU = 50;
  var RALLY_DAILY_OFFICIAL_TTL_MS = 5000;
  var RALLY_DAILY_LIMIT_LOG_GAP_MS = 10000;
  var RALLY_DAILY_GROUPS = ['alliance_camp', 'hero_rally', 'zhujiu'];
  var RALLY_DAILY_ALL_GROUPS = ['lvbu'].concat(RALLY_DAILY_GROUPS);
  // 目标类型（出征 armyType 口径）→ 计数组：山贼营寨 19+81 共用一组、当前赛季首领 90、煮酒模式 40、吕布独立。
  var RALLY_DAILY_GROUP_OF_TARGET = {
    lvbu: 'lvbu',
    world_boss: 'alliance_camp',
    explore_rally: 'alliance_camp',
    seven_capture: 'hero_rally',
    pve_whisperer: 'zhujiu'
  };
  var RALLY_CACHE_KEY = 'sgbh_rally_cache_v1';
  // v2：按条目身份（地图节点 uid）存，不再带本地日期；v1 只留作迁移来源。
  var TREASURE_MARK_KEY = 'sgbh_treasure_marked_v2';
  var TREASURE_MARK_LEGACY_KEY = 'sgbh_treasure_marked_v1';
  // 删除标记同一口径：v1 是「档案 + 本地日期 + 旧 suppressKey」，跨天就丢，v2 按条目身份存。
  var TREASURE_DELETE_KEY = 'sgbh_treasure_deleted_v2';
  var TREASURE_DELETE_LEGACY_KEY = 'sgbh_treasure_deleted_v1';
  // 过期语义来自条目自身时间：条目过期后只留 10 分钟宽限就清掉抑制条目，避免清单残留。
  var TREASURE_MARK_EXPIRE_GRACE_MS = 10 * 60 * 1000;
  var TREASURE_MARK_TTL_MS = 7 * 24 * 3600 * 1000;
  // 标记 / 删除 store 的条目上限：每次读都要全量扫描建 map，不设上限就会随条目数线性变慢。
  // 超出时按「最先过期」淘汰（同刻按 key 稳定排序）。
  var TREASURE_ID_STORE_MAX = 200;
  // sk:<旧键> 兜底标记单独设一个更小的上限（不大于普通上限的一半）：它们没有身份、不参与 TTL，
  // 不设上限就会永久占住 store；淘汰按「最近使用」优先丢最久没见到的旧键。
  // 「最近使用」包含读：条目被查到时 at 会被续期（节流写盘，见 13-treasure-antique.js）。
  var TREASURE_PINNED_STORE_MAX = 100;
  var TREASURE_SAVED_KEY = 'sgbh_treasure_saved_v1';
  var TREASURE_SAVED_MAX = 200;
  var TREASURE_SAVED_MIN_WRITE_GAP_MS = 30000;
  var REGISTRY_PERSIST_KEY = 'sgbh_map_registry_v1';
  // 服务器重算对比统计（诊断面，按 kind 累计，不分档案、不分日）：只落核心信息
  // （每 kind 三项计数 + 最近失配），不落顶层合计、最近一次记录与节流时刻表。
  var COMPARE_STATS_KEY = 'sgbh_compare_stats_v1';
  var COMPARE_KIND_MAX = 24;
  var COMPARE_PERSIST_MAX_CHARS = 8192;
  var COMPARE_PERSIST_GAP_MS = 30000;
  var COMPARE_VIEW_KIND_MAX = 8;
  var COMPARE_VIEW_LABEL_MAX = 22;
  var COMPARE_STORE_LABEL_MAX = 48;
  var COMPARE_STORE_KIND_MAX = 40;

  var LEVELS = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 };
  var LEVEL_NAMES = ['ERROR', 'WARN', 'INFO', 'DEBUG'];

  var _perfStats = {
    tickCount: 0,
    normalizeCalls: 0,
    normalizeCacheHits: 0,
    candidateScans: 0,
    candidateCacheHits: 0,
    domRebuilds: 0,
    domSkipWrites: 0,
    chatScans: 0,
    chatCacheHits: 0,
    caravanEventRefresh: 0,
    caravanEventMerged: 0
  };
  function perfBump(key, n) {
    _perfStats[key] = (_perfStats[key] || 0) + (typeof n === 'number' ? n : 1);
  }

  var runtime = {
    runId: 'run-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
    config: null,
    configRev: 0,
    locked: true,
    lockReason: '',
    identityCandidates: [],
    sessionIdentityVerified: false,
    verifiedCandidate: null,
    currentProfileId: null,
    lastConfirmedProfileId: null,
    wheelOnlyLocked: false,
    panels: null,
    logDom: null,
    logFilter: 'ALL',
    logPause: false,
    logTimer: null,
    pendingCapture: null,
    wheelInstalled: false,
    keyInstalled: false,
    samplerInstalled: false,
    samplerTimer: null,
    lastCanvasActivity: 0,
    lastSceneName: '',
    framePollTimer: null,
    identityTimer: null,
    identityRetryTimer: null,
    initialRetryCount: 0,
    discovered: null,
    mapRegistry: new Map(),
    candidatesStore: { caravan: [], rally: [], treasure: [], mobHunt: [], campRaid: [] },
    rallyAutoJoinLog: {},
    rallyNormalJoinLastReason: null,
    runningProfileId: '',
    runningProfileMask: '',
    confirmTimer: null,
    searchSession: null,
    searchSessionRally: null,
    sessionHint: '',
    sessionTargets: null,
    boardCounts: { caravanTotal: null, treasureCount: null },
    mobCampCounts: { mob: null, camp: null },
    searchSessionLastCounts: null,
    searchSessionLastRally: null,
    lastActionAt: 0,
    lastButtonProbeAt: 0,
    treasureDeleted: {},
    treasureDaily: { date: '', protectUsed: 0, robUsed: 0 },
    mainCity: null,
    rallyProtoSeen: {},
    rallyProtoPending: {},
    rallyProtoLastSendAt: 0,
    rallyProtoRetryAt: {},
    rallyProtoPresetUsedAt: {},
    rallyProtoFollowupTimer: null,
    rallyProtoFollowupCount: 0,
    rallyMassHook: null,
    massPushTimer: null,
    schedulerTimer: null,
    treasureSweep: null,
    rallyLocalCache: null,
    treasureMarked: {},
    treasureMarkMigrate: null,
    treasureDeleteMigrate: null,
    mapDirty: false,
    mapDirtyReason: ''
  };

  function truncText(value, maxLen) {
    var text = value === null || value === undefined ? '' : String(value);
    var limit = typeof maxLen === 'number' ? maxLen : LOG_TRUNCATE;
    if (text.length > limit) {
      return text.slice(0, limit) + '…(' + text.length + ')';
    }
    return text;
  }

  // 被吞异常的留痕：try 体超过 3 行的 catch 必须调这里（门禁 tools/lint-silent-catch.mjs）。
  // 同一站点按 gapMs（默认 5000）节流，异常持续发生时每 5 秒最多一条 WARN。
  var swallowAt = {};
  function errTextOf(err) {
    if (err === null || err === undefined) return String(err);
    var name = err.name ? String(err.name) + ': ' : '';
    var msg = err.message !== undefined ? err.message : err;
    return name + String(msg);
  }
  function warnSwallowed(site, err, gapMs) {
    var gap = (typeof gapMs === 'number' && gapMs > 0) ? gapMs : 5000;
    var now = Date.now();
    if (now - (swallowAt[site] || 0) < gap) return;
    swallowAt[site] = now;
    try { Logger.warn('swallow/' + site, 'exception swallowed, block skipped', { err: truncText(errTextOf(err), 200) }); } catch (e0) { }
  }

  // 协议数值归一：int64 / 包装对象（valueOf）与非数字一律走同一条路，读不到回 null。
  // 共用一份：CaravanProto / SearchSession / MapSampler 早先各自带一份或根本没有（读不到就静默 null）。
  function protoNum(v) {
    if (v === null || v === undefined) return null;
    try {
      if (typeof v.valueOf === 'function') {
        var n = Number(v.valueOf());
        if (isFinite(n)) return n;
      }
    } catch (e) { warnSwallowed('10-core/protoNum', e); }
    var n2 = Number(v);
    return isFinite(n2) ? n2 : null;
  }

  function safeStringify(value) {
    try {
      var s = JSON.stringify(value);
      if (typeof s !== 'string') return String(value);
      return s;
    } catch (e) {
      return '[unserializable]';
    }
  }

  // {low,high} → 十进制字符串（hi * 2^32 + lo）。逐位十进制乘加：每步 ≤ 4e10，不越过 2^53。
  function u64DecimalOf(hi, lo) {
    var h = Math.floor(hi);
    var l = Math.floor(lo);
    if (!isFinite(h) || !isFinite(l)) return '';
    if (h < 0) h += 4294967296;
    if (l < 0) l += 4294967296;
    var digits = [];
    var n = h;
    while (n > 0) { digits.push(n % 10); n = Math.floor(n / 10); }
    if (digits.length === 0) digits.push(0);
    var carry = 0;
    for (var i = 0; i < digits.length; i++) {
      var v = digits[i] * 4294967296 + carry;
      digits[i] = v % 10;
      carry = Math.floor(v / 10);
    }
    while (carry > 0) { digits.push(carry % 10); carry = Math.floor(carry / 10); }
    carry = l;
    for (var j = 0; j < digits.length && carry > 0; j++) {
      var v2 = digits[j] + carry;
      digits[j] = v2 % 10;
      carry = Math.floor(v2 / 10);
    }
    while (carry > 0) { digits.push(carry % 10); carry = Math.floor(carry / 10); }
    var text = '';
    for (var k = digits.length - 1; k >= 0; k--) text += digits[k];
    return text.replace(/^0+(?=\d)/, '');
  }

  // 2^64 的十进制：负数归一到无符号口径时要用它做减法。
  var U64_POW2_TEXT = '18446744073709551616';
  var U64_MAX_TEXT = '18446744073709551615';
  // 2^63：int64 最小负值 -2^63 的绝对值，负数归一的合法下界。
  var I64_MIN_MAG_TEXT = '9223372036854775808';

  // 8 字节大端补码 → 无符号十进制（逐位乘 256 加，每步 ≤ 2559，不越过 2^53）。
  function u64DecimalOfBytes(bytes, off) {
    var digits = [0];
    for (var i = 0; i < 8; i++) {
      var b = bytes[off + i];
      if (typeof b !== 'number' || !isFinite(b)) return '';
      var carry = b & 255;
      for (var j = 0; j < digits.length; j++) {
        var v = digits[j] * 256 + carry;
        digits[j] = v % 10;
        carry = Math.floor(v / 10);
      }
      while (carry > 0) { digits.push(carry % 10); carry = Math.floor(carry / 10); }
    }
    var text = '';
    for (var k = digits.length - 1; k >= 0; k--) text += digits[k];
    return text.replace(/^0+(?=\d)/, '');
  }

  // 官方 int64.ts 的真实形态：只有 buffer/offset（8 字节大端），没有 low/high。
  // valueOf()/toString() 都经过 Number，> 2^53 会丢精度甚至变成 ±Infinity，所以原始字节最可信。
  function int64BytesTextOf(v) {
    try {
      var buf = v.buffer;
      var off = (typeof v.offset === 'number' && isFinite(v.offset)) ? Math.floor(v.offset) : 0;
      if (!buf || typeof buf !== 'object' || typeof buf.length !== 'number') return '';
      // 越界（含 off+8 恰好越过末尾一位）必须整体拒绝：读到 undefined 字节会在乘法里变成 NaN 或错值。
      if (off < 0 || off + 8 > buf.length) return '';
      return u64DecimalOfBytes(buf, off);
    } catch (e) { return ''; }
  }

  // 定长十进制文本比较（无前导零）：a<b 返回 -1，a==b 返回 0，a>b 返回 1。
  function decTextCmp(a, b) {
    if (a.length !== b.length) return a.length < b.length ? -1 : 1;
    return (a < b) ? -1 : (a > b ? 1 : 0);
  }

  // 十进制文本唯一归一入口：Int64 各形态（number/string/bigint/bytes/low-high/toString/valueOf）
  // 最后都落到这里，保证「同一个值只有一种字符串」。
  // 口径 = 无符号 64 位补码文本（'-1' → '18446744073709551615'），与 {low,high} / 8 字节两条精确路径一致。
  // 越界一律返回 '' 并记一次 WARN：'-2^64-1' 之类的输入如果直接做减法会得到 '99999999999999999999' 这种假 key。
  function u64DecimalFromSignedText(s, why) {
    var t = String(s === null || s === undefined ? '' : s).trim();
    if (!/^-?\d+$/.test(t)) return '';
    var neg = t.charAt(0) === '-';
    var mag = (neg ? t.slice(1) : t).replace(/^0+(?=\d)/, '');
    // 零没有符号：'-0' / '-00' / -0 一律归为 '0'。
    // 负号分支做的是 2^64 - |x|，对零会得到 2^64 本身（越界假 key），所以必须在减法前返回。
    if (mag === '0') return '0';
    if (!neg) {
      if (mag.length > 20 || decTextCmp(mag, U64_MAX_TEXT) > 0) {
        u64TextRangeWarn(mag, why);
        return '';
      }
      return mag;
    }
    // 负数只接受 int64 可表示的范围：|x| ≤ 2^63。
    if (decTextCmp(mag, I64_MIN_MAG_TEXT) > 0) {
      u64TextRangeWarn('-' + mag, why);
      return '';
    }
    var a = U64_POW2_TEXT.split('').map(Number);
    var b = mag.split('').map(Number);
    var out = [];
    var borrow = 0;
    for (var i = 0; i < a.length; i++) {
      var ai = a[a.length - 1 - i] - borrow;
      var bi = (i < b.length) ? b[b.length - 1 - i] : 0;
      if (ai < bi) { ai += 10; borrow = 1; } else borrow = 0;
      out.unshift(ai - bi);
    }
    return out.join('').replace(/^0+(?=\d)/, '');
  }

  // 越界输入不该静默变成怪 key：每个值只报一次（同一进程内），字段里带来源便于定位。
  var _u64RangeWarned = {};
  function u64TextRangeWarn(text, why) {
    var k = String(text);
    if (_u64RangeWarned[k]) return;
    _u64RangeWarned[k] = true;
    Logger.warn('int64/range', 'int64 range dropped', { value: maskMiddle(k), via: String(why || 'unknown') });
  }

  // 裸 number / 数字字符串走同一条路：先变成十进制文本，再归一。
  // 已知限制：number 超过 2^53 已经不精确，这里只保证「同一个不精确值得到同一个字符串」，不假装精确。
  function u64DecimalFromNumber(n, why) {
    if (typeof n !== 'number' || !isFinite(n)) return '';
    if (Math.floor(n) !== n) return '';
    // Number 的精确整数范围外，toFixed(0) 至少给出完整十进制而不是指数形式。
    var text = (Math.abs(n) < 1e21) ? String(n) : n.toFixed(0);
    if (!/^-?\d+$/.test(text)) return '';
    return u64DecimalFromSignedText(text, why);
  }

  // 统一 id 正规化：Int64（官方 int64.ts / thrift Long / 裸 {low,high} / {valueOf}）→ 十进制字符串。
  // 之前各处直接 String(v)，同一个 uid 会得到 '123456789' 或 '[object Object]' 两种 key。
  // 精确来源优先：8 字节 buffer → low/high → toString() → valueOf()。
  // valueOf() 永远经过 Number（int64.ts 的 toString 就是 valueOf().toString(10)），> 2^53 已不可逆，只能兜底。
  // 负数统一按 64 位补码重解释（与 int64.ts 的 valueOf 同口径）：-1 与 2^64-1 是同一个字符串。
  function idTextOf(v) {
    if (v === null || v === undefined) return '';
    var t = typeof v;
    // 裸值与对象形态走同一套归一：-1 / '-1' / {valueOf:()=>-1} / {low:-1,high:-1} / bytes 全 0xFF 都是同一个字符串。
    // 非纯数字的字符串（旧键 'id:antique:rob:<uid>' 等）原样保留，只去首尾空白。
    if (t === 'string') {
      var str = v.trim();
      return /^-?\d+$/.test(str) ? u64DecimalFromSignedText(str, 'string') : str;
    }
    if (t === 'number') return u64DecimalFromNumber(v, 'number');
    if (t === 'boolean') return '';
    if (t === 'bigint') return u64DecimalFromSignedText(String(v), 'bigint');
    if (t !== 'object' && t !== 'function') { try { return String(v); } catch (e0) { return ''; } }
    // 1) 原始 8 字节：官方 int64.ts 只有这条路径是精确的。
    var fromBytes = int64BytesTextOf(v);
    if (fromBytes !== '') return fromBytes;
    // 2) low/high：Long / 裸结构，本身就精确。
    var lo = null;
    var hi = null;
    try { lo = v.low; hi = v.high; } catch (e2) { lo = null; hi = null; }
    if (typeof lo === 'number' && typeof hi === 'number' && isFinite(lo) && isFinite(hi)) return u64DecimalOf(hi, lo);
    // 3) toString()：精确实现（long.js 等）的十进制结果比 valueOf 可靠。
    try {
      if (typeof v.toString === 'function') {
        var ts = String(v.toString()).trim();
        if (/^-?\d+$/.test(ts)) return u64DecimalFromSignedText(ts, 'toString');
      }
    } catch (e3) { warnSwallowed('10-core/idTextOf', e3); }
    // 4) valueOf()：只剩纯 Number 时兜底（> 2^53 已不精确，但比 '' 好）。
    try {
      var vo = (typeof v.valueOf === 'function') ? v.valueOf() : v;
      if (typeof vo === 'number') return u64DecimalFromNumber(vo, 'valueOf');
      if (typeof vo === 'string') {
        var s = vo.trim();
        if (/^-?\d+$/.test(s)) return u64DecimalFromSignedText(s, 'valueOf');
      }
    } catch (e1) { warnSwallowed('10-core/idTextOf', e1); }
    return '';
  }

  // 跨片段共用：逻辑窗口 / 错误文案 / 自有键判断（42 个片段同一闭包）。
  function logicWinOf() { var d = runtime.discovered; return (d && d.logicWin) ? d.logicWin : null; }
  function errMsgOf(e) { return String((e && e.message) || e); }
  function hasOwnOf(o, k) { return {}.hasOwnProperty.call(o, k); }
  // 当前登录角色 id（排除「自己的」马车用）：优先已锁定的档案 id。
  function selfIdTextOf() {
    try { if (runtime && runtime.currentProfileId) return String(runtime.currentProfileId); } catch (e0) { warnSwallowed('10-core/selfIdTextOf#profile', e0); }
    try {
      if (typeof IdentityGate !== 'undefined' && IdentityGate && typeof IdentityGate.getLastQueriedPlayerId === 'function') {
        var lp = IdentityGate.getLastQueriedPlayerId();
        if (lp && lp.value) return String(lp.value);
      }
    } catch (e1) { warnSwallowed('10-core/selfIdTextOf', e1); }
    return '';
  }

  // 官方 int64.ts 的 setValue 对「字符串」按十六进制解析（new Int64('3806900000392248') 会变成
  // 0x3806900000392248，服务端直接拒包）；number 分支才按 2^32 精确拆分。
  // 安全整数 → 传 number；超 2^53 → 传 '0x'+hex（走字符串分支但值精确）；无 Ctor → 十进制字符串。
  function int64ArgOfTop(idText) {
    var txt = String((idText === null || idText === undefined) ? '' : idText).trim();
    var win = logicWinOf();
    var Ctor = null;
    try { if (win && typeof win.Int64 === 'function') Ctor = win.Int64; } catch (e0) { Ctor = null; }
    if (!Ctor) { try { if (typeof globalThis !== 'undefined' && typeof globalThis.Int64 === 'function') Ctor = globalThis.Int64; } catch (e1) { Ctor = null; } }
    if (!Ctor) { try { if (win && win.cc && typeof win.cc.Int64 === 'function') Ctor = win.cc.Int64; } catch (e1b) { Ctor = null; } }
    if (!Ctor) {
      try {
        var ex = sysExportOfTop(win, 'Int64', ['chunks:///_virtual/Int64.ts', 'Int64.ts', 'Int64']);
        if (typeof ex === 'function') Ctor = ex;
        else if (ex && typeof ex.Int64 === 'function') Ctor = ex.Int64;
        else if (ex && typeof ex.default === 'function') Ctor = ex.default;
      } catch (e2) { warnSwallowed('10-core/int64ArgOfTop', e2); }
    }
    if (!Ctor) return { arg: txt, via: 'string-decimal', got: '', triedVia: '' };
    var via = '';
    if (/^\d+$/.test(txt)) via = (Number(txt) <= 9007199254740991) ? 'Int64-number' : 'Int64-hex';
    var arg = null;
    try {
      if (via === 'Int64-number') arg = new Ctor(Number(txt));
      else if (via === 'Int64-hex' && typeof BigInt === 'function') arg = new Ctor('0x' + BigInt(txt).toString(16));
    } catch (e3) { arg = null; }
    if (!arg) return { arg: txt, via: 'string-decimal', got: '', triedVia: via };
    var got = '';
    try { got = String(arg); } catch (e4) { warnSwallowed('10-core/int64ArgOfTop#verify', e4); }
    if (!/^\d+$/.test(got) || got === txt) return { arg: arg, via: via, got: got, triedVia: via };
    return { arg: txt, via: 'string-decimal', got: got, triedVia: via };
  }

  // 日志里的 id 一律掩码：保留前 3 后 3，与档案掩码同口径。
  function maskMiddle(s) {
    var v = (s === null || s === undefined) ? '' : String(s);
    if (v === '') return '';
    if (v.length <= 6) return '***';
    return v.slice(0, 3) + '***' + v.slice(-3);
  }

  function escapeHtml(value) {
    var text = value === null || value === undefined ? '' : String(value);
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  var Logger = (function () {
    var buffer = [];
    // WARN / ERROR 独立环形：即使 buffer 被钉住条目占满，告警也不会丢（PD-07 / LG-1）。
    var warnRing = [];
    // 命中明细这类高频 DEBUG 不入 buffer，只留最近若干条供现场排查（PD-07 / LG-2）。
    var verboseRing = [];
    var warnOrphaned = false;

    function currentMinLevel() {
      var name = runtime.config && runtime.config.logLevel ? runtime.config.logLevel : 'INFO';
      var lvl = LEVELS[String(name).toUpperCase()];
      return typeof lvl === 'number' ? lvl : LEVELS.INFO;
    }

    function pinTagOf(tag) {
      var t = String(tag === null || tag === undefined ? '' : tag);
      for (var i = 0; i < LOG_PIN_TAGS.length; i++) {
        if (t.indexOf(LOG_PIN_TAGS[i]) === 0) return true;
      }
      return false;
    }

    function isPinnedEntry(e) {
      if (!e) return false;
      return e.levelNum >= LEVELS.WARN || pinTagOf(e.tag);
    }

    function trim() {
      var over = buffer.length - LOG_BUFFER_MAX;
      if (over > 0) {
        // 快路径：最旧一条没被钉住时直接丢它。
        while (over > 0 && buffer.length > 0 && !isPinnedEntry(buffer[0])) {
          buffer.shift();
          over--;
        }
        if (over > 0) {
          // 最旧一条是钉住条目：跳过钉住条目，淘汰后面的未钉住条目。
          var kept = [];
          for (var i = 0; i < buffer.length; i++) {
            var e = buffer[i];
            if (over > 0 && !isPinnedEntry(e)) { over--; continue; }
            kept.push(e);
          }
          buffer = kept;
          if (buffer.length > LOG_BUFFER_MAX) {
            // 全是钉住条目才会走到这里：丢最旧的，WARN/ERROR 仍在 warnRing 里有副本。
            var cut = buffer.length - LOG_BUFFER_MAX;
            for (var k = 0; k < cut; k++) {
              if (buffer[k].levelNum >= LEVELS.WARN) warnOrphaned = true;
            }
            buffer = buffer.slice(cut);
          }
        }
      }
      // 钉住限额：钉住条目超过 LOG_PIN_MAX 时丢最旧钉住，保证仍有位置装普通日志。
      var pn = 0;
      for (var pi = 0; pi < buffer.length; pi++) { if (isPinnedEntry(buffer[pi])) pn++; }
      if (pn <= LOG_PIN_MAX) return;
      var drop = pn - LOG_PIN_MAX;
      var kept2 = [];
      for (var pj = 0; pj < buffer.length; pj++) {
        if (drop > 0 && isPinnedEntry(buffer[pj])) {
          drop--;
          if (buffer[pj].levelNum >= LEVELS.WARN) warnOrphaned = true;
          continue;
        }
        kept2.push(buffer[pj]);
      }
      buffer = kept2;
    }

    function push(entry) {
      buffer.push(entry);
      if (entry.levelNum >= LEVELS.WARN) {
        warnRing.push(entry);
        if (warnRing.length > LOG_WARN_MAX) warnRing.splice(0, warnRing.length - LOG_WARN_MAX);
      }
      if (buffer.length > LOG_BUFFER_MAX) trim();
      else if (isPinnedEntry(entry) && buffer.length > LOG_PIN_MAX) trim();
      scheduleRender();
    }

    // 展示 / 导出用的完整快照：buffer 顺序在前，warnRing 里被挤出的告警按时间插回。
    function snapshot() {
      var out = buffer.slice();
      if (!warnOrphaned || warnRing.length === 0) return out;
      for (var i = 0; i < warnRing.length; i++) {
        var w = warnRing[i];
        if (out.indexOf(w) === -1) out.push(w);
      }
      if (out.length > buffer.length) {
        out.sort(function (a, b) { return (a.ts - b.ts); });
      }
      return out;
    }

    function scheduleRender() {
      if (!runtime.logDom) return;
      if (runtime.logTimer !== null) return;
      runtime.logTimer = Scheduler.after({
        id: 'ui.log-render', level: 'L', scenario: 'ui', delayMs: 250,
        run: function () {
          runtime.logTimer = null;
          renderLogEntries();
        }
      });
    }

    function formatFieldValue(v) {
      if (v === null) return 'null';
      if (v === undefined) return '—';
      if (typeof v === 'string') return v === '' ? '""' : v;
      if (typeof v === 'number' || typeof v === 'boolean') return String(v);
      if (Array.isArray(v)) {
        if (v.length === 0) return '[]';
        var parts = v.slice(0, 8).map(function (x) { return formatFieldValue(x); });
        return '[' + parts.join(', ') + (v.length > 8 ? ' …+' + (v.length - 8) : '') + ']';
      }
      if (typeof v === 'object') {
        var ks = Object.keys(v);
        if (ks.length === 0) return '{}';
        return '{' + ks.slice(0, 6).map(function (k) { return k + ':' + formatFieldValue(v[k]); }).join(', ') + (ks.length > 6 ? ' …+' + (ks.length - 6) : '') + '}';
      }
      return String(v);
    }
    function renderLogEntries() {
      if (!runtime.logDom) return;
      var filter = runtime.logFilter || 'ALL';
      var minLvl = currentMinLevel();
      var lines = [];
      var shown = snapshot();
      for (var i = 0; i < shown.length; i++) {
        var e = shown[i];
        if (filter !== 'ALL') {
          var want = LEVELS[filter];
          if (typeof want === 'number' && e.levelNum < want) continue;
        } else if (e.levelNum < minLvl) {
          continue;
        }
        var lvlMark = e.level === 'ERROR' ? '✗' : (e.level === 'WARN' ? '⚠' : '·');
        var head = e.time + ' ' + lvlMark + ' [' + e.tag + '] ' + e.message;
        lines.push(head);
        if (e.fields && Object.keys(e.fields).length > 0) {
          Object.keys(e.fields).forEach(function (k) {
            lines.push('    ' + k + ' = ' + formatFieldValue(e.fields[k]));
          });
        }
      }
      runtime.logDom.textContent = lines.length > 0 ? lines.join('\n') : '暂无日志';
      if (!runtime.logPause) {
        runtime.logDom.scrollTop = runtime.logDom.scrollHeight;
      }
    }

    function makeEntry(levelName, tag, message, fields) {
      var levelNum = LEVELS[levelName];
      if (typeof levelNum !== 'number') levelNum = LEVELS.INFO;
      var cleanFields = {};
      if (fields && typeof fields === 'object') {
        Object.keys(fields).forEach(function (k) {
          var v = fields[k];
          if (typeof v === 'string') {
            cleanFields[k] = truncText(v, LOG_TRUNCATE);
          } else if (Array.isArray(v)) {
            cleanFields[k] = v.slice(0, 20).map(function (item) {
              return typeof item === 'string' ? truncText(item, LOG_TRUNCATE) : item;
            });
          } else {
            cleanFields[k] = v;
          }
        });
      }
      return {
        ts: Date.now(),
        time: (function () { var d = new Date(); var p2 = function (x) { return (x < 10 ? '0' : '') + x; }; return p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds()) + '.' + ('00' + d.getMilliseconds()).slice(-3); })(),
        runId: runtime.runId,
        level: levelName,
        levelNum: levelNum,
        tag: String(tag || 'misc'),
        message: truncText(message === null || message === undefined ? '' : String(message), LOG_TRUNCATE),
        fields: cleanFields
      };
    }

    function log(levelName, tag, message, fields) {
      var entry = makeEntry(levelName, tag, message, fields);
      push(entry);
      if (entry.levelNum >= LEVELS.WARN) {
        try { console.warn('[' + SCRIPT_TAG + ']', entry.tag, entry.message); } catch (e2) { }
      } else if (entry.levelNum >= LEVELS.INFO) {
        try { console.info('[' + SCRIPT_TAG + ']', entry.tag, entry.message); } catch (e3) { }
      }
      return entry;
    }

    // 不入缓冲的明细输出（PD-07 / LG-2）：命中明细这类高频日志只留最近若干条内存环，
    // 既不挤占诊断缓冲，也不进导出文件；导出只看 buffer（+ 被挤出的告警）。
    function verbose(tag, message, fields) {
      var entry = makeEntry('DEBUG', tag, message, fields);
      verboseRing.push(entry);
      if (verboseRing.length > LOG_VERBOSE_MAX) verboseRing.splice(0, verboseRing.length - LOG_VERBOSE_MAX);
      return entry;
    }

    function stats() {
      var pinned = 0;
      for (var i = 0; i < buffer.length; i++) {
        if (isPinnedEntry(buffer[i])) pinned++;
      }
      return {
        buffer: buffer.length,
        bufferMax: LOG_BUFFER_MAX,
        warnRing: warnRing.length,
        pinned: pinned
      };
    }

    function exportJsonl() {
      var lines = snapshot().map(function (e) { return safeStringify(e); });
      downloadTextTop(lines.join('\n') + '\n', 'sgbh-helper-log-' + runtime.runId + '.jsonl', 'application/x-ndjson');
      log('INFO', 'logger/export', 'log exported', { count: lines.length, runId: runtime.runId });
    }

    function clear() {
      buffer = [];
      warnRing = [];
      verboseRing = [];
      warnOrphaned = false;
      scheduleRender();
    }

    function entries() { return snapshot(); }
    function verboseEntries() { return verboseRing.slice(); }

    return {
      debug: function (tag, msg, fields) { return log('DEBUG', tag, msg, fields); },
      info: function (tag, msg, fields) { return log('INFO', tag, msg, fields); },
      warn: function (tag, msg, fields) { return log('WARN', tag, msg, fields); },
      error: function (tag, msg, fields) { return log('ERROR', tag, msg, fields); },
      verbose: verbose,
      stats: stats,
      exportJsonl: exportJsonl,
      clear: clear,
      entries: entries,
      verboseEntries: verboseEntries,
      renderLogEntries: renderLogEntries
    };
  })();

  // 节点稳定 key：优先 uuid/_id，否则爬 parent 拼 path（mapNodeKeyOf 等共用）。
  function nodeKeyOfTop(node, fallbackPrefix, fallbackPath) {
    try {
      if (node) {
        var uid = node.uuid || node._id || node.UUID || node.id;
        if (uid !== undefined && uid !== null && String(uid) !== '' && String(uid) !== 'undefined') return 'node:' + String(uid);
      }
    } catch (eUid) { warnSwallowed('10-core/nodeKeyOfTop', eUid); }
    var parts = [];
    var cur = node;
    var guard = 0;
    while (cur && guard < 64) {
      var nm = '';
      try { nm = cur.name || ''; } catch (eNm) { nm = ''; }
      var idx = -1;
      try { if (cur.parent && Array.isArray(cur.parent.children)) idx = cur.parent.children.indexOf(cur); } catch (eIdx) { idx = -1; }
      parts.unshift(nm + (idx >= 0 ? ('#' + idx) : ''));
      try { cur = cur.parent || null; } catch (ePar) { cur = null; }
      guard++;
    }
    return parts.length > 0 ? ('path:' + parts.join('/')) : (fallbackPrefix + String(fallbackPath || ''));
  }

  // 文本文件下载（日志导出 / 配置导出共用；500ms 后清理 <a> 与 objectURL）。
  var _downloadSeq = 0;
  function downloadTextTop(text, filename, mime) {
    var blob = new Blob([text], { type: mime || 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.download = filename;
    a.href = url;
    try { document.body.appendChild(a); } catch (eApp) { warnSwallowed('10-core/downloadTextTop', eApp); }
    try { a.click(); } catch (eClick) { warnSwallowed('10-core/downloadTextTop', eClick); }
    Scheduler.after({
      id: 'ui.download-cleanup:' + (++_downloadSeq), level: 'L', scenario: 'ui', delayMs: 500,
      run: function () {
        try { document.body.removeChild(a); } catch (eRm) { warnSwallowed('10-core/downloadTextTop', eRm); }
        try { URL.revokeObjectURL(url); } catch (eRv) { warnSwallowed('10-core/downloadTextTop', eRv); }
      }
    });
  }

  // roleId 文本校验（5–20 位数字），17/51b 共用。
  function starIdOf(v) {
    var s = String((v === null || v === undefined) ? '' : v).trim();
    return /^\d{5,20}$/.test(s) ? s : '';
  }

  // 士兵数量/等级解析（count/lv/level，lv 缺失 → 0 并标 lvMissing），51b/66 共用。
  function soldierCntLvTop(v) {
    var cnt = null;
    var lvRaw = null;
    if (v && typeof v === 'object') {
      cnt = topNumOf(safeFieldOf(v, 'count'));
      if (cnt === null) cnt = topNumOf(v);
      lvRaw = topNumOf(safeFieldOf(v, 'lv'));
      if (lvRaw === null) lvRaw = topNumOf(safeFieldOf(v, 'level'));
    } else {
      cnt = topNumOf(v);
    }
    return { cnt: cnt, lv: lvRaw === null ? 0 : Math.floor(lvRaw), lvMissing: lvRaw === null };
  }
