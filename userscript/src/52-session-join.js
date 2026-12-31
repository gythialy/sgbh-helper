    function protoJoinCardOf(cand) {
      var k = String((cand && cand.joinTargetKey) || '');
      return k === 'lvbu' ? 'lvbu' : 'normal';
    }
    function protoCanJoin(md) {
      var d = protoCanJoinDetail(md);
      return d.canJoin;
    }

    function protoCanJoinDetail(md) {
      var out = { canJoin: false, reason: '', state: null };
      if (!md || typeof md !== 'object') { out.reason = 'not-object'; return out; }
      var state = protoNum(md.state);
      out.state = state;
      var nodeType = (md.nodeType === undefined || md.nodeType === null) ? '' : String(md.nodeType.valueOf ? md.nodeType.valueOf() : md.nodeType);
      var ri = md.rallyInfo && typeof md.rallyInfo === 'object' ? md.rallyInfo : {};
      var typeVal = protoNum(md.type);
      var isDefence = (typeVal === 2);
      var isTactical = /TACTICAL/i.test(nodeType);
      if (state === 2 || state === 3) { out.canJoin = true; out.reason = 'state-building-or-attacking'; return out; }
      if (state === 1) { out.canJoin = false; out.reason = 'setout-state'; return out; }
      var maxNum = protoNum(ri.maxRallyNum);
      var maxSold = protoNum(ri.maxRallySoldierNum);
      if (isTactical && ((maxNum !== null && maxNum === 0) || (maxSold !== null && maxSold === 0))) {
        out.canJoin = true; out.reason = 'tactical-zero-limit'; return out;
      }
      var armyArr = Array.isArray(ri.rallyArmy) ? ri.rallyArmy : null;
      var memberFull = false;
      if (!isDefence) {
        var numOk = (!isTactical) || (maxNum !== null && maxNum !== 0);
        if (numOk && armyArr !== null && maxNum !== null && armyArr.length >= maxNum) memberFull = true;
      }
      if (memberFull) { out.canJoin = false; out.reason = 'member-full'; return out; }
      var soldierFull = false;
      if (isDefence) {
        var def = (ri.defender && typeof ri.defender === 'object') ? ri.defender : {};
        var rn = protoNum(def.reinforeNum);
        var rc = protoNum(def.reinforeCapacity);
        if (rn !== null && rc !== null) soldierFull = (rn >= rc);
      } else {
        var solOk = (!isTactical) || (maxSold !== null && maxSold !== 0);
        var carry = protoNum(md.carry);
        if (solOk && carry !== null && maxSold !== null) soldierFull = (carry >= maxSold);
      }
      if (soldierFull) { out.canJoin = false; out.reason = 'soldier-full'; return out; }
      var selfJoined = (md.selfJoin === true);
      var trusteeshipJoined = (md.trusteeshipJoin === true);
      var osLaunch = null;
      try {
        var mdf = md.IsCanOSLaunch;
        if (typeof mdf === 'function') osLaunch = !!mdf.call(md);
      } catch (eOs) { osLaunch = null; }
      if (osLaunch === true) {
        if (selfJoined && trusteeshipJoined && !isDefence) { out.canJoin = false; out.reason = 'self-and-trusteeship-joined'; return out; }
      } else if (selfJoined && !isDefence) {
        out.canJoin = false; out.reason = 'self-joined'; return out;
      }
      out.canJoin = true; out.reason = 'ok';
      return out;
    }

    function protoRemainSecOf(md) {
      var endT = protoNum(md.endTime);
      var arrT = protoNum(md.arriveTime);
      var nowS = protoServerNow();
      var target = (arrT !== null && arrT > 0) ? arrT : endT;
      if (nowS === null || target === null) {
        var t2 = null;
        try {
          var ri = md.rallyInfo && typeof md.rallyInfo === 'object' ? md.rallyInfo : {};
          t2 = protoNum(ri.moveTime);
        } catch (e) { t2 = null; }
        return null;
      }
      var diffMs = target - nowS;
      if (!isFinite(diffMs)) return null;
      var remainSec = Math.round(diffMs / 1000);
      // 本地 round 与官方统一口径 ceil 的差异留痕（SC-01 / SC-03）：tol 1 秒，差 ≥2 指向字段选择或时钟来源。
      try {
        var field = (arrT !== null && arrT > 0) ? 'arriveTime' : 'endTime';
        ServerCompare.record('rally-remain-sec', 'rally remain ' + field, remainSec, Math.ceil(diffMs / 1000), {
          tol: 1, throttleMs: 10000,
          localVia: 'rally.round(target-nowS)', serverVia: 'official-formula:ceil(target-nowS)',
          extra: { field: field, remainMs: diffMs }
        });
      } catch (eCmpR) { warnSwallowed('52-session-join/protoRemainSecOf', eCmpR); }
      return remainSec;
    }
    var rallyTypeSeenLogged = {};

    function protoRallyFieldSnapshot(reason) {
      if (runtime.locked) return [];
      var proxy = null;
      try { proxy = protoProxy(); } catch (e) { proxy = null; }
      if (!proxy || !Array.isArray(proxy.massDatas)) return [];
      var out = [];
      proxy.massDatas.slice(0, 500).forEach(function (md) {
        if (!md || typeof md !== 'object') return;
        var ri = md.rallyInfo && typeof md.rallyInfo === 'object' ? md.rallyInfo : {};
        var attacker = ri.attacker && typeof ri.attacker === 'object' ? ri.attacker : {};
        var defender = ri.defender && typeof ri.defender === 'object' ? ri.defender : {};
        var uidText = (md.uid !== undefined && md.uid !== null) ? String(md.uid.valueOf ? md.uid.valueOf() : md.uid) : '';
        var typeKey = [
          protoNum(md.type),
          protoNum(md.state),
          String(md.nodeType === undefined || md.nodeType === null ? '' : (md.nodeType.valueOf ? md.nodeType.valueOf() : md.nodeType)),
          String(md.armyType === undefined || md.armyType === null ? '' : (md.armyType.valueOf ? md.armyType.valueOf() : md.armyType)),
          protoNum(md.atkNodeType)
        ].join('|');
        var lvbu0 = null;
        try { lvbu0 = protoIsLvBuMass(md); } catch (eLv) { lvbu0 = null; }
        var cj0 = null;
        try { cj0 = protoCanJoinDetail(md); } catch (eCj) { cj0 = null; }
        var rdObj = (md.recommendData && typeof md.recommendData === 'object') ? md.recommendData : null;
        var rdScalars = {};
        try {
          if (rdObj) {
            var rdKeys = Object.keys(rdObj);
            for (var rdi = 0; rdi < rdKeys.length && Object.keys(rdScalars).length < 8; rdi++) {
              var rv = rdObj[rdKeys[rdi]];
              if (rv === null || rv === undefined) continue;
              if (typeof rv === 'object') continue;
              // 脱敏用本闭包的 protoMaskId（40-mobcamp-core 的 maskIdOf 在 MobCampProto 闭包里，这里取不到）。
              rdScalars[rdKeys[rdi]] = (typeof rv === 'string' && /\d{7,}/.test(rv)) ? protoMaskId(rv) : rv;
            }
          }
        } catch (eRd) { rdScalars = {}; }
        var snap = {
          uid: uidText,
          type: protoNum(md.type),
          state: protoNum(md.state),
          nodeType: (md.nodeType === undefined || md.nodeType === null) ? '' : String(md.nodeType.valueOf ? md.nodeType.valueOf() : md.nodeType),
          nodeTypeNum: lvbu0 ? lvbu0.nodeTypeNum : protoNum(md.nodeType),
          nodeTypeName: lvbu0 ? lvbu0.nodeTypeName : '',
          atkNodeType: protoNum(md.atkNodeType),
          armyType: (md.armyType === undefined || md.armyType === null) ? '' : String(md.armyType.valueOf ? md.armyType.valueOf() : md.armyType),
          armyTypeNum: lvbu0 ? lvbu0.armyTypeNum : protoNum(md.armyType),
          armyTypeName: lvbu0 ? lvbu0.armyTypeName : '',
          isLvBuRally: md.isLvBuRally === true,
          isLvBuRallyFlag: md.isLvBuRally === true,
          isLvBuClassify: !!(lvbu0 && lvbu0.isLvBu),
          isLvBuVia: lvbu0 ? lvbu0.via : '',
          canJoin: cj0 ? !!cj0.canJoin : null,
          canJoinReason: cj0 ? cj0.reason : '',
          selfJoin: md.selfJoin === true,
          trusteeshipJoin: md.trusteeshipJoin === true,
          carry: protoNum(md.carry),
          collectTime: protoNum(md.collectTime),
          startTime: protoNum(md.startTime),
          endTime: protoNum(md.endTime),
          arriveTime: protoNum(md.arriveTime),
          serverId: protoNum(md.serverId),
          targetUid: protoNum(md.targetUid),
          waterDirection: (md.waterDirection === undefined || md.waterDirection === null) ? '' : String(md.waterDirection.valueOf ? md.waterDirection.valueOf() : md.waterDirection),
          attackerRoleMask: attacker.roleId ? protoMaskId(String(attacker.roleId.valueOf ? attacker.roleId.valueOf() : attacker.roleId)) : '',
          attackerNodeType: (attacker.nodeType === undefined || attacker.nodeType === null) ? '' : String(attacker.nodeType.valueOf ? attacker.nodeType.valueOf() : attacker.nodeType),
          attackerX: protoNum(attacker.x),
          attackerY: protoNum(attacker.y),
          defenderX: protoNum(defender.x),
          defenderY: protoNum(defender.y),
          defenderCoords: { x: protoNum(defender.x), y: protoNum(defender.y) },
          defenderNodeType: (defender.nodeType === undefined || defender.nodeType === null) ? '' : String(defender.nodeType.valueOf ? defender.nodeType.valueOf() : defender.nodeType),
          defenderMetaId: (defender.metaId === undefined || defender.metaId === null) ? '' : String(defender.metaId.valueOf ? defender.metaId.valueOf() : defender.metaId),
          maxRallyNum: protoNum(ri.maxRallyNum),
          maxRallySoldierNum: protoNum(ri.maxRallySoldierNum),
          rallyArmyCount: Array.isArray(ri.rallyArmy) ? ri.rallyArmy.length : 0,
          moveTime: protoNum(ri.moveTime),
          setout: ri.setout === true,
          buildFinish: (ri.buildFinish === undefined || ri.buildFinish === null) ? null : !!ri.buildFinish,
          hasRecommendData: !!(md.recommendData && typeof md.recommendData === 'object'),
          recommendDataKeys: rdObj ? Object.keys(rdObj).slice(0, 20) : [],
          recommendDataRaw: rdScalars,
          keys: Object.keys(md).slice(0, 40),
          rallyInfoKeys: Object.keys(ri).slice(0, 40)
        };
        out.push(snap);
        var seenKey = uidText + '|' + typeKey;
        if (uidText && !rallyTypeSeenLogged[seenKey]) {
          rallyTypeSeenLogged[seenKey] = true;
          Logger.info('rally/type-snapshot', 'rally mass data fields', snap);
        }
      });
      try {
        var byType = {};
        var byNodeArmy = {};
        out.forEach(function (s) {
          var k = String(s.nodeType) + '|' + String(s.armyType) + '|state=' + String(s.state);
          byType[k] = (byType[k] || 0) + 1;
          var k2 = String(s.nodeTypeNum) + '|' + String(s.armyTypeNum);
          byNodeArmy[k2] = (byNodeArmy[k2] || 0) + 1;
        });
        var lvBuByFlag = 0, lvBuByNodeType31 = 0, lvBuByArmyType77 = 0;
        out.forEach(function (s) {
          if (!s.isLvBuClassify) return;
          var via = String(s.isLvBuVia || '');
          if (via.indexOf('flag:') === 0) lvBuByFlag++;
          if (/nodeType/i.test(via)) lvBuByNodeType31++;
          if (/armyType/i.test(via)) lvBuByArmyType77++;
        });
        Logger.info('rally/type-summary', 'rally mass type summary', {
          reason: String(reason || ''),
          total: out.length,
          selfJoinCount: out.filter(function (s) { return s.selfJoin; }).length,
          lvBuCount: out.filter(function (s) { return s.isLvBuClassify; }).length,
          lvBuByFlag: lvBuByFlag,
          lvBuByNodeType31: lvBuByNodeType31,
          lvBuByArmyType77: lvBuByArmyType77,
          canJoinCount: out.filter(function (s) { return s.canJoin === true; }).length,
          fullCount: out.filter(function (s) { return s.canJoinReason === 'member-full' || s.canJoinReason === 'soldier-full'; }).length,
          followedCount: out.filter(function (s) { return s.collectTime !== null && s.collectTime > 0; }).length,
          byType: Object.keys(byType).slice(0, 20).map(function (k) { return k + '=' + byType[k]; }),
          byNodeArmyType: Object.keys(byNodeArmy).slice(0, 20).map(function (k) { return k + '=' + byNodeArmy[k]; })
        });
      } catch (e2) { warnSwallowed('52-session-join/protoRallyFieldSnapshot', e2); }
      return out;
    }

    var protoFilterState = { at: 0, sig: '' };

    function protoCandidatesFromProxy(proxy, rcfg) {
      perfBump('candidateScans');
      var out = [];
      if (!proxy) return out;
      var list = [];
      try { list = Array.isArray(proxy.massDatas) ? proxy.massDatas : []; } catch (e) { list = []; }
      var rcfgEff = (rcfg && typeof rcfg === 'object') ? normalizeRallyCached(rcfg) : rallyCfgOf(null);
      rcfg = rcfgEff;
      var eff = rallyEffectiveFilterOf(rcfgEff);
      var minRemain = eff.minRemainSec;
      var maxRemain = eff.maxRemainSec;
      var minBonus = eff.minBonusPercent;
      var union = null;
      try { union = rallyFollowUnionOf(rcfg, proxy); } catch (eU) { union = null; }
      var fstat = { total: list.length, lvBu: 0, lvBuByFlag: 0, lvBuByNodeType: 0, lvBuByArmyType: 0, notLvBu: 0, joinTarget: 0, notJoinTarget: 0, joinable: 0, rejected: 0 };
      var freasons = {};
      var frows = [];
      var targetTypeCounts = {};
      function bumpReason(r) { var k = String(r || 'none'); freasons[k] = (freasons[k] || 0) + 1; }
      var tgtList = [];
      try {
        tgtList = protoEffectiveTargetTypesOf(rcfgEff);
      } catch (eTgt0) { tgtList = []; }
      if (tgtList.length === 0) {
        bumpReason('no-target-type');
        fstat.joinTarget = 0;
        protoSkipOnce('', 'no-target-type');
        Logger.info('rally/proto-filter', 'join filter: no target', {
          total: fstat.total, targetTypes: [], joinTargetCount: 0, targetTypeCounts: {}, reasons: ['no-target-type=' + fstat.total]
        });
        return out;
      }
      var heroFilterOn = false;
      var heroFilterIds = [];
      try {
        var njH = (rcfgEff && rcfgEff.normalJoin && typeof rcfgEff.normalJoin === 'object')
          ? rcfgEff.normalJoin : normalizeNormalJoin(null, null);
        heroFilterIds = (njH.heroRallyHeroIds || []).slice();
        heroFilterOn = (heroFilterIds.length > 0) && (tgtList.indexOf('seven_capture') !== -1);
      } catch (eHf0) { heroFilterOn = false; heroFilterIds = []; }
      var heroFilterStat = { on: heroFilterOn, matched: 0, skipped: 0, unknown: 0, ids: heroFilterIds.slice(0, 8) };
      var lvbuActivityEndAt = null;
      if (tgtList.indexOf('lvbu') !== -1) {
        try { lvbuActivityEndAt = lvbuActivityEndTimeOf(); } catch (eLvEnd) { lvbuActivityEndAt = null; }
      }
      list.forEach(function (md) {
        if (!md || typeof md !== 'object') return;
        var cls = null;
        try { cls = protoIsLvBuMass(md); } catch (e2) { cls = { isLvBu: false, via: 'error:' + String(e2 && e2.message || e2).slice(0, 60) }; }
        if (cls && cls.isLvBu) {
          fstat.lvBu++;
          if (String(cls.via).indexOf('flag:') === 0) fstat.lvBuByFlag++;
          else if (/nodeType/i.test(String(cls.via))) fstat.lvBuByNodeType++;
          else if (/armyType/i.test(String(cls.via))) fstat.lvBuByArmyType++;
        } else fstat.notLvBu++;
        var jt = null;
        try { jt = protoJoinTargetOf(md, tgtList); } catch (eJt) { jt = { match: false, key: '', via: 'error:' + String(eJt && eJt.message || eJt).slice(0, 60), nodeTypeNum: null, armyTypeNum: null, nodeTypeName: '', armyTypeName: '' }; }
        var matchTarget = !!(jt && jt.match);
        if (matchTarget) {
          fstat.joinTarget++;
          var tKey = String(jt.key || '');
          targetTypeCounts[tKey] = (targetTypeCounts[tKey] || 0) + 1;
        } else {
          fstat.notJoinTarget++;
          bumpReason('not-target:' + String((jt && jt.via) || 'none') + '/' + String((cls && cls.via) || 'none'));
        }
        try {
          if (frows.length < 12 && (matchTarget || (cls && cls.isLvBu) || (jt && jt.armyTypeNum !== null))) {
            var riF = md.rallyInfo && typeof md.rallyInfo === 'object' ? md.rallyInfo : {};
            var arrF = Array.isArray(riF.rallyArmy) ? riF.rallyArmy : [];
            var maxNumF = protoNum(riF.maxRallyNum);
            frows.push({
              uidMask: protoMaskId((md.uid !== undefined && md.uid !== null) ? String(md.uid.valueOf ? md.uid.valueOf() : md.uid) : ''),
              isLvBu: !!(cls && cls.isLvBu), via: String((cls && cls.via) || ''),
              matchTarget: matchTarget, joinTargetKey: String((jt && jt.key) || ''), joinTargetVia: String((jt && jt.via) || ''),
              canJoin: null, canJoinReason: '',
              selfJoin: md.selfJoin === true,
              slotsFull: (maxNumF !== null && arrF.length >= maxNumF) ? true : false,
              slots: (maxNumF !== null) ? { used: arrF.length, total: maxNumF } : null,
              state: protoNum(md.state), nodeType: String((jt && jt.nodeTypeNum === null) || jt === null ? '' : jt.nodeTypeNum),
              armyType: String((jt && jt.armyTypeNum === null) || jt === null ? '' : jt.armyTypeNum)
            });
          }
        } catch (eRow) { warnSwallowed('52-session-join/bumpReason', eRow); }
        if (!matchTarget) return;
        // 目标首领 id（seven_capture 的 rallyInfo.defender.metaId）始终解析并写进候选，
        // 只在勾了目标列表（heroFilterOn）时才用来筛；非 seven_capture 目标不解析、不筛。
        var heroTgt = { id: '', via: '', defenderMetaId: '' };
        var isSevenTgt = !!(jt && jt.key === 'seven_capture');
        if (isSevenTgt) {
          try { heroTgt = protoHeroRallyTargetOf(md) || heroTgt; } catch (eHr0) { heroTgt = { id: '', via: '', defenderMetaId: '' }; }
        }
        if (heroFilterOn && isSevenTgt) {
          if (heroTgt.id === '') {
            heroFilterStat.unknown++;
            fstat.notJoinTarget++;
            bumpReason('hero-target-unknown');
            protoSkipOnce(protoUidOf(md), 'hero-target-unknown', { joinTargetKey: 'seven_capture', heroTargetVia: heroTgt.via || '' });
            return;
          }
          if (heroFilterIds.indexOf(String(heroTgt.id)) === -1) {
            heroFilterStat.skipped++;
            fstat.notJoinTarget++;
            bumpReason('hero-target-mismatch');
            // 目标首领（rallyInfo.defender.metaId）不在勾选列表里 → 明确跳过并留痕，不猜。
            protoSkipOnce(protoUidOf(md), 'hero-target-mismatch', {
              joinTargetKey: 'seven_capture',
              heroTargetIdMask: protoMaskId(String(heroTgt.id || '')),
              heroTargetVia: String(heroTgt.via || ''),
              heroTargetCount: heroFilterIds.length
            });
            return;
          }
          heroFilterStat.matched++;
        }
        var cj = null;
        try { cj = protoCanJoinDetail(md); } catch (e4) { cj = { canJoin: false, reason: 'error' }; }
        var joinable = !!(cj && cj.canJoin);
        if (!joinable) {
          fstat.rejected++;
          bumpReason('canJoin:' + String((cj && cj.reason) || 'unknown'));
        } else fstat.joinable++;
        try {
          var lastRow = frows[frows.length - 1];
          if (lastRow && lastRow.uidMask === protoMaskId((md.uid !== undefined && md.uid !== null) ? String(md.uid.valueOf ? md.uid.valueOf() : md.uid) : '') && lastRow.canJoin === null) {
            lastRow.canJoin = joinable;
            lastRow.canJoinReason = String((cj && cj.reason) || '');
          }
        } catch (eRow2) { warnSwallowed('52-session-join/bumpReason', eRow2); }
        if (!joinable) return;
        var farInfo = null;
        try { farInfo = joinTooFarAwayOf(md); } catch (eFar) { farInfo = null; }
        var ri = md.rallyInfo && typeof md.rallyInfo === 'object' ? md.rallyInfo : {};
        var attacker = (ri.attacker && typeof ri.attacker === 'object') ? ri.attacker : {};
        var roleIdRaw = (attacker.roleId !== undefined && attacker.roleId !== null) ? String(attacker.roleId.valueOf ? attacker.roleId.valueOf() : attacker.roleId) : '';
        var nick = '';
        try {
          nick = String(attacker.name || attacker.roleName || attacker.nickName || '');
        } catch (e5) { nick = ''; }
        var nameHit = false;   // 白名单（按昵称匹配）已移除：始终 false
        var followSources = [];
        var layer = 2;
        try {
          // 加星/关注只用于 吕布集结（joinTargetKey === 'lvbu'）；普通集结（山贼营寨/英雄集结/煮酒）
          // 不使用加星/关注匹配，也不因此提优先级。
          if (String((jt && jt.key) || '') === 'lvbu') {
            var uHit = union && roleIdRaw ? union.byId[String(roleIdRaw)] : null;
            if (uHit) {
              if (uHit.sources.starLive) followSources.push('starLive');
              if (uHit.sources.starStorage) followSources.push('starStorage');
            }
            var collectT = protoNum(md.collectTime);
            if (collectT !== null && collectT > 0 && followSources.indexOf('starLive') === -1) followSources.unshift('starLive');
            if (followSources.length > 0) layer = 0;
          }
        } catch (e7) { followSources = []; layer = 2; }
        var followHit = followSources.length > 0;
        var remainSec = protoRemainSecOf(md);
        // 官方加入集结时到达时间取 massData.arriveTime（BUILDING/ATTACKING 为 -1 时回落 endTime）；
        // 与 SanYing 活动结束时间一起挂到候选上，供 LvBu 自动参与过滤。
        var arriveTimeRaw = protoNum(md.arriveTime);
        var endTimeRaw = protoNum(md.endTime);
        var arriveAt = (arriveTimeRaw !== null && arriveTimeRaw > 0) ? arriveTimeRaw : endTimeRaw;
        var inWindow = true;
        if (remainSec !== null) {
          var maxB = (maxRemain === null || maxRemain === undefined) ? Infinity : maxRemain;
          inWindow = (remainSec >= minRemain && remainSec <= maxB);
        }
        var bonus = null;
        var bonusOk = true;
        try {
          var rd = md.recommendData;
          if (rd && typeof rd === 'object') {
            var bv = protoNum(rd.bonusPercent !== undefined ? rd.bonusPercent : (rd.bonus !== undefined ? rd.bonus : rd.addPercent));
            if (bv !== null) bonus = bv;
          }
        } catch (e6) { bonus = null; }
        if (minBonus !== null && bonus !== null && bonus < minBonus) bonusOk = false;
        if (minBonus !== null && bonus === null) bonusOk = true;
        var armyArr = Array.isArray(ri.rallyArmy) ? ri.rallyArmy : [];
        var maxNum = protoNum(ri.maxRallyNum);
        var slotsFull = (maxNum !== null && armyArr.length >= maxNum);
        var carried = protoNum(md.carry);
        var maxRallySoldierNum = protoNum(ri.maxRallySoldierNum);
        var leftSoldier = (maxRallySoldierNum === null) ? null : Math.max(0, maxRallySoldierNum - (carried === null ? 0 : carried));
        var canArrive = (remainSec === null) ? true : (remainSec >= minRemain);
        out.push({
          uid: (md.uid !== undefined && md.uid !== null) ? String(md.uid.valueOf ? md.uid.valueOf() : md.uid) : '',
          _md: md,
          initiator: nick ? truncText(nick, 80) : '',
          initiatorRoleIdRaw: roleIdRaw,
          initiatorRoleMask: protoMaskId(roleIdRaw),
          nameHit: nameHit,
          followHit: followHit,
          followSources: followSources.slice(),
          layer: layer,
          isLvBuVia: String((cls && cls.via) || ''),
          joinTargetKey: String((jt && jt.key) || ''),
          joinTargetVia: String((jt && jt.via) || ''),
          joinCard: (String((jt && jt.key) || '') === 'lvbu') ? 'lvbu' : 'normal',
          targetHeroId: String(heroTgt.id || ''),
          targetHeroVia: String(heroTgt.via || ''),
          joinTargetMatchedKeys: (jt && Array.isArray(jt.matchedKeys)) ? jt.matchedKeys.slice() : [],
          canJoinReason: String((cj && cj.reason) || ''),
          nodeTypeNum: cls ? cls.nodeTypeNum : protoNum(md.nodeType),
          armyTypeNum: cls ? cls.armyTypeNum : protoNum(md.armyType),
          nodeTypeName: (cls && cls.nodeTypeName) || '',
          armyTypeName: (cls && cls.armyTypeName) || '',
          remainSec: remainSec,
          arriveTimeRaw: arriveTimeRaw,
          endTimeRaw: endTimeRaw,
          arriveAt: arriveAt,
          lvbuActivityEndAt: lvbuActivityEndAt,
          inWindow: inWindow,
          bonus: bonus,
          bonusOk: bonusOk,
          slotsFull: slotsFull,
          carried: carried,
          maxRallyNum: maxNum,
          maxRallySoldierNum: maxRallySoldierNum,
          leftSoldier: leftSoldier,
          selfJoin: (md.selfJoin === true),
          tooFarAway: farInfo ? farInfo.tooFar : null,
          joinDistance: farInfo ? farInfo.distance : null,
          source: 'massDatas',
          path: 'massDatas',
          slots: (maxNum !== null) ? { used: armyArr.length, total: maxNum } : null,
          buttons: [],
          priority: (layer === 0 || layer === 1),
          canArrive: canArrive,
          _node: null
        });
      });
      try {
        var fSig = [fstat.total, fstat.lvBu, fstat.joinable, out.length, JSON.stringify(freasons)].join(';');
        var fNow = Date.now();
        if (fSig !== protoFilterState.sig || (fNow - (protoFilterState.at || 0)) >= 30000) {
          protoFilterState.sig = fSig;
          protoFilterState.at = fNow;
          var reasonList = Object.keys(freasons).slice(0, 12).map(function (k) { return k + '=' + freasons[k]; });
          var fF = {
            total: fstat.total,
            lvBuCount: fstat.lvBu,
            lvBuByFlag: fstat.lvBuByFlag,
            lvBuByNodeType: fstat.lvBuByNodeType,
            lvBuByArmyType: fstat.lvBuByArmyType,
            notLvBuCount: fstat.notLvBu,
            joinableCount: fstat.joinable,
            rejectedCount: fstat.rejected,
            candidateCount: out.length,
            effectiveTargetTypes: tgtList.slice(),
            heroFilter: heroFilterStat,
            reasons: reasonList,
            sample: frows.slice(0, 6),
            cameraMoved: false
          };
          if (fstat.lvBu > 0) Logger.info('rally/proto-filter', 'lvbu filter summary', fF);
          else Logger.debug('rally/proto-filter', 'lvbu filter summary', fF);
        }
      } catch (eFLog) { warnSwallowed('52-session-join/bumpReason', eFLog); }
      var _pickAvailTotal = 0;
      try {
        var _pjAvail = rcfg && rcfg.protocolJoin ? rcfg.protocolJoin : normalizeProtocolJoin(null, null);
        var _pick0 = rallyPickPresetOf(_pjAvail, null, {
          skipBusy: true,
          dynamicFill: (_pjAvail && _pjAvail.fillRemainingSlots !== false)
        });
        if (_pick0 && _pick0.plan) _pickAvailTotal = (typeof _pick0.plan.sendTotal === 'number') ? _pick0.plan.sendTotal : 0;
      } catch (ePickAvail) { _pickAvailTotal = 0; }
      out.forEach(function (oc) { oc.availSendTotal = _pickAvailTotal; });
      // 吕布集结动态选目标：加星/关注仍优先；剩余候选按「可到达 → 目标还能接收的兵 >= 我方本次可派出兵
      // → 加成最高」筛出第一个可用目标，加成相同不再比较空位/时间/uid。其他目标保持原排序。
      // 混合列表：吕布候选先过容量门槛再比加成，同层同加成时吕布在前；非吕布之间保持原排序。
      out.sort(function (a, b) {
        var la = (typeof a.layer === 'number' ? a.layer : 2);
        var lb = (typeof b.layer === 'number' ? b.layer : 2);
        if (la !== lb) return la - lb;
        if (!!a.canArrive !== !!b.canArrive) return a.canArrive ? -1 : 1;
        var aLv = protoJoinCardOf(a) === 'lvbu';
        var bLv = protoJoinCardOf(b) === 'lvbu';
        var okA = !aLv || (typeof a.leftSoldier === 'number' && isFinite(a.leftSoldier) && a.leftSoldier >= (a.availSendTotal || 0));
        var okB = !bLv || (typeof b.leftSoldier === 'number' && isFinite(b.leftSoldier) && b.leftSoldier >= (b.availSendTotal || 0));
        if (okA !== okB) return okA ? -1 : 1;
        var ab = (typeof a.bonus === 'number' && isFinite(a.bonus)) ? a.bonus : -1;
        var bb = (typeof b.bonus === 'number' && isFinite(b.bonus)) ? b.bonus : -1;
        if (bb !== ab) return bb - ab;
        if (aLv !== bLv) return aLv ? -1 : 1;
        if (aLv) return 0;
        var asa = (typeof a.availSendTotal === 'number' && isFinite(a.availSendTotal)) ? a.availSendTotal : 0;
        var asb = (typeof b.availSendTotal === 'number' && isFinite(b.availSendTotal)) ? b.availSendTotal : 0;
        if (asb !== asa) return asb - asa;
        var ra = a.slots ? (a.slots.total - a.slots.used) : -1;
        var rb = b.slots ? (b.slots.total - b.slots.used) : -1;
        if (rb !== ra) return rb - ra;
        var ta = (typeof a.remainSec === 'number' && isFinite(a.remainSec)) ? a.remainSec : -1;
        var tb = (typeof b.remainSec === 'number' && isFinite(b.remainSec)) ? b.remainSec : -1;
        if (tb !== ta) return tb - ta;
        var ua = String(a.uid || ''); var ub = String(b.uid || '');
        return ua < ub ? -1 : (ua > ub ? 1 : 0);
      });
      return out;
    }

    var CAND_CACHE_TTL_MS = 120;
    var _candCache = { at: 0, ref: null, sig: '', rev: -1, profileId: '', tgtKey: '', list: null };
    function protoUidSigOf(list) {
      var n = (list && list.length) ? list.length : 0;
      if (n === 0) return '0';
      var pick = function (md) {
        try {
          if (!md || typeof md !== 'object') return '';
          var u = md.uid;
          return (u === null || u === undefined) ? '' : String(u.valueOf ? u.valueOf() : u);
        } catch (e0) { return ''; }
      };
      return n + ':' + pick(list[0]) + ':' + pick(list[n - 1]);
    }
    function protoCandidatesCached(proxyOpt, rcfg) {
      var proxy = proxyOpt || null;
      var list = [];
      try { list = (proxy && Array.isArray(proxy.massDatas)) ? proxy.massDatas : []; } catch (e0) { list = []; }
      var rev = cfgRevNow();
      var profId = runtime.currentProfileId ? String(runtime.currentProfileId) : '';
      var tgtKey = '';
      try { tgtKey = protoEffectiveTargetTypesNow(rcfg).join(','); } catch (e1) { tgtKey = ''; }
      var sig = protoUidSigOf(list);
      var nowMs = Date.now();
      // 缓存 TTL 只用配置的固定轮询值：别调 rallyPollMsOf（它经 rallyAutoPollMsOf 又调 protoCandidatesCached，
      // 形成无限互递归，真机表现为栈溢出被吞成 via:'error'）。
      var ttlNow = CAND_CACHE_TTL_MS;
      try {
        var ovPoll = (rcfg && rcfg.manualOverride && typeof rcfg.manualOverride === 'object') ? rcfg.manualOverride : {};
        if (ovPoll.pollMs && typeof rcfg.pollMs === 'number' && isFinite(rcfg.pollMs)) {
          var pollNow = Math.round(rcfg.pollMs);
          if (pollNow > ttlNow) ttlNow = Math.min(3000, pollNow);
        }
      } catch (ePoll) { warnSwallowed('52-session-join/protoCandidatesCached', ePoll); }
      if (_candCache.list && _candCache.ref === list && _candCache.sig === sig && _candCache.rev === rev
        && _candCache.profileId === profId && _candCache.tgtKey === tgtKey
        && (nowMs - _candCache.at) <= ttlNow) {
        perfBump('candidateCacheHits');
        return _candCache.list;
      }
      var fresh = protoCandidatesFromProxy(proxy, rcfg) || [];
      _candCache = { at: nowMs, ref: list, sig: sig, rev: rev, profileId: profId, tgtKey: tgtKey, list: fresh };
      return fresh;
    }

    // ── 加入集结的官方口径（analysis/decoded/scripts.js setCityGoMsg + onClickJoin → showGoBattleView）
    //   setoutType = PsArmyType.JOIN（GVG 地图 PsArmyType.GVG_JOIN）
    //   nodeType   = PsMapNodeType.CITY
    //   x / y      = rallyInfo.attacker.x / .y（发起者坐标；attacker 缺失才回退 defender）
    //   rallyId    = Int64(mass.uid)，timeMetaId = m_massConfigId.toString() → '-1'
    //   heroes/soldiers/isTrusteeship=false/serverType/enableRallyRecommend=false
    // 不再把 md.armyType（19/77/40/90）当 setoutType 发出去：那种包服务端不接受
    // （日志里一直 awaiting confirm、队列 used 仍是 0，等于没加入）。
    var PROTO_SETOUT_JOIN_FALLBACK = 11;
    var PROTO_SETOUT_GVG_JOIN_FALLBACK = 55;
    var PROTO_SETOUT_NAME_BY_NUM = { 11: 'JOIN', 55: 'GVG_JOIN' };
    var PROTO_JOIN_TIME_META_ID = '-1';
    function protoSetoutTypeNameOf(v) {
      var n = protoNum(v);
      if (n === null) return '';
      if (hasOwnOf(PROTO_SETOUT_NAME_BY_NUM, n)) return PROTO_SETOUT_NAME_BY_NUM[n];
      try {
        var sg0 = protoSg();
        var nm = protoEnumNameOf(sg0 && sg0.PsArmyType, n);
        if (nm) return nm;
      } catch (e0) { warnSwallowed('52-session-join/protoSetoutTypeNameOf', e0); }
      return String(n);
    }
    function protoIsGvgMap() {
      try {
        var win = logicWinOf();
        var cc = win && win.cc ? win.cc : null;
        var scn = (cc && cc.director && typeof cc.director.getScene === 'function') ? cc.director.getScene() : null;
        return !!(scn && String(scn.name || '') === 'slg_worldmap_gvg');
      } catch (e0) { return false; }
    }
    // 加入集结的 setoutType：恒为 JOIN（GVG 地图 GVG_JOIN）。md 只保留在签名里（旧调用方兼容），
    // 绝不再用 md.armyType 当 setoutType —— 那是「发起」的类型，不是「加入」的类型。
    function protoJoinSetoutTypeOf(md) {
      void md;
      var sg = protoSg();
      if (protoIsGvgMap()) {
        try {
          if (sg && sg.PsArmyType && sg.PsArmyType.GVG_JOIN !== undefined && sg.PsArmyType.GVG_JOIN !== null) {
            protoJoinSetoutTypeOf._via = 'PsArmyType.GVG_JOIN';
            return sg.PsArmyType.GVG_JOIN;
          }
        } catch (e1) { warnSwallowed('52-session-join/protoJoinSetoutTypeOf', e1); }
        protoJoinSetoutTypeOf._via = 'gvg-fallback-GVG_JOIN';
        return PROTO_SETOUT_GVG_JOIN_FALLBACK;
      }
      try {
        if (sg && sg.PsArmyType && sg.PsArmyType.JOIN !== undefined && sg.PsArmyType.JOIN !== null) {
          protoJoinSetoutTypeOf._via = 'PsArmyType.JOIN';
          return sg.PsArmyType.JOIN;
        }
      } catch (e2) { warnSwallowed('52-session-join/protoJoinSetoutTypeOf', e2); }
      protoJoinSetoutTypeOf._via = 'static-fallback-11';
      return PROTO_SETOUT_JOIN_FALLBACK;
    }
    function protoSetoutTypeOf(md) {
      var v = protoJoinSetoutTypeOf(md);
      protoSetoutTypeOf._via = protoJoinSetoutTypeOf._via;
      return v;
    }
    // 加入集结的锚点坐标：优先 rallyInfo.attacker.x/y（官方 gridX/gridY），
    // attacker 缺失（或某轴缺值）才按轴回退 rallyInfo.defender。两者都缺才 no-coords。
    function protoJoinAnchorOf(ri) {
      var out = { x: null, y: null, via: 'none', attackerX: null, attackerY: null, defenderX: null, defenderY: null };
      var src = (ri && typeof ri === 'object') ? ri : {};
      var a = (src.attacker && typeof src.attacker === 'object') ? src.attacker : {};
      var d = (src.defender && typeof src.defender === 'object') ? src.defender : {};
      var ax = protoNum(a.x); if (ax === null) ax = protoNum(a.gridX);
      var ay = protoNum(a.y); if (ay === null) ay = protoNum(a.gridY);
      var dxm = protoNum(d.x); if (dxm === null) dxm = protoNum(d.gridX);
      var dym = protoNum(d.y); if (dym === null) dym = protoNum(d.gridY);
      out.attackerX = ax; out.attackerY = ay; out.defenderX = dxm; out.defenderY = dym;
      var px = (ax !== null) ? ax : dxm;
      var py = (ay !== null) ? ay : dym;
      if (px === null || py === null) { out.via = 'none'; return out; }
      out.x = px; out.y = py;
      out.via = (ax !== null && ay !== null) ? 'rallyInfo.attacker' : 'rallyInfo.attacker+defender-fallback';
      return out;
    }
    // 加入集结的 nodeType：恒为 PsMapNodeType.CITY（不取 md.nodeType；那是目标节点类型，只用于日志）。
    function protoJoinNodeTypeOf() {
      var n = null;
      try {
        var sg0 = protoSg();
        n = protoEnumNumOf(sg0 && sg0.PsMapNodeType, 'CITY');
      } catch (e0) { n = null; }
      if (n !== null && isFinite(n) && n > 0) return { value: n, via: 'PsMapNodeType.CITY' };
      return { value: 1, via: 'static-fallback-1' };
    }
    function protoWouldSendProbeOf(proxy, lvbuCount) {
      var out = { wouldSend: false, wouldSendCount: 0, usableCount: 0, blocked: '', queueUsed: null, queueLimit: null, queueRemain: null, candidateCount: 0 };
      try {
        var prof = profile();
        if (prof && prof.masterEnabled === false) { out.blocked = 'master-disabled'; return out; }
        var rcfg = rallyCfgOf(prof);
        var pj = rcfg.protocolJoin || normalizeProtocolJoin(null, null);
        var tgtWould = protoEffectiveTargetTypesOf(rcfg);
        out.targetTypes = tgtWould.slice();
        if (tgtWould.length === 0) { out.blocked = 'no-target-type'; return out; }
        var q = null;
        try { q = rallyMarchQueueOf(); } catch (eQ) { q = null; }
        out.queueUsed = q ? q.used : null;
        out.queueLimit = q ? q.limit : null;
        out.queueRemain = q ? q.remain : null;
        if (!q || q.used === null || q.limit === null) { out.blocked = 'march-queue-unknown'; return out; }
        if (q.remain !== null && q.remain <= 0) { out.blocked = 'march-queue-full'; return out; }
        var cands = protoCandidatesFromProxy(proxy, rcfg) || [];
        out.candidateCount = cands.length;
        var usable = 0;
        cands.forEach(function (c0) {
          if (!c0 || !c0.uid) return;
          if (runtime.rallyProtoSeen && runtime.rallyProtoSeen[c0.uid]) return;
          if (c0.slotsFull) return;
          if (c0.inWindow === false) return;
          if (c0.bonusOk === false) return;
          usable++;
        });
        out.usableCount = usable;
        var remain = (q.remain === null || q.remain === undefined) ? usable : q.remain;
        out.wouldSendCount = Math.max(0, Math.min(usable, remain));
        out.wouldSend = out.wouldSendCount > 0;
        if (!out.wouldSend) out.blocked = ((lvbuCount && lvbuCount > 0) ? 'no-usable-candidate' : 'no-lvbu-entry');
      } catch (eAll) { out.blocked = 'error'; }
      return out;
    }

    var _officialAutoProbeLastAt = 0;
    var OFFICIAL_AUTO_PROBE_MIN_GAP_MS = 10000;
    function protoEpochMsOf(v) {
      var n = protoNum(v);
      if (n === null) return null;
      if (n > 0 && n < 100000000000) return n * 1000;
      return n;
    }
    // 官方自动加集结（系统自带）armyType 数值 → 官方三类文案；未识别的保留 num（label 留空）
    var OFFICIAL_AUTO_TYPE_KIND = { '19': '山贼营寨', '81': '山贼营寨', '90': 'current-seacon-hero', '40': '煮酒模式' };
    var OFFICIAL_AUTO_TYPE_GROUP = { '19': 'alliance_camp', '81': 'alliance_camp', '90': 'hero_rally', '40': 'zhujiu' };
    function officialAutoTypesOf(list, bossName) {
      var out = [];
      if (!list || typeof list.length !== 'number') return out;
      for (var i = 0; i < list.length; i++) {
        var n = protoNum(list[i]);
        if (n === null) continue;
        var key = String(n);
        var item = { num: n, group: '', kind: '', label: '' };
        if (hasOwnOf(OFFICIAL_AUTO_TYPE_KIND, key)) {
          item.kind = OFFICIAL_AUTO_TYPE_KIND[key];
          item.group = OFFICIAL_AUTO_TYPE_GROUP[key];
          item.label = (key === '90' && bossName) ? (OFFICIAL_AUTO_TYPE_KIND[key] + '(' + bossName + ')') : OFFICIAL_AUTO_TYPE_KIND[key];
        }
        out.push(item);
      }
      return out;
    }
    // 依次在 [autoRallyDetail, autoRallyInfo, proxy] 上读第一个可解析的字段（只读，不调用方法）
    function officialFieldReadOf(sources, keys, parseFn) {
      for (var i = 0; i < sources.length; i++) {
        var s = sources[i];
        if (!s || !s.obj) continue;
        for (var k = 0; k < keys.length; k++) {
          var raw = null;
          try { raw = s.obj[keys[k]]; } catch (e0) { raw = null; }
          if (raw === null || raw === undefined) continue;
          if (typeof raw === 'function') continue;
          var v = null;
          try { v = parseFn(raw); } catch (e1) { v = null; }
          if (v !== null && v !== undefined) return { value: v, via: String(s.name || '') + '.' + keys[k] };
        }
      }
      return { value: null, via: '' };
    }
    // 官方每日奖励上限：Setting.GetValue('RallyRewardLimitation1', StrToType.Number)（读不到给 null，不猜）
    function officialWorldBossRewardLimitTop() {
      var out = { value: null, via: '' };
      try {
        var numType = 1;
        try {
          var winL = logicWinOf();
          var stHint = ['chunks:///_virtual/str_utils.ts', 'str_utils.ts', 'str_utils'];
          var stExp = null;
          try { stExp = sysExportOfTop(winL, 'StrToType', stHint); } catch (eSt0) { stExp = null; }
          if (!stExp) {
            try { var stE1 = antiqueExportOf('StrToType', stHint); stExp = (stE1 && stE1.found) ? stE1.value : null; } catch (eSt1) { stExp = null; }
          }
          var stNum = topNumOf(safeFieldOf(stExp, 'Number'));
          if (stNum !== null) numType = stNum;
        } catch (eSt) { warnSwallowed('52-session-join/officialWorldBossRewardLimitTop', eSt); }
        var st = rallySettingConfigTop();
        if (st && st.inst && typeof st.inst.GetValue === 'function') {
          var r1 = null;
          try { r1 = st.inst.GetValue('RallyRewardLimitation1', numType); } catch (eG0) { r1 = null; }
          var n1 = protoNum(r1);
          if (n1 === null) {
            try { n1 = protoNum(st.inst.GetValue('RallyRewardLimitation1', 0)); } catch (eG1) { n1 = null; }
            if (n1 !== null) { out.value = n1; out.via = (st.via || 'Setting') + '.GetValue(RallyRewardLimitation1:raw)'; return out; }
          }
          if (n1 !== null) { out.value = n1; out.via = (st.via || 'Setting') + '.GetValue(RallyRewardLimitation1)'; return out; }
        }
      } catch (eAll) { warnSwallowed('52-session-join/officialWorldBossRewardLimitTop', eAll); }
      return out;
    }
    // 煮酒模式每日奖励上限：ActivityZhuJiuData.Ins.getWhispererSettingCfgByKey('dailyJoinRallyRewardLimit')
    function officialZhujiuRewardLimitTop() {
      var out = { value: null, via: '' };
      try {
        var winZ = logicWinOf();
        var inst = zhuJiuInstTop(winZ);
        var o = inst && inst.inst ? inst.inst : null;
        if (!o) return out;
        var fn = sysFieldOf(o, 'getWhispererSettingCfgByKey');
        if (typeof fn === 'function') {
          var r = null;
          try { r = fn.call(o, 'dailyJoinRallyRewardLimit'); } catch (eF) { r = null; }
          var n = protoNum(r);
          if (n !== null) { out.value = n; out.via = (inst.via || 'ActivityZhuJiuData') + ".getWhispererSettingCfgByKey('dailyJoinRallyRewardLimit')"; return out; }
        }
        var raw = sysFieldOf(o, 'dailyJoinRallyRewardLimit');
        var n2 = protoNum(raw);
        if (n2 !== null) { out.value = n2; out.via = (inst.via || 'ActivityZhuJiuData') + '.dailyJoinRallyRewardLimit'; }
      } catch (eAll) { warnSwallowed('52-session-join/officialZhujiuRewardLimitTop', eAll); }
      return out;
    }
    // 只读读取（不写日志、不占 10s 节流窗口）：UI 只读提示与探针共用同一份读取逻辑。
    function protoOfficialAutoRead(reason) {
      var out = {
        ok: false, reason: String(reason || ''),
        proxyFound: false, infoPresent: false, detailPresent: false,
        isOpenAutoJoin: null, isOpenAutoJoinVia: '',
        officialAutoOpen: null, officialAutoOpenVia: '',
        officialAutoOpenFn: null, officialAutoOpenFnVia: '',
        enableAutoRally: null, useSelfDefine: null, disableOfflineAutoRally: null,
        armyType: null, armyTypeVia: '', officialTypes: [],
        currentBossName: '', currentBossNameVia: '',
        zhujiuActive: null, zhujiuActiveVia: '',
        autoRallyOrder: null,
        officialDetailOrder: null,
        officialDetailReceived: false,
        dailyJoinRallyWorldBossRewardTimes: null,
        dailyJoinRallySevenCaptureRewardTimes: null,
        dailyJoinRallyZhujiuRewardTimes: null,
        worldBossRewardLimit: null, worldBossRewardLimitVia: '',
        zhujiuRewardLimit: null, zhujiuRewardLimitVia: '',
        autoRallyEndTime: null, autoRallyEndTimeMs: null, endTimeVia: '',
        officialAutoRemainSec: null, officialAutoExpired: null,
        serverNow: null,
        heroInfoPresent: false, heroInfoCount: null, heroInfoMasked: [],
        soldierMapPresent: false,
        readOnly: true, sent: false,
        logged: false, throttled: false, at: Date.now()
      };
      var proxy = null;
      try { proxy = protoProxy(); } catch (e0) { proxy = null; }
      out.proxyFound = !!proxy;
      var info = null;
      var detail = null;
      try { info = (proxy && proxy.autoRallyInfo && typeof proxy.autoRallyInfo === 'object') ? proxy.autoRallyInfo : null; } catch (e1) { info = null; }
      try { detail = (proxy && proxy.autoRallyDetail && typeof proxy.autoRallyDetail === 'object') ? proxy.autoRallyDetail : null; } catch (e2) { detail = null; }
      out.infoPresent = !!info;
      out.detailPresent = !!detail;
      var sources = [['autoRallyDetail', detail], ['autoRallyInfo', info]];
      for (var si = 0; si < sources.length && out.isOpenAutoJoin === null; si++) {
        var sName = sources[si][0];
        var sObj = sources[si][1];
        if (!sObj) continue;
        var io = sObj.isOpenAutoJoin;
        if (typeof io === 'boolean') { out.isOpenAutoJoin = io; out.isOpenAutoJoinVia = sName + '.isOpenAutoJoin'; }
        else if (typeof io === 'number' && isFinite(io)) { out.isOpenAutoJoin = (io !== 0); out.isOpenAutoJoinVia = sName + '.isOpenAutoJoin:num'; }
        else if (typeof io === 'string' && io !== '') {
          out.isOpenAutoJoin = !(io === '0' || /^false$/i.test(io));
          out.isOpenAutoJoinVia = sName + '.isOpenAutoJoin:str';
        }
      }
      var endFields = ['autoRallyEndTime', 'autoRallyEndTimeSec', 'endTime'];
      for (var si2 = 0; si2 < sources.length && out.autoRallyEndTime === null; si2++) {
        var sObj2 = sources[si2][1];
        if (!sObj2) continue;
        for (var fi = 0; fi < endFields.length; fi++) {
          var ev = protoNum(sObj2[endFields[fi]]);
          if (ev !== null) {
            out.autoRallyEndTime = ev;
            out.endTimeVia = sources[si2][0] + '.' + endFields[fi];
            break;
          }
        }
      }
      var endMs = protoEpochMsOf(out.autoRallyEndTime);
      out.autoRallyEndTimeMs = endMs;
      var nowS = null;
      try { nowS = protoServerNow(); } catch (e3) { nowS = null; }
      out.serverNow = nowS;
      if (endMs !== null && endMs > 0 && nowS !== null) {
        var remain = Math.round((endMs - nowS) / 1000);
        out.officialAutoRemainSec = remain;
        out.officialAutoExpired = (remain <= 0);
      } else if (endMs !== null && endMs <= 0) {
        out.officialAutoRemainSec = null;
        out.officialAutoExpired = true;
      } else if (endMs !== null) {
        out.officialAutoRemainSec = null;
        out.officialAutoExpired = null;
      }
      try {
        var rawH = info ? info.heroInfo : null;
        if (rawH !== null && rawH !== undefined) {
          out.heroInfoPresent = true;
          var hIds = [];
          try { hIds = (protoTeamHeroEntries(proxy) || {}).heroIds || []; } catch (eH2) { hIds = []; }
          if (hIds.length > 0) out.heroInfoCount = hIds.length;
          else if (Array.isArray(rawH)) out.heroInfoCount = rawH.length;
          else if (typeof rawH === 'object') out.heroInfoCount = Object.keys(rawH).length;
          else out.heroInfoCount = null;
          out.heroInfoMasked = hIds.slice(0, 10).map(function (x) { return protoMaskId(x); });
        }
        out.soldierMapPresent = !!(info && info.soldierMap !== null && info.soldierMap !== undefined);
      } catch (eH) { warnSwallowed('52-session-join/protoOfficialAutoRead', eH); }
      // ---- 官方自动加集结（系统自带）只读字段扩展 ----
      // 只读 proxy 上缓存的数据 + 只读配置/活动单例；不发送 CgAutoRallyInfo / CgAutoRallyDetail。
      try {
        var offSrc = [
          { name: 'autoRallyDetail', obj: detail },
          { name: 'autoRallyInfo', obj: info },
          { name: 'proxy', obj: proxy }
        ];
        // 开启状态：先读字段 isOpenAutoJoin（上面已算）/ enableAutoRally，再尝试只读调用 proxy.isOpenAutoJoin()
        out.officialAutoOpen = out.isOpenAutoJoin;
        out.officialAutoOpenVia = out.isOpenAutoJoinVia;
        var enAR = officialFieldReadOf(offSrc, ['enableAutoRally'], function (v) { return sysBoolOf(v); });
        out.enableAutoRally = enAR.value;
        if (out.officialAutoOpen === null && enAR.value !== null) {
          out.officialAutoOpen = enAR.value;
          out.officialAutoOpenVia = enAR.via;
        }
        try {
          if (proxy && typeof proxy.isOpenAutoJoin === 'function') {
            var fnOpen = null;
            try { fnOpen = sysBoolOf(proxy.isOpenAutoJoin()); } catch (eFn) { fnOpen = null; }
            if (fnOpen !== null) {
              out.officialAutoOpenFn = fnOpen;
              out.officialAutoOpenFnVia = 'proxy.isOpenAutoJoin()';
              if (out.officialAutoOpen === null) {
                out.officialAutoOpen = fnOpen;
                out.officialAutoOpenVia = 'proxy.isOpenAutoJoin()';
              }
            }
          }
        } catch (eFnAll) { warnSwallowed('52-session-join/protoOfficialAutoRead', eFnAll); }
        // 类型开关原始数值 + 官方三类映射
        var armyTypeRaw = null;
        var armyTypeVia = '';
        for (var ati = 0; ati < offSrc.length && armyTypeRaw === null; ati++) {
          var atObj = offSrc[ati].obj;
          if (!atObj) continue;
          var atV = null;
          try { atV = atObj.armyType; } catch (eAt) { atV = null; }
          if (!atV || typeof atV.length !== 'number' || typeof atV === 'function') continue;
          var nums = [];
          for (var ani = 0; ani < atV.length; ani++) {
            var nn = protoNum(atV[ani]);
            if (nn !== null) nums.push(nn);
          }
          armyTypeRaw = nums;
          armyTypeVia = offSrc[ati].name + '.armyType';
        }
        out.armyType = armyTypeRaw;
        out.armyTypeVia = armyTypeVia;
        var winOff = null;
        try { winOff = logicWinOf(); } catch (eWinOff) { winOff = null; }
        try {
          var bossOff = mengHuoBossNameTop(winOff);
          if (bossOff && bossOff.name) { out.currentBossName = bossOff.name; out.currentBossNameVia = bossOff.via || ''; }
        } catch (eBossOff) { warnSwallowed('52-session-join/protoOfficialAutoRead', eBossOff); }
        out.officialTypes = officialAutoTypesOf(out.armyType, out.currentBossName);
        var selfDef = officialFieldReadOf(offSrc, ['useSelfDefine'], function (v) { return sysBoolOf(v); });
        out.useSelfDefine = selfDef.value;
        var offJoin = officialFieldReadOf(offSrc, ['disableOfflineAutoRally'], function (v) { return sysBoolOf(v); });
        out.disableOfflineAutoRally = offJoin.value;
        // 煮酒活动是否开启（ActivityZhuJiuData.Ins.isInActTime，读不到 null）
        try {
          var zjOff = zhuJiuActiveTop(winOff);
          if (zjOff) { out.zhujiuActive = zjOff.active; out.zhujiuActiveVia = zjOff.via || ''; }
        } catch (eZjOff) { warnSwallowed('52-session-join/protoOfficialAutoRead', eZjOff); }
        // GcAutoRallyDetail：今日已加入次数与当前顺位
        var orderOff = officialFieldReadOf(offSrc, ['order'], function (v) { return protoNum(v); });
        out.autoRallyOrder = orderOff.value;
        out.officialDetailOrder = orderOff.value;
        // proxy.init() 的默认 autoRallyDetail.order = -1；收到 GcAutoRallyDetail 后为 order + 1 >= 0。
        out.officialDetailReceived = !!(detail && (out.officialDetailOrder === null || out.officialDetailOrder >= 0));
        var wbTimes = officialFieldReadOf(offSrc, ['dailyJoinRallyWorldBossRewardTimes'], function (v) { return protoNum(v); });
        out.dailyJoinRallyWorldBossRewardTimes = wbTimes.value;
        var scTimes = officialFieldReadOf(offSrc, ['dailyJoinRallySevenCaptureRewardTimes'], function (v) { return protoNum(v); });
        out.dailyJoinRallySevenCaptureRewardTimes = scTimes.value;
        var zjTimes = officialFieldReadOf(offSrc, ['dailyJoinRallyZhujiuRewardTimes'], function (v) { return protoNum(v); });
        out.dailyJoinRallyZhujiuRewardTimes = zjTimes.value;
        // 每日上限（世界 boss / 七擒共用 RallyRewardLimitation1；煮酒走 zhujiu_data）
        try {
          var wbLim = officialWorldBossRewardLimitTop();
          if (wbLim && wbLim.value !== null) { out.worldBossRewardLimit = wbLim.value; out.worldBossRewardLimitVia = wbLim.via || ''; }
        } catch (eWbLim) { warnSwallowed('52-session-join/protoOfficialAutoRead', eWbLim); }
        try {
          var zjLim = officialZhujiuRewardLimitTop();
          if (zjLim && zjLim.value !== null) { out.zhujiuRewardLimit = zjLim.value; out.zhujiuRewardLimitVia = zjLim.via || ''; }
        } catch (eZjLim) { warnSwallowed('52-session-join/protoOfficialAutoRead', eZjLim); }
      } catch (eExt) { warnSwallowed('52-session-join/protoOfficialAutoRead', eExt); }
      out.ok = true;
      return out;
    }
    var _officialDetailReqAt = 0;
    var OFFICIAL_DETAIL_REQ_MIN_GAP_MS = 3000;
    function bindAutoDetailReply(msgMgr) {
      try {
        if (!msgMgr) return false;
        if (_autoDetailReplyBound === msgMgr) return true;
        if (typeof msgMgr.regMsgHandler !== 'function') return false;
        var gcKey = msgTypeKeyOf('GcAutoRallyDetail', 6854);
        var cb = function () {
          runtime.rallyDailyOfficial = null;
          runtime.rallyDailyOfficialDetailAt = Date.now();
          var detail = null;
          try { var px = protoProxy(); detail = (px && px.autoRallyDetail && typeof px.autoRallyDetail === 'object') ? px.autoRallyDetail : null; } catch (eD) { detail = null; }
          Logger.info('rally/official-detail-reply', 'official detail received', {
            msgKey: gcKey,
            order: detail ? protoNum(detail.order) : null,
            dailyJoinRallyWorldBossRewardTimes: detail ? protoNum(detail.dailyJoinRallyWorldBossRewardTimes) : null,
            dailyJoinRallySevenCaptureRewardTimes: detail ? protoNum(detail.dailyJoinRallySevenCaptureRewardTimes) : null,
            dailyJoinRallyZhujiuRewardTimes: detail ? protoNum(detail.dailyJoinRallyZhujiuRewardTimes) : null
          });
          try { if (typeof UiPanel !== 'undefined' && UiPanel && typeof UiPanel.refreshSessionStatus === 'function') UiPanel.refreshSessionStatus(); } catch (e1) { }
          try { PanelQueries.renderCandidatesPanel(); } catch (e2) { }
        };
        msgMgr.regMsgHandler(gcKey, cb, null);
        _autoDetailReplyBound = msgMgr;
        Logger.info('rally/official-detail-reply', 'rally detail bound', { msgKey: gcKey, via: 'msgMgr' });
        return true;
      } catch (e) { return false; }
    }

    // 主动请求 CgAutoRallyDetail（6853）让服务端回推 GcAutoRallyDetail（6854）的实际今日次数；
    // 游戏只在登录/切界面推一次，登录后调用一次即可把集结监控的计数刷新成实际值。
    function protoOfficialDetailRefresh(reason) {
      var out = { sent: false, reason: String(reason || ''), msgKey: null, via: 'msgMgr.sendMsg', err: '', retryScheduled: false, at: Date.now() };
      if (runtime.locked) { out.err = 'locked'; return out; }
      var nowMs = Date.now();
      if (nowMs - _officialDetailReqAt < OFFICIAL_DETAIL_REQ_MIN_GAP_MS) { out.err = 'throttled'; return out; }
      _officialDetailReqAt = nowMs;
      try {
        var sg = protoSg();
        var msgMgr = protoMsgMgr();
        if (!sg || typeof sg.CgAutoRallyDetail !== 'function' || !msgMgr || typeof msgMgr.sendMsg !== 'function') {
          out.err = (!sg || typeof sg.CgAutoRallyDetail !== 'function') ? 'no-packet-class' : 'no-msg-mgr';
          // 懒加载类在启动期还没就绪是正常态：只记 DEBUG，并安排一次自动重试（类就绪后即成功）。
          if (logThrottleOk('rally/official-detail:fail|' + out.err, 30000)) {
            Logger.debug('rally/official-detail', 'rally detail not ready', {
              reason: out.reason, err: out.err, sent: false, retryInMs: OFFICIAL_DETAIL_RETRY_MS
            });
          }
          out.retryScheduled = protoOfficialDetailRetryArm(String(out.reason || 'retry'));
          return out;
        }
        bindAutoDetailReply(msgMgr);
        var msgKey = msgTypeKeyOf('CgAutoRallyDetail', 6853);
        out.msgKey = msgKey;
        msgMgr.sendMsg(new sg.CgAutoRallyDetail(), msgKey);
        out.sent = true;
        runtime.rallyDailyOfficial = null;
        if (logThrottleOk('rally/official-detail:sent|' + out.reason, 10000)) {
          Logger.info('rally/official-detail', 'official detail requested', {
            reason: out.reason, msgKey: msgKey, via: out.via, sent: true, readOnly: true
          });
        }
      } catch (e) {
        out.err = truncText(errMsgOf(e), 60);
        if (logThrottleOk('rally/official-detail:err|' + out.err, 30000)) {
          Logger.warn('rally/official-detail', 'detail req failed', {
            reason: out.reason, err: out.err, sent: false
          });
        }
      }
      return out;
    }

    function protoOfficialAutoProbe(reason) {
      var out = protoOfficialAutoRead(reason);
      var nowMs = Date.now();
      if ((nowMs - (_officialAutoProbeLastAt || 0)) >= OFFICIAL_AUTO_PROBE_MIN_GAP_MS) {
        _officialAutoProbeLastAt = nowMs;
        out.logged = true;
        Logger.info('rally/official-auto-probe', 'official auto rally state', {
          reason: out.reason, proxyFound: out.proxyFound,
          officialAutoOpen: out.officialAutoOpen, officialAutoRemainSec: out.officialAutoRemainSec,
          officialTypes: out.officialTypes,
          daily: [out.dailyJoinRallyWorldBossRewardTimes, out.dailyJoinRallySevenCaptureRewardTimes, out.dailyJoinRallyZhujiuRewardTimes],
          readOnly: true, sent: false
        });
      } else {
        out.throttled = true;
      }
      return out;
    }

    function protoDiag(reason) {
      if (runtime.locked) {
        Logger.warn('rally/proto-probe', 'probe skipped: locked', { reason: String(reason || ''), locked: true });
        return { ok: false, locked: true };
      }
      var win = logicWinOf();
      protoExport(win, 'AllianceWarProxy');
      var proxy = protoProxy();
      var sg = protoSg();
      var setoutFound = !!(sg && sg.CgArmySetout);
      var msgMgr = protoMsgMgr();
      var massLen = 0;
      var lvbuCount = 0;
      var candCount = 0;
      try {
        var list = proxy && Array.isArray(proxy.massDatas) ? proxy.massDatas : [];
        massLen = list.length;
        list.forEach(function (md) {
          try {
            var clsD = protoIsLvBuMass(md);
            if (clsD && clsD.isLvBu) lvbuCount++;
          } catch (e) { warnSwallowed('52-session-join/protoDiag', e); }
        });
      } catch (e2) { massLen = 0; lvbuCount = 0; }
      try {
        var rcfgP = rallyCfgOf(null);
        candCount = (protoCandidatesFromProxy(proxy, rcfgP) || []).length;
      } catch (eCandP) { candCount = 0; }
      var info = null;
      try { info = proxy && proxy.autoRallyInfo ? proxy.autoRallyInfo : null; } catch (e3) { info = null; }
      var heroPresent = false;
      var heroLen = 0;
      var soldierPresent = false;
      try {
        if (info) {
          var h = info.heroInfo;
          heroPresent = (h !== null && h !== undefined);
          if (Array.isArray(h)) heroLen = h.length;
          else if (h && typeof h === 'object') heroLen = isMapLike(h) ? mapSizeOf(h) : Object.keys(h).length;
          soldierPresent = (info.soldierMap !== null && info.soldierMap !== undefined);
        }
      } catch (e4) { warnSwallowed('52-session-join/protoDiag', e4); }
      Logger.info('rally/proto-probe', 'protocol reachability', {
        reason: String(reason || ''), proxyFound: !!proxy, massDatasLen: massLen, lvBuCount: lvbuCount,
        candidatesCount: candCount, cgArmySetoutFound: setoutFound, msgMgrFound: !!msgMgr,
        autoHeroPresent: heroPresent, autoHeroLen: heroLen, autoSoldierPresent: soldierPresent
      });
      try { rallyMarchQueueOf(); } catch (eMq) { }
      try {
        var followCnt = 0;
        var pool = proxy && Array.isArray(proxy.massDatas) ? proxy.massDatas : [];
        pool.forEach(function (md2) {
          try { if (md2 && protoNum(md2.collectTime) !== null && protoNum(md2.collectTime) > 0) followCnt++; } catch (eF) { }
        });
        var presetData2 = null;
        try { presetData2 = rallyPresetDataOf(); } catch (eP2) { presetData2 = null; }
        var cacheNow = null;
        try { cacheNow = rallyCacheLoad(); } catch (eC2) { cacheNow = null; }
        var _followBySource = { live: 0, storage: 0 };
        try {
          var _unionD = rallyFollowUnionOf((profile() && profile().rally ? normalizeRally(profile().rally, normalizeRally(null, null)) : normalizeRally(null, null)), proxy);
          if (_unionD && _unionD.byId) {
            Object.keys(_unionD.byId).forEach(function (k) {
              var _src = _unionD.byId[k].sources || {};
              if (_src.starLive) _followBySource.live++;
              if (_src.starStorage) _followBySource.storage++;
            });
          }
        } catch (eFb) { warnSwallowed('52-session-join/protoDiag', eFb); }
        var _presetProbeCls = null;
        try { _presetProbeCls = rallyPresetClassProbe(logicWinOf()); } catch (ePp) { _presetProbeCls = null; }
        var wouldSendInfo = (function () { try { return protoWouldSendProbeOf(proxy, lvbuCount); } catch (eWS) { return { wouldSend: false, wouldSendCount: 0, usableCount: 0, blocked: 'error' }; } })();
        Logger.info('rally/proto-dryrun-probe', 'rally dry-run readiness', {
          reason: String(reason || ''), lvBuCount: lvbuCount, wouldSend: !!wouldSendInfo.wouldSend,
          wouldSendCount: wouldSendInfo.wouldSendCount || 0, usableCount: wouldSendInfo.usableCount || 0,
          wouldSendBlocked: wouldSendInfo.blocked || '', followCount: followCnt, presetDataFound: !!presetData2
        });
      } catch (eDry) { warnSwallowed('52-session-join/protoDiag', eDry); }
      try { protoRallyFieldSnapshot(reason || 'manual-diag'); } catch (eSnap) { }
      return { ok: true, proxy: proxy, massLen: massLen, lvbuCount: lvbuCount, candidatesCount: candCount };
    }

    function protoRefreshHint(source) {
      if (runtime.locked) return '';
      var proxy = protoProxy();
      try { protoOfficialAutoProbe('refresh-hint:' + String(source || '')); } catch (eOffR) { }
      var prof = profile();
      var pj = protoCfgOf(prof);
      var rc = protoReserveCompute(proxy, pj);
      Logger.info('rally/proto-probe', 'reserve hint refreshed', { reason: String(source || ''), reservedMasked: (rc.reservedHeroIds || []).map(function (x) { return protoMaskId(x); }), basis: rc.basis, teamSize: (rc.teamHeroIds || []).length });
      return protoReserveHintText(prof);
    }

    function protoReserveHintText(p) {
      var prof = p || profile();
      var pj = protoCfgOf(prof);
      var key = pj && pj.strongestPresetKey ? String(pj.strongestPresetKey) : '';
      if (!key) return '最强保留：未选（刷新预设后默认 1 号）。';
      return '最强保留：' + key + '（发送时整队跳过）。';
    }

    // 单个协议候选本拍会不会被真的尝试：protoMaybeSend 的 continue 分支与窗口判定共用这一份。
    // 返回 '' = 会尝试；否则是跳过原因（seen / retry-cooldown / outside-window / bonus-not-enough /
    // slots-full / target-capacity-* / daily-limit）。
    function protoCandidateBlockOf(cand, dailyGate, nowMsOpt) {
      if (!cand || !cand.uid) return 'no-uid';
      var nowMs = (typeof nowMsOpt === 'number' && isFinite(nowMsOpt)) ? nowMsOpt : Date.now();
      var uidKey = String(cand.uid);
      if (runtime.rallyProtoSeen && runtime.rallyProtoSeen[uidKey]) return 'seen';
      var retryAt = (runtime.rallyProtoRetryAt && runtime.rallyProtoRetryAt[uidKey]) || 0;
      if (retryAt > nowMs) return 'retry-cooldown';
      if (cand.remainSec !== null && cand.inWindow === false) return 'outside-window';
      if (cand.bonusOk === false) return 'bonus-not-enough';
      if (cand.slotsFull) return 'slots-full';
      if (protoJoinCardOf(cand) === 'lvbu') {
        var lvBlk = lvbuActivityBlockOf({ hasLvbuCandidate: true });
        if (lvBlk !== '') return lvBlk;
        if (typeof cand.arriveAt === 'number' && isFinite(cand.arriveAt)
          && typeof cand.lvbuActivityEndAt === 'number' && isFinite(cand.lvbuActivityEndAt)
          && cand.arriveAt > cand.lvbuActivityEndAt) return 'lvbu-arrival-after-end';
        if (typeof cand.leftSoldier !== 'number' || !isFinite(cand.leftSoldier)) return 'target-capacity-unknown';
        if (cand.leftSoldier < (cand.availSendTotal || 0)) return 'target-capacity-insufficient';
      }
      var group = '';
      try { group = rallyDailyGroupOfCandidate(cand); } catch (eDgC) { group = ''; }
      if (group !== '' && group !== 'lvbu' && dailyGate && typeof dailyGate.blockedOf === 'function' && dailyGate.blockedOf(group)) return 'daily-limit';
      return '';
    }

    function protoSoldierTotal(soldiers) {
      if (!soldiers || typeof soldiers !== 'object') return 0;
      var total = 0;
      try {
        if (isMapLike(soldiers)) {
          soldiers.forEach(function (v) { total += protoNum(v && typeof v === 'object' ? (v.count !== undefined ? v.count : v) : v) || 0; });
          return total;
        }
        Object.keys(soldiers).forEach(function (k) {
          var v = soldiers[k];
          total += protoNum(v && typeof v === 'object' ? (v.count !== undefined ? v.count : v) : v) || 0;
        });
      } catch (e) { return 0; }
      return total;
    }

