    // 吕布虚弱期：唯一放行数据源是 SanYingProxy（三英战吕布）的活动状态与当前 buff 阶段
    // （state === ACTIVING + 阶段时间窗 + 阶段 buff 含 DAMAGE_SURGE）；场景文本只作诊断证据，
    // 不置 found、不当作剩余秒数（PD-06）。读不到时不猜状态，也不放行。
    // 状态/阶段/时间窗不做整对象缓存：SanYingProxy 的字段是纯读取，每次调用都实时重读，
    // 这样 found / remainSec 不会滞后（整份 out 缓存 5s 会让阶段结束后的 5 秒内仍显示「虚弱期中」）。
    // 只有「场景文本诊断扫描」（全场景遍历 node/components，节点多时开销大）单独节流缓存 30s。
    // 场景文本从不置 found、不当作剩余秒数（PD-06 / WK-9）。
    var WEAK_SCENE_TEXT_SCAN_TTL_MS = 30000;
    var _weakSceneTextCache = { at: 0, found: false, text: '', error: '' };
    var SAN_YING_STATUS_NAMES = { 1: 'CAN_START', 2: 'READY', 3: 'ACTIVING', 4: 'COOLING' };
    var SAN_YING_TYPE_NAMES = { 1: 'COMMON', 2: 'DAMAGE_BUFF', 3: 'CAMP_RESTRAIN' };
    // PsAllianceBossBuffType: 1 DAMAGE_DAMPEN, 2 DAMAGE_SURGE, 3/4/5 CAMP_*
    var SAN_YING_BUFF_SURGE = 2;
    // 到达时间在 DAMAGE_SURGE(2) 子 buff startTime 基础上加 1 秒保险，避免压点到达被判无效。
    var SAN_YING_SURGE_GRACE_MS = 1000;
    // PsSanYingStatus: 1 CAN_START, 2 READY, 3 ACTIVING, 4 COOLING；只有 3 才可能是虚弱期窗口。
    var SAN_YING_STATUS_ACTIVING = 3;

    function sanYingProxyInstOf(win) {
      if (!win) return null;
      var hints = ['chunks:///_virtual/sanying_proxy.ts', 'sanying_proxy.ts', 'sanying_proxy'];
      var sp = null;
      try { sp = sysExportOfTop(win, 'SanYingProxy', hints); } catch (e0) { sp = null; }
      if (!sp) { try { sp = sysExportOfTop(win, 'SanyingProxy', hints); } catch (e1) { sp = null; } }
      if (!sp) return null;
      return sp.Ins || sp.instance || sp.Instance || sp._instance || null;
    }

    function sanYingBuffEntriesOf(stageItem) {
      var out = [];
      try {
        var arr = (stageItem && Array.isArray(stageItem.buff)) ? stageItem.buff : [];
        for (var i = 0; i < arr.length; i++) {
          var b = arr[i];
          var t = safeFieldOf(b, 'buff');
          if (t === undefined || t === null) t = safeFieldOf(b, 'type');
          var n = protoNum(t);
          out.push({
            type: n === null ? String(t === undefined || t === null ? '' : t) : n,
            startAt: protoNum(safeFieldOf(b, 'startTime')),
            endAt: protoNum(safeFieldOf(b, 'endTime'))
          });
        }
      } catch (e) { out = []; }
      return out;
    }

    function sanYingBuffTypesOf(stageItem) {
      return sanYingBuffEntriesOf(stageItem).map(function (e) { return e.type; });
    }

    // 同一阶段对象会同时挂 DAMPEN(1) 与 SURGE(2) 两个子 buff；只有当前时间落在 SURGE 子 buff 自身窗口内才算虚弱期。
    // SURGE 子 buff 缺 startTime/endTime 时不猜激活，记 surgeUntimed 供探针输出诊断。
    function sanYingActiveBuffInfoOf(stageItem, nowSrv) {
      var entries = sanYingBuffEntriesOf(stageItem);
      var out = { types: [], surge: null, surgeUntimed: false };
      if (entries.length === 0) return out;
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        var timed = e.startAt !== null && e.endAt !== null;
        if (e.type === SAN_YING_BUFF_SURGE) {
          if (!timed) { out.surgeUntimed = true; continue; }
          if (!(nowSrv >= e.startAt && nowSrv < e.endAt)) continue;
          out.types.push(e.type);
          if (!out.surge) out.surge = e;
          else if (out.surge.endAt === null || e.endAt > out.surge.endAt) out.surge = e;
          continue;
        }
        if (timed && !(nowSrv >= e.startAt && nowSrv < e.endAt)) continue;
        out.types.push(e.type);
      }
      return out;
    }

    function sanYingCurStageItemOf(bd, nowSrv) {
      if (bd && typeof bd.getCurBuffStageItem === 'function') {
        try { return bd.getCurBuffStageItem() || null; } catch (e0) { warnSwallowed('52c-session-lvbu-weak/sanYingCurStageItemOf', e0); return null; }
      }
      try {
        var list = (bd && Array.isArray(bd.buffList)) ? bd.buffList : [];
        for (var i = 0; i < list.length; i++) {
          var it = list[i];
          if (!it) continue;
          var s0 = protoNum(it.startTime);
          var e0n = protoNum(it.endTime);
          if (s0 !== null && e0n !== null && nowSrv >= s0 && nowSrv < e0n) return it;
        }
      } catch (e1) { warnSwallowed('52c-session-lvbu-weak/sanYingCurStageItemOf', e1); }
      return null;
    }

    // 三英（吕布）活动的只读状态：SanYingProxy.Ins + MapDataManager.instance.allianceBossData。
    function sanYingStateProbeOf() {
      var out = { found: false, via: 'none', error: '',
        state: null, stateName: '', activiyType: null, activiyTypeName: '', readyOrOpen: null,
        serverNow: null, stageEndTime: null, coolendTime: null, subscribeTime: null,
        stageCount: 0, buffTypeList: [], curStageStartAt: null, curStageEndAt: null, curBuffTypes: [],
        curActiveBuffTypes: [], curSurgeStartAt: null, curSurgeEndAt: null, curSurgeUntimed: false,
        bossActiving: null, bossReadying: null, activityStartTime: null, activityEndTime: null, bossX: null, bossY: null };
      try {
        var win = logicWinOf();
        out.serverNow = protoServerNow();
        var inst = sanYingProxyInstOf(win);
        if (inst) {
          out.found = true;
          out.via = 'SanYingProxy.Ins';
          var st = protoNum(safeFieldOf(inst, 'state'));
          out.state = st;
          out.stateName = (st !== null && SAN_YING_STATUS_NAMES[st]) ? SAN_YING_STATUS_NAMES[st] : '';
          var at = protoNum(safeFieldOf(inst, 'activiyType'));
          out.activiyType = at;
          out.activiyTypeName = (at !== null && SAN_YING_TYPE_NAMES[at]) ? SAN_YING_TYPE_NAMES[at] : '';
          try { out.readyOrOpen = (inst.readyOrOpen === true) ? true : (inst.readyOrOpen === false ? false : null); } catch (eR) { out.readyOrOpen = null; }
          out.stageEndTime = protoNum(safeFieldOf(inst, 'stageEndTime'));
          out.coolendTime = protoNum(safeFieldOf(inst, 'coolendTime'));
          out.subscribeTime = protoNum(safeFieldOf(inst, 'subscribeTime'));
          var bd = null;
          try { bd = inst.bufferData; } catch (eBd) { bd = null; }
          if (bd && typeof bd === 'object') {
            try { out.buffTypeList = Array.isArray(bd.buffTypeList) ? bd.buffTypeList.slice(0, 8).map(function (x) { var n = protoNum(x); return n === null ? String(x) : n; }) : []; } catch (eBt) { }
            try { out.stageCount = Array.isArray(bd.buffList) ? bd.buffList.length : 0; } catch (eSc) { }
            var nowSrv = (out.serverNow !== null && out.serverNow !== undefined) ? out.serverNow : Date.now();
            var cur = sanYingCurStageItemOf(bd, nowSrv);
            if (cur) {
              out.curStageStartAt = protoNum(safeFieldOf(cur, 'startTime'));
              out.curStageEndAt = protoNum(safeFieldOf(cur, 'endTime'));
              out.curBuffTypes = sanYingBuffTypesOf(cur);
              var activeInfo = sanYingActiveBuffInfoOf(cur, nowSrv);
              out.curActiveBuffTypes = activeInfo.types.slice();
              out.curSurgeUntimed = activeInfo.surgeUntimed === true;
              if (activeInfo.surge) {
                out.curSurgeStartAt = activeInfo.surge.startAt;
                out.curSurgeEndAt = activeInfo.surge.endAt;
              }
            }
          }
        }
        try {
          var mm = sysExportOfTop(win, 'MapDataManager', ['chunks:///_virtual/MapDataManager.ts', 'MapDataManager.ts', 'MapDataManager']);
          var mgr = mm ? (mm.instance || mm.Instance || mm._instance || null) : null;
          var ab = mgr && mgr.allianceBossData ? mgr.allianceBossData : null;
          if (ab) {
            out.bossActiving = (ab.activing === true);
            out.bossReadying = (ab.readying === true);
            out.activityStartTime = protoNum(safeFieldOf(ab, 'activityStartTime'));
            out.activityEndTime = protoNum(safeFieldOf(ab, 'activityEndTime'));
            out.bossX = protoNum(safeFieldOf(ab, 'x'));
            out.bossY = protoNum(safeFieldOf(ab, 'y'));
          }
        } catch (eAb) { warnSwallowed('52c-session-lvbu-weak/sanYingStateProbeOf', eAb); }
      } catch (eAll) {
        out.error = truncText(errMsgOf(eAll), 80);
      }
      return out;
    }

    // 吕布活动是否已开始（否则自动加入 / 自动发起都不动）：decode sanying_proxy.ts ·
    // SanYingProxy.Ins.state === PsAllianceBossStatus.ACTIVING(3)（官方 UiAllianceBossMainPanel 仅 ACTIVING 显示
    // but_mass 与倒计时 AllianceBossDes039(caclLeftTime(stageEndTime))）；未开始看 AllianceBossData.readying
    // （MapDataManager.allianceBossData：activityStartTime && serverCurrTime < activityStartTime，GcReadyOpenPushHint 下发）。
    // state 只是推送缓存、会滞后（真机：state=CAN_START 时已有 46+ 吕布集结），故并看实时证据；
    // 但 READY(2) 期 activityStartTime 未到，stageEndTime 就是开战时刻、残留集结也不算已开始（真机 20:29 提前发起）。
    function lvbuActivityBlockOf(hint) {
      try {
        var sy = sanYingStateProbeOf();
        var nowSrv = sy.serverNow > 0 ? sy.serverNow : (protoServerNow() || Date.now());
        var startAt = sy.activityStartTime || 0;
        var endAt = sy.activityEndTime || 0;
        // 结束判据最高优先：活动结束时间已过 或 冷却态(COOLING=4) → 即使 state 残留 3、或还有残留吕布集结也不放行
        if (endAt > 0 && nowSrv >= endAt) return 'lvbu-activity-not-active';
        if (sy.state === 4) return 'lvbu-activity-not-active';
        if (startAt ? nowSrv < startAt : sy.state === 2) return 'lvbu-activity-not-active';
        if (sy.state === 3) return '';
        if (hint && hint.hasLvbuCandidate) return '';
        if (endAt > nowSrv) return '';
        if (sy.stageEndTime > nowSrv) return '';
        return sy.state != null ? 'lvbu-activity-not-active' : 'lvbu-activity-unknown';
      } catch (e0) { warnSwallowed('52c-session-lvbu-weak/lvbuActivityBlockOf', e0); return 'lvbu-activity-unknown'; }
    }

    // 吕布活动结束时间（只读）：来源 MapDataManager.allianceBossData.activityEndTime。
    // 自动参与 LvBu 集结时，候选的到达时间（arriveTime）晚于该时刻就不再加入。
    function lvbuActivityEndTimeOf() {
      try {
        var sy = sanYingStateProbeOf();
        if (sy && typeof sy.activityEndTime === 'number' && isFinite(sy.activityEndTime) && sy.activityEndTime > 0) return sy.activityEndTime;
      } catch (eEnd) { warnSwallowed('52c-session-lvbu-weak/lvbuActivityEndTimeOf', eEnd); }
      return null;
    }

    // 场景文本（「吕布虚弱状态 HH:MM:SS」）诊断扫描：遍历活动场景所有 node/components 找含「虚弱」的文本。
    // 该形态不一定是倒计时（可能是绝对时刻），因此不授予发起许可（PD-06 / WK-9）——
    // 结果只写进 out.sceneTextFound / out.text 供日志与排查。
    function weakSceneTextScanOf() {
      var out = { found: false, text: '', error: '' };
      try {
        var ctx = FrameDiscovery.getLogicCtx();
        var scene = ctx ? ctx.scene : null;
        if (scene && ctx && ctx.cc) {
          SceneWalker.walkActiveScene({ scene: scene, cc: ctx.cc }, function (node) {
            if (out.found) return;
            var txt = '';
            try {
              var comps = nodeComponentsOf(node);
              comps.forEach(function (c) { if (c && c.string) txt += String(c.string) + ' '; });
            } catch (eT) { txt = ''; }
            // 按文本内容匹配：界面那行挂在普通 Label 上，路径不含关键字。
            if (txt.indexOf('虚弱') === -1) return;
            out.found = true;
            out.text = truncText(txt, 120);
          });
        }
      } catch (eScene) { out.error = truncText(errMsgOf(eScene), 80); }
      return out;
    }

    function weakPeriodProbeOf() {
      var now = Date.now();
      // 每次都重读 SanYingProxy 状态/阶段并用最新 serverNow 重算时间窗与 remainSec（单次状态探测）。
      var sy = sanYingStateProbeOf();
      var out = { found: false, startMs: null, endMs: null, remainSec: null, text: '', via: 'none', source: '', buffCount: null, buffTypes: [], activeBuffTypes: [], error: '',
        state: sy.state, stateName: sy.stateName, activiyType: sy.activiyType, activiyTypeName: sy.activiyTypeName,
        readyOrOpen: sy.readyOrOpen, stageEndTime: sy.stageEndTime, coolendTime: sy.coolendTime,
        activityEndTime: sy.activityEndTime,
        stageCount: sy.stageCount, buffTypeList: sy.buffTypeList, surgeStartTime: sy.curSurgeStartAt, surgeEndTime: sy.curSurgeEndAt, weakBasis: '', sceneTextFound: false };
      try {
        if (sy.found) {
          // 放行条件（PD-06）：state 必须恰好是 ACTIVING(3)，且当前阶段在时间窗内。
          // state 读不到时不猜状态；非活动态（CAN_START / READY / COOLING）一律不放行。
          if (sy.state === null || sy.state === undefined) {
            out.via = 'sanying-state:unreadable';
            out.source = 'SanYingProxy';
            out.weakBasis = 'state-unreadable';
          } else if (sy.state !== SAN_YING_STATUS_ACTIVING) {
            out.via = 'sanying-state:' + String(out.stateName || sy.state);
            out.source = 'SanYingProxy';
            out.weakBasis = 'state-not-activing';
          } else {
            var nowSrv = (sy.serverNow !== null && sy.serverNow !== undefined) ? sy.serverNow : now;
            out.buffCount = sy.stageCount;
            out.buffTypes = sy.curBuffTypes.slice();
            out.activeBuffTypes = (sy.curActiveBuffTypes || []).slice();
            out.source = 'SanYingProxy.bufferData';
            var hasWindow = (sy.curStageEndAt !== null && sy.curStageEndAt !== undefined);
            var inStage = hasWindow
              && (sy.curStageStartAt === null || sy.curStageStartAt === undefined || nowSrv >= sy.curStageStartAt)
              && (sy.curStageEndAt > nowSrv);
            if (inStage) {
              out.stageEndTime = sy.curStageEndAt;
              out.startMs = sy.curStageStartAt;
              out.endMs = sy.curStageEndAt;
              out.remainSec = Math.max(0, Math.round((sy.curStageEndAt - nowSrv) / 1000));
              // 虚弱期 = 伤害激增子 buff（BUFF_DAMAGE_SURGE）自身时间窗覆盖当前服务器时间；
              // 阶段对象同时含 DAMPEN+SURGE 时，未进入 SURGE 子窗不算虚弱期。
              var hasDeclaredBuffs = out.buffTypes.length > 0;
              if (!hasDeclaredBuffs) {
                out.via = 'sanying-buffer:cur:buff-unreadable';
                out.weakBasis = 'buff-unreadable';
              } else {
                var hasActiveSurge = out.activeBuffTypes.indexOf(SAN_YING_BUFF_SURGE) !== -1;
                if (hasActiveSurge) {
                  var surgeStartEff = (sy.curSurgeStartAt !== null && sy.curSurgeStartAt !== undefined)
                    ? (sy.curSurgeStartAt + SAN_YING_SURGE_GRACE_MS) : null;
                  if (surgeStartEff !== null && nowSrv < surgeStartEff) {
                    out.via = 'sanying-buffer:cur:grace';
                    out.weakBasis = 'surge-grace';
                    out.startMs = surgeStartEff;
                    out.endMs = sy.curSurgeEndAt;
                    out.remainSec = (sy.curSurgeEndAt !== null && sy.curSurgeEndAt !== undefined)
                      ? Math.max(0, Math.round((sy.curSurgeEndAt - nowSrv) / 1000)) : null;
                  } else {
                    out.found = true;
                    out.via = 'sanying-buffer:cur';
                    out.weakBasis = 'buff-surge';
                    if (sy.curSurgeEndAt !== null && sy.curSurgeEndAt !== undefined) {
                      out.startMs = surgeStartEff;
                      out.endMs = sy.curSurgeEndAt;
                      out.remainSec = Math.max(0, Math.round((sy.curSurgeEndAt - nowSrv) / 1000));
                    }
                  }
                } else if (sy.curSurgeUntimed) {
                  out.via = 'sanying-buffer:cur:surge-time-missing';
                  out.weakBasis = 'surge-time-missing';
                } else {
                  out.via = 'sanying-buffer:cur:not-surge';
                  out.weakBasis = 'buff-type-' + (out.activeBuffTypes.length ? out.activeBuffTypes.join(',') : 'none');
                }
              }
            } else {
              // ACTIVING 但当前阶段不在时间窗内：不放行，且给出可筛选的 weakBasis（PD-06 判定表）。
              out.via = 'sanying-buffer:no-stage-window';
              out.weakBasis = 'out-of-stage-window';
            }
          }
        } else {
          // 找不到 SanYingProxy：不猜状态、不放行，weakBasis 仍给出可筛选的固定值（PD-09）。
          out.weakBasis = 'no-sanying-proxy';
        }
        // 场景文本（「吕布虚弱状态 HH:MM:SS」）只作诊断证据：不置 found、不把文本时间当 remainSec。
        // 该形态不一定是倒计时（可能是绝对时刻），因此不授予发起许可（PD-06 / WK-9）。
        // 全场景遍历开销大（节点/组件多时会卡主线程），只在 !found 时按 30s 节流跑一次并缓存结果。
        if (!out.found) {
          var scanAge = now - _weakSceneTextCache.at;
          var scanFresh = _weakSceneTextCache.at > 0 && scanAge >= 0 && scanAge < WEAK_SCENE_TEXT_SCAN_TTL_MS;
          var scan = scanFresh ? _weakSceneTextCache : weakSceneTextScanOf();
          if (!scanFresh) _weakSceneTextCache = { at: now, found: scan.found, text: scan.text, error: scan.error };
          out.sceneTextFound = !!scan.found;
          out.text = scan.text || '';
          if (scan.error) out.error = scan.error;
        }
      } catch (eAll) { out.error = truncText(errMsgOf(eAll), 80); }
      // 探针本身抛错/拿不到探针对象：weakBasis 恒非空（PD-09）。
      if (!out.weakBasis) {
        out.weakBasis = 'probe-unavailable';
        if (out.via === 'none') out.via = 'no-probe';
      }
      if (logThrottleOk('rally/weak-probe', 10000)) {
        Logger.info('rally/weak-probe', 'weak', {
          found: out.found, remainSec: out.remainSec, text: out.text, via: out.via,
          source: out.source, buffCount: out.buffCount, buffTypes: out.buffTypes, activeBuffTypes: out.activeBuffTypes, error: out.error,
          state: out.state, stateName: out.stateName, activiyType: out.activiyType,
          readyOrOpen: out.readyOrOpen, stageEndTime: out.stageEndTime, coolendTime: out.coolendTime,
          stageCount: out.stageCount, buffTypeList: out.buffTypeList, surgeStartTime: out.surgeStartTime, surgeEndTime: out.surgeEndTime, weakBasis: out.weakBasis,
          sceneTextFound: out.sceneTextFound, activityEndTime: out.activityEndTime
        });
      }
      return out;
    }
