    var _setoutReplyBound = null;
    var _setoutPending = {};
    var _setoutReplyCount = 0;
    function netUtilsOf() {
      try {
        var win = logicWinOf();
        var cc = win && win.cc ? win.cc : null;
        try { if (cc && cc.NetUtils) return cc.NetUtils; } catch (e0) { }
        var nu = sysExportOfTop(win, 'NetUtils', ['chunks:///_virtual/net_utils.ts', 'net_utils.ts', 'NetUtils']);
        if (nu) return nu;
      } catch (e1) { warnSwallowed('52d-session-setout-reply/netUtilsOf', e1); }
      return null;
    }
    function notifierOf() {
      try {
        var win = logicWinOf();
        var cc = win && win.cc ? win.cc : null;
        try { if (cc && cc.Notifier && typeof cc.Notifier.listen === 'function') return cc.Notifier; } catch (e0) { }
        try { if (win && win.Notifier && typeof win.Notifier.listen === 'function') return win.Notifier; } catch (e1) { }
        var nf = sysExportOfTop(win, 'Notifier', protoPathHintsOf('Notifier'));
        if (nf && typeof nf.listen === 'function') return nf;
      } catch (e2) { warnSwallowed('52d-session-setout-reply/notifierOf', e2); }
      return null;
    }
    function msgTypeKeyOf(name, fallbackNum) {
      var win = logicWinOf();
      try {
        var cc = win && win.cc ? win.cc : null;
        if (cc && cc.MsgType && cc.MsgType[name] !== undefined && cc.MsgType[name] !== null) {
          var n = protoNum(cc.MsgType[name]);
          if (n !== null) return n;
        }
      } catch (e0) { warnSwallowed('52d-session-setout-reply/msgTypeKeyOf', e0); }
      try {
        var expT = protoExport(win, 'MsgType');
        if (expT.found && expT.value && expT.value[name] !== undefined && expT.value[name] !== null) {
          var n2 = protoNum(expT.value[name]);
          if (n2 !== null) return n2;
        }
      } catch (e1) { warnSwallowed('52d-session-setout-reply/msgTypeKeyOf', e1); }
      return fallbackNum;
    }
    // GcArmySetout(417) 是广播：回包里的 setoutType 说明这次出征是「加入」还是「发起」。
    // 只有加入类（JOIN 11 / GVG_JOIN 55）才可能是我们那次加入的确认；77 这类发起广播
    // 既不能当确认，也不能吞掉——后面的处理器（营寨攻击 / 一键采集的 noteSetoutReply）还要收它（B2）。
    function setoutReplyIsJoinOf(pend, res) {
      var rt = null;
      try {
        if (res && typeof res === 'object' && res.setoutType !== undefined && res.setoutType !== null) {
          rt = protoNum(res.setoutType);
        }
      } catch (e0) { rt = null; }
      if (rt === null) return false;
      if (rt !== PROTO_SETOUT_JOIN_FALLBACK && rt !== PROTO_SETOUT_GVG_JOIN_FALLBACK) return false;
      var want = (pend && typeof pend.setoutType === 'number' && isFinite(pend.setoutType)) ? pend.setoutType : null;
      if (want !== null && rt !== want) return false;
      return true;
    }
    // 在途的加入等待里挑出这条回包能确认的那一条；挑不到就返回 null（不认领，放给后续处理器）。
    function setoutAwaitMatchOf(res) {
      var keys = [];
      try { keys = Object.keys(_setoutPending || {}); } catch (e0) { keys = []; }
      for (var i = 0; i < keys.length; i++) {
        var p = _setoutPending[keys[i]];
        if (!p || p.done) continue;
        if (setoutReplyIsJoinOf(p, res)) return { key: keys[i], pend: p };
      }
      return null;
    }
    function unpackSetoutReplyOf(bytes, sg) {
      try {
        var nu = netUtilsOf();
        if (nu && typeof nu.UnpackageThriftMessageFromBytesArray === 'function' && sg && sg.GcArmySetout) {
          return nu.UnpackageThriftMessageFromBytesArray(bytes, sg.GcArmySetout);
        }
      } catch (e0) { warnSwallowed('52d-session-setout-reply/unpackSetoutReplyOf', e0); }
      return null;
    }
    function handleSetoutReply(res, keyOpt) {
      _setoutReplyCount++;
      var keys = [];
      if (keyOpt && _setoutPending && _setoutPending[keyOpt]) keys = [String(keyOpt)];
      else { try { keys = Object.keys(_setoutPending || {}); } catch (eK) { keys = []; } }
      for (var i = 0; i < keys.length; i++) {
        var uid = keys[i];
        var p = _setoutPending[uid];
        if (!p || p.done) continue;
        p.done = true;
        delete _setoutPending[uid];
        var ok = true;
        var code = null;
        try {
          if (res && typeof res === 'object') {
            if (res.code !== undefined && res.code !== null) code = protoNum(res.code);
            else if (res.result !== undefined && res.result !== null) code = protoNum(res.result);
            else if (res.errCode !== undefined && res.errCode !== null) code = protoNum(res.errCode);
          }
          ok = (code === null) ? true : (code === 0);
        } catch (e0) { ok = false; }
        try { if (typeof p.resolve === 'function') p.resolve(ok, code, res); } catch (e1) { }
        return;
      }
    }
    // 会话停止时摘掉自己的回包处理器：MsgBus 的 handler 列表会随每次 bind 累积旧闭包（B5）。
    function unbindSetoutReply(reason) {
      try {
        var off = false;
        if (typeof MsgBus !== 'undefined' && MsgBus && typeof MsgBus.off === 'function') {
          var gcKey = msgTypeKeyOf('GcArmySetout', 417);
          off = MsgBus.off(gcKey, 'rally.join-confirm') === true;
        }
        // 绑定标记无条件清掉：只摘 handler 不清标记，下一次 bind 会因为「已绑定」直接 return，
        // MsgBus 上再没有 417 处理器（与搜索回包 B1 同型）。
        _setoutReplyBound = null;
        if (!off) return false;
        Logger.info('rally/probe', 'setout unbound', { reason: String(reason || ''), msgKey: msgTypeKeyOf('GcArmySetout', 417) });
        return true;
      } catch (e0) { _setoutReplyBound = null; return false; }
    }
    // 会话停止时摘掉未落定的加入等待：`rally.setout-await:*` 的定时任务留着会在停止之后才打
    // 「awaiting confirm」，迟到回包也会把它当成一次成功确认（B3）。
    function clearSetoutAwait(reason) {
      var cleared = 0;
      try { Scheduler.removePrefix('rally.setout-await'); } catch (e0) { }
      var keys = [];
      try { keys = Object.keys(_setoutPending || {}); } catch (e1) { keys = []; }
      for (var i = 0; i < keys.length; i++) {
        var p = _setoutPending[keys[i]];
        if (p && !p.done) p.done = true;
        delete _setoutPending[keys[i]];
        cleared++;
      }
      if (cleared > 0) {
        Logger.info('rally/proto-result', 'rally join awaiting cleared', { reason: String(reason || ''), awaiting: cleared });
      }
      return cleared;
    }
    function bindSetoutReply(msgMgr, sg) {
      try {
        if (!msgMgr) return false;
        if (_setoutReplyBound === msgMgr) return true;
        var gcKey = msgTypeKeyOf('GcArmySetout', 417);
        // 认领条件：确有匹配的加入等待，且这条广播属于加入类（JOIN / GVG_JOIN）。
        // 认领返回 true 会让 MsgBus 停止分发后面的处理器，所以条件不满足时必须放行（B2）。
        var cb = function (bytes) {
          var res = unpackSetoutReplyOf(bytes, sg);
          var hit = setoutAwaitMatchOf(res);
          if (!hit) return false;
          handleSetoutReply(res, hit.key);
          return true;
        };
        if (typeof MsgBus !== 'undefined' && MsgBus && typeof MsgBus.on === 'function') {
          // 必须核对返回值：regMsgHandler 缺失/抛错时 MsgBus.on 返回 false，
          // 忽略它就等于「假绑定成功」，后面再也绑不上（必须修-1）。
          var busOk = false;
          try { busOk = (MsgBus.on(gcKey, 'rally.join-confirm', cb) === true); } catch (eBus) { busOk = false; }
          if (busOk) {
            _setoutReplyBound = msgMgr;
            Logger.info('rally/probe', 'setout reply handler bound', { reason: 'MsgBus', msgKey: gcKey, via: 'MsgBus', replyBound: true });
            return true;
          }
          Logger.warn('rally/probe', 'setout bind failed', {
            reason: 'msgbus-on-false', msgKey: gcKey, owner: 'rally.join-confirm', err: 'MsgBus.on!==true', replyBound: false
          });
        }
        var nf = notifierOf();
        if (nf && typeof nf.listen === 'function') {
          nf.listen('MSG_' + gcKey, function (bytes) { cb(bytes); });
          _setoutReplyBound = msgMgr;
          Logger.info('rally/probe', 'setout reply handler bound', { reason: 'notifier-listen', msgKey: gcKey, via: 'notifier', replyBound: true });
          return true;
        }
        Logger.info('rally/probe', 'setout bind failed', { reason: 'no-reg-entry', msgKey: gcKey, replyBound: false });
      } catch (e4) {
        // 绑定 throw 不能只留一句静默 false：把 err 简述写进失败日志（节流），返回值不变。
        var bindErr = truncText(errMsgOf(e4), 80);
        if (logThrottleOk('rally/proto-probe:bind-threw', 5000)) {
          Logger.warn('rally/probe', 'setout bind threw', { reason: 'bind-threw', err: bindErr, replyBound: false });
        }
      }
      return false;
    }

    function protoBuildAndSend(cand, rc, pj, sendCtx) {
      var md = cand._md;
      var sg = protoSg();
      var msgMgr = protoMsgMgr();
      if (!sg || !sg.CgArmySetout || !msgMgr || typeof msgMgr.sendMsg !== 'function') {
        Logger.warn('rally/proto-skip', 'protocol send unavailable', { uid: cand.uid, reason: 'unavailable' });
        return { ok: false, reason: 'unavailable' };
      }
      var ri = md.rallyInfo && typeof md.rallyInfo === 'object' ? md.rallyInfo : {};
      // 官方加入集结发的是发起者（attacker）所在格子，不是集结目标格子。
      var anchor = protoJoinAnchorOf(ri);
      var dx = anchor.x;
      var dy = anchor.y;
      if (dx === null || dy === null) {
        Logger.warn('rally/proto-skip', 'join anchor coords missing', {
          uid: cand.uid, reason: 'no-coords',
          joinAnchorVia: anchor.via,
          attackerX: String(anchor.attackerX === null ? '' : anchor.attackerX),
          attackerY: String(anchor.attackerY === null ? '' : anchor.attackerY),
          defenderX: String(anchor.defenderX === null ? '' : anchor.defenderX),
          defenderY: String(anchor.defenderY === null ? '' : anchor.defenderY)
        });
        return { ok: false, reason: 'no-coords' };
      }
      var joinCard = protoJoinCardOf(cand);
      var pick = null;
      var heroIds = [];
      var soldiers = null;
      var normalPick = null;
      var normalCfgNow = null;
      if (joinCard === 'normal') {
        try {
          if (sendCtx && sendCtx.normalJoin) normalCfgNow = normalizeNormalJoinCached(sendCtx.normalJoin);
        } catch (eNj0) { normalCfgNow = null; }
        if (!normalCfgNow) {
          try {
            var profN = null;
            try { profN = (typeof profile === 'function') ? profile() : null; } catch (ePn) { profN = null; }
            normalCfgNow = normalizeNormalJoinCached((profN && profN.rally) ? profN.rally.normalJoin : null);
          } catch (eNj1) { normalCfgNow = normalizeNormalJoin(null, null); }
        }
        try { normalPick = normalPickPresetOf(normalCfgNow); } catch (eNp) {
          normalPick = { ok: false, reason: 'no-normal-preset', skipped: [], presetKey: String((normalCfgNow && normalCfgNow.presetKey) || '') };
        }
        var heroCheckNow = (normalPick && normalPick.heroCheck) ? normalPick.heroCheck : null;
        var heroCheckFields = {
          heroCheckVia: heroCheckNow ? String(heroCheckNow.via || '') : 'none',
          heroCheckApplied: heroCheckNow ? !!heroCheckNow.apply : false,
          heroBusyCount: heroCheckNow ? (heroCheckNow.heroBusyCount || 0) : 0,
          heroMissingCount: heroCheckNow ? (heroCheckNow.heroMissingCount || 0) : 0,
          heroUnknownCount: heroCheckNow ? (heroCheckNow.heroUnknownCount || 0) : 0,
          heroIdsMasked: heroCheckNow ? (heroCheckNow.heroIdsMasked || []).slice(0, 6) : []
        };
        if (!normalPick || !normalPick.ok) {
          var reasonNormal = String((normalPick && normalPick.reason) || 'no-normal-preset');
          (runtime.rallyNormalJoinLastReason = {
            reason: reasonNormal,
            presetKey: String((normalCfgNow && normalCfgNow.presetKey) || ''),
            skipped: ((normalPick && normalPick.skipped) || []).slice(0, 8),
            heroCheck: heroCheckNow,
            heroCheckVia: heroCheckFields.heroCheckVia,
            heroBusyCount: heroCheckFields.heroBusyCount,
            heroMissingCount: heroCheckFields.heroMissingCount,
            heroUnknownCount: heroCheckFields.heroUnknownCount,
            at: Date.now()
          });
          Logger.warn('rally/proto-skip', 'normal join skipped', {
            uid: cand.uid, reason: reasonNormal,
            joinTargetKey: String(cand.joinTargetKey || ''),
            joinCard: 'normal',
            presetKey: String((normalCfgNow && normalCfgNow.presetKey) || ''),
            presetCacheCount: (normalPick && typeof normalPick.scanned === 'number') ? normalPick.scanned : 0,
            skipped: ((normalPick && normalPick.skipped) || []).slice(0, 8),
            heroCheckVia: heroCheckFields.heroCheckVia,
            heroBusyCount: heroCheckFields.heroBusyCount,
            heroMissingCount: heroCheckFields.heroMissingCount,
            heroUnknownCount: heroCheckFields.heroUnknownCount,
            heroIdsMasked: heroCheckFields.heroIdsMasked.slice()
          });
          return { ok: false, reason: reasonNormal };
        }
        runtime.rallyNormalJoinLastReason = null;
        heroIds = (normalPick.heroIds || []).slice();
        soldiers = normalPick.soldiers;
        Logger.info('rally/join-plan', 'join plan (普通预设队列)', {
          uid: String(cand.uid),
          joinTargetKey: String(cand.joinTargetKey || ''),
          joinCard: 'normal',
          presetKey: String(normalPick.presetKey || ''),
          presetIdx: String(normalPick.presetIdx || ''),
          heroIds: heroIds.slice(), heroCount: heroIds.length,
          soldierTotal: normalPick.soldierTotal,
          soldierVia: String(normalPick.soldierVia || 'none'),
          soldierKinds: Object.keys(normalPick.soldiers || {}).slice(0, 20),
          heroCheckVia: heroCheckFields.heroCheckVia,
          heroCheckApplied: heroCheckFields.heroCheckApplied
        });
      } else {
        var lvbuPresetSkips = [];
        if (sendCtx && sendCtx.presetPick && sendCtx.presetPick.preset) {
          pick = sendCtx.presetPick;
        } else {
          var _usedNow = (sendCtx && sendCtx.usedPresetKeys && typeof sendCtx.usedPresetKeys === 'object') ? sendCtx.usedPresetKeys : null;
          try {
            pick = rallyPickPresetOf(pj, _usedNow, {
              skipBusy: true, skipped: lvbuPresetSkips,
              dynamicFill: (pj && pj.fillRemainingSlots !== false)
            });
          } catch (ePick) { pick = null; }
        }
        if (pick && pick.preset) {
          heroIds = pick.heroIds.slice();
          soldiers = pick.plan.sendMap;
          Logger.info('rally/join-plan', 'rally join plan', {
            uid: String(cand.uid), presetKey: pick.presetKey,
            presetIdx: String(pick.preset.groupId || '') + '|' + String(pick.preset.presetId || ''),
            heroIds: heroIds.slice(), presetCount: protoSoldierTotal(pick.preset.soldiers),
            availCount: pick.plan.availTotal, sendCount: pick.plan.sendTotal,
            strongestPresetKey: String((pj && pj.strongestPresetKey) || ''),
            reservedSoldierTotal: (pick.reserveInfo && pick.reserveInfo.applied) ? pick.reserveInfo.reservedTotal : 0,
            reserveVia: pick.reserveInfo ? String(pick.reserveInfo.via || '') : '',
            ratioByClass: (pick.plan && pick.plan.ratioPlan && pick.plan.ratioPlan.byClass) ? pick.plan.ratioPlan.byClass : null,
            ratioWant: (pick.plan && pick.plan.ratioPlan && pick.plan.ratioPlan.want) ? pick.plan.ratioPlan.want : null,
            heroCheckVia: pick.heroCheck ? String(pick.heroCheck.via || '') : '',
            dynamic: !!pick.dynamic,
            heroTypes: pick.dynamicInfo && Array.isArray(pick.dynamicInfo.heroTypes) ? pick.dynamicInfo.heroTypes.slice() : null,
            capacity: pick.dynamicInfo ? pick.dynamicInfo.capacity : (pick.plan ? pick.plan.capacity : null),
            capacityVia: pick.dynamicInfo ? String(pick.dynamicInfo.capacityVia || '') : ''
          });
        } else {
          var allowedKeysL = (pj && Array.isArray(pj.allowedPresetKeys)) ? pj.allowedPresetKeys : [];
          // 已配置预设但当前全部不可用（武将在行军 / 兵不够 / 缓存缺失）：跳过该目标，不回退游戏托管队凑数。
          if (allowedKeysL.length > 0 && (pj && pj.fillRemainingSlots === false)) {
            logThrottled('rally/preset-none|' + String(cand.uid || ''), 3000, function () {
              Logger.info('rally/proto-skip', 'lvbu no preset', {
                uid: String(cand.uid), reason: 'no-preset-available',
                joinCard: 'lvbu', joinTargetKey: String(cand.joinTargetKey || ''),
                presetReuse: 'lvbu-preset-order',
                allowedPresetKeys: allowedKeysL.slice(0, 10),
                usedPresetKeys: Object.keys(_usedNow || {}).slice(0, 10),
                strongestPresetKey: String((pj && pj.strongestPresetKey) || ''),
                skipped: lvbuPresetSkips.slice(0, 8)
              });
            });
            return { ok: false, reason: 'no-preset-available' };
          }
          if (allowedKeysL.length > 0 && (pj && pj.fillRemainingSlots !== false)) {
            return { ok: false, reason: 'no-preset-available' };
          }
          heroIds = (rc.teamAfterReserve || []).slice();
          var proxy0 = protoProxy();
          var info0 = null;
          try { info0 = proxy0 && proxy0.autoRallyInfo ? proxy0.autoRallyInfo : null; } catch (e0) { info0 = null; }
          var avail0 = info0 ? info0.soldierMap : null;
          var reserve0 = null;
          try { reserve0 = rallyReservedAvailOf(avail0, pj); } catch (eRes0) { reserve0 = null; }
          var availEff0 = (reserve0 && reserve0.applied) ? reserve0.map : avail0;
          heroIds = rallyStrongestFilteredHeroesOf(heroIds, pj);
          var plan0 = rallySoldierPlanOf(rc && rc.presetSoldiers ? { soldiers: rc.presetSoldiers } : null, availEff0);
          soldiers = plan0.sendMap;
          if (!soldiers || Object.keys(soldiers).length === 0) {
            soldiers = availEff0;
          }
          Logger.info('rally/join-plan', 'rally join plan (托管回退)', {
            uid: String(cand.uid), presetIdx: '', heroIds: heroIds.slice(),
            presetCount: rc ? protoSoldierTotal(rc.presetSoldiers) : 0,
            availCount: plan0.availTotal, sendCount: plan0.sendTotal,
            strongestPresetKey: String((pj && pj.strongestPresetKey) || ''),
            reservedSoldierTotal: (reserve0 && reserve0.applied) ? reserve0.reservedTotal : 0,
            reserveVia: reserve0 ? String(reserve0.via || '') : ''
          });
        }
      }
      if (joinCard === 'normal') {
        if (!soldiers || typeof soldiers !== 'object' || Object.keys(soldiers).length === 0) {
          runtime.rallyNormalJoinLastReason = { reason: 'no-preset-soldiers', presetKey: String((normalCfgNow && normalCfgNow.presetKey) || ''), at: Date.now() };
          Logger.warn('rally/proto-skip', 'normal join: no soldiers', {
            uid: cand.uid, reason: 'no-preset-soldiers', joinTargetKey: String(cand.joinTargetKey || ''),
            joinCard: 'normal', presetKey: String((normalPick && normalPick.presetKey) || ''),
            heroCount: heroIds.length
          });
          return { ok: false, reason: 'no-preset-soldiers' };
        }
      } else {
      if (!heroIds || heroIds.length === 0) {
        Logger.warn('rally/proto-skip', 'empty team after reserve', { uid: cand.uid, reason: 'empty-team-after-reserve', reserved: (rc.reservedHeroIds || []).length });
        return { ok: false, reason: 'empty-team-after-reserve' };
      }
      if (heroIds.length < 3) {
        Logger.warn('rally/proto-skip', 'heroes incomplete', { uid: cand.uid, reason: 'incomplete-heroes', heroCount: heroIds.length });
        return { ok: false, reason: 'incomplete-heroes' };
      }
      if (!soldiers || typeof soldiers !== 'object' || Object.keys(soldiers).length === 0) {
        Logger.warn('rally/proto-skip', 'soldier map miss', { uid: cand.uid, reason: 'no-soldier-map' });
        return { ok: false, reason: 'no-soldier-map' };
      }
      }
      var leftSoldier = rallyLeftSoldierCount(md);
      if (leftSoldier === null) {
        Logger.warn('rally/proto-skip', 'soldier unknown, stop', { uid: cand.uid, reason: 'army-left-unknown', carry: protoNum(md.carry) });
        return { ok: false, reason: 'army-left-unknown' };
      }
      var clampRes = clampSoldierMapToLimit(soldiers, leftSoldier);
      if (clampRes.clamped) {
        Logger.info('rally/join-plan', 'soldier map clamped', { uid: String(cand.uid), leftSoldier: leftSoldier, beforeTotal: protoSoldierTotal(soldiers), afterTotal: clampRes.total });
        soldiers = clampRes.map;
      }
      if (!soldiers || Object.keys(soldiers).length === 0) {
        Logger.warn('rally/proto-skip', 'protocol soldier map empty', { uid: cand.uid, reason: 'army-left-zero', leftSoldier: leftSoldier });
        return { ok: false, reason: 'army-left-zero' };
      }
      var setoutTypeNum = protoSetoutTypeOf(md);
      var setoutTypeVia = String(protoSetoutTypeOf._via || '');
      var setoutTypeName = protoSetoutTypeNameOf(setoutTypeNum);
      // JOIN 的 nodeType 恒为 CITY；md.nodeType / md.battleMapNodeType 是目标节点类型，只记录不改包，
      // 也不再因为读不到它而停发（官方加入路径不需要它）。
      var joinNodeType = protoJoinNodeTypeOf();
      var nodeTypeNum = joinNodeType.value;
      var nodeTypeVia = String(joinNodeType.via || '');
      var targetNodeTypeRaw = (md.nodeType !== undefined && md.nodeType !== null) ? md.nodeType : md.battleMapNodeType;
      var targetNodeType = (targetNodeTypeRaw === undefined || targetNodeTypeRaw === null) ? '' : String(targetNodeTypeRaw.valueOf ? targetNodeTypeRaw.valueOf() : targetNodeTypeRaw);
      var packet = null;
      try { packet = new sg.CgArmySetout(); } catch (e3) {
        Logger.warn('rally/proto-skip', 'packet construct failed', { uid: cand.uid, reason: 'construct-failed' });
        return { ok: false, reason: 'construct-failed' };
      }
      try {
        packet.setoutType = setoutTypeNum;
        packet.nodeType = nodeTypeNum;
        packet.x = dx;
        packet.y = dy;
        // 官方 m_massConfigId=-1 时 timeMetaId = (-1).toString() = '-1'（加入集结，不是发起）。
        packet.timeMetaId = PROTO_JOIN_TIME_META_ID;
        packet.heroes = heroIds.slice();
        packet.soldiers = soldiers;
        packet.isTrusteeship = false;
        packet.enableRallyRecommend = false;
        try { packet.serverType = protoServerTypeOf(); } catch (e4) { }
        var uidNum = protoNum(cand.uid);
        var cc = protoLogic();
        var Int64Ctor = null;
        try { if (cc && cc.Int64) Int64Ctor = cc.Int64; } catch (e5) { Int64Ctor = null; }
        if (uidNum !== null) {
          if (Int64Ctor) {
            try { packet.rallyId = new Int64Ctor(uidNum); } catch (e6) { packet.rallyId = uidNum; }
          } else packet.rallyId = uidNum;
        } else {
          packet.rallyId = cand.uid;
        }
      } catch (e7) {
        Logger.warn('rally/proto-skip', 'fill failed', { uid: cand.uid, reason: 'fill-failed' });
        return { ok: false, reason: 'fill-failed' };
      }
      var soldierTotal = protoSoldierTotal(soldiers);
      var teamLimSend = rallyJoinTeamLimitOf(joinCard, (sendCtx && sendCtx.systemQueueLimit !== undefined) ? sendCtx.systemQueueLimit : null);
      Logger.info('rally/proto-send', 'join send', {
        uid: cand.uid,
        joinTargetKey: String((sendCtx && sendCtx.joinTargetKey) || cand.joinTargetKey || ''),
        joinTargetVia: String((sendCtx && sendCtx.joinTargetVia) || cand.joinTargetVia || ''),
        targetTypes: (sendCtx && Array.isArray(sendCtx.targetTypes)) ? sendCtx.targetTypes.slice() : [],
        lvbuLaunch: false,
        joinCard: joinCard,
        presetKey: joinCard === 'normal'
          ? String((normalPick && normalPick.presetKey) || '')
          : String((pick && pick.presetKey) || ''),
        presetSource: joinCard === 'normal' ? 'normal-preset' : (pick ? (pick.dynamic ? 'dynamic-team' : 'lvbu-preset') : 'trusteeship-fallback'),
        dynamic: !!(pick && pick.dynamic),
        capacity: pick && pick.dynamicInfo ? pick.dynamicInfo.capacity : null,
        // 普通集结只选 1 支预设，但同一支预设可以连续/同时加入多个不同目标
        //（无英雄预设不冲突、跳过英雄忙检查；含英雄预设按英雄忙检查放行；两者都不受预设 used 冷却/单次消耗限制）；吕布侧才按勾选顺序轮转预设。
        presetReuse: joinCard === 'normal' ? 'normal-multi' : ((pick && pick.dynamic) ? 'lvbu-dynamic-fill' : 'lvbu-preset-order'),
        targetHeroId: String(cand.targetHeroId || ''),
        targetHeroVia: String(cand.targetHeroVia || ''),
        bonus: (typeof cand.bonus === 'number' && isFinite(cand.bonus)) ? cand.bonus : null,
        arriveAt: (typeof cand.arriveAt === 'number' && isFinite(cand.arriveAt)) ? cand.arriveAt : null,
        lvbuActivityEndAt: (typeof cand.lvbuActivityEndAt === 'number' && isFinite(cand.lvbuActivityEndAt)) ? cand.lvbuActivityEndAt : null,
        maxRallySoldierNum: (typeof cand.maxRallySoldierNum === 'number' && isFinite(cand.maxRallySoldierNum)) ? cand.maxRallySoldierNum : null,
        leftSoldier: (typeof cand.leftSoldier === 'number' && isFinite(cand.leftSoldier)) ? cand.leftSoldier : null,
        officialAutoRemainSec: (sendCtx && sendCtx.officialAutoRemainSec !== undefined) ? sendCtx.officialAutoRemainSec : null,
        officialAutoExpired: (sendCtx && sendCtx.officialAutoExpired !== undefined) ? sendCtx.officialAutoExpired : null,
        setoutType: String(setoutTypeNum),
        setoutTypeName: setoutTypeName,
        setoutTypeVia: setoutTypeVia,
        nodeType: String(nodeTypeNum),
        nodeTypeVia: nodeTypeVia,
        targetNodeType: targetNodeType,
        armyType: String(md.armyType === undefined || md.armyType === null ? '' : md.armyType),
        rallyId: String(cand.uid),
        timeMetaId: PROTO_JOIN_TIME_META_ID,
        joinAnchorX: dx, joinAnchorY: dy,
        joinAnchorVia: String(anchor.via || 'none'),
        dx: dx, dy: dy,
        isTrusteeship: false,
        enableRallyRecommend: false,
        heroCount: heroIds.length,
        reservedCount: (rc.reservedHeroIds || []).length,
        soldierTotal: soldierTotal,
        presetGroupId: joinCard === 'normal'
          ? String((normalPick && normalPick.preset ? (normalPick.preset.groupId || '') : ''))
          : (pick && pick.preset ? String(pick.preset.groupId || '') : ''),
        presetId: joinCard === 'normal'
          ? String((normalPick && normalPick.preset ? (normalPick.preset.presetId || '') : ''))
          : (pick && pick.preset ? String(pick.preset.presetId || '') : ''),
        teamSource: joinCard === 'normal'
          ? (normalPick ? 'normal-preset' : '')
          : (pick ? (pick.dynamic ? 'dynamic-fill' : 'preset-pick') : (rc.source || '')),
        presetOrder: (sendCtx && typeof sendCtx.presetOrder === 'number' && isFinite(sendCtx.presetOrder)) ? sendCtx.presetOrder : null,
        presetOrderList: (sendCtx && Array.isArray(sendCtx.presetOrderList)) ? sendCtx.presetOrderList.slice(0, 20) : [],
        targetIndex: (sendCtx && typeof sendCtx.targetIndex === 'number' && isFinite(sendCtx.targetIndex)) ? sendCtx.targetIndex : null,
        pollMs: (sendCtx && typeof sendCtx.pollMs === 'number') ? sendCtx.pollMs : null,
        queueRemain: (sendCtx && sendCtx.queueRemain !== undefined) ? sendCtx.queueRemain : null,
        systemQueueLimit: (sendCtx && sendCtx.systemQueueLimit !== undefined) ? sendCtx.systemQueueLimit : null,
        systemQueueUsed: (sendCtx && sendCtx.systemQueueUsed !== undefined) ? sendCtx.systemQueueUsed : null,
        systemQueueRemain: (sendCtx && sendCtx.systemQueueRemain !== undefined) ? sendCtx.systemQueueRemain : null,
        maxTeamsSource: 'system-queue',
        joinTeamsLimit: teamLimSend.joinTeamsLimit,
        totalTeamLimit: teamLimSend.totalTeamLimit,
        ownRallySlotMax: teamLimSend.ownRallySlotMax,
        ownRallySlotSeparate: true,
        ownRallySlotAutoLaunch: !!(pj && pj.autoLaunchStrongest === true),
        ownRallyActive: teamLimSend.ownRallyActive,
        ownRallyLaunchAt: teamLimSend.ownRallyLaunchAt,
        followup: !!(sendCtx && sendCtx.followup === true),
        packetKeys: Object.keys(packet).slice(0, 20)
      });
      var sentOk = false;
      var sendErr = '';
      var msgType = null;
      try {
        var win2 = logicWinOf();
        var cc2 = win2 && win2.cc ? win2.cc : null;
        if (cc2 && cc2.MsgType && cc2.MsgType.CgArmySetout !== undefined) msgType = cc2.MsgType.CgArmySetout;
      } catch (e8) { msgType = null; }
      if (msgType === null || msgType === undefined) {
        try {
          var expT = protoExport(logicWinOf(), 'MsgType');
          if (expT.found && expT.value && expT.value.CgArmySetout !== undefined) msgType = expT.value.CgArmySetout;
        } catch (e9) { msgType = null; }
      }
      if (typeof msgType !== 'number' || !isFinite(msgType)) msgType = null;
      if (msgType === null) {
        Logger.warn('rally/proto-skip', 'protocol send unavailable', { uid: cand.uid, reason: 'msgtype-numeric-missing' });
        return { ok: false, reason: 'msgtype-numeric-missing' };
      }
      var uidKey2 = String(cand.uid);
      var replyBound = false;
      var settled = false;
      // 记下这次发的是哪种加入（JOIN 11 / GVG_JOIN 55）：回包只认同一 setoutType（B2）。
      var pend = { done: false, resolve: null, setoutType: setoutTypeNum };
      pend.resolve = function (ok, code, res) {
        if (settled) return;
        settled = true;
        var resKeys = [];
        try { if (res && typeof res === 'object') resKeys = Object.keys(res).slice(0, 20); } catch (eRk) { resKeys = []; }
        // GcArmySetout 是广播：把回包里的 setoutType 一并记下来，方便真机核对「JOIN 广播」。
        var resSetoutType = null;
        try { if (res && typeof res === 'object' && res.setoutType !== undefined && res.setoutType !== null) resSetoutType = String(res.setoutType.valueOf ? res.setoutType.valueOf() : res.setoutType); } catch (eSt2) { resSetoutType = null; }
        Logger.info('rally/proto-result', ok ? 'rally protocol join confirmed' : 'rally protocol join rejected', {
          uid: uidKey2,
          joined: !!ok,
          errCode: truncText(code === null || code === undefined ? '' : String(code), 80),
          reason: ok ? 'gcarmysetout' : 'gcarmysetout-reject',
          replyVia: replyBound ? 'gcarmysetout' : 'none',
          resKeys: resKeys,
          resSetoutType: resSetoutType,
          resSetoutTypeName: protoSetoutTypeNameOf(resSetoutType),
          autoSend: true,
          awaiting: false
        });
      };
      var pendKey = uidKey2 + '|' + String(_setoutReplyCount) + '|' + String(Date.now());
      // 先登记等待再 sendMsg：回包早于登记到达时（在途/同步回包）会「没人等」被丢，
      // 那次加入的确认与结算日志就整条丢失（sendMsg 之后再写 _setoutPending 是竞态）。
      _setoutPending[pendKey] = pend;
      try {
        msgMgr.sendMsg(packet, msgType);
        sentOk = true;
      } catch (e10) {
        sentOk = false;
        sendErr = String(e10 && e10.message || e10);
      }
      runtime.lastActionAt = Date.now();
      if (!sentOk) {
        // 发包失败：刚登记的等待必须摘掉，否则留下一条永远等不到回包的幽灵等待。
        if (_setoutPending[pendKey]) delete _setoutPending[pendKey];
        Logger.info('rally/proto-result', 'rally protocol join failed', {
          uid: String(cand.uid),
          joined: false,
          errCode: truncText(sendErr || 'send-failed', 80),
          reason: 'send-failed',
          autoSend: true
        });
        return { ok: false, reason: 'send-failed' };
      }
      try { replyBound = bindSetoutReply(msgMgr, sg); } catch (eBind) { replyBound = false; }
      Scheduler.after({
        id: 'rally.setout-await:' + pendKey, level: 'H', scenario: 'rally', delayMs: JOIN_CONFIRM_SETTLE_MS,
        run: function () {
        if (settled) return;
        settled = true;
        if (_setoutPending[pendKey]) delete _setoutPending[pendKey];
        var auxVia = 'none';
        try {
          var px = protoProxy();
          var again = null;
          try { if (px && typeof px.getMassDataById === 'function') again = px.getMassDataById(cand.uid); } catch (e11) { again = null; }
          if (!again && px && Array.isArray(px.massDatas)) {
            for (var gi = 0; gi < px.massDatas.length; gi++) {
              if (String(px.massDatas[gi] && px.massDatas[gi].uid !== undefined && px.massDatas[gi].uid !== null ? (px.massDatas[gi].uid.valueOf ? px.massDatas[gi].uid.valueOf() : px.massDatas[gi].uid) : '') === uidKey2) { again = px.massDatas[gi]; break; }
            }
          }
          if (again && again.selfJoin === true) auxVia = 'selfJoin';
        } catch (e12) { auxVia = 'none'; }
        Logger.info('rally/proto-result', 'join dispatched (awaiting confirm)', {
          uid: uidKey2,
          joined: false,
          errCode: 'awaiting',
          reason: 'awaiting',
          replyVia: replyBound ? 'gcarmysetout' : 'none',
          auxVia: auxVia,
          selfJoinAux: auxVia === 'selfJoin',
          autoSend: true,
          awaiting: true
        });
        }
      });
      var sentSoldierMap = {};
      try {
        Object.keys(soldiers || {}).forEach(function (k) {
          var rawV = soldiers[k];
          var n = protoNum(rawV && typeof rawV === 'object' && rawV.count !== undefined ? rawV.count : rawV);
          if (n !== null && n > 0) sentSoldierMap[String(k)] = Math.floor(n);
        });
      } catch (eSentMap) { sentSoldierMap = {}; }
      return {
        ok: true, reason: 'sent',
        heroes: heroIds.slice(),
        soldiers: sentSoldierMap,
        teamSource: joinCard === 'normal' ? 'normal-preset' : (pick ? (pick.dynamic ? 'dynamic-team' : 'lvbu-preset') : 'trusteeship-fallback')
      };
    }


    // 成功后不设固定冷却：优先靠 ownRallyActive / isRallyNow 状态门禁；
    // 仅当 isRallyNow 暂时读不到（null / no-isRally / error）时用 5 秒兜底。
    var LVBU_LAUNCH_FALLBACK_MS = 5000;
    var _lvbuLaunchState = {
      lastSendAt: 0, sends: 0, lastResult: null, lastSkip: '', at: 0, skipLogged: {},
      ownRallyActive: false, ownRallyLaunchAt: 0, ownRallySeen: false, ownRallySeenAt: 0, ownRallyEndedAt: 0, heroesFreeAt: 0
    };
    function protoAllianceSelfDataOf() {
      var out = { data: null, via: '', bossX: null, bossY: null, allianceId: '', bossFound: false };
      try {
        var win = logicWinOf();
        var cc = win && win.cc ? win.cc : null;
        var ad = null;
        try { if (cc && cc.AllianceData) ad = cc.AllianceData; } catch (e0) { ad = null; }
        if (!ad) {
          try { ad = sysExportOfTop(win, 'AllianceData', ['chunks:///_virtual/alliance_data.ts', 'alliance_data.ts', 'alliance_data']); } catch (e1) { ad = null; }
        }
        if (!ad) { out.via = 'no-alliance-data'; return out; }
        var data = null;
        try { data = ad.data || ad.Data || ad; } catch (e2) { data = null; }
        var self = null;
        try { self = data && data.selfAllianceData ? data.selfAllianceData : null; } catch (e3) { self = null; }
        if (!self) { out.via = 'no-self-alliance-data'; return out; }
        out.data = self;
        out.bossX = protoNum(safeFieldOf(self, 'bossX'));
        out.bossY = protoNum(safeFieldOf(self, 'bossY'));
        var aid = safeFieldOf(self, 'id');
        out.allianceId = (aid === null || aid === undefined) ? '' : String(aid.valueOf ? aid.valueOf() : aid);
        out.bossFound = (out.bossX !== null && out.bossY !== null && out.bossX >= 0 && out.bossY >= 0);
        out.via = 'AllianceData.data.selfAllianceData.bossX/bossY';
      } catch (eAll) { out.via = 'error'; }
      return out;
    }
    function protoGridOccupyOf(x, y) {
      var out = { data: null, via: '' };
      if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) { out.via = 'no-coords'; return out; }
      try {
        var win = logicWinOf();
        var hints = ['chunks:///_virtual/MapGridContent.ts', 'MapGridContent.ts', 'MapGridContent'];
        var cls = null;
        try { var cc = win && win.cc ? win.cc : null; if (cc && cc.MapGridContent) cls = cc.MapGridContent; } catch (e0) { cls = null; }
        if (!cls) { try { cls = sysExportOfTop(win, 'MapGridContent', hints); } catch (e1) { cls = null; } }
        var inst = null;
        try { if (cls) inst = cls.instance || cls.Instance || cls._instance || null; } catch (e2) { inst = null; }
        if (!inst || typeof inst.getGrid !== 'function') { out.via = 'no-grid-mgr'; return out; }
        var g = null;
        try { g = inst.getGrid(x, y); } catch (e3) { g = null; }
        if (!g) { out.via = 'no-grid'; return out; }
        var d = safeFieldOf(g, 'occupyData');
        if (d && typeof d === 'object') { out.data = d; out.via = 'MapGridContent.getGrid.occupyData'; return out; }
        out.via = 'no-occupy-data';
      } catch (e4) { out.via = 'error'; }
      return out;
    }
    // 按 metaId 查配置行：数字 id 优先、字符串兜底；表名走 cfgEnumKeyTop 映射。
    function cfgRowByMetaTop(win, cu, name, metaId) {
      var table = name;
      try { table = cfgEnumKeyTop(win, name); } catch (eEn) { table = name; }
      var idNum = Number(metaId);
      var idArg = (isFinite(idNum) && String(metaId).trim() !== '') ? idNum : String(metaId);
      var row = null;
      try { row = cu.GetRawConfigById(table, idArg); } catch (e1) { row = null; }
      if (!row) { try { row = cu.GetRawConfigById(table, String(metaId)); } catch (e2) { row = null; } }
      return { row: row, table: table };
    }
    function protoCfgAllianceWarOf(metaId) {
      var out = { row: null, via: '', timeMin: null, rallyTime: '' };
      if (metaId === null || metaId === undefined || String(metaId).trim() === '') { out.via = 'no-meta-id'; return out; }
      try {
        var win = logicWinOf();
        var cu = cfgUtilsTop(win);
        if (cu && typeof cu.GetRawConfigById === 'function') {
          var hit = cfgRowByMetaTop(win, cu, 'AllianceWar', metaId);
          if (hit.row) {
            out.row = hit.row;
            out.via = 'ConfigUtils.GetRawConfigById(' + hit.table + ')';
            out.timeMin = protoNum(safeFieldOf(hit.row, 'time'));
            var rt = safeFieldOf(hit.row, 'rallyTime');
            if (rt !== null && rt !== undefined) out.rallyTime = String(rt);
          } else out.via = 'row-not-found';
        } else out.via = 'no-config-utils';
      } catch (eAll) { out.via = 'error'; }
      return out;
    }
    function protoCfgAllianceBossOf(metaId) {
      var out = { row: null, via: '', rallyTime: '' };
      if (metaId === null || metaId === undefined || String(metaId).trim() === '') { out.via = 'no-meta-id'; return out; }
      try {
        var win = logicWinOf();
        var cu = cfgUtilsTop(win);
        if (cu && typeof cu.GetRawConfigById === 'function') {
          var hit = cfgRowByMetaTop(win, cu, 'AllianceBoss', metaId);
          if (hit.row) {
            out.row = hit.row;
            out.via = 'ConfigUtils.GetRawConfigById(' + hit.table + ')';
            var rt = safeFieldOf(hit.row, 'rallyTime');
            if (rt !== null && rt !== undefined && String(rt).trim() !== '') out.rallyTime = String(rt).trim();
          } else out.via = 'row-not-found';
        } else out.via = 'no-config-utils';
      } catch (eAll) { out.via = 'error'; }
      return out;
    }
    // 发起到达时间（只读毫秒）：官方 MBTUtil.getTroopsFormationEndTimeWithRally = serverCurrTime
    // + 行军时间（getTroopsFormationTime，含 PVE 速度加成）+ 60*CfgAllianceWar.time。
    function protoLvbuArriveAtOf(pr) {
      try {
        var mbt = sysExportOfTop(logicWinOf(), 'MBTUtil', ['chunks:///_virtual/map_battle_time.ts', 'map_battle_time.ts', 'MBTUtil']);
        if (!mbt || typeof mbt.getTroopsFormationEndTimeWithRally !== 'function') {
          if (logThrottleOk('lvbu/arrive-no-mbtutil', 60000)) Logger.warn('rally/lvbu-launch-arrive', 'MBTUtil unavailable', {});
          return null;
        }
        return protoNum(mbt.getTroopsFormationEndTimeWithRally({ gridX: pr.bossX, gridY: pr.bossY }, false, 77, 0, (protoNum(pr.timeMetaId) || -1), -1, null));
      } catch (eAt) { warnSwallowed('52d-session-setout-reply/protoLvbuArriveAtOf', eAt); return null; }
    }
    function protoLvbuLaunchProbe(reason) {
      var out = {
        ok: false, reason: String(reason || ''),
        bossFound: false, bossX: null, bossY: null, bossVia: '', allianceIdMask: '',
        isRallyNow: null, isRallyVia: '',
        nodeFound: false, nodeVia: '', nodeKeys: [], metaId: '', metaIdVia: '',
        rallyTimeRaw: '', configIds: [], timeMetaId: '', timeMetaVia: '', timeSourcesTried: [],
        cfgAllianceWarFound: false, cfgAllianceWarVia: '', cfgTimeMin: null, rallyTimeSec: null,
        cfgWarId: '', cfgAllianceBossVia: '', cfgAllianceBossFound: false,
        sanYingFound: false, sanYingState: null, sanYingStateName: '', readyOrOpen: null,
        activiyType: null, stageEndTime: null, coolendTime: null,
        bossActiving: null, bossReadying: null, activityStartTime: null, activityEndTime: null,
        skip: '', skipReason: '', readOnly: true, sent: false, at: Date.now()
      };
      var self0 = protoAllianceSelfDataOf();
      out.bossVia = self0.via || '';
      out.bossX = self0.bossX;
      out.bossY = self0.bossY;
      out.allianceIdMask = protoMaskId(self0.allianceId || '');
      out.bossFound = !!self0.bossFound;
      if (!out.bossFound) {
        out.skip = 'boss-coords-unavailable';
        out.skipReason = out.skip + ':' + (self0.via || 'none');
        return out;
      }
      try {
        var proxy = protoProxy();
        if (proxy && typeof proxy.isRally === 'function') {
          out.isRallyNow = !!proxy.isRally(out.bossX, out.bossY, false);
          out.isRallyVia = 'AllianceWarProxy.isRally(x,y,false)';
        } else out.isRallyVia = 'no-isRally';
      } catch (eIr) { out.isRallyNow = null; out.isRallyVia = 'error'; }
      var node = protoGridOccupyOf(out.bossX, out.bossY);
      out.nodeVia = node.via || '';
      if (node.data) {
        out.nodeFound = true;
        try { out.nodeKeys = Object.keys(node.data).slice(0, 20); } catch (eNk) { out.nodeKeys = []; }
        var metas = [];
        var d = node.data;
        try { var ntNum = protoNum(safeFieldOf(d, 'nodeType')); if (ntNum === null) ntNum = protoNum(safeFieldOf(d, 'type')); if (ntNum !== null) { out.nodeTypeNum = ntNum; out.nodeTypeVia = node.via + '.nodeType'; } } catch (eNtP) { }
        metas.push({ o: d, key: 'meta' });
        metas.push({ o: d, key: 'npcMeta' });
        try { var sd = safeFieldOf(d, 'serverData'); if (sd && typeof sd === 'object') metas.push({ o: sd, key: 'serverData.meta' }); } catch (eSd) { }
        try { var ld = safeFieldOf(d, 'localData'); if (ld && typeof ld === 'object') metas.push({ o: ld, key: 'localData.meta' }); } catch (eLd) { }
        var metaObj = null;
        var metaVia = '';
        for (var mi = 0; mi < metas.length && !metaObj; mi++) {
          var mv = null;
          try { mv = metas[mi].o[metas[mi].key.split('.').pop()]; } catch (eMv) { mv = null; }
          if (mv && typeof mv === 'object') { metaObj = mv; metaVia = node.via + '.' + metas[mi].key; }
        }
        var idCands = [d, metaObj].filter(function (o) { return o && typeof o === 'object'; });
        for (var ii = 0; ii < idCands.length && out.metaId === ''; ii++) {
          var fields = ['metaId', 'id', 'configId', 'linkMetaId'];
          for (var fi = 0; fi < fields.length; fi++) {
            var rv = safeFieldOf(idCands[ii], fields[fi]);
            if (rv === null || rv === undefined || rv === '') continue;
            var sv = '';
            try { sv = String(rv.valueOf ? rv.valueOf() : rv).trim(); } catch (eSv) { sv = ''; }
            if (sv !== '' && sv !== '-1') { out.metaId = sv; out.metaIdVia = (ii === 0 ? 'node' : 'node.meta') + '.' + fields[fi]; break; }
          }
        }
        if (metaObj) {
          var rtRaw = safeFieldOf(metaObj, 'rallyTime');
          out.timeSourcesTried.push({ src: metaVia + '.rallyTime', hit: !!(rtRaw !== null && rtRaw !== undefined && String(rtRaw) !== '') });
          if (rtRaw !== null && rtRaw !== undefined && String(rtRaw) !== '') {
            out.rallyTimeRaw = String(rtRaw);
            out.timeMetaVia = metaVia + '.rallyTime';
          }
        }
        if (out.rallyTimeRaw === '') {
          var rtNode = safeFieldOf(d, 'rallyTime');
          out.timeSourcesTried.push({ src: node.via + '.rallyTime', hit: !!(rtNode !== null && rtNode !== undefined && String(rtNode) !== '') });
          if (rtNode !== null && rtNode !== undefined && String(rtNode) !== '') {
            out.rallyTimeRaw = String(rtNode);
            out.timeMetaVia = node.via + '.rallyTime';
          }
        }
      }
      // 节点读不到 rallyTime 时，用 CfgAllianceBoss[metaId].rallyTime 兜底（需 metaId 来自节点）。
      if (out.rallyTimeRaw === '' && out.metaId !== '') {
        var bossCfg = protoCfgAllianceBossOf(out.metaId);
        out.cfgAllianceBossVia = bossCfg.via || '';
        out.cfgAllianceBossFound = !!bossCfg.row;
        out.timeSourcesTried.push({
          src: 'CfgAllianceBoss(metaId=' + out.metaId + ').rallyTime',
          hit: bossCfg.rallyTime !== ''
        });
        if (bossCfg.rallyTime !== '') {
          out.rallyTimeRaw = bossCfg.rallyTime;
          out.timeMetaVia = 'CfgAllianceBoss.rallyTime';
        }
      }
      if (out.rallyTimeRaw !== '') {
        var toks = String(out.rallyTimeRaw).split('|').map(function (x) { return String(x).trim(); }).filter(function (x) { return x !== ''; });
        out.configIds = toks.slice(0, 8);
        if (toks.length > 0) out.timeMetaId = toks[0];
      }
      // CfgAllianceWar 的行键是 rallyTime 列表里的配置 id（如 503），不是 Boss 配置 id（metaId=1）；
      // 游戏侧 rallyTimeisEnough 读的是 GetRawConfigById(AllianceWar, m_massConfigId).time。
      if (out.timeMetaId !== '') {
        out.cfgWarId = out.timeMetaId;
        var cfgRow = protoCfgAllianceWarOf(out.cfgWarId);
        out.cfgAllianceWarVia = cfgRow.via || '';
        out.cfgAllianceWarFound = !!cfgRow.row;
        out.cfgTimeMin = cfgRow.timeMin;
        out.timeSourcesTried.push({
          src: 'CfgAllianceWar(timeMetaId=' + out.cfgWarId + ').time',
          hit: out.cfgTimeMin !== null
        });
      }
      if (out.cfgTimeMin !== null) out.rallyTimeSec = out.cfgTimeMin * 60;
      try {
        var sy2 = (typeof sanYingStateProbeOf === 'function') ? sanYingStateProbeOf() : null;
        if (sy2) {
          out.sanYingFound = !!sy2.found;
          out.sanYingState = sy2.state;
          out.sanYingStateName = sy2.stateName || '';
          out.readyOrOpen = sy2.readyOrOpen;
          out.activiyType = sy2.activiyType;
          out.stageEndTime = sy2.stageEndTime;
          out.coolendTime = sy2.coolendTime;
          out.bossActiving = sy2.bossActiving;
          out.bossReadying = sy2.bossReadying;
          out.activityStartTime = sy2.activityStartTime;
          out.activityEndTime = sy2.activityEndTime;
        }
      } catch (eSy2) { warnSwallowed('52d-session-setout-reply/protoLvbuLaunchProbe', eSy2); }
      out.ok = true;
      if (out.timeMetaId === '') {
        out.skip = 'time-meta-unresolved';
        out.skipReason = out.skip + '(' + (out.nodeVia || 'no-node') + '/' + (out.metaIdVia || 'no-meta-id') + ')';
      }
      if (!logThrottleOk('rally/lvbu-launch-probe|' + out.reason + '|' + out.skip, 10000)) return out;
      Logger.info('rally/lvbu-launch-probe', 'probe', {
        reason: out.reason, bossFound: out.bossFound, bossX: out.bossX, bossY: out.bossY,
        allianceIdMask: out.allianceIdMask, isRallyNow: out.isRallyNow,
        nodeVia: out.nodeVia, metaId: out.metaId, metaIdVia: out.metaIdVia,
        rallyTimeRaw: out.rallyTimeRaw, configIds: out.configIds.slice(),
        timeMetaId: out.timeMetaId, timeMetaVia: out.timeMetaVia, timeSourcesTried: out.timeSourcesTried.slice(),
        cfgAllianceWarFound: out.cfgAllianceWarFound, cfgAllianceWarVia: out.cfgAllianceWarVia,
        cfgTimeMin: out.cfgTimeMin, rallyTimeSec: out.rallyTimeSec, cfgWarId: out.cfgWarId,
        sanYingState: out.sanYingState, sanYingStateName: out.sanYingStateName,
        readyOrOpen: out.readyOrOpen, activiyType: out.activiyType, stageEndTime: out.stageEndTime, coolendTime: out.coolendTime,
        bossActiving: out.bossActiving, bossReadying: out.bossReadying,
        activityStartTime: out.activityStartTime, activityEndTime: out.activityEndTime,
        skip: out.skip, readOnly: true, sent: false
      });
      return out;
    }
