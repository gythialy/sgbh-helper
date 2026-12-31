    function lvbuLaunchSkipLog(skip, reason, fields) {
      var key = String(skip || '');
      if (_lvbuLaunchState.skipLogged[key]) return;
      _lvbuLaunchState.skipLogged[key] = true;
      var f = { skip: String(skip || ''), reason: String(reason || '') };
      if (fields && typeof fields === 'object') Object.keys(fields).forEach(function (k) { f[k] = fields[k]; });
      Logger.info('rally/lvbu-launch-reason', 'lvbu launch skipped', f);
    }
    var _protoTickErrAt = {};
    function logRallyProtoTickError(phase, e) {
      var ph = String(phase || '');
      var nowE = Date.now();
      if (_protoTickErrAt[ph] && (nowE - _protoTickErrAt[ph]) < 10000) return;
      _protoTickErrAt[ph] = nowE;
      var msg = ''; var name = ''; var prop = '';
      try { msg = errMsgOf(e); name = String(e && e.name ? e.name : ''); } catch (e2) { }
      var mm = msg.match(/(?:reading|setting|property)\s+['"]([^'"]+)['"]/);
      if (mm) prop = mm[1];
      Logger.warn('rally/proto-tick-error', 'proto step failed', {
        phase: ph, name: name, message: truncText(msg, 160), prop: prop
      });
    }
    // 吕布「最强队伍」的己方集结：开关打开且最强队可用时自动发起（1 个独立名额）；
    // 开启「按虚弱期发起」时优先等虚弱期窗口。
    function protoLvbuLaunchMaybe(rcfg, sendCtx) {
      var prof0 = profile();
      var r0 = (rcfg && typeof rcfg === 'object') ? rcfg : rallyCfgOf(prof0);
      var pj0 = r0.protocolJoin || normalizeProtocolJoin(null, null);
      var out = {
        tried: false, sent: false, autoLaunch: false, manualOnly: true, sessionDriven: false,
        skip: '', skipReason: '', timeMetaId: '', timeMetaVia: '',
        bossX: null, bossY: null, heroCount: 0, soldierTotal: 0, presetKey: '', queueRemain: null,
        setoutType: null, nodeType: null, at: Date.now(),
        ownRallyActive: false, ownRallyLaunchAt: 0, ownRallySlotMax: OWN_RALLY_SLOT_MAX,
        ownRallySlotSeparate: true, ownRallySlotAutoLaunch: !!(pj0 && pj0.autoLaunchStrongest === true),
        joinTeamsLimit: null, totalTeamLimit: null,
        autoLaunchEnabled: false, weakPeriodEnabled: false, strongestPresetKey: '',
        ownRallyHeroesBusy: false, weakFound: false, weakRemainSec: null, inWeakPeriod: false
      };
      var now = Date.now();
      _lvbuLaunchState.at = now;
      // 所有早退都经 bail() 记一条节流的 rally/lvbu-launch-reason（每个 skip 键一次/会话），
      // 否则「没自动发起」在日志里看不到原因。
      function bail(sk, why) {
        out.skip = sk; out.skipReason = why || sk; _lvbuLaunchState.lastSkip = sk;
        lvbuLaunchSkipLog(sk, out.skipReason, null);
        return out;
      }
      var prof = profile();
      if (prof && prof.masterEnabled === false) return bail('master-disabled', 'masterEnabled=false');
      var r = (rcfg && typeof rcfg === 'object') ? rcfg : rallyCfgOf(prof);
      var pj = r.protocolJoin || normalizeProtocolJoin(null, null);
      if (pj.enabled !== true) return bail('lvbu-disabled', 'protocolJoin.enabled=false');
      var ssNow = runtime.searchSessionRally || runtime.searchSession;
      if (!ssNow || ssNow.mode !== 'rally') return bail('no-rally-session', 'no rally session');
      if (document.hidden || runtime.locked) return bail('gui-gate', 'hidden or locked');
      // 活动未开始不发起己方吕布集结（autoLaunchStrongest 也等开打）。
      var lvBlk0 = lvbuActivityBlockOf({ hasLvbuCandidate: (Number(runtime.protoLvbuCount) || 0) > 0 });
      if (lvBlk0 !== '') return bail(lvBlk0, 'lvbu activity not active');
      var queue = null;
      try { queue = rallyMarchQueueOf(); } catch (eQ) { queue = null; }
      out.queueRemain = (queue && queue.remain !== undefined) ? queue.remain : null;
      var joinLimitNow = (queue && typeof queue.limit === 'number' && isFinite(queue.limit)) ? queue.limit : null;
      // 己方吕布集结由最强队自动发起（受 autoLaunchStrongest / weakPeriodEnabled 控制）。
      out.sessionDriven = (ssNow && ssNow.mode === 'rally');
      out.joinTeamsLimit = joinLimitNow;
      out.totalTeamLimit = (joinLimitNow === null) ? null : (joinLimitNow + OWN_RALLY_SLOT_MAX);
      // boss 坐标 / timeMetaId 探针：自动发起和对账都用它，读不到就不发。
      var probe = protoLvbuLaunchProbe('manual-launch');
      out.bossX = probe.bossX;
      out.bossY = probe.bossY;
      out.timeMetaId = probe.timeMetaId || '';
      out.timeMetaVia = probe.timeMetaVia || '';
      // 到达时间 = 官方 MBTUtil.getTroopsFormationEndTimeWithRally（server + 行军 + 60×CfgAllianceWar.time）；
      // 晚于活动结束（整秒，截掉毫秒；Math.floor 不用 ~~ 以免 2038 后 int32 溢出）→ 不发，与加入路径同口径。
      var end0 = lvbuActivityEndTimeOf();
      if (end0) {
        var arr0 = protoLvbuArriveAtOf(probe);
        out.arriveAt = arr0;
        if (arr0 !== null && arr0 > Math.floor(end0 / 1000) * 1000) return bail('lvbu-arrival-after-end');
      }
      // 自动发起：仅在「最强队自动发起」开关打开、最强队可用、己方名额空闲且武将不在行军时进入。
      var strongestSet = null;
      try { strongestSet = rallyStrongestHeroSetOf(pj); } catch (eSs) { strongestSet = null; }
      var strongestKey = (strongestSet && strongestSet.key) ? String(strongestSet.key) : '';
      var launchEnabled = (pj.autoLaunchStrongest === true);
      var weakEnabled = (pj.weakPeriodEnabled === true);
      var busyNow = null;
      try { busyNow = rallyOwnHeroesBusyOf(); } catch (eBn) { busyNow = null; }
      out.strongestPresetKey = strongestKey;
      out.autoLaunchEnabled = launchEnabled;
      out.weakPeriodEnabled = weakEnabled;
      out.ownRallyHeroesBusy = !!(busyNow && busyNow.busy);
      if (!launchEnabled) {
        if (_lvbuLaunchState.ownRallyActive || _lvbuLaunchState.ownRallySeen) {
          _lvbuLaunchState.ownRallyActive = false;
          _lvbuLaunchState.ownRallySeen = false;
          _lvbuLaunchState.ownRallyEndedAt = now;
          out.ownRallyCleared = 'auto-launch-disabled';
        }
        return bail('manual-launch', 'own-rally-manual-only(autoLaunchStrongest=false)');
      }
      if (strongestKey === '') return bail('strongest-not-set', 'protocolJoin.strongestPresetKey empty');
      if (busyNow && busyNow.busy) { _lvbuLaunchState.heroesFreeAt = -1; return bail('strongest-heroes-busy', 'heroes busy'); }
      // 首次观测到武将空闲（回城结束）起再等 1 秒才发起：回城结束与服务端释放之间有时间差。
      if (_lvbuLaunchState.heroesFreeAt === -1) _lvbuLaunchState.heroesFreeAt = now;
      if (_lvbuLaunchState.heroesFreeAt > 0) {
        if ((now - _lvbuLaunchState.heroesFreeAt) < 1000) return bail('strongest-heroes-busy', 'wait 1s');
        _lvbuLaunchState.heroesFreeAt = 0;
      }
      // 己方集结是独立名额，不受系统 6 队队列满限制；系统队列只用于自动加入。
      // 己方名额：发起后 active；状态可读时按集结消失 / 30s 宽限 / 最长 10 分钟释放；
      // 状态读不到（isRallyNow === null）时按 4-G B+C 用 5 秒兜底释放，避免 5 秒分支不可达。
      var ownActiveNow = _lvbuLaunchState.ownRallyActive === true;
      var ownRallyReleaseReason = '';
      if (ownActiveNow) {
        var activeAge = now - (_lvbuLaunchState.ownRallyLaunchAt || 0);
        if (probe.isRallyNow === true) { _lvbuLaunchState.ownRallySeen = true; _lvbuLaunchState.ownRallySeenAt = now; }
        if (_lvbuLaunchState.ownRallySeen === true && probe.isRallyNow === false) ownRallyReleaseReason = 'boss-rally-gone';
        else if (_lvbuLaunchState.ownRallySeen !== true && probe.isRallyNow === false && activeAge > OWN_RALLY_GRACE_MS) ownRallyReleaseReason = 'never-seen-grace';
        else if (probe.isRallyNow === null && activeAge >= LVBU_LAUNCH_FALLBACK_MS) ownRallyReleaseReason = 'state-unknown-fallback';
        else if (activeAge > OWN_RALLY_ACTIVE_MAX_MS) ownRallyReleaseReason = 'active-max-age';
        if (ownRallyReleaseReason !== '') {
          _lvbuLaunchState.ownRallyActive = false;
          _lvbuLaunchState.ownRallySeen = false;
          _lvbuLaunchState.ownRallyEndedAt = now;
          ownActiveNow = false;
        }
      }
      if (ownRallyReleaseReason !== '') out.ownRallyReleased = ownRallyReleaseReason;
      if (probe.isRallyNow === true && !ownActiveNow) return bail('boss-rally-exists', 'boss point already has a rally');
      if (ownActiveNow) return bail('own-rally-active', 'own rally slot already active');
      out.ownRallyActive = ownActiveNow;
      if (weakEnabled) {
        var weak = null;
        // 探针读不到的两种形态（探针本身拿不到 / 抛错）在真实环境里不可控，
        // 这里留一个仅测试用的注入口：runtime._weakProbeOverride 为函数时用它代替真实探针。
        var weakProbeOf = (typeof runtime._weakProbeOverride === 'function') ? runtime._weakProbeOverride : weakPeriodProbeOf;
        try { weak = weakProbeOf(); } catch (eWp) { weak = null; }
        out.weakFound = !!(weak && weak.found);
        out.weakRemainSec = weak ? weak.remainSec : null;
        if (!weak || !weak.found) {
          out.skip = 'weak-unknown';
          out.skipReason = 'weak period enabled but not readable';
          _lvbuLaunchState.lastSkip = out.skip;
          lvbuLaunchSkipLog(out.skip, out.skipReason, {
            autoLaunch: true, weakPeriodEnabled: true, weakFound: false,
            weakVia: weak ? String(weak.via || '') : 'no-probe',
            weakState: weak ? weak.state : null, weakStateName: weak ? String(weak.stateName || '') : '',
            weakStageEndTime: weak ? weak.stageEndTime : null, weakRemainSec: weak ? weak.remainSec : null,
            weakSource: weak ? String(weak.source || '') : '',
            weakBasis: weak ? String(weak.weakBasis || 'probe-unavailable') : 'probe-unavailable',
            weakSceneTextFound: weak ? !!weak.sceneTextFound : false,
            weakActiveBuffTypes: weak && Array.isArray(weak.activeBuffTypes) ? weak.activeBuffTypes.slice() : [],
            weakSurgeStartTime: weak ? weak.surgeStartTime : null, weakSurgeEndTime: weak ? weak.surgeEndTime : null,
            weakStageCount: weak ? weak.stageCount : 0,
            weakBuffTypeList: weak && Array.isArray(weak.buffTypeList) ? weak.buffTypeList.slice() : [],
            weakActivityEndTime: weak ? weak.activityEndTime : null
          });
          return out;
        }
        out.inWeakPeriod = true;
      }
      // 冷却（B+C）：成功后不设固定 15s；状态已确认（isRallyNow 可读）时完全由
      // ownRallyActive / isRallyNow 门禁决定。仅在状态暂时读不到时用 5s 兜底防连点。
      var launchStateUnknown = (probe.isRallyNow === null || probe.isRallyNow === undefined
        || probe.isRallyVia === 'no-isRally' || probe.isRallyVia === 'error');
      var lastSuccessAt = _lvbuLaunchState.lastSendAt || 0;
      if (launchStateUnknown && lastSuccessAt > 0 && (now - lastSuccessAt) < LVBU_LAUNCH_FALLBACK_MS) {
        return bail('state-unknown-cooldown', 'launch state unknown, 5s fallback');
      }
      var strong = null;
      try { strong = rallyStrongestPresetOf(pj); } catch (eStrong) { strong = null; }
      if (!strong || !strong.preset) return bail('strongest-preset-missing', 'strongest preset not in cache');
      var strongHeroes = (Array.isArray(strong.preset.heroIds) ? strong.preset.heroIds : []).filter(function (x) { return String(x).trim() !== '' && String(x).trim() !== '0'; });
      if (strongHeroes.length < 3) return bail('strongest-heroes-incomplete', 'need 3 heroes');
      var strongPlan = null;
      try { strongPlan = rallySoldierPlanOf(strong.preset, null); } catch (ePlanS) { strongPlan = null; }
      if (!strongPlan || strongPlan.sendTotal <= 0) return bail('strongest-soldiers-empty', 'no dispatchable soldiers');
      var pkt = null;
      var sgL = null;
      try { sgL = protoSg(); } catch (eSgL) { sgL = null; }
      try { pkt = sgL ? new sgL.CgArmySetout() : null; } catch (ePkt) { pkt = null; }
      if (!pkt) return bail('packet-construct-failed', 'CgArmySetout unavailable');
      var timeMeta = out.timeMetaId;
      if (timeMeta === '') {
        out.skip = 'time-meta-unresolved';
        out.skipReason = 'cannot resolve rally timeMetaId';
        _lvbuLaunchState.lastSkip = out.skip;
        // 不发是保守行为；这里把「试过哪些来源」一并落日志，否则只能靠探针节流日志排查。
        lvbuLaunchSkipLog(out.skip, out.skipReason, {
          autoLaunch: true, ownRallySlotAutoLaunch: launchEnabled,
          bossFound: !!probe.bossFound, bossX: probe.bossX, bossY: probe.bossY,
          nodeVia: probe.nodeVia, metaId: probe.metaId, metaIdVia: probe.metaIdVia,
          rallyTimeRaw: probe.rallyTimeRaw, timeMetaId: out.timeMetaId, timeMetaVia: out.timeMetaVia,
          timeSourcesTried: (probe.timeSourcesTried || []).slice(),
          cfgAllianceWarFound: !!probe.cfgAllianceWarFound, cfgAllianceWarVia: probe.cfgAllianceWarVia,
          cfgTimeMin: probe.cfgTimeMin
        });
        return out;
      }
      if (typeof probe.bossX !== 'number' || typeof probe.bossY !== 'number') return bail('boss-coords-unavailable', 'boss x/y unreadable');
      var msgType = null;
      try { var ccL = (runtime.discovered && runtime.discovered.logicWin) ? runtime.discovered.logicWin.cc : null; if (ccL && ccL.MsgType && ccL.MsgType.CgArmySetout !== undefined) msgType = protoNum(ccL.MsgType.CgArmySetout); } catch (eMt) { msgType = null; }
      if (msgType === null) { try { var exT2 = protoExport(logicWinOf(), 'MsgType'); if (exT2.found && exT2.value && exT2.value.CgArmySetout !== undefined) msgType = protoNum(exT2.value.CgArmySetout); } catch (eMt2) { msgType = null; } }
      if (msgType === null) return bail('msg-type-missing', 'msgType unavailable');
      // 优先用 Boss 节点的真实 nodeType（探针从 MapGridContent.occupyData 读到），枚举只作兜底。
      var bossNodeType = 31;
      try { if (typeof probe.nodeTypeNum === 'number' && isFinite(probe.nodeTypeNum)) bossNodeType = probe.nodeTypeNum; } catch (eNt0) { }
      if (bossNodeType === 31) {
        try { var sgNt = protoEnumNumOf(sgL && sgL.PsMapNodeType, 'ALLIANCE_BOSS'); if (sgNt !== null) bossNodeType = sgNt; } catch (eNt) { }
      }
      var armyTypeLaunch = 77;
      try { var sgAt = protoEnumNumOf(sgL && sgL.PsArmyType, 'RALLY_ALLIANCE_BOSS'); if (sgAt !== null) armyTypeLaunch = sgAt; } catch (eAt) { }
      try {
        pkt.setoutType = armyTypeLaunch;
        pkt.nodeType = bossNodeType;
        pkt.x = probe.bossX;
        pkt.y = probe.bossY;
        pkt.timeMetaId = String(timeMeta);
        pkt.heroes = strongHeroes.slice();
        pkt.soldiers = strongPlan.sendMap;
        pkt.isTrusteeship = false;
        pkt.enableRallyRecommend = false;
        try { pkt.hideInfo = 0; } catch (eHi) { }
        try {
          var ccI64 = (runtime.discovered && runtime.discovered.logicWin && runtime.discovered.logicWin.cc) ? runtime.discovered.logicWin.cc.Int64 : null;
          if (ccI64) pkt.rallyId = new ccI64(0);
        } catch (eRid) { warnSwallowed('53-session-launch-sweep/protoLvbuLaunchMaybe', eRid); }
        try { pkt.serverType = protoServerTypeOf(); } catch (eSrv) { }
        var mmL = protoMsgMgr();
        if (!mmL || typeof mmL.sendMsg !== 'function') throw new Error('no-msg-mgr');
        mmL.sendMsg(pkt, msgType);
        out.sent = true;
        out.tried = true;
        out.autoLaunch = true;
        out.manualOnly = false;
        out.skip = '';
        out.skipReason = '';
        out.presetKey = strongestKey;
        out.heroCount = strongHeroes.length;
        out.soldierTotal = strongPlan.sendTotal;
        out.setoutType = armyTypeLaunch;
        out.nodeType = bossNodeType;
        _lvbuLaunchState.lastSendAt = now;
        _lvbuLaunchState.sends = (_lvbuLaunchState.sends || 0) + 1;
        _lvbuLaunchState.ownRallyActive = true;
        _lvbuLaunchState.ownRallyLaunchAt = now;
        _lvbuLaunchState.ownRallySeen = false;
        _lvbuLaunchState.queueUsedAtLaunch = (queue && typeof queue.rawUsed === 'number') ? queue.rawUsed : ((queue && typeof queue.used === 'number') ? queue.used : null);
        Logger.info('rally/lvbu-launch', 'launch', {
          bossX: probe.bossX, bossY: probe.bossY, metaIdMask: protoMaskId(String(probe.metaId || '')),
          timeMetaId: String(timeMeta), timeMetaVia: out.timeMetaVia,
          setoutType: armyTypeLaunch, nodeType: bossNodeType, msgType: msgType,
          heroIdsMasked: strongHeroes.map(function (x) { return protoMaskId(x); }),
          soldierTotal: strongPlan.sendTotal, presetKey: strongestKey,
          weakPeriodEnabled: weakEnabled, weakFound: !!out.weakFound, weakRemainSec: out.weakRemainSec,
          joinTeamsLimit: joinLimitNow, ownRallySlotMax: OWN_RALLY_SLOT_MAX, autoLaunch: true, arriveAt: out.arriveAt
        });
      } catch (eSendL) {
        out.skip = 'send-failed';
        out.skipReason = truncText(errMsgOf(eSendL), 80);
        Logger.warn('rally/lvbu-launch', 'launch fail', { err: out.skipReason, bossX: probe.bossX, bossY: probe.bossY, timeMetaId: String(timeMeta) });
      }
      _lvbuLaunchState.lastSkip = out.skip;
      if (out.sent) return out;
      lvbuLaunchSkipLog(out.skip, out.skipReason, {
        autoLaunch: true, manualOnly: false, ownRallySlotAutoLaunch: !!(pj0 && pj0.autoLaunchStrongest === true),
        bossFound: !!probe.bossFound, bossX: probe.bossX, bossY: probe.bossY,
        timeMetaId: out.timeMetaId, timeMetaVia: out.timeMetaVia,
        strongestPresetKey: String(pj.strongestPresetKey || ''),
        allowedCount: (pj.allowedPresetKeys || []).length,
        joinTeamsLimit: joinLimitNow, totalTeamLimit: out.totalTeamLimit,
        ownRallySlotMax: OWN_RALLY_SLOT_MAX, ownRallySlotSeparate: true,
        hasRallyId: false, autoSent: false,
        reason: String((sendCtx && sendCtx.source) || '')
      });
      return out;
    }
    function protoServerTypeOf() {
      try {
        var win = logicWinOf();
        var cc = win && win.cc ? win.cc : null;
        if (cc && cc.sg && cc.sg.serverTypeByCurBattleScene !== undefined) return cc.sg.serverTypeByCurBattleScene;
      } catch (e) { warnSwallowed('53-session-launch-sweep/protoServerTypeOf', e); }
      return undefined;
    }

    var protoSkipLoggedKeys = {};
    var protoSkipLoggedDate = '';
    function protoSkipOnce(uidText, reason, fields) {
      // 键带本地日期：跨天后同一条目仍会产生跳过日志（不影响发送）。
      var dayK = '';
      try { dayK = localDateKey(); } catch (eDay) { dayK = ''; }
      if (dayK !== protoSkipLoggedDate) { protoSkipLoggedDate = dayK; protoSkipLoggedKeys = {}; }
      var key = String(uidText || '') + '|' + String(reason || '') + '|' + dayK;
      if (protoSkipLoggedKeys[key]) return;
      protoSkipLoggedKeys[key] = true;
      var f = { uid: String(uidText || ''), reason: String(reason || '') };
      try {
        if (fields && typeof fields === 'object') {
          Object.keys(fields).forEach(function (k2) { f[k2] = fields[k2]; });
        }
      } catch (e0) { warnSwallowed('53-session-launch-sweep/protoSkipOnce', e0); }
      Logger.info('rally/proto-skip', 'rally protocol skipped', f);
    }

    var PROTO_JOIN_GAP_MS = 350;
    var PROTO_RETRY_COOLDOWN_MS = 1500;
    var PROTO_PERMANENT_REASONS = {
      'incomplete-heroes': true, 'member-full': true, 'soldier-full': true, 'self-joined': true,
      'self-and-trusteeship-joined': true, 'expired': true, 'setout-state': true, 'outside-window': true,
      'slots-full': true, 'bonus-not-enough': true, 'no-coords': true, 'no-node-type': true,
      'construct-failed': true, 'fill-failed': true, 'msgtype-numeric-missing': true, 'unavailable': true
    };

    function protoFollowupClear() {
      if (runtime.rallyProtoFollowupTimer === null || runtime.rallyProtoFollowupTimer === undefined) return false;
      try { Scheduler.remove('rally.proto-followup'); } catch (e0) { }
      runtime.rallyProtoFollowupTimer = null;
      return true;
    }

    function protoScheduleFollowup(remainAfter) {
      if (runtime.rallyProtoFollowupTimer !== null && runtime.rallyProtoFollowupTimer !== undefined) return false;
      if (runtime.locked || document.hidden) return false;
      var ss = runtime.searchSessionRally;
      if (!ss || ss.mode !== 'rally') return false;
      runtime.rallyProtoFollowupTimer = Scheduler.after({
        id: 'rally.proto-followup', level: 'H', scenario: 'rally', delayMs: PROTO_JOIN_GAP_MS,
        run: function () {
          runtime.rallyProtoFollowupTimer = null;
          if (runtime.locked || document.hidden) return;
          var s2 = runtime.searchSessionRally;
          if (!s2 || s2.mode !== 'rally') return;
          runtime.rallyProtoFollowupCount = (runtime.rallyProtoFollowupCount || 0) + 1;
          Logger.debug('rally/wake', 'rally proto followup tick', {
            followup: true, source: 'followup-timer', gapMs: PROTO_JOIN_GAP_MS,
            remainAfter: remainAfter, wakeCount: runtime.rallyProtoFollowupCount
          });
          try { tick('proto-followup', 'rally'); } catch (eT) { }
        }
      });
      return true;
    }

    // ===== 加入发送门禁（唯一真源）=====
    // 「本拍真的可能尝试加入」= 真实发送门禁。窗口判定（rallyProtoWindowOf / rallyUiWindowOf →
    // rally.session-tick 的 urgent）与真实发送（protoMaybeSend / maybeAutoJoin）必须复用同一套条件：
    // 各写一套就会漂移——行军队列满 / 每日 50 次用尽时一个包都不发，窗口却仍 open，urgent 常驻。
    // 行军队列可用余位（协议与界面兜底共用）：'' 可发；queue-unknown / queue-full 当拍一个都不发。
    function rallyQueueGateOf() {
      var out = { blocked: '', queueFull: false, remainAfter: null, queue: null };
      var queue = null;
      try { queue = rallyMarchQueueOf(); } catch (eQ) { queue = null; }
      out.queue = queue;
      if (!queue || queue.used === null || queue.used === undefined || queue.limit === null || queue.limit === undefined) {
        out.blocked = 'queue-unknown';
        return out;
      }
      if (queue.remain !== null && queue.remain !== undefined && queue.remain <= 0) {
        out.blocked = 'queue-full';
        out.queueFull = true;
        out.remainAfter = 0;
        return out;
      }
      var remainAfter = (queue.remain === null || queue.remain === undefined)
        ? Math.max(0, queue.limit - queue.used)
        : queue.remain;
      if (typeof remainAfter !== 'number' || !isFinite(remainAfter)) {
        out.blocked = 'queue-unknown';
        return out;
      }
      out.remainAfter = remainAfter;
      if (remainAfter <= 0) out.queueFull = true;
      return out;
    }
    // 每日参与上限（非吕布三类各 50 次）：与 protoMaybeSend 的 daily-limit 同一判定（本地 + 官方取 max）。
    function rallyDailyGateOf(officialRef) {
      var local = {};
      try { local = rallyDailyLocalCountsOf(); } catch (eDgL) { local = {}; }
      var official = { alliance_camp: null, hero_rally: null, zhujiu: null };
      try { official = rallyDailyOfficialCountsFrom(officialRef); } catch (eDgO) { }
      var cache = {};
      return {
        local: local,
        official: official,
        blockedOf: function (group) {
          var g = (group === null || group === undefined) ? '' : String(group);
          if (g === '' || g === 'lvbu') return false;
          if (hasOwnOf(cache, g)) return cache[g];
          var b = false;
          try { b = rallyDailyLimitReachedOf(g, local, official, Date.now()); } catch (eDgB) { b = false; }
          cache[g] = b;
          return b;
        }
      };
    }
    // 本拍发送门禁快照：把 protoMaybeSend 的早退分支（master / 目标类型 / 会话 / 代理 / 行军队列）
    // 与每日上限、候选级判定打包成一份，窗口判定直接读它，不再自造口径。
    function rallySendGateOf(officialRefOpt) {
      var out = {
        blocked: '', queueBlocked: '', queueFull: false, remainAfter: null, queue: null,
        targetTypes: [], sessionOk: false, proxyOk: false, masterDisabled: false,
        officialRef: null, daily: null
      };
      var prof = profile();
      out.masterDisabled = !!(prof && prof.masterEnabled === false);
      var rcfg = rallyCfgOf(prof);
      try { out.targetTypes = protoEffectiveTargetTypesOf(rcfg) || []; } catch (eSgT) { out.targetTypes = []; }
      var ssNow = runtime.searchSessionRally;
      out.sessionOk = !!(ssNow && String(ssNow.mode || '') === 'rally');
      var proxy = null;
      try { proxy = protoProxy(); } catch (eSgP) { proxy = null; }
      out.proxyOk = !!proxy;
      var qg = rallyQueueGateOf();
      out.queue = qg.queue;
      out.queueBlocked = qg.blocked || (qg.queueFull === true ? 'queue-full' : '');
      out.queueFull = qg.queueFull === true || out.queueBlocked === 'queue-full';
      out.remainAfter = qg.remainAfter;
      if (out.queueFull && (out.remainAfter === null || out.remainAfter === undefined)) out.remainAfter = 0;
      var officialRef = (officialRefOpt && typeof officialRefOpt === 'object') ? officialRefOpt : null;
      if (!officialRef) {
        try { officialRef = protoOfficialAutoRead('send-gate'); } catch (eSgO) { officialRef = null; }
      }
      out.officialRef = officialRef;
      out.daily = rallyDailyGateOf(officialRef);
      if (out.masterDisabled) out.blocked = 'master-disabled';
      else if (!out.targetTypes || out.targetTypes.length === 0) out.blocked = 'no-target-type';
      else if (!out.sessionOk) out.blocked = 'no-rally-session';
      else if (!out.proxyOk) out.blocked = 'no-proxy';
      else if (out.queueBlocked) out.blocked = out.queueBlocked;
      return out;
    }

    // 还有没有「本拍之后仍可尝试」的协议候选（决定要不要排一次 followup 拍）：
    // 候选级判定与窗口 / 真正发送同一份（protoCandidateBlockOf）。
    function protoHasUsableOf(protoList, remainAfter, dailyGateOpt) {
      if (remainAfter !== null && remainAfter !== undefined && remainAfter <= 0) return false;
      var daily = (dailyGateOpt && typeof dailyGateOpt.blockedOf === 'function') ? dailyGateOpt : null;
      if (!daily) {
        var gate = null;
        try { gate = rallySendGateOf(null); } catch (eHuG) { gate = null; }
        if (gate && gate.blocked) return false;
        daily = gate ? gate.daily : null;
      }
      var nowMs = Date.now();
      for (var i = 0; i < protoList.length; i++) {
        if (protoCandidateBlockOf(protoList[i], daily, nowMs) === '') return true;
      }
      return false;
    }

    function protoMaybeSend(ctx2, protoList, opts) {
      var out = { sent: 0, tried: 0, queueRemain: null, followup: false, blocked: '', stopReason: '' };
      if (document.hidden || runtime.locked) { out.blocked = 'gui-gate'; return out; }
      var now = Date.now();
      var lastSendAt = runtime.rallyProtoLastSendAt || 0;
      if (lastSendAt > 0 && (now - lastSendAt) < PROTO_JOIN_GAP_MS) { out.blocked = 'join-gap'; return out; }
      var prof = profile();
      if (prof && prof.masterEnabled === false) {
        Logger.info('rally/proto-skip', 'rally protocol skipped', { reason: 'master-disabled' });
        out.blocked = 'master-disabled';
        return out;
      }
      var rcfgFull = rallyCfgOf(prof);
      var pj = rcfgFull.protocolJoin || normalizeProtocolJoin(null, null);
      var tgtTypesNow = [];
      try { tgtTypesNow = protoEffectiveTargetTypesOf(rcfgFull); } catch (eTgt1) { tgtTypesNow = []; }
      var roundCard = (tgtTypesNow.indexOf('lvbu') !== -1) ? 'lvbu' : 'normal';
      if (tgtTypesNow.length === 0) {
        logThrottled('rally/no-target-type', 5000, function () {
          Logger.info('rally/proto-skip', 'rally skipped: no target', {
            reason: 'no-target-type', targetTypes: [], targetTypesEmpty: true,
            lvbuEnabled: !!(pj && pj.enabled),
            normalEnabled: !!normalizeNormalJoinCached(rcfgFull.normalJoin).enabled
          });
        });
        out.blocked = 'no-target-type';
        return out;
      }
      var officialRef = null;
      try { officialRef = protoOfficialAutoProbe('maybe-send'); } catch (eOffM) { officialRef = null; }
      var officialRemainRef = officialRef ? officialRef.officialAutoRemainSec : null;
      var officialExpiredRef = officialRef ? officialRef.officialAutoExpired : null;
      // 每日参与上限：官方今日次数直接复用本轮的只读读取（不额外再读一次），
      // 判定走 rallyDailyGateOf（与窗口判定同一份）。
      out.officialRef = officialRef;
      var ssNow = runtime.searchSessionRally;
      if (!ssNow || String(ssNow.mode || '') !== 'rally') { out.blocked = 'no-rally-session'; return out; }
      var proxy = protoProxy();
      if (!proxy) { out.blocked = 'no-proxy'; return out; }
      // 行军队列门禁：与窗口判定共用 rallyQueueGateOf()（queue-unknown / queue-full 当拍一个包都不发）。
      var qGate = rallyQueueGateOf();
      var queue = qGate.queue;
      if (qGate.blocked === 'queue-unknown') {
        logThrottled('rally/march-queue-full', 5000, function () {
          Logger.info('rally/march-queue-full', 'queue unknown, stop', withTeamLimitFields({
            used: queue ? queue.used : null, limit: queue ? queue.limit : null,
            systemQueueLimit: queue ? queue.limit : null,
            systemQueueUsed: queue ? queue.used : null,
            maxTeamsSource: 'system-queue',
            joinBlocked: 'queue-unknown'
          }, null, roundCard));
        });
        out.blocked = 'queue-unknown';
        return out;
      }
      if (qGate.blocked === 'queue-full') {
        logThrottled('rally/march-queue-full', 5000, function () {
          Logger.info('rally/march-queue-full', 'queue full', withTeamLimitFields({
            used: queue.used, limit: queue.limit, remain: queue.remain,
            systemQueueLimit: queue.limit, systemQueueUsed: queue.used, maxTeamsSource: 'system-queue',
            joinBlocked: 'queue-full'
          }, queue ? queue.limit : null, roundCard));
        });
        out.blocked = 'queue-full';
        return out;
      }
      var rc = protoReserveCompute(proxy, pj);
      var followupFlag = !!(opts && opts.followup === true);
      var pollMsNow = 0;
      try { pollMsNow = rallyPollMsOf(prof); } catch (ePm) { pollMsNow = 0; }
      var sysQueue = queue;
      var remainAfter = qGate.remainAfter;
      out.queueRemain = remainAfter;
      out.queueLimit = sysQueue.limit;
      out.queueUsed = sysQueue.used;
      out.maxTeamsSource = 'system-queue';
      var teamLimRound = rallyJoinTeamLimitOf(roundCard, sysQueue.limit);
      out.joinTeamsLimit = teamLimRound.joinTeamsLimit;
      out.ownRallySlotMax = teamLimRound.ownRallySlotMax;
      out.ownRallySlotSeparate = true;
      out.ownRallySlotAutoLaunch = !!(rallyCfgOf(profile()).protocolJoin && rallyCfgOf(profile()).protocolJoin.autoLaunchStrongest === true);
      out.ownRallyActive = teamLimRound.ownRallyActive;
      out.ownRallyLaunchAt = teamLimRound.ownRallyLaunchAt;
      out.totalTeamLimit = teamLimRound.totalTeamLimit;
      var sent = 0;
      var tried = 0;
      var cooldownSkipped = 0;
      var dailyLimitSkipped = 0;
      var stopReason = '';
      var list = Array.isArray(protoList) ? protoList : [];
      var normalCfgSend = normalizeNormalJoinCached(rcfgFull ? rcfgFull.normalJoin : null);
      // 只防同一拍内把同一预设连发到多个目标；跨拍不再有 30s 时间冷却，改由实时武将/兵力状态决定是否可用。
      var usedPresetRound = {};
      // 候选级门禁（见 / 冷却 / 窗外 / 加成不够 / 满员 / 每日 50 次）走 protoCandidateBlockOf：
      // 与窗口判定同一份，不再各写一套。
      var dailyGate = rallyDailyGateOf(officialRef);
      for (var i = 0; i < list.length; i++) {
        var cand = list[i];
        if (!cand || !cand.uid) continue;
        var uidKey = String(cand.uid);
        var blockNow = protoCandidateBlockOf(cand, dailyGate, Date.now());
        if (blockNow === 'seen') {
          protoSkipOnce(uidKey, 'seen', {
            nodeType: (cand.nodeTypeNum === null || cand.nodeTypeNum === undefined) ? '' : String(cand.nodeTypeNum),
            armyType: (cand.armyTypeNum === null || cand.armyTypeNum === undefined) ? '' : String(cand.armyTypeNum),
            canJoinReason: cand.canJoinReason || ''
          });
          continue;
        }
        if (blockNow === 'retry-cooldown') { cooldownSkipped++; continue; }
        if (blockNow === 'outside-window') {
          Logger.info('rally/proto-skip', 'rally outside window', { uid: cand.uid, reason: 'outside-window', remainSec: cand.remainSec });
          continue;
        }
        if (blockNow === 'bonus-not-enough') {
          Logger.info('rally/proto-skip', 'rally bonus too low', { uid: cand.uid, reason: 'bonus-not-enough', bonus: cand.bonus });
          continue;
        }
        if (blockNow === 'slots-full') {
          Logger.info('rally/proto-skip', 'rally protocol slots full', {
            uid: cand.uid, reason: 'slots-full', slots: cand.slots || null,
            nodeType: String(cand.nodeTypeNum === null || cand.nodeTypeNum === undefined ? '' : cand.nodeTypeNum),
            armyType: String(cand.armyTypeNum === null || cand.armyTypeNum === undefined ? '' : cand.armyTypeNum)
          });
          continue;
        }
        if (blockNow === 'target-capacity-unknown' || blockNow === 'target-capacity-insufficient' || blockNow === 'lvbu-arrival-after-end') {
          protoSkipOnce(uidKey, blockNow, {
            joinCard: 'lvbu', maxRallySoldierNum: cand.maxRallySoldierNum, leftSoldier: cand.leftSoldier,
            availSendTotal: cand.availSendTotal, bonus: cand.bonus, arriveAt: cand.arriveAt,
            lvbuActivityEndAt: cand.lvbuActivityEndAt, remainSec: cand.remainSec,
            arriveOverMs: (typeof cand.arriveAt === 'number' && typeof cand.lvbuActivityEndAt === 'number') ? Math.round(cand.arriveAt - cand.lvbuActivityEndAt) : null
          });
          continue;
        }
        if (blockNow === 'lvbu-activity-not-active' || blockNow === 'lvbu-activity-unknown') {
          protoSkipOnce(uidKey, blockNow, { joinCard: 'lvbu' });
          continue;
        }
        // 每日参与上限（非吕布三类各 50 次）：本地 + 官方取 max，到量直接跳过，
        // 不占 tried / 队列 / 冷却；吕布永不因 50 次被拦。
        if (blockNow === 'daily-limit') {
          dailyLimitSkipped++;
          var dailyGroupCand = '';
          try { dailyGroupCand = rallyDailyGroupOfCandidate(cand); } catch (eDg0) { dailyGroupCand = ''; }
          dailyGroupCand = String(dailyGroupCand || '');
          var dailyLocalNow = 0;
          var dailyOfficialNow = 0;
          var dailyEffNow = 0;
          try {
            dailyLocalNow = (typeof dailyGate.local[dailyGroupCand] === 'number' && isFinite(dailyGate.local[dailyGroupCand])) ? dailyGate.local[dailyGroupCand] : 0;
            dailyOfficialNow = (dailyGate.official && typeof dailyGate.official[dailyGroupCand] === 'number' && isFinite(dailyGate.official[dailyGroupCand])) ? dailyGate.official[dailyGroupCand] : 0;
            dailyEffNow = rallyDailyEffectiveCountOf(dailyGroupCand, dailyGate.local, dailyGate.official, Date.now());
          } catch (eDl0) { dailyEffNow = 0; }
          var dailyFields = {
            group: dailyGroupCand,
            localCount: dailyLocalNow,
            officialCount: dailyOfficialNow,
            effectiveCount: dailyEffNow,
            limit: RALLY_DAILY_LIMIT_NON_LVBU,
            joinTargetKey: String(cand.joinTargetKey || ''),
            joinCard: protoJoinCardOf(cand),
            date: localDateKey(),
            profile: protoMaskId(rallyDailyProfileId())
          };
          logThrottled('rally/daily-limit|' + dailyGroupCand, RALLY_DAILY_LIMIT_LOG_GAP_MS, function () {
            Logger.info('rally/daily-limit', 'rally daily limit, skip', withTeamLimitFields({
              uid: String(cand.uid || ''),
              uidMask: protoMaskId(cand.uid || ''),
              targetTypes: tgtTypesNow.slice(),
              group: dailyFields.group, localCount: dailyFields.localCount,
              officialCount: dailyFields.officialCount, effectiveCount: dailyFields.effectiveCount,
              limit: dailyFields.limit, joinTargetKey: dailyFields.joinTargetKey,
              joinCard: dailyFields.joinCard, date: dailyFields.date, profile: dailyFields.profile
            }, sysQueue ? sysQueue.limit : null, dailyFields.joinCard));
          });
          protoSkipOnce(uidKey, 'daily-limit', {
            group: dailyFields.group, localCount: dailyFields.localCount,
            officialCount: dailyFields.officialCount, effectiveCount: dailyFields.effectiveCount,
            limit: dailyFields.limit
          });
          continue;
        }
        if (remainAfter !== null && sent >= remainAfter) {
          logThrottled('rally/march-queue-full', 5000, function () {
            Logger.info('rally/march-queue-full', 'queue full', withTeamLimitFields({
              used: queue.used, limit: queue.limit, remain: queue.remain,
              systemQueueLimit: queue.limit, systemQueueUsed: queue.used, maxTeamsSource: 'system-queue',
              joinBlocked: 'queue-full'
            }, sysQueue ? sysQueue.limit : null, protoJoinCardOf(cand)));
          });
          stopReason = 'queue-full';
          break;
        }
        var nowC = Date.now();
        var lastC = runtime.rallyProtoLastSendAt || 0;
        if (lastC > 0 && (nowC - lastC) < PROTO_JOIN_GAP_MS) { stopReason = 'join-gap'; break; }
        var isNormalCard = (protoJoinCardOf(cand) === 'normal');
        var pickNow = null;
        var orderNow = null;
        var orderListNow = [];
        if (isNormalCard) {
          orderListNow = (normalCfgSend && normalCfgSend.presetKey) ? [String(normalCfgSend.presetKey)] : [];
          orderNow = orderListNow.length > 0 ? 1 : null;
        } else {
          var presetSkipsNow = [];
          try {
            pickNow = rallyPickPresetOf(pj, usedPresetRound, {
              skipBusy: true, skipped: presetSkipsNow,
              dynamicFill: (pj && pj.fillRemainingSlots !== false)
            });
          } catch (ePickNow) { pickNow = null; }
          if (pickNow && pickNow.preset) {
            orderNow = (typeof pickNow.order === 'number') ? pickNow.order : null;
            orderListNow = Array.isArray(pickNow.presetOrderList) ? pickNow.presetOrderList.slice() : [];
          } else if (pj && Array.isArray(pj.allowedPresetKeys) && pj.allowedPresetKeys.length > 0) {
            protoSkipOnce(uidKey, 'no-preset-available', {
              joinCard: 'lvbu',
              allowedPresetKeys: pj.allowedPresetKeys.slice(0, 10),
              strongestPresetKey: String(pj.strongestPresetKey || ''),
              usedThisRound: Object.keys(usedPresetRound).slice(0, 10),
              dynamicFill: (pj.fillRemainingSlots !== false),
              skipped: presetSkipsNow.slice(0, 8)
            });
            continue;
          }
        }
        tried++;
        runtime.rallyAutoJoinLog = runtime.rallyAutoJoinLog || {};
        runtime.rallyAutoJoinLog[uidKey] = { uid: cand.uid, initiator: cand.initiator || '', roleMask: cand.initiatorRoleMask || '', remainSec: cand.remainSec, bonus: cand.bonus, leftSoldier: cand.leftSoldier, layer: (typeof cand.layer === 'number' ? cand.layer : 2), state: '待发送', at: Date.now() };
        Logger.info('rally/proto-match', 'protocol candidate matched', withTeamLimitFields({
          uid: cand.uid,
          joinTargetKey: String(cand.joinTargetKey || ''),
          joinTargetVia: String(cand.joinTargetVia || ''),
          targetTypes: tgtTypesNow.slice(),
          officialAutoRemainSec: officialRemainRef,
          initiatorRoleMask: cand.initiatorRoleMask,
          remainSec: cand.remainSec,
          arriveAt: (typeof cand.arriveAt === 'number' && isFinite(cand.arriveAt)) ? cand.arriveAt : null, lvbuActivityEndAt: (typeof cand.lvbuActivityEndAt === 'number' && isFinite(cand.lvbuActivityEndAt)) ? cand.lvbuActivityEndAt : null,
          bonus: cand.bonus,
          maxRallySoldierNum: cand.maxRallySoldierNum,
          leftSoldier: cand.leftSoldier,
          layer: (typeof cand.layer === 'number' ? cand.layer : 2),
          reservedMasked: (rc.reservedHeroIds || []).map(function (x) { return protoMaskId(x); }),
          teamHeroIds: (rc.teamAfterReserve || []).slice(0, 20),
          followup: followupFlag,
          targetIndex: i,
          targetCount: list.length,
          presetKey: pickNow && pickNow.preset ? String(pickNow.presetKey || '') : ((normalCfgSend && normalCfgSend.presetKey) || ''),
          presetReuse: isNormalCard ? 'normal-multi' : ((pickNow && pickNow.dynamic) ? 'lvbu-dynamic-fill' : 'lvbu-preset-order'),
          presetOrder: orderNow,
          presetOrderList: orderListNow.slice(0, 20),
          usedPresetKeys: Object.keys(usedPresetRound).slice(0, 10),
          systemQueueLimit: sysQueue.limit,
          systemQueueUsed: sysQueue.used,
          maxTeamsSource: 'system-queue'
        }, sysQueue ? sysQueue.limit : null, protoJoinCardOf(cand)));
        var teamLimCand = rallyJoinTeamLimitOf(protoJoinCardOf(cand), sysQueue.limit);
        var res = protoBuildAndSend(cand, rc, pj, {
          pollMs: pollMsNow, queueRemain: remainAfter, followup: followupFlag,
          systemQueueLimit: sysQueue.limit,
          systemQueueUsed: sysQueue.used,
          systemQueueRemain: sysQueue.remain,
          maxTeamsSource: 'system-queue',
          joinTeamsLimit: teamLimCand.joinTeamsLimit,
          totalTeamLimit: teamLimCand.totalTeamLimit,
          ownRallySlotMax: teamLimCand.ownRallySlotMax,
          ownRallySlotSeparate: true,
          ownRallyActive: teamLimCand.ownRallyActive,
          ownRallyLaunchAt: teamLimCand.ownRallyLaunchAt,
          joinTargetKey: String(cand.joinTargetKey || ''),
          joinTargetVia: String(cand.joinTargetVia || ''),
          targetTypes: tgtTypesNow.slice(),
          normalJoin: normalCfgSend,
          presetPick: pickNow,
          usedPresetKeys: usedPresetRound,
          presetOrder: orderNow,
          presetOrderList: orderListNow,
          targetIndex: i,
          officialAutoRemainSec: officialRemainRef,
          officialAutoExpired: officialExpiredRef
        });
        try {
          var _al = runtime.rallyAutoJoinLog[uidKey];
          if (_al) { _al.state = (res && res.ok) ? '已发送' : ('未发送:' + ((res && res.reason) || 'failed')); _al.at = Date.now(); }
        } catch (eAl) { warnSwallowed('53-session-launch-sweep/protoMaybeSend', eAl); }
        if (res && res.ok) {
          sent++;
          runtime.rallyProtoLastSendAt = Date.now();
          runtime.lastActionAt = runtime.rallyProtoLastSendAt;
          runtime.rallyProtoSeen = runtime.rallyProtoSeen || {};
          runtime.rallyProtoSeen[uidKey] = true;
          var usedKeyNow = (isNormalCard || (pickNow && pickNow.dynamic)) ? '' : String((pickNow && pickNow.presetKey) || '');
          if (usedKeyNow !== '') usedPresetRound[usedKeyNow] = true;
          try { if (typeof rallyAutoSoldierRecordSent === 'function') rallyAutoSoldierRecordSent(res.soldiers); } catch (eRecS) { warnSwallowed('53-session-launch-sweep/soldier-ledger', eRecS); }
          try {
            if (pickNow && pickNow.dynamic && typeof rallyDynamicHeroRecordSent === 'function') {
              rallyDynamicHeroRecordSent(Array.isArray(res.heroes) ? res.heroes : pickNow.heroIds);
            }
          } catch (eRecH) { warnSwallowed('53-session-launch-sweep/dynamic-hero-ledger', eRecH); }
          if (runtime.rallyProtoRetryAt) { try { delete runtime.rallyProtoRetryAt[uidKey]; } catch (eDel) { } }
          // 只有发送成功（res.ok）才按目标类型分组 +1；失败/跳过不计数，同一候选只计一次。
          try {
            var dailyGroupSent = rallyDailyGroupOfCandidate(cand);
            var dailyInc = (dailyGroupSent !== '') ? rallyDailyIncrement(dailyGroupSent) : null;
            if (dailyInc) {
              Logger.info('rally/daily-count', 'rally daily join counted', {
                group: dailyInc.group, count: dailyInc.count,
                limit: (dailyInc.group === 'lvbu') ? null : RALLY_DAILY_LIMIT_NON_LVBU,
                joinTargetKey: String(cand.joinTargetKey || ''),
                uid: String(cand.uid || ''), uidMask: protoMaskId(cand.uid || ''),
                date: dailyInc.date, profile: protoMaskId(dailyInc.profile)
              });
            }
          } catch (eDinc) { warnSwallowed('53-session-launch-sweep/protoMaybeSend', eDinc); }
          // 计数 +1 后按最新本地计数重建每日门禁：同一拍里的后续候选仍按「到量即停」处理。
          dailyGate = rallyDailyGateOf(officialRef);
          if (remainAfter !== null) remainAfter = Math.max(0, remainAfter - 1);
        } else {
          var reason = String((res && res.reason) || 'failed');
          if (PROTO_PERMANENT_REASONS[reason]) {
            runtime.rallyProtoSeen = runtime.rallyProtoSeen || {};
            runtime.rallyProtoSeen[uidKey] = true;
            if (runtime.rallyProtoRetryAt) { try { delete runtime.rallyProtoRetryAt[uidKey]; } catch (eDel2) { } }
          } else {
            runtime.rallyProtoRetryAt = runtime.rallyProtoRetryAt || {};
            runtime.rallyProtoRetryAt[uidKey] = Date.now() + PROTO_RETRY_COOLDOWN_MS;
          }
        }
      }
      out.sent = sent;
      out.tried = tried;
      out.queueRemain = remainAfter;
      out.stopReason = stopReason;
      out.cooldownSkipped = cooldownSkipped;
      out.dailyLimitSkipped = dailyLimitSkipped;
      if (sent === 0 && tried === 0 && cooldownSkipped > 0) out.blocked = 'retry-cooldown';
      // 本轮全部非吕布目标都到每日上限：不发、不试，明确回一个 daily-limit。
      if (dailyLimitSkipped > 0 && sent === 0 && tried === 0) {
        if (out.stopReason === '') out.stopReason = 'daily-limit';
        if (!out.blocked) out.blocked = 'daily-limit';
      }
      if (sent > 0) {
        var queueLeft = (remainAfter === null || remainAfter === undefined) ? 1 : remainAfter;
        var stillUsable = protoHasUsableOf(list, remainAfter, dailyGate);
        if (queueLeft > 0 && stillUsable) out.followup = protoScheduleFollowup(queueLeft);
        Logger.info('rally/wake', 'send done', withTeamLimitFields({
          sent: sent, tried: tried, queueRemain: remainAfter, pollMs: pollMsNow,
          systemQueueLimit: sysQueue.limit, systemQueueUsed: sysQueue.used, maxTeamsSource: 'system-queue',
          joinTargetKey: roundCard,
          followupScheduled: !!out.followup, followupCall: followupFlag,
          stopReason: stopReason || '', wakeCount: runtime.rallyProtoFollowupCount || 0,
          dailyLimitSkipped: dailyLimitSkipped,
          cameraMoved: false
        }, sysQueue ? sysQueue.limit : null, roundCard));
      }
      return out;
    }

    function protoConfirmJoin(uidText) {
      Logger.info('rally/proto-skip', 'protocol confirm removed', { uid: String(uidText || ''), reason: 'removed' });
      return false;
    }
    function start(mode, kinds) {
      if (runtime.locked) {
        runtime.sessionHint = '已锁定，无法开始查找';
        Logger.warn('session/state', 'locked rejected', { mode: String(mode || '') });
        try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eHint) { }
        return false;
      }
      var p = profile();
      if (!p) {
        runtime.sessionHint = '未读取到当前登录档案，无法开始查找';
        Logger.warn('session/state', 'no profile', { mode: String(mode || '') });
        try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eHint2) { }
        return false;
      }
      if (p.masterEnabled === false) {
        runtime.sessionHint = '本配置已停用，无法开始查找';
        Logger.warn('session/state', 'master off', { mode: String(mode || '') });
        try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eHintM) { }
        return false;
      }
      treasureDeletedLoad();
      var useKinds = new Set();
      var modeStr = String(mode || 'all');
      if (modeStr === 'protect' || modeStr === 'rob') {
        useKinds.add(modeStr);
      } else if (Array.isArray(kinds)) {
        kinds.forEach(function (k) { if (k === 'protect' || k === 'rob') useKinds.add(k); });
      }
      if (modeStr === 'rally') {
      } else if (modeStr === 'all' && useKinds.size === 0) {
        modeStr = 'caravan';
      } else if (modeStr !== 'caravan' && useKinds.size === 0) {
        runtime.sessionHint = '未选择查找目标';
        Logger.warn('session/state', 'no targets', { mode: modeStr });
        try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eHint4) { }
        return false;
      }
      var curMapSession = runtime.searchSession;
      if (curMapSession && String(curMapSession.mode || '') === modeStr && modeStr !== 'rally') {
        Logger.warn('session/state', 'dup rejected', { mode: modeStr });
        try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eDup2) { }
        return false;
      }
      if (modeStr === 'rally' && runtime.searchSessionRally && runtime.searchSessionRally.mode === 'rally') {
        Logger.info('rally/session-state', 'rally already running', { mode: 'rally' });
        try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eDupR) { }
        return true;
      }
      var prevRallyMode = (runtime.searchSessionRally && runtime.searchSessionRally.mode) || '';
      var ctx = FrameDiscovery.getLogicCtx();
      var city = null;
      if (modeStr === 'rally') {
        // rally 与地图查找并存：rally 只写 rally 槽，不动地图槽、visitedCells 与地图定时器。
        runtime.searchSessionRally = {
          mode: 'rally',
          treasureKinds: new Set(),
          profileId: runtime.currentProfileId ? String(runtime.currentProfileId) : '',
          startedAt: Date.now(),
          visitedCells: new Set(),
          lastRefreshAt: 0,
          attempt: 0,
          mainCityAtStart: '',
          cityX: null,
          cityY: null,
          manualDragHintShown: false
        };
        runtime.runningProfileId = runtime.searchSessionRally.profileId || '';
        runtime.runningProfileMask = runtime.runningProfileId ? IdentityGate.maskPlayerId(runtime.runningProfileId) : '';
        Logger.info('session/profile', 'running profile anchored', { profile: runtime.runningProfileMask, mode: 'rally' });
        runtime.sessionHint = '';
        Logger.info('rally/session-state', 'rally session started', { from: prevRallyMode || '(none)', to: 'rally', pollMs: rallyPollMsOf(p) });
        try { protoOfficialAutoProbe('session-start'); } catch (eOffS) { }
        try { protoOfficialDetailRefresh('rally-session-start'); } catch (eOdS) { }
        Logger.info('session/state', 'search session started', {
          from: prevRallyMode || '(none)',
          to: 'rally',
          kinds: [],
          pollMs: rallyPollMsOf(p),
          mainCity: null,
          profile: maskMiddle(runtime.currentProfileId)
        });
        diagSnapshot('session-start');
        startRallyTimer();
        tick('start', 'rally');
        return true;
      }
      if (useKinds.has('protect')) {
        city = locateMainCity(ctx);
        if (!city || typeof city.x !== 'number') {
          Logger.error('session/state', 'protect no city', {
            found: !!city,
            path: city ? city.path : '',
            hint: 'open your main city panel then retry'
          });
          if (modeStr === 'protect') {
            runtime.sessionHint = '主城未定位，请打开主城面板后重试';
            try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eHint6) { }
            return false;
          }
          useKinds.delete('protect');
          if (useKinds.size === 0 && modeStr !== 'caravan' && modeStr !== 'all' && modeStr !== 'rally') {
            runtime.sessionHint = '主城未定位，请打开主城面板后重试';
            try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eHint7) { }
            return false;
          }
          Logger.warn('session/state', 'protect kind dropped', {});
        }
      } else {
        city = locateMainCity(ctx);
      }
      runtime.searchSession = {
        mode: modeStr,
        treasureKinds: useKinds,
        profileId: runtime.currentProfileId ? String(runtime.currentProfileId) : '',
        startedAt: Date.now(),
        visitedCells: new Set(),
        lastRefreshAt: 0,
        attempt: 0,
        mainCityAtStart: city ? city.path : '',
        cityX: city && typeof city.x === 'number' ? city.x : null,
        cityY: city && typeof city.y === 'number' ? city.y : null,
        manualDragHintShown: false
      };
      attempted = new Set();
      runtime.runningProfileId = runtime.searchSession.profileId || '';
      runtime.runningProfileMask = runtime.runningProfileId ? IdentityGate.maskPlayerId(runtime.runningProfileId) : '';
      Logger.info('session/profile', 'running profile anchored', { profile: runtime.runningProfileMask, mode: runtime.searchSession.mode || '' });
      runtime.sessionHint = '';
      Logger.info('session/state', 'search session started', {
        from: '(map)',
        to: modeStr,
        kinds: Array.from(useKinds),
        pollMs: null,
        mainCity: city ? { path: city.path, x: Math.round(city.x || 0), y: Math.round(city.y || 0) } : null,
        profile: maskMiddle(runtime.currentProfileId)
      });
      diagSnapshot('session-start');
      startTimer();
      tick('start', 'map');
      return true;
    }

    function clearSessionTimerHandles() {
      if (sessionTimer !== null) {
        try { Scheduler.remove('session.map-tick'); } catch (e0) { }
        sessionTimer = null;
      }
    }

    var _tickRescheduled = false;
    function scheduleNextTick(delayMs, source) {
      var d = (typeof delayMs === 'number' && isFinite(delayMs)) ? Math.max(400, Math.round(delayMs)) : sessionIntervalMs();
      clearSessionTimerHandles();
      _tickRescheduled = true;
      var src = String(source || 'timer');
      sessionTimer = Scheduler.after({
        id: 'session.map-tick', level: 'M', scenario: 'session', delayMs: d,
        run: function () {
          sessionTimer = null;
          _tickRescheduled = false;
          if (runtime.searchSession && !document.hidden && !runtime.locked) {
            try { tick(src, 'map'); } catch (eTk) { }
          }
          if (runtime.searchSession && !_tickRescheduled) { try { startTimer(); } catch (eSt) { } }
          _tickRescheduled = false;
        }
      });
      return sessionTimer;
    }

    function startTimer() {
      clearSessionTimerHandles();
      sessionTimer = Scheduler.add({
        id: 'session.map-tick', level: 'M', scenario: 'session', intervalMs: sessionIntervalMs(),
        run: function () {
          if (document.hidden || runtime.locked) return;
          tick('timer', 'map');
        }
      });
    }
    var rallySessionTimer = null;
    // 集结「可加入窗口」：窗口 = 本拍真的可能尝试加入的目标，只有这时才把 rally.session-tick 升成
    // urgent（吕布入集结必须第一时间进）；一消失立刻降回普通 M。
    // 判定与真实发送共用同一份门禁（rallySendGateOf / protoCandidateBlockOf）：
    //   · 行军队列可用余位（queue-unknown / queue-full 当拍一个都不发 → 不计窗口）
    //   · 每日 50 次上限（与 protoMaybeSend 的 daily-limit 同源，按目标类型分组）
    //   · 现有候选口径（已加入 seen / 冷却 retry / 窗外 / 加成不够 / 满员）
    //   · 界面兜底：本拍不允许兜底（协议优先）或已 attempted 的候选不计窗口
    function rallyProtoWindowOf(protoList, gate) {
      var out = { count: 0, nearestRemainSec: null, blocked: '' };
      var g = (gate && typeof gate === 'object') ? gate : rallySendGateOf(null);
      if (g.blocked) { out.blocked = String(g.blocked); return out; }
      var remainAfter = g.remainAfter;
      if (typeof remainAfter === 'number' && isFinite(remainAfter) && remainAfter <= 0) {
        out.blocked = 'queue-full';
        return out;
      }
      var list = Array.isArray(protoList) ? protoList : [];
      var nowMs = Date.now();
      var daily = g.daily || null;
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (protoCandidateBlockOf(c, daily, nowMs) !== '') continue;
        out.count++;
        var rs = Number(c.remainSec);
        if (isFinite(rs) && rs > 0 && (out.nearestRemainSec === null || rs < out.nearestRemainSec)) out.nearestRemainSec = rs;
      }
      // 本拍真的能发出去的数量不超过队列余位。
      if (typeof remainAfter === 'number' && isFinite(remainAfter) && remainAfter < out.count) out.count = remainAfter;
      if (out.count <= 0) { out.count = 0; out.nearestRemainSec = null; }
      return out;
    }
    function rallyUiWindowOf(uiList, rcfg, opts) {
      var o = opts || {};
      var out = { count: 0, nearestRemainSec: null, blocked: '' };
      var list = Array.isArray(uiList) ? uiList : [];
      // 协议优先且本拍不允许界面兜底 → maybeAutoJoin 一个都不点，界面候选更不能算进窗口
      // （同一开关：tick 里把 protoFallback 同时给 maybeAutoJoin 和这里）。
      var protocolOn = false;
      try { var pjUi = protoCfgOf(profile()); protocolOn = !!(pjUi && pjUi.enabled); } catch (ePjUi) { protocolOn = false; }
      if (protocolOn && !o.fallbackAllowed) { out.blocked = 'protocol-primary'; return out; }
      // 行军队列满/读不到 → 点了也进不去（与协议同一份门禁）。
      if (o.queueBlocked) { out.blocked = String(o.queueBlocked); return out; }
      if (typeof o.remainAfter === 'number' && isFinite(o.remainAfter) && o.remainAfter <= 0) {
        out.blocked = 'queue-full';
        return out;
      }
      var union0 = null;
      try { union0 = rallyFollowUnionOf(rcfg || rallyCfgOf(profile()), null); } catch (eUw) { union0 = null; }
      // maybeAutoJoin 没有关注名单（union0.count=0）时直接不发，这里同口径判空窗口。
      if (!(union0 && union0.count > 0)) return out;
      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        if (!item) continue;
        var san = null;
        try { san = PanelQueries.rallyUiCandidateSanitize(item); } catch (eSw1) { san = null; }
        if (!san || !san.ok) continue;
        if (!(union0.byId[String(item.initiatorRoleIdRaw || '')] || item.followHit === true)) continue;
        if (!item.inWindow) continue;
        if (!item.bonusOk) continue;
        if (!item.slots) continue;
        if (item.slotsFull) continue;
        // 本会话已经点过（attempted.add(rkey) 之后永久跳过）的候选不再算可加入，否则一次失败会
        // 让窗口永久常驻（B2）。
        var rkey = '';
        try { rkey = rallyKeyOf(item); } catch (eRk) { rkey = ''; }
        if (!rkey || attempted.has(rkey)) continue;
        out.count++;
        var rs = Number(item.remainSec);
        if (isFinite(rs) && rs > 0 && (out.nearestRemainSec === null || rs < out.nearestRemainSec)) out.nearestRemainSec = rs;
      }
      return out;
    }
    // 重算窗口并立刻作用到当前排队的 rally.session-tick（不等下一拍）：窗口开 → urgent + deadlineAt
    // （deadline 用「本地 now + 服务器剩余秒」翻译，不把服务器时间戳塞进本地时钟比较）。
    // 必须在本拍的发送/尝试之后调用，这样「本拍已发出/已点过/次数已用尽/队列已满」立刻反映到窗口。
    function rallyJoinWindowRefresh(protoList, uiList, opts) {
      var o = opts || {};
      // 门禁快照（队列余位 + 每日次数 + 会话/代理/目标类型）：与 protoMaybeSend 同一份实现。
      var gate = null;
      try { gate = rallySendGateOf(o.officialRef || null); } catch (eGate) { gate = null; }
      if (!gate) gate = { blocked: 'no-proxy', queueBlocked: '', remainAfter: 0, targetTypes: [], daily: null };
      var protoActive = (gate.targetTypes || []).length > 0;
      var protoWin = protoActive ? rallyProtoWindowOf(protoList, gate) : { count: 0, nearestRemainSec: null, blocked: '' };
      var uiWin = rallyUiWindowOf(uiList, null, {
        fallbackAllowed: (o.fallbackAllowed === undefined) ? true : (o.fallbackAllowed === true),
        queueBlocked: gate.queueBlocked || '',
        remainAfter: gate.remainAfter
      });
      var count = protoWin.count + uiWin.count;
      var nearestSec = null;
      [protoWin.nearestRemainSec, uiWin.nearestRemainSec].forEach(function (rs) {
        if (rs !== null && isFinite(rs) && (nearestSec === null || rs < nearestSec)) nearestSec = rs;
      });
      var deadlineAt = (nearestSec === null) ? 0 : Math.round(Date.now() + Math.max(0, nearestSec * 1000));
      var win = {
        open: count > 0, count: count, protoCount: protoWin.count, uiCount: uiWin.count,
        nearestRemainSec: nearestSec, deadlineAt: count > 0 ? deadlineAt : 0,
        at: Date.now(), reason: String(o.reason || ''),
        protoBlocked: String((protoWin && protoWin.blocked) || gate.blocked || ''),
        uiBlocked: String((uiWin && uiWin.blocked) || ''),
        queueRemain: (typeof gate.remainAfter === 'number' && isFinite(gate.remainAfter)) ? gate.remainAfter : null,
        fallbackAllowed: (o.fallbackAllowed === undefined) ? true : (o.fallbackAllowed === true)
      };
      var prev = runtime.rallyJoinWindow || null;
      runtime.rallyJoinWindow = win;
      try {
        if (Scheduler.has('rally.session-tick')) Scheduler.setUrgent('rally.session-tick', win.open, win.deadlineAt);
      } catch (eUrgW) { warnSwallowed('53-session-launch-sweep/rallyJoinWindowRefresh', eUrgW); }
      if (!prev || prev.open !== win.open) {
        Logger.info('rally/window', win.open ? 'rally join window opened' : 'rally join window closed', {
          open: win.open, count: win.count, protoCount: win.protoCount, uiCount: win.uiCount,
          urgent: win.open, scenario: 'rally', nearestRemainSec: nearestSec,
          deadlineInMs: (win.deadlineAt > 0 ? Math.max(0, win.deadlineAt - Date.now()) : 0),
          protoBlocked: win.protoBlocked, uiBlocked: win.uiBlocked,
          queueRemain: win.queueRemain, fallbackAllowed: win.fallbackAllowed,
          source: String(o.reason || '')
        });
      }
      return win;
    }
    function stopRallyTimerHandles() {
      if (rallySessionTimer !== null) { try { Scheduler.remove('rally.session-tick'); } catch (eR1) { } rallySessionTimer = null; }
    }
    function startRallyTimer() {
      stopRallyTimerHandles();
      // 集结 tick 归 M（会话决策节拍），场景标签 rally；只有「可加入窗口」成立时才 urgent
      // （见 rallyJoinWindowRefresh），窗口外就是普通 M 节拍，不长期占用 urgent 段。
      function armRallyTick(fromRun) {
        if (!runtime.searchSessionRally) return;
        // 从自己的 run 里重排时旧任务仍在表里，必须先摘掉它（外面调用时由 startRallyTimer 负责）。
        if (!fromRun && Scheduler.has('rally.session-tick')) return;
        var ms = 3000;
        try { ms = rallyPollMsOf(profile()); } catch (ePoll) { ms = 3000; }
        if (!(typeof ms === 'number' && isFinite(ms) && ms > 0)) ms = 3000;
        ms = Math.max(500, Math.min(5000, Math.round(ms)));
        var winNow = runtime.rallyJoinWindow || null;
        var urgentNow = !!(winNow && winNow.open);
        rallySessionTimer = Scheduler.after({
          id: 'rally.session-tick', level: 'M', scenario: 'rally', urgent: urgentNow, maxTaskMs: 200,
          deadlineAt: (urgentNow && winNow) ? (winNow.deadlineAt || 0) : 0, delayMs: ms,
          run: function () {
            rallySessionTimer = null;
            if (!document.hidden && !runtime.locked && runtime.searchSessionRally) tick('timer', 'rally');
            armRallyTick(true);
          }
        });
      }
      armRallyTick();
    }
    // 集结 tick 的重活被拆到这里：tick 只做扫描 + 决策（短、urgent），
    // 界面刷新 / 己方发起 / 计数补读各自作为独立短任务排队，互不阻塞下一拍。
    var RALLY_DEFERRED_INTERVAL_MS = { 'rally.ui-refresh': 2000, 'rally.lvbu-launch': 1000, 'rally.counts-rescan': 5000 };
    function rallyDeferredArm(id, level, delayMs, fn) {
      // 每拍都重排会把子任务永远推到未来（它从不到期）：已排队就直接等它跑。
      // 真正要改间隔/级别时由调用方先 Scheduler.remove(id)。
      if (Scheduler.has(id)) return null;
      return Scheduler.after({
        id: id, level: level || 'M', scenario: (String(id || '').indexOf('rally.') === 0 ? 'rally' : 'session'),
        delayMs: Math.max(0, Math.round(delayMs || 0)),
        run: function () {
          runtime._rallyDeferredLast = runtime._rallyDeferredLast || {};
          runtime._rallyDeferredLast[id] = { at: Date.now(), tookMs: 0 };
          if (document.hidden || runtime.locked || !runtime.searchSessionRally) return;
          var t0 = Date.now();
          try { fn(); } catch (eRun) { }
          runtime._rallyDeferredLast[id] = { at: Date.now(), tookMs: Math.max(0, Date.now() - t0) };
        }
      });
    }
    function scheduleRallyDeferred(protoEnabled, protoActive, isFollowup, rcfg, source) {
      var gap = RALLY_DEFERRED_INTERVAL_MS;
      // 界面刷新：与 ui.panel-refresh 合并成一条慢速链，不再每拍都重绘。
      rallyDeferredArm('rally.ui-refresh', 'L', gap['rally.ui-refresh'], function () {
        try { if (!isFollowup) PanelQueries.renderCandidatesPanel(); } catch (eRender) { }
        try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eStat) { }
      });
      // 己方最强队发起：吕布相关，时间敏感，单独排一条 1s 链（状态门禁优先，状态读不到时 5s 兜底）。
      if (protoEnabled) {
        rallyDeferredArm('rally.lvbu-launch', 'H', gap['rally.lvbu-launch'], function () {
          protoLvbuLaunchMaybe(rcfg, { source: String(source || '') });
        });
      }
      // 计数补读：协议读不到时才慢速回退到场景遍历，避免每拍都 walk 整个场景。
      if (protoActive) {
        rallyDeferredArm('rally.counts-rescan', 'L', gap['rally.counts-rescan'], function () {
          var ctx2 = FrameDiscovery.getLogicCtx();
          if (!ctx2) return;
          var c2 = readRemainingCounts(ctx2);
          runtime.searchSessionLastCounts = c2;
        });
      }
    }

    var rallyObserve = null;
    var rallyTimer = null;
    function stopRallyTimer() {
      if (rallyTimer !== null) {
        try { Scheduler.remove('rally.button-confirm'); } catch (e0) { }
        rallyTimer = null;
      }
      rallyObserve = null;
    }
    function rallyKeyOf(item) {
      if (!item) return '';
      return (item.initiator || '') + '|' + (item.path || '');
    }
    // 协议模式是主路径；界面路径只在协议这一拍真的没送出去时兜底（同一目标不两条路重复点）。
    function maybeAutoJoin(ctx, list, protoOut) {
      var now = Date.now();
      if (now - runtime.lastActionAt < TREASURE_ACTION_GAP_MS) return;
      var p = profile();
      if (p && p.masterEnabled === false) {
        Logger.info('rally/skip', 'rally autoJoin skipped', { reason: 'master-disabled', count: (list || []).length });
        return;
      }
      var protocolOn = false;
      try { var _pjSkip = protoCfgOf(p); protocolOn = !!(_pjSkip && _pjSkip.enabled); } catch (eSkip) { protocolOn = false; }
      if (protocolOn && !(protoOut && protoOut.fallbackAllowed)) {
        logThrottled('rally/skip:protocol-primary', 30000, function () {
          Logger.info('rally/skip', 'autoJoin deferred', {
            reason: 'protocol-primary', count: (list || []).length,
            protoSent: protoOut ? protoOut.sent : null,
            protoBlocked: protoOut ? String(protoOut.blocked || '') : '',
            fallback: false
          });
        });
        return;
      }
      var rcfgRaw = p && p.rally ? p.rally : null;
      // 集结页的「自动加入（会话内）」开关已删除：自动加入恒为开启（只有候选页「集结监控」的
      // 四类参与开关决定参与哪些类型）。旧存档的 autoJoin=false 不再阻止自动加入。
      var rcfg = normalizeRally(rcfgRaw, normalizeRally(null, null));
      var union0 = null;
      try { union0 = rallyFollowUnionOf(rcfg, null); } catch (eU0) { union0 = null; }
      function unionHitOf(item) {
        try {
          // 只按加星/关注 roleId 匹配（白名单/昵称匹配已移除）
          if (item.initiatorRoleIdRaw && union0 && union0.byId[String(item.initiatorRoleIdRaw)]) return true;
          if (item.followHit === true) return true;
          return false;
        } catch (e) { return !!item.followHit; }
      }
      var uiStat = { total: (list || []).length, clean: 0, rejected: 0, reasons: {} };
      for (var i = 0; i < (list || []).length; i++) {
        var item = list[i];
        if (!item) continue;
        // 界面候选必须先清洗：混合「集结攻击 / (button) / 取消集结」或 slots 读不到的节点绝不点击。
        var san = null;
        try { san = PanelQueries.rallyUiCandidateSanitize(item); } catch (eSan) { san = { ok: false, reason: 'sanitize-error' }; }
        if (!san || !san.ok) {
          uiStat.rejected++;
          var rWhy = String((san && san.reason) || 'unknown');
          uiStat.reasons[rWhy] = (uiStat.reasons[rWhy] || 0) + 1;
          continue;
        }
        uiStat.clean++;
        if ((item.joinCard === 'lvbu' || item.joinTargetKey === 'lvbu') && lvbuActivityBlockOf({ hasLvbuCandidate: true }) !== '') continue;
        if (!(union0 && union0.count > 0)) {
          Logger.info('rally/skip', 'rally autoJoin skipped', { reason: 'follow-empty', initiator: item.initiator || '', followCount: 0 });
          return;
        }
        if (!unionHitOf(item)) continue;
        if (!item.inWindow) {
          Logger.info('rally/skip', 'rally autoJoin skipped', { reason: 'outside-window', initiator: item.initiator || '', remainSec: item.remainSec });
          continue;
        }
        if (!item.bonusOk) {
          Logger.info('rally/skip', 'rally autoJoin skipped', { reason: 'bonus-not-enough', initiator: item.initiator || '', bonus: item.bonus });
          continue;
        }
        if (!item.slots) {
          Logger.info('rally/skip', 'rally autoJoin skipped', { reason: 'slots-unreadable', initiator: item.initiator || '' });
          continue;
        }
        if (item.slotsFull) {
          Logger.info('rally/skip', 'rally autoJoin skipped', { reason: 'slots-full', initiator: item.initiator || '', slots: item.slots.used + '/' + item.slots.total });
          continue;
        }
        var rkey = rallyKeyOf(item);
        if (!rkey || attempted.has(rkey)) continue;
        attempted.add(rkey);
        Logger.info('rally/match', 'rally candidate matched', { initiator: item.initiator || '', remainSec: item.remainSec, bonus: item.bonus, slots: item.slots ? (item.slots.used + '/' + item.slots.total) : null, path: item.path || '' });
        Logger.info('rally/action', 'rally autoJoin attempt', { initiator: item.initiator || '', remainSec: item.remainSec, bonus: item.bonus, slots: item.slots ? (item.slots.used + '/' + item.slots.total) : null });
        try {
          var _uidJ = item.uid ? String(item.uid) : rkey;
          runtime.rallyAutoJoinLog = runtime.rallyAutoJoinLog || {};
          runtime.rallyAutoJoinLog[_uidJ] = { uid: _uidJ, initiator: item.initiator || '', roleMask: '', remainSec: item.remainSec, bonus: item.bonus, layer: 9, state: '界面待加入', at: Date.now() };
        } catch (eJoinLog) { warnSwallowed('53-session-launch-sweep/maybeAutoJoin', eJoinLog); }
        observeJoinButton(ctx, item, rkey);
        return;
      }
      if (uiStat.rejected > 0) {
        logThrottled('rally/ui-clean', 30000, function () {
          Logger.info('rally/ui-clean', 'ui cand rejected', {
            total: uiStat.total, clean: uiStat.clean, rejected: uiStat.rejected,
            reasons: Object.keys(uiStat.reasons).slice(0, 8).map(function (k) { return k + '=' + uiStat.reasons[k]; }),
            protocolOn: protocolOn
          });
        });
      }
    }
    function observeJoinButton(ctx, item, rkey) {
      rallyObserve = {
        item: item,
        key: rkey,
        startedAt: Date.now(),
        stable: 0,
        lastBox: null,
        slotsBefore: item.slots ? item.slots.used + '/' + item.slots.total : ''
      };
      if (rallyTimer !== null) { try { Scheduler.remove('rally.button-confirm'); } catch (eR0) { } }
      rallyTimer = Scheduler.add({
        id: 'rally.button-confirm', level: 'H', scenario: 'rally', intervalMs: BUTTON_CONFIRM_MS,
        run: function () { probeRallyTick(); }
      });
      probeRallyTick();
    }
    function probeRallyTick() {
      var obs = rallyObserve;
      if (!obs) {
        if (rallyTimer !== null) { try { Scheduler.remove('rally.button-confirm'); } catch (eR1) { } rallyTimer = null; }
        return;
      }
      var ctx = FrameDiscovery.getLogicCtx();
      if (!ctx) return;
      var rootNode = obs.item && obs.item._node ? obs.item._node : null;
      if (!rootNode) {
        Logger.warn('rally/result', 'join failed: node missing', { key: truncText(obs.key, 80), confirmed: false });
        stopRallyTimer();
        return;
      }
      var buttons = probeButtons(ctx, rootNode, obs.item.path || '', ['加入', '参加', '参与']);
      var matched = null;
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        if (!b.matched || !b.active || b.interactable === false) continue;
        matched = b;
        break;
      }
      if (!matched) {
        if (Date.now() - obs.startedAt > BUTTON_OBSERVE_MS) {
          Logger.warn('rally/result', 'join failed: btn unstable', { key: truncText(obs.key, 80), confirmed: false, seen: buttons.map(function (x) { return x.text; }).slice(0, 6) });
          stopRallyTimer();
        }
        return;
      }
      var pos = worldToClient(ctx, matched.node);
      if (!pos) {
        if (Date.now() - obs.startedAt > BUTTON_OBSERVE_MS) {
          Logger.warn('rally/result', 'join no pos', { key: truncText(obs.key, 80), confirmed: false });
          stopRallyTimer();
        }
        return;
      }
      var now = Date.now();
      if (now - runtime.lastButtonProbeAt < 250) return;
      runtime.lastButtonProbeAt = now;
      var boxKey = pos.box.join(',');
      var stableNow = (obs.lastBox === boxKey) ? obs.stable + 1 : 1;
      obs.stable = stableNow;
      obs.lastBox = boxKey;
      Logger.info('diag/button-position', 'button pos', {
        kind: 'rally',
        text: matched.text,
        path: truncText(matched.path, 100),
        box: pos.box,
        clientX: Math.round(pos.clientX),
        clientY: Math.round(pos.clientY),
        worldX: Math.round(pos.worldX),
        worldY: Math.round(pos.worldY),
        stable: stableNow,
        formula: pos.formula,
        scaleX: Math.round((pos.scaleX || 1) * 1000) / 1000,
        scaleY: Math.round((pos.scaleY || 1) * 1000) / 1000,
        dpr: pos.dpr,
        visible: pos.visibleW + 'x' + pos.visibleH
      });
      if (stableNow < BUTTON_CONFIRM_TIMES) return;
      var disc = runtime.discovered;
      var canvasEl = disc ? disc.canvasEl : null;
      if (!canvasEl) {
        Logger.warn('rally/result', 'join failed: no canvas', { key: truncText(obs.key, 80), confirmed: false });
        return;
      }
      var ok = false;
      try { ok = KeyBindings.dispatchClickToCanvas(canvasEl, pos.clientX, pos.clientY); } catch (e) { ok = false; }
      runtime.lastActionAt = Date.now();
      var doneKey = obs.key;
      var beforeSlots = obs.slotsBefore;
      var initiatorName = obs.item.initiator || '';
      stopRallyTimer();
      Scheduler.after({
        id: 'rally.join-verify', level: 'H', scenario: 'rally', delayMs: 1500,
        run: function () {
        var confirmed = false;
        var afterSlots = '';
        try {
          var fresh = PanelQueries.findRallyCandidates(true) || [];
          var foundAfter = null;
          for (var fi = 0; fi < fresh.length; fi++) {
            if (rallyKeyOf(fresh[fi]) === doneKey) { foundAfter = fresh[fi]; break; }
          }
          if (!foundAfter) confirmed = true;
          else {
            afterSlots = foundAfter.slots ? (foundAfter.slots.used + '/' + foundAfter.slots.total) : '';
            if (afterSlots && beforeSlots && afterSlots !== beforeSlots) confirmed = true;
          }
        } catch (e2) { warnSwallowed('53-session-launch-sweep/run', e2); }
        Logger.info('rally/result', ok ? 'rally join dispatched' : 'rally join dispatch failed', { key: truncText(doneKey, 80), initiator: initiatorName, confirmed: !!confirmed });
        }
      });
    }

    function stopSessionTimer() {
      clearSessionTimerHandles();
      // clearMapChangeTickTimerTop 定义在 22-map-sampler 的 MapSampler 闭包里，走它的导出。
      try { MapSampler._clearMapChangeTickTimerTop(); } catch (eMc) { }
      try { protoFollowupClear(); } catch (eFu) { }
      try { treasureSweepAbort('session-stopped'); } catch (eSwA) { }
      // 会话停止时摘掉回包处理器，避免反复启停把旧闭包堆在 MsgBus 的 handler 列表里（B5）。
      try { unbindSetoutReply('session-stopped'); } catch (eUb) { }
      stopRallyTimer();
    }

    function stop(reason, materialize, slot) {
      var which = String(slot || 'all');
      var stopped = false;
      var rs = runtime.searchSessionRally;
      if (which !== 'map' && rs && String(rs.mode || '') === 'rally') {
        runtime.searchSessionRally = null;
        // 会话停止 = 窗口关闭：清掉窗口状态，下一轮不会再沿用旧的 urgent 依据。
        runtime.rallyJoinWindow = null;
        stopRallyTimerHandles();
        // 拆出来的子任务也要一起摘，否则它们会在会话停止后残留并空转。
        try { Scheduler.removePrefix('rally.ui-refresh'); Scheduler.removePrefix('rally.lvbu-launch'); Scheduler.removePrefix('rally.counts-rescan'); } catch (eDefS) { }
        try { protoFollowupClear(); } catch (eFuS) { }
        try { stopRallyTimer(); } catch (eRtS) { }
        // 集结停止与地图会话停止同口径：摘掉 417 回包处理器，并清掉未落定的 `rally.setout-await:*`
        // 等待（否则停止后还会打「awaiting confirm」，迟到广播也会被当成成功确认，B3）。
        try { unbindSetoutReply('session-stop'); } catch (eUbStop) { }
        try { clearSetoutAwait('session-stop'); } catch (eAwStop) { }
        Logger.info('rally/session-state', 'rally session stopped', { from: 'rally', reason: String(reason || 'manual') });
        Logger.info('session/state', 'search session stopped', { from: 'rally', to: 'none', reason: String(reason || 'manual') });
        stopped = true;
      }
      var ss = runtime.searchSession;
      if (which !== 'rally' && ss) {
        var mapFrom = String(ss.mode || '');
        runtime.searchSession = null;
        if (!runtime.searchSessionRally) { runtime.runningProfileId = ''; runtime.runningProfileMask = ''; }
        // 本次目标勾选偏好不清掉：集结/地图查找停止只清运行态，避免地图按钮在 rally 运行时被置空目标误禁用。
        runtime.sessionHint = (reason === 'master-disabled') ? '本配置已停用，查找会话已停止。' : '已停止；拖动地图不自动恢复';
        stopSessionTimer();
        Logger.info('session/state', 'search session stopped', { from: mapFrom, to: 'none', reason: String(reason || 'manual') });
        stopped = true;
      }
      if (!stopped) return;
      try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eStopHint) { }
      if (materialize !== false) {
        try { PanelQueries.renderCandidatesPanel(); } catch (e) { }
      }
    }

    function tick(source, slotHint) {
      var hint = String(slotHint || '');
      var ss = hint === 'rally' ? runtime.searchSessionRally : runtime.searchSession;
      if (!ss && hint !== 'map' && runtime.searchSessionRally && String(runtime.searchSessionRally.mode || '') === 'rally') ss = runtime.searchSessionRally;
      if (!ss) return;
      var srcStr0 = String(source || '');
      if (ss._tickInFlight) {
        if (logThrottleOk('session/tick-skip:in-flight', 5000)) {
          Logger.debug('session/tick-skip', 'tick skipped: in-flight', { reason: 'in-flight', source: srcStr0 });
        }
        return;
      }
      var nowMs0 = Date.now();
      var lastStart0 = Number(ss._tickLastStartAt || 0);
      var minGapMs = (srcStr0 === 'proto-followup') ? TICK_FOLLOWUP_MIN_GAP_MS : TICK_MIN_GAP_MS;
      var tickMode = String((ss && ss.mode) || '');
      if (tickMode === 'rally' && srcStr0 === 'start') {
        minGapMs = 0;
      }
      if (srcStr0 !== 'start' && lastStart0 > 0 && (nowMs0 - lastStart0) < minGapMs) {
        if (logThrottleOk('session/tick-skip:min-gap', 5000)) {
          Logger.debug('session/tick-skip', 'tick skipped: min gap', {
            reason: 'min-gap', elapsedMs: (nowMs0 - lastStart0), minGapMs: minGapMs, source: srcStr0
          });
        }
        return;
      }
      ss._tickInFlight = true;
      ss._tickLastStartAt = nowMs0;
      perfBump('tickCount');
      try {
        tickBody(source, ss, srcStr0);
      } finally {
        ss._tickInFlight = false;
        ss._tickLastStartAt = ss._tickLastStartAt || nowMs0;
      }
    }

    // 帮助/掠夺次数都用尽（0/3）时协议列表无新可执行项：降到 60s 心跳刷新，不再每拍空转发包。
    function idlePitsRequestDueOf(counts) {
      var idle = !!(counts && counts.protectRemain === 0 && counts.robRemain === 0);
      if (!idle) return true;
      return logThrottleOk('antique/idle-pits-request', 60000);
    }
    // 当日目标类型全部到达上限（且无吕布目标）→ 没有可加入项：全场景扫描降到 15s 一次。
    function rallyScanIdleSkipOf(gate) {
      var types = (gate && Array.isArray(gate.targetTypes)) ? gate.targetTypes : [];
      if (types.length === 0 || !gate.daily || typeof gate.daily.blockedOf !== 'function') return false;
      for (var i = 0; i < types.length; i++) {
        var t = String(types[i]);
        if (t === 'lvbu') return false;
        var grp = hasOwnOf(RALLY_DAILY_GROUP_OF_TARGET, t) ? RALLY_DAILY_GROUP_OF_TARGET[t] : '';
        if (grp === '' || gate.daily.blockedOf(grp) !== true) return false;
      }
      return true;
    }
    function tickBody(source, ss, srcStr0) {
      var tickProf = profile();
      if (tickProf && tickProf.masterEnabled === false) {
        stop('master-disabled', false);
        return;
      }
      var now = Date.now();
      ss.lastRefreshAt = now;
      var ctx = FrameDiscovery.getLogicCtx();
      if (!ctx) {
        if (logThrottleOk('session/tick:no-ctx', 5000)) {
          Logger.warn('session/tick', 'tick without logic ctx', { source: String(source || '') });
        }
        return;
      }
      var isFollowupTick = String(source || '') === 'proto-followup';
      // tick 里只用到 viewport/engine，走轻量快照：布局签名不变时复用，不每拍都做完整探测（C7）。
      var snap = isFollowupTick
        ? { viewport: null, engine: null, ctx: ctx }
        : diagSnapshotLight('tick-' + (source || ''));
      if (ss.treasureKinds && ss.treasureKinds.has('protect')) {
        var city = locateMainCity(ctx);
        if (!city || typeof city.x !== 'number') {
          Logger.error('treasure/auto-stop', 'protect stopped: no city', { reason: 'main-city-missing' });
          stop('main-city-missing', false, 'map');
          return;
        }
        runtime.mainCity = city;
      }
      if (ss.mode === 'rally') {
        var tickT0 = Date.now();
        var rallyList0 = [];
        var rallyStoreCount0 = 0;
        // 当日三类上限全满（且无吕布目标可发）时没有可加入项：全场景扫描降到 15s 一次，其余拍沿用上次候选缓存。
        var _rallyIdleSkip0 = false;
        try {
          var _idleGate0 = rallySendGateOf(null);
          _rallyIdleSkip0 = rallyScanIdleSkipOf(_idleGate0);
        } catch (eIdleG) { _rallyIdleSkip0 = false; }
        if (_rallyIdleSkip0 && !logThrottleOk('rally/scan-idle-keep', 15000)) {
          rallyList0 = runtime.candidatesStore.rally || [];
          if (logThrottleOk('rally/scan-idle-skip', 60000)) Logger.info('rally/scan-idle', 'rally scan skipped', { keepEveryMs: 15000 });
        } else {
          try { rallyList0 = PanelQueries.findRallyCandidates(true); } catch (eRally) { rallyList0 = []; }
        }
        var _rallyScanMs0 = Math.max(0, Date.now() - tickT0);
        var protoProxy0 = null;
        var protoList = [];
        var protoPj0 = protoCfgOf(profile());
        var protoEnabled0 = !!(protoPj0 && protoPj0.enabled);
        var rallyRcfg0 = rallyCfgOf(profile());
        var protoActive0 = protoEffectiveTargetTypesOf(rallyRcfg0).length > 0;
        runtime.protoLvbuCount = 0;
        if (protoActive0) {
          protoProxy0 = protoProxy();
          var rcfgFull0 = rallyRcfg0;
          try { protoList = protoCandidatesCached(protoProxy0, rcfgFull0) || []; }
          catch (eCand) { protoList = []; logRallyProtoTickError('candidates', eCand); }
          var rc0 = null;
          // 候选为 0 时 rc0 只用于下面的候选日志：跳过必算的预留计算，避免空拍分配抖动。
          if ((protoList || []).length > 0) {
            try { rc0 = protoReserveCompute(protoProxy0, protoPj0) || null; }
            catch (eRc) { rc0 = null; logRallyProtoTickError('reserve', eRc); }
          }
          try {
            var _lvN0 = 0;
            protoList.forEach(function (pc) { if (pc && pc.joinCard === 'lvbu' && (pc.remainSec === null || pc.inWindow !== false)) _lvN0++; });
            runtime.protoLvbuCount = _lvN0;
            protoList.forEach(function (pc) {
              if (!pc || !pc.uid) return;
              var seenKey = 'proto|' + pc.uid;
              if (runtime.rallyProtoSeen && (runtime.rallyProtoSeen[pc.uid] || runtime.rallyProtoSeen[seenKey])) return;
              if (runtime.rallyProtoPending && runtime.rallyProtoPending[pc.uid]) return;
              runtime.rallyProtoSeen = runtime.rallyProtoSeen || {};
              runtime.rallyProtoSeen[seenKey] = true;
              Logger.info('rally/proto-candidate', 'rally lvbu candidate', {
                marchTimeUnknown: (typeof rallyAutoFilterOf === 'function' && rallyAutoFilterOf._marchTimeUnknown === true),
                marchSecVia: (typeof _marchSecLastVia !== 'undefined' ? _marchSecLastVia : 'none'),
                uid: pc.uid,
                uidMask: protoMaskId(pc.uid || ''),
                nodeType: (pc.nodeTypeNum === null || pc.nodeTypeNum === undefined) ? '' : String(pc.nodeTypeNum),
                armyType: (pc.armyTypeNum === null || pc.armyTypeNum === undefined) ? '' : String(pc.armyTypeNum),
                isLvBuVia: pc.isLvBuVia || '',
                canJoinReason: pc.canJoinReason || '',
                slots: pc.slots || null,
                bonus: (pc.bonus === undefined ? null : pc.bonus),
                bonusOk: !!pc.bonusOk,
                layer: (typeof pc.layer === 'number' ? pc.layer : 2),
                initiatorRoleMask: pc.initiatorRoleMask,
                followHit: !!pc.followHit,
                remainSec: pc.remainSec,
                arriveAt: (typeof pc.arriveAt === 'number' && isFinite(pc.arriveAt)) ? pc.arriveAt : null, lvbuActivityEndAt: (typeof pc.lvbuActivityEndAt === 'number' && isFinite(pc.lvbuActivityEndAt)) ? pc.lvbuActivityEndAt : null,
                carried: pc.carried,
                maxRallyNum: pc.maxRallyNum,
                selfJoin: pc.selfJoin,
                reservedHeroIds: ((rc0 && rc0.reservedHeroIds) || []).map(function (x) { return protoMaskId(x); }),
                teamHeroIds: ((rc0 && rc0.teamAfterReserve) || []).slice(0, 20),
                teamSource: (rc0 && rc0.source) || '',
                presetGroupId: '',
                presetId: '',
                followSources: (pc.followSources || []).slice(),
                source: 'massDatas'
              });
            });
          } catch (eCandLog) { logRallyProtoTickError('candidate-log', eCandLog); }
          try {
            if (protoList.length > 0) {
              // 不再简单 concat 累加：统一 key 去重 + 统一排序（见 PanelQueries.setRallyCandidates）。
              var merged0 = PanelQueries.setRallyCandidates(rallyList0, protoList);
              rallyStoreCount0 = merged0 && merged0.items ? merged0.items.length : rallyList0.length;
            } else {
              var merged0b = PanelQueries.setRallyCandidates(rallyList0, []);
              rallyStoreCount0 = merged0b && merged0b.items ? merged0b.items.length : rallyList0.length;
            }
          } catch (eMerge) { logRallyProtoTickError('merge', eMerge); }
        }
        if (!protoActive0) {
          try {
            var merged0c = PanelQueries.setRallyCandidates(rallyList0, []);
            rallyStoreCount0 = merged0c && merged0c.items ? merged0c.items.length : rallyList0.length;
          } catch (eMergeC) { rallyStoreCount0 = rallyList0.length; }
        }
        // 计数只取协议/已有缓存，不再在这里二次全场景遍历（重活在 rallyDeferredTick 里按需做）。
        var rallyCounts0 = readRemainingCounts(null);
        runtime.searchSessionLastCounts = rallyCounts0;
        var rProf0 = profile();
        var rCfg0 = rallyCfgOf(rProf0);
        var followCount0 = 0;
        try {
          var unionTick = rallyFollowUnionOf(rCfg0, protoProxy0);
          followCount0 = unionTick ? unionTick.count : 0;
        } catch (eFT) { followCount0 = 0; }
        runtime.searchSessionLastRally = {
          at: now,
          count: rallyStoreCount0,
          uiCount: (rallyList0 || []).length,
          pollMs: rallyPollMsOf(rProf0),
          followCount: followCount0,
          lastScanAt: now
        };
        // 只在值变化时输出：每拍都打印同样的 count/storeCount 会把日志刷满并丢掉真正的变化。
        var scanSig = [rallyStoreCount0, (rallyList0 || []).length, runtime.searchSessionLastRally.pollMs, followCount0, protoList.length].join('/');
        if (scanSig !== (runtime._rallyScanSig || '') || isFollowupTick) {
          runtime._rallyScanSig = scanSig;
          Logger.info('rally/scan', 'rally session tick', {
            count: (rallyList0 || []).length, storeCount: rallyStoreCount0,
            pollMs: runtime.searchSessionLastRally.pollMs, follow: followCount0,
            protoCount: (protoList || []).length, followup: isFollowupTick,
            changed: true, tickMs: Math.max(0, Date.now() - tickT0)
          });
        }
        var _rallyPreSendMs0 = Math.max(0, Date.now() - tickT0);
        // 时间敏感：先发集结（吕布/普通），再做发起与界面刷新。
        var protoOut0 = null;
        if (protoActive0) {
          try { protoOut0 = protoMaybeSend(ctx, protoList || [], { followup: isFollowupTick, source: String(source || '') }); } catch (eProto2) { protoOut0 = null; }
        }
        // 协议这一拍一个包都没发出去、也没有候选可用时才允许界面兜底（候选已在 maybeAutoJoin 里清洗）。
        var protoFallback0 = false;
        if (protoEnabled0 && (protoList || []).length === 0) {
          protoFallback0 = !(protoOut0 && protoOut0.sent > 0);
        }
        maybeAutoJoin(ctx, rallyList0 || [], { sent: protoOut0 ? protoOut0.sent : null, blocked: protoOut0 ? protoOut0.blocked : '', fallbackAllowed: protoFallback0 });
        // 窗口重算放在发送之后：本拍已经试过/加入的目标立刻从窗口里消失，urgent 随窗口关掉。
        // fallbackAllowed 与 maybeAutoJoin 同一个开关；officialRef 复用本拍已读的那份（不再多读一次）。
        var win0 = null;
        try {
          win0 = rallyJoinWindowRefresh(protoList || [], rallyList0 || [], {
            reason: 'tick:' + srcStr0,
            fallbackAllowed: protoFallback0,
            officialRef: (protoOut0 && protoOut0.officialRef) ? protoOut0.officialRef : null
          });
        } catch (eWin) { win0 = runtime.rallyJoinWindow || null; }
        scheduleRallyDeferred(protoEnabled0, protoActive0, isFollowupTick, rallyRcfg0, source);
        var tickTook = Math.max(0, Date.now() - tickT0);
        var _rallyPrepMs0 = Math.max(0, _rallyPreSendMs0 - _rallyScanMs0);
        var _rallySendMs0 = Math.max(0, tickTook - _rallyPreSendMs0);
        runtime._rallyTickLast = {
          at: now, tookMs: tickTook, source: String(source || ''), protoCount: (protoList || []).length,
          scanMs: _rallyScanMs0, prepMs: _rallyPrepMs0, sendMs: _rallySendMs0,
          urgent: !!(win0 && win0.open), windowCount: (win0 ? win0.count : 0),
          windowProto: (win0 ? win0.protoCount : 0), windowUi: (win0 ? win0.uiCount : 0),
          protoBlocked: (win0 ? String(win0.protoBlocked || '') : ''),
          uiBlocked: (win0 ? String(win0.uiBlocked || '') : ''),
          queueRemain: (win0 && typeof win0.queueRemain === 'number') ? win0.queueRemain : null,
          fallbackAllowed: !!(win0 && win0.fallbackAllowed)
        };
        if (tickTook > Scheduler.LEVEL_CFG.H.maxTaskMs) {
          logThrottled('rally/tick-slow', 60000, function () {
            Logger.warn('rally/tick-slow', 'rally tick slow', {
              tookMs: tickTook, maxTaskMs: Scheduler.LEVEL_CFG.H.maxTaskMs,
              source: String(source || ''), protoCount: (protoList || []).length,
              scanMs: _rallyScanMs0, prepMs: _rallyPrepMs0, sendMs: _rallySendMs0
            });
          });
        }
        return;
      }
      try { MapSampler.scanOnce(); } catch (e) { }
      var counts = readRemainingCounts(ctx);
      runtime.searchSessionLastCounts = counts;
      var _srcStr = String(source || '');
      var _tickLogTimerPaced = (_srcStr === 'timer' || _srcStr === 'treasure-urgent' || _srcStr === 'map-change');
      var _lastTickLogAt = runtime._searchTickLogAt || 0;
      var _tickLogDue = !_tickLogTimerPaced || ((now - _lastTickLogAt) >= 10000);
      if (_tickLogDue) {
        runtime._searchTickLogAt = now;
        Logger.info('treasure/auto-start', 'search tick', {
          source: _srcStr,
          mode: ss.mode,
          kinds: Array.from(ss.treasureKinds || []),
          protectRemain: counts.protectRemain,
          robRemain: counts.robRemain,
          searchRemain: counts.searchRemain,
          helpStr: counts.helpStr || '',
          robStr: counts.robStr || '',
          searchMax: counts.searchMax,
          countsSource: counts.source || 'none',
          viewport: snap.viewport,
          engine: snap.engine,
          tickMs: sessionIntervalMs()
        });
      }
      var caravanList = [];
      var treasureList = [];
      if (ss.treasureKinds && ss.treasureKinds.size > 0) {
        if (idlePitsRequestDueOf(counts)) {
          try { if (typeof AntiqueProto !== 'undefined' && AntiqueProto && typeof AntiqueProto.requestAlliancePits === 'function') AntiqueProto.requestAlliancePits('session-tick'); } catch (eAlliReq) { }
        }
      }
      // computeCaravanTop5 名字是历史兼容：现在返回「全部候选」（不截断、不读 topN），
      // 本拍用到的候选与清单显示的是同一份（= candidatesStore.caravan 整份）。
      try { caravanList = PanelQueries.computeCaravanTop5(true); } catch (e2) { caravanList = []; }
      try { treasureList = PanelQueries.findTreasureCandidates(true); } catch (e3) { treasureList = []; }
      var cells = new Set();
      (caravanList || []).forEach(function (c) { var cell = cellOf(c); if (cell) cells.add(cell); });
      (treasureList || []).forEach(function (c) { var cell = cellOf(c); if (cell) cells.add(cell); });
      cells.forEach(function (cell) { ss.visitedCells.add(cell); });
      if ((caravanList || []).length === 0 && (treasureList || []).length === 0) {
        if (!ss.manualDragHintShown) {
          ss.manualDragHintShown = true;
          runtime.sessionHint = '当前无候选；马车需地图采样，宝藏自己的/盟友的从协议读取、非盟友需在世界地图视野内发现。';
          try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eHintM) { }
        }
        logThrottled('session/need-drag', 10000, function () {
          Logger.info('session/need-drag', 'no result in current view', { visitedCells: ss.visitedCells.size, cellSize: MAP_CELL_SIZE });
        });
      }
      if (ss.treasureKinds && ss.treasureKinds.size > 0) {
        try { treasureAutoTaskTick('map'); } catch (eA2) { }
        try {
          var _robNow = (treasureList || []).filter(function (t9) {
            if (treasureKindOf(t9) === 'rob') return true;
            if (!t9 || t9.own === true || t9.ally === true) return false;
            return String(t9.stateKey || t9.state || '') === 'time';
          });
          treasureSweepMaybeStart(_robNow.length, 'tick-no-rob');
        } catch (eSweepMaybe) { warnSwallowed('53-session-launch-sweep/tickBody', eSweepMaybe); }
        try {
          if (runtime.treasureSweep && runtime.treasureSweep.active) {
            ss.nextTickDelayMs = null;
          } else {
            var _nextMs = treasureNextIntervalMs(treasureList || []);
            if (_nextMs > 0 && _nextMs < SEARCH_REFRESH_MS) {
              var _delay = Math.min(5000, Math.max(400, _nextMs));
              ss.nextTickDelayMs = _delay;
              scheduleNextTick(_delay, 'treasure-urgent');
            } else {
              ss.nextTickDelayMs = null;
            }
          }
        } catch (eInt) { warnSwallowed('53-session-launch-sweep/tickBody', eInt); }
      }
    }

    // 金色/传奇判定：quality 已知（proto/cargo，或数字 > 0）时必须严格 === 5；
    // 只有纯文本且 quality 未知时才退回标签里的 金/传奇/gold 正则。
    function isGoldCaravan(item) {
      if (!item) return false;
      var q = item.quality;
      var qNum = (typeof q === 'number' && isFinite(q)) ? q : ((typeof q === 'string' && q !== '') ? Number(q) : NaN);
      var knownBySource = (item.qualitySource === 'proto' || item.qualitySource === 'cargo');
      var knownByNum = (isFinite(qNum) && qNum > 0);
      if (knownBySource || knownByNum) return (q === 5) || (isFinite(qNum) && qNum === 5) || (q === 'legend');
      var hay = ((item.labels || []).join(' ') + ' ' + (item.path || '') + ' ' + (item.name || '') + ' ' + (item.frameName || ''));
      return /金|传奇|legend|gold/i.test(hay);
    }

    function treasureKindOf(item, tCfg) {
      if (!item) return '';
      void tCfg;
      var state = String(item.stateKey || item.state || '');
      if (!state) state = (item.completed === true ? 'claim' : '');
      var own = item.own === true;
      var ally = item.ally === true;
      if (state === 'claim') return (own || ally) ? 'protect' : 'rob';
      if (state === 'goto' && own) return 'protect';
      return '';
    }

    function searchMode(kind) {
      var ss = runtime.searchSession;
      if (!ss) return 'none';
      if (ss.treasureKinds && ss.treasureKinds.size > 0 && kind === 'treasure') return 'treasure';
      return ss.mode || 'none';
    }

    function visitedCellCount() {
      var ss = runtime.searchSession;
      if (!ss || String(ss.mode || '') === 'rally') ss = runtime.searchSessionRally;
      return ss && ss.visitedCells ? ss.visitedCells.size : 0;
    }

    return {
      start: start,
      stop: stop,
      tick: tick,
      diagnose: diagnose,
      diagSnapshot: diagSnapshot,
      _diagSnapshotLight: diagSnapshotLight,
      _diagLightReset: function () { lastLight = { sig: '', at: 0, snap: null }; },
      readRemainingCounts: readRemainingCounts,
      locateMainCity: locateMainCity,
      isGoldCaravan: isGoldCaravan,
      treasureKindOf: treasureKindOf,
      _treasureMaybeAutoAct: maybeAutoAct,
      _treasureAutoTaskStart: treasureAutoTaskStart,
      _treasureAutoTaskStop: treasureAutoTaskStop,
      _treasureAutoTaskEvaluate: treasureAutoTaskEvaluate,
      _treasureAutoTaskState: treasureAutoTaskState,
      _treasureAutoTaskTick: treasureAutoTaskTick,
      _treasureAutoPendingOf: treasureAutoPendingOf,
      // 宝藏临期窗口（30s）判定：窗口外只挂 L 级 watch，窗口内才升 H + urgent 一次性任务。
      _treasureAutoWindowOf: treasureAutoWindowOf,
      _TREASURE_AUTO: {
        URGENT_WINDOW_MS: TREASURE_URGENT_WINDOW_MS,
        WATCH_MS: TREASURE_AUTO_WATCH_MS,
        TASK_MS: TREASURE_AUTO_TASK_MS,
        CLAIM_GRACE_JITTER_MIN_MS: TREASURE_CLAIM_GRACE_JITTER_MIN_MS,
        CLAIM_GRACE_JITTER_MS: TREASURE_CLAIM_GRACE_JITTER_MS
      },
      _treasureAutoGraceOf: treasureAutoGraceOf,
      _treasureAutoDueAtOf: treasureAutoDueAtOf,
      // 集结可加入窗口：只有窗口成立时 rally.session-tick 才是 urgent（scenario rally）。
      _rallyJoinWindowRefresh: rallyJoinWindowRefresh,
      _rallyProtoWindowOf: rallyProtoWindowOf,
      _rallyUiWindowOf: rallyUiWindowOf,
      _rallyJoinWindow: function () { return runtime.rallyJoinWindow || null; },
      candidateKeyOf: candidateKeyOf,
      cellOf: cellOf,
      searchMode: searchMode,
      visitedCellCount: visitedCellCount,
      restartTimerIfRally: restartTimerIfRally,
      protoDiag: protoDiag,
      protoRallyFieldSnapshot: protoRallyFieldSnapshot,
      protoRefreshHint: protoRefreshHint,
      protoReserveHintText: protoReserveHintText,
      protoConfirmJoin: protoConfirmJoin,
      rallyCacheRefresh: rallyCacheRefresh,
      rallyCacheLoadExport: function () { return rallyCacheLoad(); },
      rallyIdOptionsExport: rallyIdOptions,
      rallyFollowUnionExport: function (rcfg, proxy) { return rallyFollowUnionOf(rcfg, proxy); },
      // 加星/关注名单（游戏内加星：实时 collectTime + 本地 Storage alliance_war_collect<roleId>；
      // 只按 roleId 去重，无白名单），含 roleId→用户名 缓存。
      rallyFollowStarExport: function (proxy) { return rallyFollowStarListOf(proxy); },
      _rallyStarApplyIds: function (ids) { return rallyStarApplyIds(ids); },
      // 按当前同盟成员名单核对加星键（登录解锁 / 每次刷新调用）：非本盟成员的键删除，名单未知不删。
      _rallyFollowStarCleanupForAlliance: rallyFollowStarCleanupForAlliance,
      _rallyFollowAllianceRosterOf: rallyFollowAllianceRosterOf,
      rallyFollowNameCacheExport: function (proxy) { return rallyFollowNameCacheOf(proxy); },
      rallyAutoFilterExport: function (rcfg) { return rallyAutoFilterOf(rcfg); },
      rallyEffectiveFilterExport: function (rcfg) { return rallyEffectiveFilterOf(rcfg); },
      rallyEffectivePollExport: function (rcfg) { return rallyEffectivePollMsOf(rcfg); },
      treasureRemainSecOf: treasureRemainSecOf,
      // 倒计时三件套给 UI 用：_treasureRemainSecOf（别名，与 treasureRemainSecOf 同一个）/
      // treasureRemainFieldsOf（拿绝对结束毫秒，渲染写 data-finish-ms）/
      // _treasureServerNowMsOf / _treasureNowMsOf（每秒 tick 与回归测试要对齐服务器时钟）。
      _treasureRemainSecOf: treasureRemainSecOf,
      treasureRemainFieldsOf: treasureRemainFieldsOf,
      treasureServerNowMsOf: treasureServerNowMsOf,
      _treasureServerNowMsOf: treasureServerNowMsOf,
      _treasureNowMsOf: treasureNowMsOf,
      _rallyAutoPollMsOf: rallyAutoPollMsOf,
      _rallyJoinableLvBuOf: rallyJoinableLvBuOf,
      _protoMaybeSend: protoMaybeSend,
      _maybeAutoJoin: maybeAutoJoin,
      _scheduleRallyDeferred: scheduleRallyDeferred,
      _protoFollowupClear: protoFollowupClear,
      _protoHasUsableOf: protoHasUsableOf,
      _protoInstallMassHook: protoInstallMassHook,
      _sessionIntervalMs: sessionIntervalMs,
      _treasureSweepStart: treasureSweepStart,
      _treasureSweepAbort: treasureSweepAbort,
      _treasureSweepMaybeStart: treasureSweepMaybeStart,
      _treasureSweepState: function () { return runtime.treasureSweep; },
      _treasureSweepEnabledNow: treasureSweepEnabledNow,
      _PROTO: {
        JOIN_GAP_MS: PROTO_JOIN_GAP_MS,
        RETRY_COOLDOWN_MS: PROTO_RETRY_COOLDOWN_MS,
        PERMANENT_REASONS: PROTO_PERMANENT_REASONS
      },
      _SWEEP: {
        COOLDOWN_MS: SWEEP_COOLDOWN_MS,
        EMPTY_MAX_COOLDOWN_MS: SWEEP_EMPTY_MAX_COOLDOWN_MS,
        STEP_WAIT_MS: SWEEP_STEP_WAIT_MS,
        STEP_TIMEOUT_MS: SWEEP_STEP_TIMEOUT_MS,
        STEP_CELLS_FALLBACK: SWEEP_STEP_CELLS_FALLBACK,
        MAX_STEPS: SWEEP_MAX_STEPS,
        OFFSETS: SWEEP_OFFSETS
      },
      _setDiagProgressUi: function (fn) { runtime._diagProgressUi = (typeof fn === 'function') ? fn : null; },
      rallyPresetKeyExport: function (p) { return rallyPresetKeyOf(p); },
      rallySoldierPlanExport: function (p, avail, cap) { return rallySoldierPlanOf(p, avail, cap); },
      rallyFormationCapacityExport: function (p) { return rallyFormationCapacityOf(p); },
      _rallyCapInitialTroopOf: rallyCapInitialTroopOf,
      _rallySettingConfigTop: rallySettingConfigTop,
      _protoCanJoin: protoCanJoin,
      _protoCanJoinDetail: protoCanJoinDetail,
      _protoIsLvBuMass: protoIsLvBuMass,
      _protoSetoutTypeOf: protoSetoutTypeOf,
      _protoJoinSetoutTypeOf: protoJoinSetoutTypeOf,
      _protoSetoutTypeNameOf: protoSetoutTypeNameOf,
      _protoJoinAnchorOf: protoJoinAnchorOf,
      _protoJoinNodeTypeOf: protoJoinNodeTypeOf,
      _protoBuildAndSend: protoBuildAndSend,
      _protoWouldSendProbeOf: protoWouldSendProbeOf,
      _idlePitsRequestDueOf: idlePitsRequestDueOf,
      _rallyScanIdleSkipOf: rallyScanIdleSkipOf,
      _protoRallyFieldSnapshot: protoRallyFieldSnapshot,
      _protoRemainSecOf: protoRemainSecOf,
      _protoEnumNumOf: protoEnumNumOf,
      _protoEnumNameOf: protoEnumNameOf,
      _protoReserveCompute: protoReserveCompute,
      _protoCandidatesFromProxy: protoCandidatesFromProxy,
      _protoCandidatesCached: protoCandidatesCached,
      _protoOfficialAutoProbe: protoOfficialAutoProbe,
      _protoOfficialDetailRefresh: protoOfficialDetailRefresh,
      _protoOfficialAutoRead: protoOfficialAutoRead,
      _protoJoinTargetOf: protoJoinTargetOf,
      _protoTargetTypesNow: protoTargetTypesNow,
      _normalizeRallyExport: function (raw) { return normalizeRally(raw, normalizeRally(null, null)); },
      _normalizeNormalJoinExport: function (raw) { return normalizeNormalJoin(raw, null); },
      _protoEffectiveTargetTypesOf: protoEffectiveTargetTypesOf,
      _protoEffectiveTargetTypesNow: protoEffectiveTargetTypesNow,
      _rallyDailyStatus: rallyDailyStatusOf,
      _rallyDailyLocalCounts: rallyDailyLocalCountsOf,
      _rallyDailyOfficialCounts: rallyDailyOfficialCountsOf,
      _rallyDailyOfficialCountsFrom: rallyDailyOfficialCountsFrom,
      _rallyDailyOfficialClear: function () { runtime.rallyDailyOfficial = null; },
      _rallyDailyEffectiveCountOf: rallyDailyEffectiveCountOf,
      _rallyDailyLimitReachedOf: rallyDailyLimitReachedOf,
      _rallyDailyIncrement: rallyDailyIncrement,
      _rallyDailyCountTextOf: rallyDailyCountTextOf,
      _rallyDailyGroupOfTargetKey: rallyDailyGroupOfTargetKey,
      _rallyDailyGroupOfCandidate: rallyDailyGroupOfCandidate,
      _rallyDailyProfileId: rallyDailyProfileId,
      _RALLY_DAILY: {
        KEY: RALLY_DAILY_KEY,
        LIMIT_NON_LVBU: RALLY_DAILY_LIMIT_NON_LVBU,
        OFFICIAL_TTL_MS: RALLY_DAILY_OFFICIAL_TTL_MS,
        LOG_GAP_MS: RALLY_DAILY_LIMIT_LOG_GAP_MS,
        GROUPS: RALLY_DAILY_GROUPS.slice(),
        ALL_GROUPS: RALLY_DAILY_ALL_GROUPS.slice(),
        GROUP_OF_TARGET: (function () {
          var o = {};
          Object.keys(RALLY_DAILY_GROUP_OF_TARGET).forEach(function (k) { o[k] = RALLY_DAILY_GROUP_OF_TARGET[k]; });
          return o;
        })()
      },
      _protoLvbuLaunchProbe: protoLvbuLaunchProbe,
      _weakPeriodProbeOf: weakPeriodProbeOf,
      _protoLvbuLaunchMaybe: protoLvbuLaunchMaybe,
      _lvbuLaunchState: function () { return _lvbuLaunchState; },
      SummonProto: SummonProto, SummonRally: SummonRally,
      _RALLY_JOIN_REASON_ZH: RALLY_JOIN_REASON_ZH,
      _normalPickPresetOf: normalPickPresetOf,
      _normalPresetHeroBusyOf: normalPresetHeroBusyOf,
      _rallyPickPresetOf: rallyPickPresetOf,
      _rallyFillPresetListOf: rallyFillPresetListOf,
      _rallyStrongestHeroSetOf: rallyStrongestHeroSetOf,
      _rallySoldierMapByRatio: rallySoldierMapByRatio,
      _rallySoldierMapByNeed: rallySoldierMapByNeed,
      _rallySoldierClassOf: rallySoldierClassOf,
      _rallyMaxJoinTeamsSystemOf: rallyMaxJoinTeamsSystemOf,
      _ownRallySlotStateOf: ownRallySlotStateOf,
      _rallyTeamLimitsOf: rallyTeamLimitsOf,
      _rallyJoinTeamLimitOf: rallyJoinTeamLimitOf,
      _rallyMarchQueueOf: rallyMarchQueueOf,
      _bindSetoutReply: bindSetoutReply,
      _setoutReplyBoundOf: function () { return _setoutReplyBound; },
      // 在途的加入等待键（诊断 + 测试观察「先登记再发包」「5s 结算窗口」）。
      _setoutPendingKeys: function () { return Object.keys(_setoutPending || {}); },
      // 一键采集按官方 sendMarchMsg 的分配链需要这四个（城内兵按等级 / 默认武将 / 采集分配 / 兵种摊派）。
      _rallyCitySoldiersByLevelOf: rallyCitySoldiersByLevelOf,
      _rallyDefaultHeroesOf: rallyDefaultHeroesOf,
      _rallyResCollectAllocationOf: rallyResCollectAllocationOf,
      _rallySoldierFormationOf: rallySoldierFormationOf,

      _availSoldierSourceOf: availSoldierSourceOf,
      _rallyJoinCardOf: rallyJoinCardOf,
      _rallySystemQueueLimitNow: rallySystemQueueLimitNow,
      _rallyCfgOf: rallyCfgOf,
      // 世界包围盒 / 协议配置读取：WheelAdapter、MobCampProto 等外部闭包要用（原本是未导出的跨闭包裸调用）。
      _worldBoxOf: worldBoxOf,
      _protoCfgOf: protoCfgOf,
      _normalizeRallyCached: normalizeRallyCached,
      _clearConfigNormCache: clearConfigNormCache,
      _perfStats: _perfStats,
      _normalizePresetKeyOf: normalizePresetKeyOf,
      _normalPresetSoldierMapOf: normalPresetSoldierMapOf,
      _protoHeroRallyTargetOf: protoHeroRallyTargetOf,
      _LVBU: {
        LAUNCH_FALLBACK_MS: LVBU_LAUNCH_FALLBACK_MS,
        OWN_RALLY_SLOT_MAX: OWN_RALLY_SLOT_MAX,
        OWN_RALLY_GRACE_MS: OWN_RALLY_GRACE_MS,
        OWN_RALLY_ACTIVE_MAX_MS: OWN_RALLY_ACTIVE_MAX_MS
      },
      _presetPowerRef: function () {
        try {
          var pjP = protoCfgOf(profile());
          var pickP = rallyPickPresetOf(pjP);
          var hidsP = (pickP && pickP.heroIds) ? pickP.heroIds : [];
          if (!hidsP || hidsP.length === 0) return { power: null, source: 'no-preset' };
          var winP = logicWinOf();
          var meP = null;
          try { if (typeof globalThis !== 'undefined' && globalThis && globalThis.ME) meP = globalThis.ME; } catch (eP0) { meP = null; }
          if (!meP && winP && winP.ME) meP = winP.ME;
          var sysP = meP && meP.heroSystem ? meP.heroSystem : null;
          if (!sysP || typeof sysP.getHero !== 'function') return { power: null, source: 'no-hero-system' };
          var totalP = 0;
          var foundP = 0;
          for (var iHp = 0; iHp < hidsP.length; iHp++) {
            var hP = null;
            try { hP = sysP.getHero(Number(hidsP[iHp])); if (!hP) hP = sysP.getHero(hidsP[iHp]); } catch (eP1) { hP = null; }
            if (!hP) continue;
            var bpP = protoNum(safeFieldOf(hP, 'battlePower'));
            if (bpP === null) bpP = protoNum(safeFieldOf(hP, 'power'));
            if (bpP !== null) { totalP += bpP; foundP++; }
          }
          if (foundP === 0) return { power: null, source: 'no-hero-power' };
          return { power: totalP, source: 'heroSystem.getHero.battlePower(' + foundP + '/' + hidsP.length + ')' };
        } catch (ePresetP2) { return { power: null, source: 'error' }; }
      },
      rallyAutoJoinListExport: function () { return runtime.rallyAutoJoinLog || {}; },
      timerStateExport: function () { return { session: Scheduler.has('session.map-tick'), rally: Scheduler.has('rally.session-tick'), rallyObserve: Scheduler.has('rally.button-confirm'), buttonObserve: Scheduler.has('treasure.auto-task') }; }
    };
  })();

