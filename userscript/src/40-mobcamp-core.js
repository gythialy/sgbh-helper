  var MobCampProto = (function () {
    var TAGS = {
      searchInfo: 'mobcp/search-info',
      mobSearchRequest: 'mob/search-request',
      campSearchRequest: 'camp/search-request',
      mobSearchResult: 'mob/search-result',
      campSearchResult: 'camp/search-result',
      mobScan: 'mob/scan',
      campScan: 'camp/scan',
      mobAutoPending: 'mob/auto-pending',
      campAutoPending: 'camp/auto-pending',
      sessionState: 'mobcp/session-state',
      mobAttackCheck: 'mob/attack-check',
      campAttackCheck: 'camp/attack-check',
      mobAttackSend: 'mob/attack-send',
      campAttackSend: 'camp/attack-send',
      mobAttackResult: 'mob/attack-result',
      campAttackResult: 'camp/attack-result',
      mobAttackWait: 'mob/attack-wait',
      campAttackWait: 'camp/attack-wait',
      mobAttackStop: 'mob/attack-stop',
      campAttackStop: 'camp/attack-stop',
      cameraGuard: 'mobcp/camera-guard',
      officialSetout: 'mobcp/official-setout',
      armySetoutBroadcast: 'mobcp/army-setout-broadcast',
      serverNotice: 'mobcp/server-notice',
      nodeDetailRequest: 'mobcp/node-detail-request',
      nodeDetailReply: 'mobcp/node-detail-reply',
      campPeekStart: 'camp/peek-start',
      campPeekReady: 'camp/peek-ready',
      campPeekRestore: 'camp/peek-restore',
      campPeekTimeout: 'camp/peek-timeout',
      campPeekAbort: 'camp/peek-abort'
    };
    var ATTACK_TAG_KEY = {
      check: { mob: 'mobAttackCheck', camp: 'campAttackCheck' },
      send: { mob: 'mobAttackSend', camp: 'campAttackSend' },
      result: { mob: 'mobAttackResult', camp: 'campAttackResult' },
      wait: { mob: 'mobAttackWait', camp: 'campAttackWait' },
      stop: { mob: 'mobAttackStop', camp: 'campAttackStop' }
    };
    function attackTagOf(kind, key) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var map = ATTACK_TAG_KEY[key] || ATTACK_TAG_KEY.check;
      return TAGS[map[k]] || TAGS.sessionState;
    }

    var LEVEL_MIN = 1;
    var LEVEL_MAX = 35;
    var SESSION_TICK_MS = 3000;
    var SEARCH_MIN_GAP_MS = 2000;
    var SEARCH_PENDING_TTL_MS = 15000;
    var SEARCH_INFO_MIN_GAP_MS = 5000;
    var SEARCH_INFO_WAIT_MS = 1500;
    var SEARCH_INFO_KICK_MS = 400;
    var ATK_SETOUT_FAIL_TEXT = {
      armysetoutfail01: '出征失败，您当前的行军数量已经达到上限',
      armysetoutfail02: '出征失败，当前类型不允许派出士兵',
      armysetoutfail03: '出征失败，士兵不足',
      armysetoutfail04: '出征失败，武将不存在',
      armysetoutfail05: '出征失败，武将在别的编队里出征了',
      armysetoutfail06: '出征失败，士兵数量超过编队带兵量上限',
      armysetoutfail07: '出征失败，体力不足',
      armysetoutfail08: '出征失败，目标所在区域未解锁',
      BattleTip30: '目标已消失'
    };
    var RAW_KEY_MAX = 16;

    var MSG_KEY_FALLBACK = {
      CgMapSearch: 313, GcMapSearch: 314, CgMapSearchInfo: 315, GcMapSearchInfo: 316,
      CgArmySetout: 411, GcArmySetout: 417,
      GcNoticeInfo: 1160, GcLastSetoutTime: 436,
      CgMapNodeDetail: 335, GcMapNodeDetail: 336
    };
    var NODE_DETAIL_RETRY_MS = 5000;
    var NODE_DETAIL_MIN_GAP_MS = 1000;
    var NODE_DETAIL_FALLBACK_MS = 1200;
    var NODE_DETAIL_MAX_REQ_PER_NODE = 2;
    var NODE_DETAIL_CACHE_MAX = 40;
    var NODE_DETAIL_PENDING_MAX = 8;
    var NODE_DETAIL_ERR_LOG_MS = 10000;
    var CAMERA_GUARD_WINDOW_MS = 2500;
    var CAMERA_GUARD_POST_REPLY_MS = 1000;
    var CAMERA_GUARD_VIEW_NAME = 'UiMapSearch';
    var ATTACK_CONFIRM_POLL_MS = 1000;
    var ATTACK_CONFIRM_TIMEOUT_MS = 25000;
    var ATTACK_NO_CHANGE_MAX = 3;
    var ATTACK_RETRY_AFTER_UNACCEPTED_MS = 5000;
    var ATTACK_NOTICE_WINDOW_MS = 30000;
    var CAMP_PEEK_TIMEOUT_MS = 4000;
    var CAMP_PEEK_POLL_MS = 200;
    var CAMP_PEEK_CACHE_MS = 15000;
    var CAMP_PEEK_MAX_ATTEMPTS = 2;
    var CAMP_PEEK_WAIT_MS = 300;
    var CAMP_PEEK_RESTORE_DURATION_GROUND = 0.02;
    var CAMP_PEEK_RESTORE_CURVE = 0.5;
    var CAMP_PEEK_RESTORE_OFF_TARGET = 5;
    var CAMP_PEEK_ORTHO_FALLBACK = 2.6;
    // 发送前目标存活校验。候选搜索结果的「新鲜度」上限：超过就跟一次新的 CgMapSearch，
    // 不再对着等了近百秒的旧候选发兵（真机日志：candidate 等了 95s 才发送，目标早已消失）。
    var CANDIDATE_FRESH_MS = 15000;
    // 判定「目标已消失」后的长冷却：同一个 nodeId 在冷却内不再作为目标，直到新搜索返回不同节点。
    var CANDIDATE_GONE_COOLDOWN_MS = 60000;
    // 目标消失 / 候选过期后催一次新搜索的窗口（这段时间内 tick 不被 attack-backoff 卡住搜索）。
    var CANDIDATE_SEARCH_URGENT_MS = 4000;
    var ATTACK_ARMY_TYPE_CAMP = 19;
    var ARMY_TYPE_FALLBACK = { ATTACK: 1, WORLD_BOSS_ATTACK: 19 };
    var NODE_TYPE_FALLBACK = { NPC: 2, WORLD_BOSS: 6 };
    var ARMY_TYPE_NAME_OF = { mob: 'ATTACK', camp: 'WORLD_BOSS_ATTACK' };
    var NODE_TYPE_NAME_OF = { mob: 'NPC', camp: 'WORLD_BOSS' };
    var SERVER_TYPE_FALLBACK = { GVG_BATTLE: 2, PUBG_BATTLE: 9, PUBC_BATTLE: 11, JGZZ_BATTLE: 15 };
    var STAMINA_COST_PERCENT_FALLBACK = 11012;
    var HERO_UTILS_HINTS = ['chunks:///_virtual/hero_utils.ts', 'hero_utils.ts', 'HeroUtils'];
    var STAMINA_ZHURONG_NAME = '祝融';
    var STAMINA_ZHURONG_FACTOR = 0.8;
    var STAMINA_ZHURONG_SUM = -0.2;
    var SEARCH_TYPE_FALLBACK = { NPC: 1, WORLD_BOSS: 3, New_Res: 5 };
    var SEARCH_TYPE_NAME = { mob: 'NPC', camp: 'WORLD_BOSS' };
    var SEARCH_ID = { mob: '1', camp: '2' };

    var PROTO_PENDING = {
      sendEnabled: true,
      list: ['CgArmySetout'],
      searchList: ['CgMapSearchInfo', 'CgMapSearch'],
      search: {
        info: 'CgMapSearchInfo',
        mob: { proto: 'CgMapSearch', type: 'PsSearchType.NPC(1)', id: '1', level: '1..levelLimit' },
        camp: { proto: 'CgMapSearch', type: 'PsSearchType.WORLD_BOSS(3)', id: '2', level: '1..levelLimit' },
        reply: 'GcMapSearch{nodeId,x,y} / GcMapSearchInfo{npcLevelLimit,npcCanAttackLevel}',
        note: '与游戏「搜索流寇 / 搜索山贼营寨」面板同一套包；只读，不跳图'
      },
      mob: {
        proto: 'CgArmySetout',
        setoutType: 'PsArmyType.ATTACK',
        nodeType: 'PsMapNodeType.NPC',
        args: 'x,y,heroes,soldiers,isTrusteeship,serverType,enableRallyRecommend',
        reply: 'GcArmySetout{id,subId,setoutType,chatShareParam}（msgKey 417）= 广播，不是 CgArmySetout 的直接 ack；只用状态确认',
        fields: ['setoutType', 'nodeType', 'x', 'y', 'heroes', 'soldiers', 'isTrusteeship', 'serverType', 'enableRallyRecommend'],
        note: 'ui_go_battle MONSTER；不用 AUTO_HUNTING（会员限定）'
      },
      camp: {
        proto: 'CgArmySetout',
        setoutType: 'PsArmyType.WORLD_BOSS_ATTACK',
        nodeType: 'PsMapNodeType.WORLD_BOSS',
        args: 'x,y,timeMetaId,heroes,soldiers,isTrusteeship,serverType,enableRallyRecommend',
        reply: 'GcArmySetout{id,subId,setoutType,chatShareParam}（msgKey 417）= 广播，不是 CgArmySetout 的直接 ack；只用状态确认',
        fields: ['setoutType', 'nodeType', 'x', 'y', 'timeMetaId', 'heroes', 'soldiers', 'isTrusteeship', 'serverType', 'enableRallyRecommend'],
        note: 'ui_go_battle WOLRD_BOSS；timeMetaId = rallyTime.split("|")[0]'
      },
      note: '只读搜索+相机抑制；CgArmySetout 受闸门+pendingConfirm 确认'
    };

    var KIND_LABEL = { mob: '流寇', camp: '山贼营寨' };
    var START_WORD = { mob: '开始打流寇', camp: '开始打山贼营寨' };
    var CFG_KEY = { mob: 'mobHunt', camp: 'campRaid' };
    var STORE_KEY = { mob: 'mobHunt', camp: 'campRaid' };

    function ctorNameOf(o) {
      try {
        if (o && o.constructor && o.constructor.name) return String(o.constructor.name);
      } catch (e) { }
      return '';
    }

    function mobSg() {
      try { var win = logicWinOf(); if (win && win.sg) { mobSg._via = 'logicWin.sg'; return win.sg; } } catch (e0) { }
      try { if (typeof globalThis !== 'undefined' && globalThis && globalThis.sg) { mobSg._via = 'globalThis.sg'; return globalThis.sg; } } catch (e1) { }
      try { if (typeof window !== 'undefined' && window && window.sg) { mobSg._via = 'window.sg'; return window.sg; } } catch (e2) { }
      try { var cc = antiqueCc(); if (cc && cc.sg) { mobSg._via = 'cc.sg'; return cc.sg; } } catch (e3) { }
      mobSg._via = 'none';
      return null;
    }

    try { if (typeof MsgBus !== 'undefined' && MsgBus && typeof MsgBus.setMgrResolver === 'function') MsgBus.setMgrResolver(function () { return mobMsgMgr(); }); } catch (eBusWire) { }

    function mobMsgMgr() {
      try {
        var exp = antiqueExportOf('MsgMgr', protoPathHintsOf('MsgMgr'));
        if (exp && exp.found && exp.value) {
          var v = exp.value;
          try { if (v.Instance) return v.Instance; } catch (e0) { }
          try { if (v.instance) return v.instance; } catch (e1) { }
          if (typeof v.sendMsg === 'function') return v;
        }
      } catch (e2) { warnSwallowed('40-mobcamp-core/mobMsgMgr', e2); }
      try {
        var cc = antiqueCc();
        if (cc && cc.MsgMgr && typeof cc.MsgMgr.sendMsg === 'function') return cc.MsgMgr;
        if (cc && cc.MsgMgr && cc.MsgMgr.Instance && typeof cc.MsgMgr.Instance.sendMsg === 'function') return cc.MsgMgr.Instance;
      } catch (e3) { warnSwallowed('40-mobcamp-core/mobMsgMgr', e3); }
      return null;
    }

    function mobNetUtils() {
      try { var cc = antiqueCc(); if (cc && cc.NetUtils) return cc.NetUtils; } catch (e0) { }
      try {
        var nu = sysExportOfTop(logicWinOf(), 'NetUtils', ['chunks:///_virtual/net_utils.ts', 'net_utils.ts', 'NetUtils']);
        if (nu) return nu;
      } catch (e1) { warnSwallowed('40-mobcamp-core/mobNetUtils', e1); }
      try {
        var exp = antiqueExportOf('NetUtils', protoPathHintsOf('NetUtils'));
        if (exp && exp.found && exp.value) return exp.value;
      } catch (e2) { warnSwallowed('40-mobcamp-core/mobNetUtils', e2); }
      return null;
    }

    function mobNotifier() {
      try {
        var win = logicWinOf();
        var cc = antiqueCc();
        if (cc && cc.Notifier && typeof cc.Notifier.listen === 'function') return cc.Notifier;
        if (win && win.Notifier && typeof win.Notifier.listen === 'function') return win.Notifier;
        var nf = sysExportOfTop(win, 'Notifier', protoPathHintsOf('Notifier'));
        if (nf && typeof nf.listen === 'function') return nf;
      } catch (e0) { warnSwallowed('40-mobcamp-core/mobNotifier', e0); }
      return null;
    }

    // 兜底必须是数字 msgKey：字符串键传给 regMsgHandler / sendMsg 无效
    function mobMsgKey(name) {
      var out = { key: null, via: 'none' };
      try {
        var cc = antiqueCc();
        if (cc && cc.MsgType && cc.MsgType[name] !== undefined && cc.MsgType[name] !== null) {
          var n = topNumOf(cc.MsgType[name]);
          if (n !== null) { out.key = n; out.via = 'cc.MsgType'; return out; }
        }
      } catch (e0) { warnSwallowed('40-mobcamp-core/mobMsgKey', e0); }
      try {
        var exp = antiqueExportOf('MsgType', ['chunks:///_virtual/msg_type.ts', 'msg_type.ts', 'msg_type']);
        if (exp && exp.found && exp.value && exp.value[name] !== undefined && exp.value[name] !== null) {
          var n2 = topNumOf(exp.value[name]);
          if (n2 !== null) { out.key = n2; out.via = 'export.MsgType'; return out; }
        }
      } catch (e1) { warnSwallowed('40-mobcamp-core/mobMsgKey', e1); }
      if (hasOwnOf(MSG_KEY_FALLBACK, name)) {
        out.key = MSG_KEY_FALLBACK[name];
        out.via = 'fallback-number';
        return out;
      }
      return out;
    }

    function mobSearchTypeOf(name) {
      var out = { value: null, via: 'none' };
      try {
        var sg = mobSg();
        var en = sg ? sg.PsSearchType : null;
        if (en && en[name] !== undefined && en[name] !== null) {
          var n = topNumOf(en[name]);
          if (n !== null) { out.value = n; out.via = 'sg.PsSearchType'; return out; }
        }
      } catch (e0) { warnSwallowed('40-mobcamp-core/mobSearchTypeOf', e0); }
      if (hasOwnOf(SEARCH_TYPE_FALLBACK, name)) {
        out.value = SEARCH_TYPE_FALLBACK[name];
        out.via = 'fallback-number';
      }
      return out;
    }

    var NPC_UNLOCK_CACHE_MS = 30000;
    var _npcUnlockCache = { at: 0, level: null, out: null };
    function mobNpcUnlocked(level) {
      var out = { checked: false, ok: false, via: 'unavailable', err: '' };
      var nowCache = Date.now();
      if (_npcUnlockCache.out && _npcUnlockCache.level === level && (nowCache - _npcUnlockCache.at) < NPC_UNLOCK_CACHE_MS) {
        var cached = _npcUnlockCache.out;
        return { checked: cached.checked === true, ok: cached.ok === true, via: cached.via || '', err: cached.err || '' };
      }
      var cachePut = function (o) {
        _npcUnlockCache = { at: Date.now(), level: level, out: { checked: o.checked === true, ok: o.ok === true, via: o.via || '', err: o.err || '' } };
        return o;
      };
      try {
        var cls = null;
        var hints = ['chunks:///_virtual/milestone_sys_manager.ts', 'milestone_sys_manager.ts', 'milestone_sys_manager'];
        try { cls = sysExportOfTop(logicWinOf(), 'MilestoneSysManager', hints); } catch (e0) { cls = null; }
        if (!cls) {
          try {
            var exp = antiqueExportOf('MilestoneSysManager', hints);
            cls = (exp && exp.found) ? exp.value : null;
          } catch (e1) { cls = null; }
        }
        var inst = null;
        try { if (cls) inst = cls._instance || cls.Instance || cls.instance || null; } catch (e2) { inst = null; }
        if (!inst) { out.via = 'no-milestone-mgr'; return cachePut(out); }
        if (typeof inst.npcUnlocked !== 'function') { out.via = 'unavailable'; return cachePut(out); }
        var raw = null;
        try {
          raw = inst.npcUnlocked(level, false);
        } catch (eCall) {
          var callErr = errMsgOf(eCall);
          if (/null is not iterable/i.test(callErr) || /reading 'value'|Cannot read properties of undefined \(reading 'value'\)/i.test(callErr)) {
            out.via = 'unavailable';
            out.err = '';
            return cachePut(out);
          }
          out.via = 'error';
          out.err = truncText(callErr, 80);
          npcUnlockErrLog(level, out.via, out.err);
          return cachePut(out);
        }
        if (typeof raw === 'boolean') {
          out.checked = true;
          out.ok = raw;
          out.via = 'MilestoneSysManager.npcUnlocked';
          return cachePut(out);
        }
        out.via = 'error';
        out.err = 'non-boolean-return:' + (typeof raw);
        npcUnlockErrLog(level, out.via, out.err);
        return cachePut(out);
      } catch (e3) {
        out.via = 'error';
        out.err = truncText(errMsgOf(e3), 80);
        npcUnlockErrLog(level, out.via, out.err);
        return cachePut(out);
      }
    }

    var NPC_UNLOCK_ERR_LOG_MS = 10000;
    var _npcUnlockErrLogAt = 0;
    var _npcUnlockErrLast = { at: 0, level: null, via: '', err: '', count: 0 };
    function npcUnlockErrLog(level, via, err) {
      var now = Date.now();
      _npcUnlockErrLast = {
        at: now, level: level, via: via || '', err: err || '',
        count: (_npcUnlockErrLast.count || 0) + 1
      };
      if ((now - _npcUnlockErrLogAt) < NPC_UNLOCK_ERR_LOG_MS) return;
      _npcUnlockErrLogAt = now;
      Logger.warn(TAGS.campSearchRequest, 'npcUnlocked probe failed', {
        level: level, via: via || '', err: err || '',
        throttleMs: NPC_UNLOCK_ERR_LOG_MS, errCount: _npcUnlockErrLast.count
      });
    }
    function npcUnlockErrState() {
      return {
        err: _npcUnlockErrLast.err || '', via: _npcUnlockErrLast.via || '',
        level: _npcUnlockErrLast.level, at: _npcUnlockErrLast.at || 0,
        count: _npcUnlockErrLast.count || 0
      };
    }

    function mobUnpack(bytes, className) {
      var out = { ok: false, msg: null, via: '', err: '' };
      try {
        var sg = mobSg();
        var cls = sg ? sg[className] : null;
        if (!cls) { out.err = 'no-sg-class:' + className; return out; }
        var nu = mobNetUtils();
        if (!nu || typeof nu.UnpackageThriftMessageFromBytesArray !== 'function') { out.err = 'no-net-utils'; return out; }
        var msg = nu.UnpackageThriftMessageFromBytesArray(bytes, cls);
        out.ok = true;
        out.msg = msg;
        out.via = 'NetUtils.UnpackageThriftMessageFromBytesArray';
      } catch (e0) {
        out.err = truncText(errMsgOf(e0), 80);
      }
      return out;
    }

    function maskIdOf(v) { return maskMiddle(v); }

    function sampleFieldOf(v, depth) {
      if (v === null) return 'null';
      if (v === undefined) return 'undefined';
      if (typeof v === 'number') return isFinite(v) ? v : String(v);
      if (typeof v === 'boolean') return v;
      if (typeof v === 'string') {
        var t = truncText(v.trim(), 40);
        if (/^\d{7,}$/.test(t)) return maskIdOf(t);
        return t;
      }
      if (typeof v === 'object') {
        var n = topNumOf(v);
        if (n !== null) return n;
        var d = (typeof depth === 'number') ? depth : 1;
        if (d <= 0) return '[obj]';
        var keys = [];
        try { keys = Object.keys(v).slice(0, 6); } catch (e0) { keys = []; }
        var inner = {};
        keys.forEach(function (k) { inner[k] = sampleFieldOf(safeFieldOf(v, k), d - 1); });
        return inner;
      }
      return typeof v;
    }

    function rawKeysOf(msg) {
      var keys = [];
      try { keys = Object.keys(msg || {}).slice(0, RAW_KEY_MAX); } catch (e0) { keys = []; }
      return keys;
    }

    function rawSampleOf(msg) {
      var out = {};
      rawKeysOf(msg).forEach(function (k) { out[k] = sampleFieldOf(safeFieldOf(msg, k), 1); });
      return out;
    }

    function safeKeysOf(o) {
      try { return Object.keys(o || {}).slice(0, RAW_KEY_MAX); } catch (e0) { return []; }
    }

    function textFrom(sources, keys) {
      for (var i = 0; i < sources.length; i++) {
        var s = sources[i];
        if (!s || typeof s !== 'object') continue;
        for (var j = 0; j < keys.length; j++) {
          var v = safeFieldOf(s, keys[j]);
          if (v === null || v === undefined) continue;
          var t = '';
          try { t = String((typeof v === 'object' && typeof v.valueOf === 'function') ? v.valueOf() : v); } catch (e0) { t = ''; }
          t = truncText(String(t).trim(), 40);
          if (t !== '') return { value: t, key: keys[j] };
        }
      }
      return { value: '', key: '' };
    }

    var cameraGuard = {
      installed: false,
      installedAt: 0,
      installLogAt: 0,
      stateKey: '',
      suppressUntil: 0,
      windowMs: CAMERA_GUARD_WINDOW_MS,
      postReplyMs: CAMERA_GUARD_POST_REPLY_MS,
      hitsBlocked: 0,
      hitLogAt: 0,
      intentPasses: 0,
      intentPassLogAt: 0,
      windows: {},
      viewFactoryVia: '',
      cameraManagerVia: '',
      jumpUtilsVia: '',
      findViewWrap: '',
      jumpWrap: '',
      cameraWrap: '',
      missing: [],
      err: ''
    };

    function cameraGuardViaText() {
      var parts = [];
      if (cameraGuard.findViewWrap === 'installed') parts.push('ViewFactory.findView');
      if (cameraGuard.jumpWrap === 'installed') parts.push('MapJumpUtils.jumpToMapPos');
      if (cameraGuard.cameraWrap === 'installed') parts.push('slgMapCameraManager.' + (cameraGuard.cameraMethods || 'camera'));
      return parts.length > 0 ? parts.join('+') : 'none';
    }

    function cameraGuardSuppressing() {
      return Date.now() < cameraGuard.suppressUntil;
    }

    function cameraGuardResolvedPromise() {
      try { if (typeof Promise !== 'undefined' && typeof Promise.resolve === 'function') return Promise.resolve(); } catch (e0) { }
      return undefined;
    }

    function cameraGuardHit(method, via) {
      cameraGuard.hitsBlocked++;
      var now = Date.now();
      if (cameraGuard.hitsBlocked === 1 || (now - cameraGuard.hitLogAt) >= 3000) {
        cameraGuard.hitLogAt = now;
        Logger.info(TAGS.cameraGuard, 'camera guard blocked camera call', {
          action: 'blocked', method: String(method || ''), via: String(via || ''),
          hitsBlocked: cameraGuard.hitsBlocked,
          suppressUntil: cameraGuard.suppressUntil,
          remainMs: Math.max(0, cameraGuard.suppressUntil - now),
          windowMs: cameraGuard.windowMs, installed: !!cameraGuard.installed,
          guardVia: cameraGuardViaText(), cameraMoved: false
        });
      }
    }

    function cameraGuardIntentPass(method, via) {
      cameraGuard.intentPasses++;
      var now = Date.now();
      if (cameraGuard.intentPasses === 1 || (now - cameraGuard.intentPassLogAt) >= 1500) {
        cameraGuard.intentPassLogAt = now;
        Logger.info(TAGS.cameraGuard, 'camera guard passed user intent jump', {
          action: 'intent-pass', method: String(method || ''), via: String(via || ''),
          intentPasses: cameraGuard.intentPasses,
          intentJumpAt: (function () { try { return Number(window.__sgbhIntentJumpAt || 0); } catch (e0) { return 0; } })(),
          intentWindowMs: MAP_JUMP_INTENT_MS,
          suppressing: cameraGuardSuppressing(),
          suppressUntil: cameraGuard.suppressUntil,
          hitsBlocked: cameraGuard.hitsBlocked,
          guardVia: cameraGuardViaText(), cameraMoved: true
        });
      }
    }

    function mobInstOf(names, hintsFor, methodName) {
      var out = { inst: null, via: '' };
      var tries = [];
      function addTry(v, via) {
        if (!v) return;
        for (var i = 0; i < tries.length; i++) { if (tries[i].v === v) return; }
        tries.push({ v: v, via: via });
      }
      try {
        var cc = antiqueCc();
        if (cc) (names || []).forEach(function (n) { try { addTry(cc[n], 'cc.' + n); } catch (e0) { } });
      } catch (e1) { warnSwallowed('40-mobcamp-core/mobInstOf', e1); }
      try {
        var win = logicWinOf();
        if (win) (names || []).forEach(function (n) { try { addTry(win[n], 'win.' + n); } catch (e2) { } });
      } catch (e3) { warnSwallowed('40-mobcamp-core/mobInstOf', e3); }
      (names || []).forEach(function (n) {
        try {
          var e = antiqueExportOf(n, hintsFor ? hintsFor(n) : protoPathHintsOf(n));
          if (e && e.found && e.value) addTry(e.value, 'export.' + n + '(' + (e.via || '') + ')');
        } catch (e4) { warnSwallowed('40-mobcamp-core/addTry', e4); }
      });
      for (var ti = 0; ti < tries.length; ti++) {
        var t = tries[ti];
        var keys = ['', 'instance', 'Instance', '_instance', 'Ins', '_data', 'data'];
        for (var ki = 0; ki < keys.length; ki++) {
          var o = null;
          try { o = (keys[ki] === '') ? t.v : t.v[keys[ki]]; } catch (e5) { o = null; }
          if (!o || (typeof o !== 'object' && typeof o !== 'function')) continue;
          try {
            if (typeof o[methodName] === 'function') {
              out.inst = o;
              out.via = t.via + (keys[ki] === '' ? '' : '/' + keys[ki]);
              return out;
            }
          } catch (e6) { warnSwallowed('40-mobcamp-core/mobInstOf', e6); }
        }
      }
      return out;
    }

    function mobViewFactoryOf() {
      return mobInstOf(['MainViewFactory', 'ViewFactory', 'view_factory'], function (n) {
        return ['chunks:///_virtual/view_factory.ts', 'view_factory.ts', 'view_factory', 'chunks:///_virtual/' + n + '.ts', n + '.ts', n];
      }, 'findView');
    }

    function mobJumpUtilsOf() {
      return mobInstOf(['MapJumpUtils', 'map_jump_utils'], function (n) {
        return ['chunks:///_virtual/MapJumpUtils.ts', 'MapJumpUtils.ts', 'MapJumpUtils', 'chunks:///_virtual/map_jump_utils.ts', 'map_jump_utils.ts', 'chunks:///_virtual/' + n + '.ts', n];
      }, 'jumpToMapPos');
    }

    function mobCameraManagerOf() {
      var r = mobInstOf(['slgMapCameraManager', 'SlgMapCameraManager', 'slg_map_camera', 'slg_map_camera_manager'], function (n) {
        return ['chunks:///_virtual/slg_map_camera.ts', 'slg_map_camera.ts', 'slg_map_camera', 'chunks:///_virtual/' + n + '.ts', n + '.ts', n];
      }, 'cameraMoveToPos');
      if (r.inst) return r;
      return mobInstOf(['slgMapCameraManager', 'SlgMapCameraManager', 'slg_map_camera'], function (n) {
        return ['chunks:///_virtual/slg_map_camera.ts', 'slg_map_camera.ts', 'slg_map_camera', n];
      }, 'setFocusGrid');
    }

    // 抑制只针对官方搜索回包的自动跳图：MapDataDispatcher.ts·Re.onMapSearch 调 jumpToMapPos(e,n,.2,cb,!0,['UILevelHUD','UiMapSearch'])
    // （第 6 参带 UiMapSearch）；MapJumpUtils.ts·jumpToMyTown 只传 4 参（mapGridX/mapGridY），不能被拦（否则相机停在地图外角落）。
    function cameraGuardArgsBlocked(key, args) {
      if (key !== 'jumpToMapPos') return false;
      var l = args && args[5];
      var s = Array.isArray(l) ? l.join(' ') : String(l || '');
      return s.indexOf(CAMERA_GUARD_VIEW_NAME) !== -1;
    }

    function cameraGuardWrap(owner, key, blockedValue, via) {
      if (!owner) return { ok: false, why: 'no-owner' };
      var orig = null;
      try { orig = owner[key]; } catch (e0) { orig = null; }
      if (typeof orig !== 'function') return { ok: false, why: 'no-fn' };
      if (orig.__sgbhCameraGuard === true) return { ok: true, why: 'already' };
      if (orig.__sgbhOrig) return { ok: false, why: 'other-wrapper' };
      var wrapped = function () {
        try {
          if (mapJumpIntentActive()) { cameraGuardIntentPass(key, via || key); return orig.apply(this, arguments); }
          if (cameraGuardSuppressing() && cameraGuardArgsBlocked(key, arguments)) { cameraGuardHit(key, via || key); return blockedValue; }
        } catch (e1) { warnSwallowed('40-mobcamp-core/wrapped', e1); }
        return orig.apply(this, arguments);
      };
      wrapped.__sgbhOrig = orig;
      wrapped.__sgbhCameraGuard = true;
      try { owner[key] = wrapped; } catch (e2) { return { ok: false, why: 'assign-failed' }; }
      try { if (owner[key] !== wrapped) return { ok: false, why: 'assign-noop' }; } catch (e3) { }
      return { ok: true, why: 'installed' };
    }

    function cameraGuardWrapFindView(vf) {
      if (!vf) return { ok: false, why: 'no-view-factory' };
      var orig = null;
      try { orig = vf.findView; } catch (e0) { orig = null; }
      if (typeof orig !== 'function') return { ok: false, why: 'no-findView' };
      if (orig.__sgbhCameraGuard === true) return { ok: true, why: 'already' };
      if (orig.__sgbhOrig) return { ok: false, why: 'other-wrapper' };
      var wrapped = function (name) {
        try {
          if (mapJumpIntentActive() && String(name) === CAMERA_GUARD_VIEW_NAME) {
            cameraGuardIntentPass('findView', CAMERA_GUARD_VIEW_NAME);
            return orig.apply(this, arguments);
          }
          if (cameraGuardSuppressing() && String(name) === CAMERA_GUARD_VIEW_NAME) {
            cameraGuardHit('findView', CAMERA_GUARD_VIEW_NAME);
            return [{}];
          }
        } catch (e1) { warnSwallowed('40-mobcamp-core/wrapped', e1); }
        return orig.apply(this, arguments);
      };
      wrapped.__sgbhOrig = orig;
      wrapped.__sgbhCameraGuard = true;
      try { vf.findView = wrapped; } catch (e2) { return { ok: false, why: 'assign-failed' }; }
      try { if (vf.findView !== wrapped) return { ok: false, why: 'assign-noop' }; } catch (e3) { }
      return { ok: true, why: 'installed' };
    }

    function ensureCameraGuard(reason) {
      var missing = [];
      if (cameraGuard.findViewWrap !== 'installed') {
        var vf = mobViewFactoryOf();
        if (vf && vf.inst) {
          cameraGuard.viewFactoryVia = vf.via || '';
          var r1 = cameraGuardWrapFindView(vf.inst);
          cameraGuard.findViewWrap = r1.ok ? 'installed' : (r1.why || 'failed');
          if (!r1.ok) missing.push('findView:' + r1.why);
        } else {
          cameraGuard.findViewWrap = 'no-view-factory';
          missing.push('findView:no-view-factory');
        }
      }
      if (cameraGuard.jumpWrap !== 'installed') {
        var ju = mobJumpUtilsOf();
        if (ju && ju.inst) {
          cameraGuard.jumpUtilsVia = ju.via || '';
          var r2 = cameraGuardWrap(ju.inst, 'jumpToMapPos', cameraGuardResolvedPromise(), 'jumpToMapPos');
          cameraGuard.jumpWrap = r2.ok ? 'installed' : (r2.why || 'failed');
          if (!r2.ok) missing.push('jumpToMapPos:' + r2.why);
        } else {
          cameraGuard.jumpWrap = 'no-jump-utils';
          missing.push('jumpToMapPos:no-jump-utils');
        }
      }
      // 不再 blanket 包 cameraMoveToPos / setFocusGrid / onlyMoveCameraToPosImmediately*：
      // 官方搜索自动跳图整块由 findView('UiMapSearch') 屏蔽 + jumpToMapPos(UiMapSearch) 参数判定拦住；
      // 全局包相机方法会把「城镇→大地图」的 jumpToMyTown/相机复位一起拦掉 → 相机停在地图外角落（1.0.9 修）。
      cameraGuard.cameraWrap = 'disabled';
      cameraGuard.missing = missing.slice(0, 12);
      cameraGuard.installed = (cameraGuard.findViewWrap === 'installed' ||
        cameraGuard.jumpWrap === 'installed' || cameraGuard.cameraWrap === 'installed');
      if (cameraGuard.installed && !cameraGuard.installedAt) cameraGuard.installedAt = Date.now();
      var now = Date.now();
      var stateKey = cameraGuard.findViewWrap + '|' + cameraGuard.jumpWrap + '|' + cameraGuard.cameraWrap + '|' +
        cameraGuard.viewFactoryVia + '|' + cameraGuard.cameraManagerVia + '|' + cameraGuard.jumpUtilsVia;
      if (stateKey !== cameraGuard.stateKey) {
        cameraGuard.stateKey = stateKey;
        cameraGuard.installLogAt = now;
        Logger.info(TAGS.cameraGuard, 'camera guard install state', {
          reason: String(reason || ''), action: 'install',
          installed: !!cameraGuard.installed, via: cameraGuardViaText(),
          viewFactoryVia: cameraGuard.viewFactoryVia,
          cameraManagerVia: cameraGuard.cameraManagerVia,
          jumpUtilsVia: cameraGuard.jumpUtilsVia,
          findViewWrap: cameraGuard.findViewWrap, jumpWrap: cameraGuard.jumpWrap, cameraWrap: cameraGuard.cameraWrap,
          cameraMethods: cameraGuard.cameraMethods || '',
          suppressUntil: cameraGuard.suppressUntil, windowMs: cameraGuard.windowMs,
          hitsBlocked: cameraGuard.hitsBlocked, missing: cameraGuard.missing.slice(0, 8),
          cameraMoved: false
        });
      }
      return cameraGuard.installed;
    }

    function cameraGuardMaxUntil() {
      var mx = 0;
      try {
        Object.keys(cameraGuard.windows || {}).forEach(function (k) {
          var v = cameraGuard.windows[k];
          if (typeof v === 'number' && isFinite(v) && v > mx) mx = v;
        });
      } catch (e0) { warnSwallowed('40-mobcamp-core/cameraGuardMaxUntil', e0); }
      return mx;
    }

    function cameraGuardArm(kind, why) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var now = Date.now();
      try { ensureCameraGuard('arm:' + k); } catch (e0) { }
      if (!cameraGuard.windows || typeof cameraGuard.windows !== 'object') cameraGuard.windows = {};
      cameraGuard.windows[k] = now + cameraGuard.windowMs;
      cameraGuard.suppressUntil = Math.max(cameraGuardMaxUntil(), cameraGuard.suppressUntil);
      var armF = {
        action: 'arm', kind: k, reason: String(why || ''),
        installed: !!cameraGuard.installed, via: cameraGuardViaText(),
        viewFactoryVia: cameraGuard.viewFactoryVia,
        cameraManagerVia: cameraGuard.cameraManagerVia,
        jumpUtilsVia: cameraGuard.jumpUtilsVia,
        findViewWrap: cameraGuard.findViewWrap, jumpWrap: cameraGuard.jumpWrap, cameraWrap: cameraGuard.cameraWrap,
        suppressUntil: cameraGuard.suppressUntil, windowMs: cameraGuard.windowMs,
        remainMs: Math.max(0, cameraGuard.suppressUntil - now),
        hitsBlocked: cameraGuard.hitsBlocked, missing: cameraGuard.missing.slice(0, 8),
        cameraMoved: false
      };
      var firstOrStale = (cameraGuard.armLogAt || 0) === 0 || (now - cameraGuard.armLogAt) >= 15000;
      if (firstOrStale) {
        cameraGuard.armLogAt = now;
        Logger.info(TAGS.cameraGuard, 'camera guard armed before CgMapSearch', armF);
      } else {
        Logger.debug(TAGS.cameraGuard, 'camera guard armed before CgMapSearch', armF);
      }
      return cameraGuard.suppressUntil;
    }

    function cameraGuardAfterReply(kind, why) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var now = Date.now();
      var cur = (cameraGuard.windows && cameraGuard.windows[k]) || 0;
      if (cur > now) cameraGuard.windows[k] = Math.min(cur, now + cameraGuard.postReplyMs);
      cameraGuard.suppressUntil = Math.max(cameraGuardMaxUntil(), 0);
      if ((now - (cameraGuard.hitLogAt || 0)) >= 3000 && cur > now) {
        Logger.debug(TAGS.cameraGuard, 'camera guard shortened after reply', {
          action: 'after-reply', kind: k, reason: String(why || ''),
          suppressUntil: cameraGuard.suppressUntil,
          remainMs: Math.max(0, cameraGuard.suppressUntil - now),
          hitsBlocked: cameraGuard.hitsBlocked, cameraMoved: false
        });
      }
      return cameraGuard.suppressUntil;
    }

    function cameraGuardRelease(reason) {
      var now = Date.now();
      var keep = Math.max(cameraGuardMaxUntil(), cameraGuard.suppressUntil);
      cameraGuard.windows = {};
      cameraGuard.suppressUntil = keep > now ? keep : 0;
      Logger.info(TAGS.cameraGuard, 'camera guard released (session stop)', {
        action: 'release', reason: String(reason || ''),
        suppressUntil: cameraGuard.suppressUntil,
        remainMs: Math.max(0, cameraGuard.suppressUntil - now),
        installed: !!cameraGuard.installed, via: cameraGuardViaText(),
        hitsBlocked: cameraGuard.hitsBlocked, cameraMoved: false
      });
      return cameraGuard.suppressUntil;
    }

    function cameraGuardProbe() {
      var now = Date.now();
      return {
        installed: !!cameraGuard.installed,
        via: cameraGuardViaText(),
        viewFactoryVia: cameraGuard.viewFactoryVia,
        cameraManagerVia: cameraGuard.cameraManagerVia,
        jumpUtilsVia: cameraGuard.jumpUtilsVia,
        findViewWrap: cameraGuard.findViewWrap,
        jumpWrap: cameraGuard.jumpWrap,
        cameraWrap: cameraGuard.cameraWrap,
        cameraMethods: cameraGuard.cameraMethods || '',
        suppressUntil: cameraGuard.suppressUntil,
        suppressing: now < cameraGuard.suppressUntil,
        remainMs: Math.max(0, cameraGuard.suppressUntil - now),
        windowMs: cameraGuard.windowMs,
        postReplyMs: cameraGuard.postReplyMs,
        hitsBlocked: cameraGuard.hitsBlocked,
        intentJumpActive: mapJumpIntentActive(),
        intentWindowMs: MAP_JUMP_INTENT_MS,
        intentPasses: cameraGuard.intentPasses,
        lastJump: mapJumpLastResult(),
        windows: Object.keys(cameraGuard.windows || {}),
        missing: cameraGuard.missing.slice(0, 8)
      };
    }

    var mobDiagRt = {
      packetCheck: null,
      packetChecks: 0,
      officialCount: 0,
      lastOfficial: null,
      noticeCount: 0,
      lastNotice: null,
      noticeBound: { bound: false, via: '', err: '', keys: {}, at: 0, handlers: [], stateKey: '' },
      sendWrap: { installed: false, via: '', at: 0, err: '', wraps: 0 },
      searchSkipReason: '',
      searchSkipLogAt: 0,
      // 自发回包窗口的询问次数（诊断：同一条回包只能问一次，重复调用会把 8s 窗口提前消耗掉）。
      selfSendTakes: 0,
      selfSendHits: 0
    };
    var mobSelfSendDepth = 0;
    // 自己发包后等待回包的归属窗口：只匹配预期的回包特征，命中一次即关闭，
    // 避免把营寨/集结自己的异步回包抢走。
    var mobSelfSendAt = 0;
    var mobSelfSendName = '';
    var mobSelfSendWindowUntil = 0;
    var mobSelfSendExpect = null;
    function mobSelfSendExpectOf(name, match) {
      mobSelfSendName = String(name || '');
      mobSelfSendAt = Date.now();
      mobSelfSendWindowUntil = mobSelfSendAt + 8000;
      mobSelfSendExpect = { name: mobSelfSendName, match: (match && typeof match === 'object') ? match : null, consumed: false };
      return mobSelfSendExpect;
    }
    function mobSelfSendTakeOf(name, msg) {
      mobDiagRt.selfSendTakes = (mobDiagRt.selfSendTakes || 0) + 1;
      var ex = mobSelfSendExpect;
      if (!ex || ex.consumed) return false;
      if (Date.now() > (mobSelfSendWindowUntil || 0)) { mobSelfSendExpect = null; return false; }
      if (String(ex.name) !== String(name || '')) return false;
      if (ex.match && typeof ex.match === 'function' && !ex.match(msg)) return false;
      ex.consumed = true;
      mobDiagRt.selfSendHits = (mobDiagRt.selfSendHits || 0) + 1;
      mobSelfSendExpect = null;
      mobSelfSendWindowUntil = 0;
      return true;
    }

    function mobEnumValueOf(v) {
      if (v === null || v === undefined) return null;
      var n = topNumOf(v);
      if (n !== null) return n;
      if (typeof v === 'string') return v;
      if (typeof v === 'boolean') return v;
      return '[obj]';
    }

    function mobSoldierPairsOf(v, max) {
      var out = { pairs: [], total: 0, kind: 'none', keys: 0 };
      var lim = (typeof max === 'number') ? max : 16;
      if (!v) return out;
      function push(k, val) {
        var n = topNumOf(val);
        if (n === null) return;
        out.keys++;
        if (out.pairs.length < lim) out.pairs.push([String(k), n]);
        out.total += n;
      }
      try {
        if (isMapLike(v)) {
          out.kind = 'map';
          v.forEach(function (val, k) { push(k, val); });
          return out;
        }
        if (Array.isArray(v)) {
          out.kind = 'array';
          v.forEach(function (it, i) {
            if (it && typeof it === 'object') {
              var k2 = safeFieldOf(it, 'id');
              if (k2 === undefined || k2 === null) k2 = safeFieldOf(it, 'key');
              if (k2 === undefined || k2 === null) k2 = safeFieldOf(it, 'type');
              var c2 = safeFieldOf(it, 'count');
              if (c2 === undefined || c2 === null) c2 = safeFieldOf(it, 'num');
              if (c2 === undefined || c2 === null) c2 = safeFieldOf(it, 'value');
              push((k2 === undefined || k2 === null) ? i : k2, c2);
            } else push(i, it);
          });
          return out;
        }
        if (typeof v === 'object') {
          out.kind = 'object';
          Object.keys(v).forEach(function (k) { push(k, v[k]); });
          return out;
        }
      } catch (e0) { warnSwallowed('40-mobcamp-core/push', e0); }
      return out;
    }

    function mobHeroListOf(v) {
      var out = { count: 0, masked: [], kinds: [], kind: 'none' };
      if (!v) return out;
      try {
        if (Array.isArray(v)) {
          out.kind = 'array';
          out.count = v.length;
          v.slice(0, 3).forEach(function (it) {
            if (it && typeof it === 'object') {
              var hv = safeFieldOf(it, 'heroId');
              if (hv === undefined || hv === null) hv = safeFieldOf(it, 'id');
              if (hv === undefined || hv === null) hv = safeFieldOf(it, 'metaId');
              out.kinds.push('object');
              out.masked.push(hv === undefined || hv === null ? '[obj]' : maskIdOf(String(hv)));
            } else {
              out.kinds.push(typeof it);
              out.masked.push(maskIdOf(String(it)));
            }
          });
          return out;
        }
        if (isMapLike(v)) {
          out.kind = 'map';
          out.count = mapSizeOf(v);
          var n0 = 0;
          v.forEach(function (val, k) {
            if (n0 >= 3) return;
            n0++;
            out.kinds.push('map');
            out.masked.push(maskIdOf(String(k)));
          });
          return out;
        }
        if (typeof v === 'object') {
          out.kind = 'object';
          var ks = Object.keys(v);
          out.count = ks.length;
          ks.slice(0, 3).forEach(function (k) { out.kinds.push('object'); out.masked.push(maskIdOf(String(k))); });
        }
      } catch (e0) { warnSwallowed('40-mobcamp-core/mobHeroListOf', e0); }
      return out;
    }

    function mobSetoutPayloadOf(pkt) {
      var out = {
        setoutType: null, nodeType: null, x: null, y: null, timeMetaId: '',
        heroCount: null, heroMasked: [], heroKinds: [],
        soldierPairs: [], soldierTotal: null, soldierTypes: 0,
        isTrusteeship: null, enableRallyRecommend: null, serverType: null,
        rallyId: '', rawKeys: [], constructedVia: ''
      };
      if (!pkt) return out;
      try {
        out.rawKeys = safeKeysOf(pkt);
        out.setoutType = mobEnumValueOf(safeFieldOf(pkt, 'setoutType'));
        out.nodeType = mobEnumValueOf(safeFieldOf(pkt, 'nodeType'));
        out.x = topNumOf(safeFieldOf(pkt, 'x'));
        out.y = topNumOf(safeFieldOf(pkt, 'y'));
        var tm = safeFieldOf(pkt, 'timeMetaId');
        out.timeMetaId = (tm === null || tm === undefined) ? '' : truncText(String(tm), 40);
        var h = mobHeroListOf(safeFieldOf(pkt, 'heroes'));
        out.heroCount = h.count;
        out.heroMasked = h.masked;
        out.heroKinds = h.kinds;
        var sp = mobSoldierPairsOf(safeFieldOf(pkt, 'soldiers'), 16);
        out.soldierPairs = sp.pairs;
        out.soldierTotal = sp.keys > 0 ? sp.total : null;
        out.soldierTypes = sp.keys;
        var tr = safeFieldOf(pkt, 'isTrusteeship');
        out.isTrusteeship = (tr === undefined || tr === null) ? null : !!tr;
        var er = safeFieldOf(pkt, 'enableRallyRecommend');
        out.enableRallyRecommend = (er === undefined || er === null) ? null : !!er;
        out.serverType = mobEnumValueOf(safeFieldOf(pkt, 'serverType'));
        var rid = safeFieldOf(pkt, 'rallyId');
        out.rallyId = (rid === null || rid === undefined) ? '' : String(sampleFieldOf(rid, 0));
      } catch (e0) { warnSwallowed('40-mobcamp-core/mobSetoutPayloadOf', e0); }
      return out;
    }

    function mobPackBytes(pkt) {
      var out = { ok: false, bytes: null, len: null, via: '', err: '' };
      try {
        var nu = mobNetUtils();
        if (!nu || typeof nu.PackageThriftMessageInstance !== 'function') { out.err = 'no-package-fn'; return out; }
        out.via = 'NetUtils.PackageThriftMessageInstance';
        var bytes = nu.PackageThriftMessageInstance(pkt);
        if (bytes === null || bytes === undefined) { out.err = 'package-null'; return out; }
        if (typeof bytes === 'string') { out.bytes = bytes; out.len = bytes.length; out.ok = true; return out; }
        var arr = null;
        try { if (typeof bytes.length === 'number') arr = bytes; } catch (e0) { arr = null; }
        if (!arr) {
          var innerKeys = ['bytes', 'buffer', 'data', 'array', 'value'];
          for (var i = 0; i < innerKeys.length && !arr; i++) {
            try {
              var inner = bytes[innerKeys[i]];
              if (inner && typeof inner.length === 'number') { arr = inner; out.via += '(. ' + innerKeys[i] + ')'; }
            } catch (e1) { warnSwallowed('40-mobcamp-core/mobPackBytes', e1); }
          }
        }
        if (!arr) { out.err = 'package-no-length'; return out; }
        out.bytes = arr;
        out.len = topNumOf(arr.length);
        out.ok = (out.len !== null);
        if (!out.ok) out.err = 'package-length-unknown';
      } catch (e2) {
        out.err = truncText(errMsgOf(e2), 80);
      }
      return out;
    }

    function mobPacketCheckOf(pkt, kind) {
      var out = {
        at: Date.now(), kind: kind || '', success: false, bytesLen: null,
        packVia: '', err: '', class: '', unpackVia: '', unpackErr: '',
        keys_after: [], rawKeys_before: [],
        x: null, y: null, heroCount: null, heroKinds: [], soldierPairs: [], soldierTotal: null,
        timeMetaId: '', setoutType: null, nodeType: null
      };
      mobDiagRt.packetChecks++;
      try {
        out.rawKeys_before = safeKeysOf(pkt);
        var pk = mobPackBytes(pkt);
        out.packVia = pk.via || '';
        out.bytesLen = pk.len;
        if (!pk.ok) {
          out.err = pk.err || 'pack-failed';
          mobDiagRt.packetCheck = out;
          return out;
        }
        var un = mobUnpack(pk.bytes, 'CgArmySetout');
        out.unpackVia = un.via || '';
        out.unpackErr = un.err || '';
        if (!un.ok || !un.msg) {
          out.err = 'unpack-failed';
          mobDiagRt.packetCheck = out;
          return out;
        }
        var m = un.msg;
        out.class = ctorNameOf(m);
        out.keys_after = rawKeysOf(m);
        out.x = topNumOf(safeFieldOf(m, 'x'));
        out.y = topNumOf(safeFieldOf(m, 'y'));
        var h = mobHeroListOf(safeFieldOf(m, 'heroes'));
        out.heroCount = h.count;
        out.heroKinds = h.kinds;
        var sp = mobSoldierPairsOf(safeFieldOf(m, 'soldiers'), 16);
        out.soldierPairs = sp.pairs;
        out.soldierTotal = sp.keys > 0 ? sp.total : null;
        var tm = safeFieldOf(m, 'timeMetaId');
        out.timeMetaId = (tm === null || tm === undefined) ? '' : truncText(String(tm), 40);
        out.setoutType = mobEnumValueOf(safeFieldOf(m, 'setoutType'));
        out.nodeType = mobEnumValueOf(safeFieldOf(m, 'nodeType'));
        out.success = true;
      } catch (e0) {
        out.err = truncText(errMsgOf(e0), 80);
      }
      mobDiagRt.packetCheck = out;
      return out;
    }

    function recordOfficialSetout(packet, msgKey, reason) {
      var pay = mobSetoutPayloadOf(packet);
      pay.constructedVia = 'game-ui';
      var bytesLen = null, bytesErr = '';
      try {
        var pk = mobPackBytes(packet);
        if (pk && pk.ok) bytesLen = pk.len; else bytesErr = (pk && pk.err) ? pk.err : '';
      } catch (e0) { warnSwallowed('40-mobcamp-core/recordOfficialSetout', e0); }
      mobDiagRt.officialCount++;
      var at = Date.now();
      var f = {
        source: 'game-ui', reason: String(reason || ''), at: at,
        count: mobDiagRt.officialCount, msgKey: topNumOf(msgKey),
        payload: pay, bytesLen: bytesLen, bytesErr: bytesErr,
        compareWith: 'mob/attack-send vs camp/attack-send payload 字段比',
        cameraMoved: false, readOnly: true
      };
      mobDiagRt.lastOfficial = {
        at: at, msgKey: f.msgKey, bytesLen: bytesLen,
        payload: pay, count: mobDiagRt.officialCount
      };
      Logger.info(TAGS.officialSetout, 'official CgArmySetout snapshot', f);
    }

    function ensureSendMsgGuard(reason) {
      var mm = null;
      try { mm = mobMsgMgr(); } catch (e0) { mm = null; }
      if (!mm || typeof mm.sendMsg !== 'function') { mobDiagRt.sendWrap.err = 'no-msg-mgr'; return false; }
      var orig = null;
      try { orig = mm.sendMsg; } catch (e1) { orig = null; }
      if (typeof orig !== 'function') { mobDiagRt.sendWrap.err = 'no-sendMsg'; return false; }
      if (orig.__sgbhCameraGuard === true || orig.__sgbhSendGuard === true) {
        mobDiagRt.sendWrap.installed = true;
        return true;
      }
      if (orig.__sgbhOrig) { mobDiagRt.sendWrap.err = 'other-wrapper'; return false; }
      var wrapped = function (packet, msgKey) {
        try {
          if (mobSelfSendDepth === 0) {
            var keyN = topNumOf(msgKey);
            var kk = mobMsgKey('CgArmySetout');
            if (keyN !== null && kk && kk.key !== null && keyN === kk.key) {
              recordOfficialSetout(packet, msgKey, reason || 'sendMsg');
            }
          }
        } catch (e2) { warnSwallowed('40-mobcamp-core/wrapped', e2); }
        return orig.apply(this, arguments);
      };
      wrapped.__sgbhOrig = orig;
      wrapped.__sgbhSendGuard = true;
      try { mm.sendMsg = wrapped; } catch (e3) { mobDiagRt.sendWrap.err = 'assign-failed'; return false; }
      try { if (mm.sendMsg !== wrapped) { mobDiagRt.sendWrap.err = 'assign-noop'; return false; } } catch (e4) { }
      mobDiagRt.sendWrap.installed = true;
      mobDiagRt.sendWrap.via = 'msgMgr.sendMsg';
      mobDiagRt.sendWrap.at = Date.now();
      mobDiagRt.sendWrap.err = '';
      mobDiagRt.sendWrap.wraps++;
      Logger.info(TAGS.officialSetout, 'sendMsg wrapped for setout snapshot', {
        installed: true, via: mobDiagRt.sendWrap.via, wraps: mobDiagRt.sendWrap.wraps,
        cameraMoved: false, readOnly: true
      });
      return true;
    }

    function mobNoticeTextOf(v, max) {
      var s = '';
      try {
        if (v === null || v === undefined) s = '';
        else if (typeof v === 'string') s = v;
        else if (typeof v === 'number' || typeof v === 'boolean') s = String(v);
        else s = safeStringify(v);
      } catch (e0) { s = ''; }
      s = String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim();
      s = s.replace(/\d{7,}/g, function (m0) { return maskIdOf(m0); });
      return truncText(s, (typeof max === 'number') ? max : 200);
    }

    function mobNoticeTextFrom(msg, keys, max) {
      if (!msg || typeof msg !== 'object') return { value: '', key: '' };
      for (var i = 0; i < keys.length; i++) {
        var v = safeFieldOf(msg, keys[i]);
        if (v === null || v === undefined) continue;
        var t = mobNoticeTextOf(v, max);
        if (t !== '') return { value: t, key: keys[i] };
      }
      return { value: '', key: '' };
    }

    function mobNoticeTextZhOf(code) {
      var key = String(code === null || code === undefined ? '' : code);
      if (key === '') return '';
      try { if (ATK_SETOUT_FAIL_TEXT[key]) return ATK_SETOUT_FAIL_TEXT[key]; } catch (e0) { }
      try {
        var win = logicWinOf();
        var lc = null;
        try { lc = cfgLangCustomTop(win, key); } catch (e1) { lc = null; }
        if (lc && lc.value) return lc.value;
      } catch (e2) { warnSwallowed('40-mobcamp-core/mobNoticeTextZhOf', e2); }
      try {
        var cu = (typeof cfgUtilsTop === 'function') ? cfgUtilsTop(logicWinOf()) : null;
        if (cu && typeof cu.GetLangContent === 'function') {
          var t = cu.GetLangContent(key);
          var s = (t === null || t === undefined) ? '' : String(t).trim();
          if (s !== '' && s !== key) return s;
        }
      } catch (e3) { warnSwallowed('40-mobcamp-core/mobNoticeTextZhOf', e3); }
      return '';
    }

    function mobNoticeWindowActive() {
      var now = Date.now();
      var lanes = ['mob', 'camp'];
      for (var i = 0; i < lanes.length; i++) {
        var rt = null;
        try { rt = attackRt[lanes[i]]; } catch (e0) { rt = null; }
        if (!rt) continue;
        if (rt.attacking || rt.confirm) return true;
        if (rt.lastAttemptAt && (now - rt.lastAttemptAt) <= ATTACK_NOTICE_WINDOW_MS) return true;
        if (rt.lastAt && (now - rt.lastAt) <= ATTACK_NOTICE_WINDOW_MS) return true;
      }
      return false;
    }

    // BattleTip30「目标已消失」判定（编码或中文文案任一命中即可）。
    function mobNoticeIsTargetGone(code, textZh) {
      var c = String(code === null || code === undefined ? '' : code);
      if (c === 'BattleTip30') return true;
      var t = String(textZh === null || textZh === undefined ? '' : textZh);
      if (/目标已消失/.test(t)) return true;
      if (/target\s*(is\s*)?gone|target.*disappear/i.test(t)) return true;
      return false;
    }

    function handleServerNotice(bytes, name, keyVia) {
      var res = mobUnpack(bytes, name);
      var msg = res.ok ? res.msg : null;
      var keys = rawKeysOf(msg);
      var typeV = msg ? topNumOf(safeFieldOf(msg, 'type')) : null;
      if (typeV === null && msg) typeV = topNumOf(safeFieldOf(msg, 'noticeType'));
      var errV = msg ? topNumOf(safeFieldOf(msg, 'errorNotice')) : null;
      if (errV === null && msg) errV = topNumOf(safeFieldOf(msg, 'errCode'));
      var titleP = mobNoticeTextFrom(msg, ['title', 'noticeTitle', 'notice', 'lTitle'], 200);
      var dataP = mobNoticeTextFrom(msg, ['data', 'content', 'msg', 'param', 'params', 'desc', 'noticeContent'], 200);
      var at = Date.now();
      mobDiagRt.noticeCount++;
      var inWindow = false;
      try { inWindow = mobNoticeWindowActive(); } catch (e0) { inWindow = false; }
      var failCode = '';
      var failTextZh = '';
      try {
        var _nTxt = String(titleP.value === null || titleP.value === undefined ? '' : titleP.value) + ' ' +
          String(dataP.value === null || dataP.value === undefined ? '' : dataP.value);
        var _nM = /armysetoutfail(\d{2})/i.exec(_nTxt);
        if (_nM) failCode = 'armysetoutfail' + _nM[1];
        if (!failCode) {
          var _nM2 = /BattleTip(\d{2})/i.exec(_nTxt);
          if (_nM2) failCode = 'BattleTip' + _nM2[1];
        }
        // 文案直接写「目标已消失」但没有编码 token 时，也归到 BattleTip30
        if (!failCode && /目标已消失/.test(_nTxt)) failCode = 'BattleTip30';
        if (!failCode) {
          var _nM3 = /(BattleTip30)/.exec(_nTxt);
          if (_nM3) failCode = 'BattleTip30';
        }
        if (failCode) {
          failTextZh = ATK_SETOUT_FAIL_TEXT[failCode] || '';
          if (!failTextZh) failTextZh = mobNoticeTextZhOf(failCode);
        }
      } catch (eCode) { failCode = ''; failTextZh = ''; }
      var handledAs = '';
      // BattleTip30「目标已消失」走 alone 的 reason（server-rejected:target-gone），
      // 让 settleAttack 能把候选标成 gone 而不是记成「未被接受」继续重试同一节点。
      var targetGone = mobNoticeIsTargetGone(failCode, failTextZh);
      var rejectReason = '';
      if (targetGone) rejectReason = 'server-rejected:target-gone';
      else if (failCode) rejectReason = 'server-rejected:' + failCode;
      if (failCode) {
        var settledKeys = [];
        try {
          ['mob', 'camp'].forEach(function (kk) {
            var rtK = attackRt[kk];
            if (!rtK || !rtK.attacking || !rtK.pending || !rtK.confirm) return;
            if (rtK.confirm.seq !== rtK.pending.seq) return;
            rtK.lastServerReject = {
              code: failCode, textZh: failTextZh, at: at, seq: rtK.pending.seq,
              noticeName: String(name || ''), reason: rejectReason, targetGone: !!targetGone
            };
            settledKeys.push(kk + ':' + failCode);
            try {
              settleAttack(kk, false, {
                via: 'server-notice:' + failCode,
                error: rejectReason || ('server:' + failCode),
                rejectReason: rejectReason,
                targetGone: !!targetGone,
                detail: {
                  noticeCode: failCode, noticeTextZh: failTextZh, noticeAt: at,
                  noticeName: String(name || ''), rejectReason: rejectReason, targetGone: !!targetGone
                }
              });
            } catch (eSet) { warnSwallowed('40-mobcamp-core/handleServerNotice', eSet); }
          });
        } catch (eSetAll) { warnSwallowed('40-mobcamp-core/handleServerNotice', eSetAll); }
        handledAs = settledKeys.length > 0 ? ('settled:' + settledKeys.join(',')) : (inWindow ? 'notice-only' : 'outside-window');
      }
      var f = {
        inAttackWindow: inWindow, name: String(name || ''), at: at, count: mobDiagRt.noticeCount,
        msgKey: mobDiagRt.noticeBound.keys ? mobDiagRt.noticeBound.keys[name] : null, keyVia: keyVia || '',
        parsed: !!msg, type: typeV, errorNotice: errV,
        title: titleP.value, titleKey: titleP.key, data: dataP.value, dataKey: dataP.key,
        noticeCode: failCode, noticeTextZh: failTextZh, handledAs: handledAs,
        noticeFamily: (failCode.indexOf('BattleTip') === 0) ? 'BattleTip' : (failCode ? 'armysetoutfail' : ''),
        targetGone: !!targetGone, rejectReason: rejectReason,
        noticeBound: !!mobDiagRt.noticeBound.bound,
        noticeBoundErr: mobDiagRt.noticeBound.err || '',
        class: ctorNameOf(msg), rawKeys: keys, unpackVia: res.via || '', unpackErr: res.err || '',
        cameraMoved: false, readOnly: true
      };
      mobDiagRt.lastNotice = {
        at: at, name: String(name || ''), type: typeV, errorNotice: errV,
        title: titleP.value, data: dataP.value, inAttackWindow: inWindow, count: mobDiagRt.noticeCount,
        noticeCode: failCode, noticeTextZh: failTextZh, handledAs: handledAs,
        targetGone: !!targetGone, rejectReason: rejectReason,
        noticeFamily: (failCode.indexOf('BattleTip') === 0) ? 'BattleTip' : (failCode ? 'armysetoutfail' : '')
      };
      if (inWindow) Logger.info(TAGS.serverNotice, 'server notice within attack window', f);
      else Logger.debug(TAGS.serverNotice, 'server notice (outside window)', f);
    }

    function ensureNoticeBound() {
      var mm = null;
      try { mm = mobMsgMgr(); } catch (e0) { mm = null; }
      if (!mm) { mobDiagRt.noticeBound.err = 'no-msg-mgr'; return false; }
      var now = Date.now();
      if (mobDiagRt.noticeBound.bound && (now - (mobDiagRt.noticeBound.at || 0)) < 10000) return true;
      var names = ['GcNoticeInfo', 'GcGameErrorRet'];
      var keys = {};
      var handlers = [];
      var boundCount = 0;
      var via = '';
      names.forEach(function (nm) {
        var k = null;
        try { k = mobMsgKey(nm); } catch (e1) { k = null; }
        if (!k || typeof k.key !== 'number') { keys[nm] = k && k.via ? ('missing:' + k.via) : 'missing'; return; }
        keys[nm] = k.key;
        var cb = function (bytes) { try { handleServerNotice(bytes, nm, k.via); } catch (e2) { } };
        var one = false;
        if (typeof mm.regMsgHandler === 'function') {
          try { mm.regMsgHandler(k.key, cb, null); one = true; via = 'msgMgr.regMsgHandler'; } catch (e3) { }
        }
        if (!one) {
          var nf = mobNotifier();
          if (nf && typeof nf.listen === 'function') {
            try { nf.listen('MSG_' + k.key, cb); one = true; via = 'notifier-listen'; } catch (e4) { }
          }
        }
        if (one) { boundCount++; handlers.push(nm + '=' + k.key); }
      });
      var wantBound = names.length;
      mobDiagRt.noticeBound.keys = keys;
      mobDiagRt.noticeBound.handlers = handlers;
      mobDiagRt.noticeBound.bound = boundCount > 0;
      mobDiagRt.noticeBound.at = now;
      mobDiagRt.noticeBound.via = via || '';
      mobDiagRt.noticeBound.err = boundCount > 0 ? '' : 'no-msgkey-or-reg';
      // 绑定结果必须留痕（真机日志此前一条 mobcp/server-notice 都没有，
      // 无法区分「没收到 notice」和「notice 通道没绑上」）。状态变化时用 info，
      // 稳定重复时用 debug；bound 与 err 两个字段都在。
      var bindStateKey = String(boundCount) + '|' + boundCount + '/' + wantBound + '|' + mobDiagRt.noticeBound.via + '|' +
        mobDiagRt.noticeBound.err + '|' + JSON.stringify(keys);
      var bindF = {
        bound: boundCount > 0, boundCount: boundCount, wantCount: wantBound,
        via: via || 'none', keys: keys, handlers: handlers,
        err: mobDiagRt.noticeBound.err, partial: boundCount > 0 && boundCount < wantBound,
        missing: names.filter(function (nm) { return handlers.join(',').indexOf(nm + '=') < 0; }),
        cameraMoved: false, readOnly: true
      };
      if (bindStateKey !== mobDiagRt.noticeBound.stateKey) {
        mobDiagRt.noticeBound.stateKey = bindStateKey;
        Logger.info(TAGS.serverNotice, 'server notice handlers bind', bindF);
      } else {
        Logger.debug(TAGS.serverNotice, 'server notice handlers bind', bindF);
      }
      return boundCount > 0;
    }

    function mobArmyHoldersOf() {
      var holders = [];
      function push(o, tag) {
        if (!o || (typeof o !== 'object' && typeof o !== 'function')) return;
        for (var i = 0; i < holders.length; i++) { if (holders[i].o === o) return; }
        holders.push({ o: o, tag: tag });
      }
      try {
        var names = ['MapArmyManager', 'map_army_manager', 'UserTroopsData', 'user_troops_data', 'CommonData', 'common_data', 'CommonDataMgr', 'common_data_mgr'];
        for (var i = 0; i < names.length; i++) {
          var ex = null;
          try { ex = antiqueExportOf(names[i], protoPathHintsOf(names[i])); } catch (e0) { ex = null; }
          if (!ex || !ex.found || !ex.value) continue;
          var v = ex.value;
          var tag = 'export.' + names[i];
          ['Instance', 'instance', '_instance', 'Ins'].forEach(function (ik) {
            try { if (v[ik]) push(v[ik], tag + '.' + ik); } catch (e1) { }
          });
          push(v, tag);
        }
        var cc0 = antiqueCc();
        if (cc0) {
          ['MapArmyManager', 'UserTroopsData', 'CommonData'].forEach(function (n) {
            try {
              if (!cc0[n]) return;
              push(cc0[n], 'cc.' + n);
              if (cc0[n].instance) push(cc0[n].instance, 'cc.' + n + '.instance');
              if (cc0[n].Instance) push(cc0[n].Instance, 'cc.' + n + '.Instance');
            } catch (e2) { warnSwallowed('40-mobcamp-core/push', e2); }
          });
        }
      } catch (e3) { warnSwallowed('40-mobcamp-core/push', e3); }
      return holders;
    }

    function mobTimeMsOf(v) {
      var n = topNumOf(v);
      if (n === null || !isFinite(n) || n <= 0) return { ms: null, unit: '' };
      if (n < 1e11) return { ms: Math.round(n * 1000), unit: 's->ms' };
      return { ms: Math.round(n), unit: 'ms' };
    }

    // 官方 getServerAttackLimitLeftCDTime()（ui_go_battle.ts）的只读解析：返回数组首项为剩余秒。
    // 命中后缓存实例 5s；解析不到 / 调用抛错 / 返回值非数值一律 null（不猜、不兜底）。
    var _officialAttackLimitProbe = { at: 0, target: null, via: '' };

    function officialAttackLimitTargetOf() {
      var fnName = 'getServerAttackLimitLeftCDTime';
      var probe = _officialAttackLimitProbe;
      if (probe.target && typeof probe.target[fnName] === 'function') return { target: probe.target, via: probe.via };
      var now = Date.now();
      if ((now - probe.at) < 5000) return { target: null, via: '' };
      probe.at = now;
      probe.target = null;
      probe.via = '';
      var cc = antiqueCc();
      if (!cc) return { target: null, via: '' };
      var cands = [{ o: cc, tag: 'cc' }];
      Object.keys(cc).forEach(function (k) {
        var v = null;
        try { v = cc[k]; } catch (e0) { v = null; }
        if (v && typeof v === 'object') cands.push({ o: v, tag: 'cc.' + k });
      });
      for (var i = 0; i < cands.length; i++) {
        var c = cands[i];
        var holders = [
          { o: c.o.instance, tag: c.tag + '.instance' },
          { o: c.o.Instance, tag: c.tag + '.Instance' },
          { o: c.o._instance, tag: c.tag + '._instance' },
          { o: c.o, tag: c.tag }
        ];
        for (var j = 0; j < holders.length; j++) {
          var t = holders[j].o;
          if (!t || typeof t !== 'object') continue;
          var fn = null;
          try { fn = t[fnName]; } catch (e1) { fn = null; }
          if (typeof fn !== 'function') continue;
          probe.target = t;
          probe.via = holders[j].tag + '.' + fnName;
          return { target: t, via: probe.via };
        }
      }
      return { target: null, via: '' };
    }

    function officialAttackLimitRemainSecOf() {
      var out = { value: null, via: '' };
      try {
        var h = officialAttackLimitTargetOf();
        if (!h.target) return out;
        var raw = h.target['getServerAttackLimitLeftCDTime']();
        var v = Array.isArray(raw) ? raw[0] : raw;
        var n = topNumOf(v);
        if (n === null || !isFinite(n) || n < 0) return out;
        out.value = n;
        out.via = h.via;
      } catch (e0) { warnSwallowed('40-mobcamp-core/officialAttackLimitRemainSecOf', e0); }
      return out;
    }

    // 本地 remainSec（先算毫秒再 ceil）vs 官方 getServerAttackLimitLeftCDTime()[0]（toFixed(1) 后 ceil），
    // 取整口径差至多 1 秒；任一侧读不到不记录（SC-04），按 kind 5s 节流（SC-03）。
    function mobAttackLimitCompareOf(out) {
      if (!out) return;
      var local = (typeof out.remainSec === 'number' && isFinite(out.remainSec)) ? out.remainSec : null;
      if (local === null) return;
      var off = officialAttackLimitRemainSecOf();
      if (off.value === null) return;
      ServerCompare.record('mobcamp-attack-limit-remain', 'mobcamp attack limit ' + out.kind, local, off.value, {
        tol: 1, throttleMs: 5000,
        localVia: 'mobcamp.attackLimitOf.remainSec(' + String(out.limitField || '') + ')',
        serverVia: off.via,
        extra: { sec: out.sec, limitField: out.limitField, serverType: out.serverType, lastSetOutVia: out.lastSetOutVia }
      });
    }

    function mobAttackLimitOf(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var out = {
        at: Date.now(), kind: k,
        armyType: null, armyTypeVia: '', armyTypeName: (k === 'camp') ? 'WORLD_BOSS_ATTACK' : 'ATTACK',
        sec: null, via: 'unknown', cfgFound: false, cfgVia: '', cfgTable: '', cfgRowKeys: [], limitField: '',
        serverType: null, serverTypeVia: '',
        lastSetOutTime: null, lastSetOutVia: 'none', lastSetOutUnit: '',
        serverCurrTime: null, serverCurrTimeVia: 'none', serverCurrUnit: '',
        remainMs: null, remainSec: null, blocked: false, errors: []
      };
      try {
        var at = mobArmyTypeOf(k);
        out.armyType = at.value; out.armyTypeVia = at.via || ''; out.armyTypeName = at.name || out.armyTypeName;
      } catch (e0) { out.errors.push('armyType'); }
      if (out.armyType === null || out.armyType === undefined) { out.via = 'unknown(no-army-type)'; return out; }
      try {
        var st = mobServerTypeOf();
        out.serverType = (st.value === undefined) ? null : st.value;
        out.serverTypeVia = st.via || '';
      } catch (e1) { out.errors.push('serverType'); }
      var row = null;
      try {
        var winL = logicWinOf();
        var cuL = cfgUtilsTop(winL);
        var tables = [];
        try { var ek = cfgEnumKeyTop(winL, 'ArmyType'); if (ek) tables.push(String(ek)); } catch (e2) { }
        tables.push('CfgArmyType', 'ArmyType');
        var idStr = String(out.armyType);
        var idNum = Number(idStr);
        var idArgs = (isFinite(idNum) && idStr !== '') ? [idNum, idStr] : [idStr];
        if (cuL && typeof cuL.GetRawConfigById === 'function') {
          for (var ti = 0; ti < tables.length && !row; ti++) {
            for (var ai = 0; ai < idArgs.length && !row; ai++) {
              try { row = cuL.GetRawConfigById(tables[ti], idArgs[ai]); } catch (e3) { row = null; }
              if (row) out.cfgTable = tables[ti];
            }
          }
          out.cfgVia = 'ConfigUtils.GetRawConfigById';
        }
        if (!row && cuL && typeof cuL.GetConfig === 'function') {
          for (var ti2 = 0; ti2 < tables.length && !row; ti2++) {
            for (var ai2 = 0; ai2 < idArgs.length && !row; ai2++) {
              try { row = cuL.GetConfig(tables[ti2], idArgs[ai2]); } catch (e4) { row = null; }
              if (row) out.cfgTable = tables[ti2];
            }
          }
          if (row) out.cfgVia = 'ConfigUtils.GetConfig';
        }
        if (!row && cuL && typeof cuL.GetCfgRawList === 'function') {
          for (var ti3 = 0; ti3 < tables.length && !row; ti3++) {
            var rows = null;
            try { rows = cuL.GetCfgRawList(tables[ti3]); } catch (e5) { rows = null; }
            if (!rows || typeof rows.length !== 'number') continue;
            for (var ri = 0; ri < rows.length && !row; ri++) {
              var r0 = rows[ri];
              if (!r0) continue;
              var cand = [safeFieldOf(r0, 'id'), safeFieldOf(r0, 'type'), safeFieldOf(r0, 'armyType'), safeFieldOf(r0, 'aType')];
              for (var ci = 0; ci < cand.length; ci++) {
                var cv = topNumOf(cand[ci]);
                if (cv !== null && cv === out.armyType) { row = r0; out.cfgTable = tables[ti3]; break; }
              }
            }
          }
          if (row) out.cfgVia = 'ConfigUtils.GetCfgRawList';
        }
        if (!row) out.cfgVia = cuL ? 'cfg-row-missing' : 'no-config-utils';
      } catch (e6) { out.cfgVia = 'error'; out.errors.push('cfg'); }
      if (row) {
        out.cfgFound = true;
        out.cfgRowKeys = safeKeysOf(row);
        var cliRaw = safeFieldOf(row, 'serverAttackLimitTimeClient');
        if (cliRaw !== null && cliRaw !== undefined && String(cliRaw).trim() !== '') {
          var parts = String(cliRaw).split('|');
          for (var pi = 0; pi < parts.length; pi++) {
            var seg = String(parts[pi] || '').trim();
            if (seg === '') continue;
            var kv = seg.split(':');
            if (kv.length < 2) continue;
            var sType = String(kv[0]).trim();
            var secV = topNumOf(kv[1]);
            if (secV === null) continue;
            if (out.serverType !== null && out.serverType !== undefined && sType === String(out.serverType)) {
              out.sec = secV;
              out.limitField = 'serverAttackLimitTimeClient';
              out.via = 'CfgArmyType.serverAttackLimitTimeClient(serverType=' + sType + ')';
              break;
            }
          }
          if (out.sec === null) out.errors.push('clientLimit:no-serverType-match(' + String(out.serverType) + ')');
        }
        if (out.sec === null) {
          var altV = topNumOf(safeFieldOf(row, 'attackLimitTime'));
          if (altV !== null && altV >= 0) {
            out.sec = altV;
            out.limitField = 'attackLimitTime';
            out.via = 'CfgArmyType.attackLimitTime';
          }
        }
        if (out.sec === null) out.via = 'unknown(no-limit-field)';
      } else {
        out.via = 'unknown(' + (out.cfgVia || 'no-cfg-row') + ')';
      }
      if (out.sec === null || out.sec === undefined) return out;
      var holders = mobArmyHoldersOf();
      for (var hi = 0; hi < holders.length && out.lastSetOutTime === null; hi++) {
        var h = holders[hi];
        try {
          var lv = topNumOf(safeFieldOf(h.o, 'lastSetOutTime'));
          if (lv !== null && lv > 0) {
            var msL = mobTimeMsOf(lv);
            if (msL.ms !== null) {
              out.lastSetOutTime = msL.ms;
              out.lastSetOutUnit = msL.unit;
              out.lastSetOutVia = h.tag + '.lastSetOutTime';
              break;
            }
          }
        } catch (e7) { warnSwallowed('40-mobcamp-core/mobAttackLimitOf', e7); }
        try {
          var ad = safeFieldOf(h.o, 'armyDatas');
          if (ad && typeof ad === 'object') {
            var lv2 = topNumOf(safeFieldOf(ad, 'lastSetOutTime'));
            if (lv2 !== null && lv2 > 0) {
              var msL2 = mobTimeMsOf(lv2);
              if (msL2.ms !== null) {
                out.lastSetOutTime = msL2.ms;
                out.lastSetOutUnit = msL2.unit;
                out.lastSetOutVia = h.tag + '.armyDatas.lastSetOutTime';
                break;
              }
            }
          }
        } catch (e8) { warnSwallowed('40-mobcamp-core/mobAttackLimitOf', e8); }
      }
      var stc = null;
      try {
        var ccS = antiqueCc();
        if (ccS && ccS.CommonData) {
          var cdInst = null;
          try { cdInst = ccS.CommonData.instance || ccS.CommonData.Instance || null; } catch (e9) { cdInst = null; }
          if (cdInst) {
            var sv = safeFieldOf(cdInst, 'serverCurrTime');
            if (sv !== undefined && sv !== null) { stc = { v: sv, via: 'cc.CommonData.instance.serverCurrTime' }; }
          }
        }
      } catch (e10) { warnSwallowed('40-mobcamp-core/mobAttackLimitOf', e10); }
      if (!stc) {
        try {
          var expCD = antiqueExportOf('CommonData', protoPathHintsOf('CommonData'));
          if (expCD && expCD.found && expCD.value) {
            var vCD = expCD.value;
            var iCD = null;
            try { iCD = vCD.instance || vCD.Instance || vCD._instance || null; } catch (e11) { iCD = null; }
            if (iCD) {
              var sv2 = safeFieldOf(iCD, 'serverCurrTime');
              if (sv2 !== undefined && sv2 !== null) stc = { v: sv2, via: 'export.CommonData.instance.serverCurrTime' };
            }
          }
        } catch (e12) { warnSwallowed('40-mobcamp-core/mobAttackLimitOf', e12); }
      }
      if (!stc) {
        try {
          var ccS2 = antiqueCc();
          var sMod = (ccS2 && ccS2.S) ? ccS2.S : null;
          if (!sMod) { var expS = antiqueExportOf('S', protoPathHintsOf('S')); sMod = (expS && expS.found) ? expS.value : null; }
          var sInst = null;
          try { sInst = sMod ? (sMod.Instance || sMod.instance || null) : null; } catch (e13) { sInst = null; }
          if (sInst) {
            var sv3 = safeFieldOf(sInst, 'serverCurrTime');
            if (sv3 !== undefined && sv3 !== null) stc = { v: sv3, via: 'S.Instance.serverCurrTime' };
          }
        } catch (e14) { warnSwallowed('40-mobcamp-core/mobAttackLimitOf', e14); }
      }
      if (stc) {
        var msS = mobTimeMsOf(stc.v);
        if (msS.ms !== null) {
          out.serverCurrTime = msS.ms;
          out.serverCurrUnit = msS.unit;
          out.serverCurrTimeVia = stc.via + '(' + msS.unit + ')';
        }
      }
      if (out.serverCurrTime === null) { out.via += ';no-serverCurrTime'; return out; }
      if (out.lastSetOutTime === null) { out.via += ';no-lastSetOutTime'; return out; }
      var remainMs = out.lastSetOutTime + out.sec * 1000 - out.serverCurrTime;
      if (!isFinite(remainMs)) { out.via += ';remain-NaN'; return out; }
      var maxMs = out.sec * 1000;
      if (remainMs > maxMs) {
        out.remainMs = 0;
        out.remainSec = 0;
        out.via += ';out-of-range(remain>' + out.sec + 's)';
        try { mobAttackLimitCompareOf(out); } catch (eCmpA) { warnSwallowed('40-mobcamp-core/mobAttackLimitOf', eCmpA); }
        return out;
      }
      out.remainMs = remainMs > 0 ? remainMs : 0;
      out.remainSec = remainMs > 0 ? Math.ceil(remainMs / 1000) : 0;
      out.blocked = remainMs > 0;
      try { mobAttackLimitCompareOf(out); } catch (eCmpB) { warnSwallowed('40-mobcamp-core/mobAttackLimitOf', eCmpB); }
      return out;
    }

    var CAMP_LEVEL_MAX_FALLBACK = 35;
    var _campMaxMemo = { at: 0, info: null };
    function campMaxLevelInfo() {
      var now = Date.now();
      if (_campMaxMemo.info && now - _campMaxMemo.at < 5000) return _campMaxMemo.info;
      var out = { max: null, current: null, eventLevel: null, levels: [], via: '', errors: [] };
      try {
        var win = logicWinOf();
        var cls = null;
        try { cls = sysExportOfTop(win, 'WatchTowerProxy', ['chunks:///_virtual/watchtower_proxy.ts', 'watchtower_proxy.ts', 'watchtower_proxy']); } catch (e0) { cls = null; }
        var inst = null;
        try { if (cls) inst = cls.Instance || cls.instance || cls._instance || null; } catch (e1) { inst = null; }
        var wt = inst ? safeFieldOf(inst, 'watchTowerData') : null;
        if (wt) {
          out.eventLevel = topNumOf(safeFieldOf(wt, 'eventLevel'));
          out.current = out.eventLevel;
          if (typeof wt.getLevelCfg === 'function') {
            var levels = [];
            for (var n = 1; n <= 60; n++) {
              var row = null;
              try { row = wt.getLevelCfg(n); } catch (e2) { row = null; }
              if (row) levels.push(n);
            }
            if (levels.length > 0) {
              out.levels = levels;
              out.max = levels[levels.length - 1];
              out.via = 'WatchTowerProxy.watchTowerData.getLevelCfg';
            }
          }
        }
      } catch (eWt) { out.errors.push('wt: ' + errMsgOf(eWt)); }
      if (out.max === null) {
        try {
          var cu = null;
          try { var ccW = antiqueCc(); if (ccW && ccW.ConfigUtils) cu = ccW.ConfigUtils; } catch (eCu) { cu = null; }
          if (!cu) { var expW = antiqueExportOf('ConfigUtils', protoPathHintsOf('ConfigUtils')); cu = (expW && expW.found) ? expW.value : null; }
          var rowsW = null;
          if (cu && typeof cu.GetCfgRawList === 'function') rowsW = cu.GetCfgRawList('CfgExploreEventCommonLv');
          if (rowsW && typeof rowsW.length === 'number') {
            var mx = null;
            for (var iW = 0; iW < rowsW.length; iW++) {
              var lvW = topNumOf(safeFieldOf(rowsW[iW], 'level'));
              if (lvW !== null && (mx === null || lvW > mx)) mx = lvW;
            }
            if (mx !== null) { out.max = mx; out.via = 'ConfigUtils.CfgExploreEventCommonLv'; }
          }
        } catch (eCfg) { out.errors.push('cfg: ' + errMsgOf(eCfg)); }
      }
      if (out.max === null) { out.max = CAMP_LEVEL_MAX_FALLBACK; out.via = 'fallback35'; }
      _campMaxMemo = { at: now, info: out };
      return out;
    }

    var searchRt = {
      npcLevelLimit: null,
      npcCanAttackLevel: null,
      levelLimit: null,
      limitVia: '',
      limitAt: 0,
      infoKeys: [],
      infoSample: null,
      infoSentAt: 0,
      infoReplies: 0,
      infoErr: '',
      infoClass: '',
      pending: [],
      // 请求方放弃后留下的墓碑：迟到回包按它丢弃，不再顺延给下一条请求。
      abandoned: [],
      expired: 0,
      seq: 0,
      lastRequestAt: 0,
      // 分通道限流：每个 owner（quick / mob / camp）各自记上次发包时间，互不挤占。
      lastRequestByOwner: {},
      replies: { mob: null, camp: null },
      orphanReplies: 0,
      lastOrphan: null,
      lastReplyAt: 0,
      msgs: { mgrs: [], bindVia: '', bindAt: 0, bindFailAt: 0, bindErr: '', searchKey: null, searchKeyVia: '', infoKey: null, infoKeyVia: '' }
    };

    function mobSearchLevelLimit() {
      var out = {
        max: null, via: '',
        npcLevelLimit: searchRt.npcLevelLimit,
        npcCanAttackLevel: searchRt.npcCanAttackLevel,
        limitAt: searchRt.limitAt || 0
      };
      if (typeof searchRt.levelLimit === 'number' && isFinite(searchRt.levelLimit) && searchRt.levelLimit > 0) {
        out.max = clampNpcRaidLevel(Math.round(searchRt.levelLimit));
        out.via = 'GcMapSearchInfo(' + (searchRt.limitVia || 'limit') + ')';
        return out;
      }
      out.max = CAMP_LEVEL_MAX_FALLBACK;
      out.via = 'fallback35';
      return out;
    }

    var CAMP_UNLOCK_MEMO_MS = 30000;
    var _campUnlockMemo = { at: 0, info: null };
    function campSearchLevelLimit() {
      var now = Date.now();
      if (_campUnlockMemo.info && (now - _campUnlockMemo.at) < CAMP_UNLOCK_MEMO_MS) return _campUnlockMemo.info;
      var out = {
        max: null, via: '',
        unlockedLevels: [],
        unlockedChecked: false,
        unlockedVia: '',
        unlockedErr: '',
        unlockedAllLocked: false,
        campLevelMax: null, campLevelMaxVia: '',
        npcLevelLimit: searchRt.npcLevelLimit,
        npcCanAttackLevel: searchRt.npcCanAttackLevel,
        errors: []
      };
      var hi = CAMP_LEVEL_MAX_FALLBACK;
      try {
        var mTop = mobSearchLevelLimit();
        if (mTop && typeof mTop.max === 'number' && isFinite(mTop.max) && mTop.max > 0) hi = Math.round(mTop.max);
      } catch (eTop) { hi = CAMP_LEVEL_MAX_FALLBACK; }
      if (hi > LEVEL_MAX) hi = LEVEL_MAX;
      if (hi < LEVEL_MIN) hi = LEVEL_MIN;
      var unlocked = [];
      var checked = false;
      var okVia = '';
      var errCount = 0;
      var unavailableCount = 0;
      var firstErr = '';
      var fallbackVia = '';
      for (var n = LEVEL_MIN; n <= hi; n++) {
        var un = null;
        try { un = mobNpcUnlocked(n); } catch (eUn) { un = null; }
        if (!un) { unavailableCount++; continue; }
        if (un.checked === true) {
          checked = true;
          if (!okVia && un.via) okVia = un.via;
          if (un.ok) unlocked.push(n);
        } else if (un.via === 'error') {
          errCount++;
          if (!firstErr) firstErr = un.err || 'error';
          if (out.errors.length < 4) out.errors.push('lvl' + n + ': ' + (un.err || 'error'));
        } else {
          unavailableCount++;
          if (!fallbackVia) fallbackVia = un.via || 'unavailable';
        }
      }
      out.unlockedLevels = unlocked;
      out.unlockedChecked = checked;
      out.unlockedVia = checked
        ? (okVia || 'MilestoneSysManager.npcUnlocked')
        : ((errCount > 0) ? 'error' : (fallbackVia || 'unavailable'));
      out.unlockedErr = firstErr;
      if (checked && unlocked.length > 0) {
        out.max = clampNpcRaidLevel(unlocked[unlocked.length - 1]);
        out.via = 'npcUnlocked(' + out.unlockedVia + ')';
        _campUnlockMemo = { at: now, info: out };
        return out;
      }
      // 全锁时上限仍回退探索事件等级：不能算成 0/null，否则搜索被无效上限卡死
      if (checked && unlocked.length === 0) out.unlockedAllLocked = true;
      var cInfo = null;
      try { cInfo = campMaxLevelInfo(); } catch (eCi) { cInfo = null; }
      if (cInfo) { out.campLevelMax = cInfo.max; out.campLevelMaxVia = cInfo.via || ''; }
      if (cInfo && typeof cInfo.max === 'number' && isFinite(cInfo.max) && cInfo.max > 0) {
        out.max = clampNpcRaidLevel(Math.round(cInfo.max));
        out.via = 'campMaxLevelInfo(' + (cInfo.via || '') + ')';
        _campUnlockMemo = { at: now, info: out };
        return out;
      }
      out.max = CAMP_LEVEL_MAX_FALLBACK;
      out.via = 'fallback35';
      _campUnlockMemo = { at: now, info: out };
      return out;
    }

    function searchLevelLimit(kind) {
      return (kind === 'camp') ? campSearchLevelLimit() : mobSearchLevelLimit();
    }

    function effectiveLevelOf(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var pack = cfgOf(k);
      var lv = clampNpcRaidLevel(pack.cfg.level);
      var lim = searchLevelLimit(k);
      if (lim && typeof lim.max === 'number' && isFinite(lim.max) && lv > lim.max) lv = lim.max;
      if (lv < LEVEL_MIN) lv = LEVEL_MIN;
      return lv;
    }

