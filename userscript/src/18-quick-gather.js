  // 一键采集（quick-gather）：严格按官方 ui_map_search.ts 的流程复刻。
  //
  // 官方流程（analysis/decoded/scripts.js 里 UiMapSearch 的 quick gather 分支）：
  //   checkQuickGatherCondition：已 4 条 GATHER_NEW_RES / 行军队列 >= MAX_ARMY_NUM / 主城兵力全 0 → 结束
  //   quickGatherRes：按 [FOOD,WOOD,WATER,IRON] 轮询，跳过已在采集的同类型资源，发 CgMapSearch(New_Res)
  //   onSearchResult（回包驱动）：记 quickGatherTarget={x,y,nodeId,jumpReady:false} → jumpToMapPos
  //                              → 跳转回调里 0.3s 后 onQuickGatherMapUpdate
  //   onQuickGatherMapUpdate：读 MapGridContent.getGrid(x,y).occupyData，uid===nodeId 才继续；
  //                           CfgNewResRefresh[metaId].type → CfgResInfo[type].resCarry → sendMarchMsg(x,y,resCarry*resReversed)
  //   sendMarchMsg：getDefaultHeroFormation(true,false)、容量 = initialTroopCapacity + getHeroSoldierCapacity(heroes)*(1+RATIO)、
  //                  getSoldierData 按等级汇总、getResCollectDefaultAllocation → getSoldierFormation，
  //                  发 CgArmySetout(GATHER_NEW_RES / NEW_RES / x / y / heroes / soldiers / isTrusteeship=false / serverType)
  //   之后 startQuickGatherTimeout（3s 超时结束本轮），回包 CgArmySetout 到了再 quickGatherRes() 派下一队。
  // 协议发送由 deps 注入（便于测试）；回包归属由 pending 里的 quick 标记决定。
  var QuickGather = (function () {
    var CODES = {
      OK: 'OK',
      E_QUEUE_FULL: 'E_QUEUE_FULL',
      E_QUEUE_UNKNOWN: 'E_QUEUE_UNKNOWN',
      E_NO_SOLDIER: 'E_NO_SOLDIER',
      // 可用武将用完（本轮已派 + 已在行军的都排除后没人可派）→ 本地停止，不发游戏必拒的包。
      E_NO_TEAM: 'E_NO_TEAM',
      E_ALL_GATHERING: 'E_ALL_GATHERING',
      E_PROTO: 'E_PROTO',
      E_NO_TARGET: 'E_NO_TARGET',
      E_NO_CARRY: 'E_NO_CARRY',
      E_TARGET_GONE: 'E_TARGET_GONE',
      E_SETOUT_REJECTED: 'E_SETOUT_REJECTED',
      E_CONFIRM_TIMEOUT: 'E_CONFIRM_TIMEOUT',
      E_LOCKED: 'E_LOCKED'
    };
    var TEXT = {
      E_QUEUE_FULL: '行军队列已满',
      E_QUEUE_UNKNOWN: '无法确认行军队列，已暂停',
      E_NO_SOLDIER: '主城没有可出征兵力',
      E_NO_TEAM: '没有足够的可用队伍',
      E_ALL_GATHERING: '四种资源都已在采集',
      E_PROTO: '功能暂不可用',
      E_NO_TARGET: '没有找到符合要求的资源点',
      E_NO_CARRY: '未获取到目标可携带量',
      E_TARGET_GONE: '目标已被占据或采空',
      // QP-08：冷却期的状态行逐字固定（不拼「· 已派 / 上次」尾段），textOf 与状态行同源。
      E_SETOUT_REJECTED: '出征被拒绝 · 冷却中',
      E_CONFIRM_TIMEOUT: '等待确认超时',
      // QP-07：锁定态状态行逐字固定。
      E_LOCKED: '已锁定 · 仅可查看'
    };
    function textOf(code) { return TEXT[String(code || '')] || ''; }
    // 协议常量兜底：PsArmyType.GATHER_NEW_RES 是固定协议值（与 66-ui-overview-cards 的 proto 探测同源）。
    var GATHER_NEW_RES_FALLBACK = 35;
    // 同上：PsMapNodeType.NEW_RES = 15（资源点；41 的归属核验用同一个兜底值）。
    var NEW_RES_NODE_TYPE_FALLBACK = 15;

    // 官方 checkQuickGatherCondition 的采集队上限：armyDatas 里 GATHER_NEW_RES >= 4 → 结束本轮。
    var QG_MAX_GATHER_TEAMS = 4;

    // armyDatas 里「已经在采集」的队伍。官方口径（decoded UiMapSearch.checkQuickGatherCondition /
    // quickGatherRes）：
    //   · 按 armyType === PsArmyType.GATHER_NEW_RES 过滤（不是 setoutType；旧实现只读 setoutType，
    //     真机 armyDatas 的字段是 armyType → busy 恒空 → 5 连发同一资源 FOOD）；
    //   · 资源类型用 CfgNewResRefresh[resMetaId].type → PsCurrency 反查，读不到才退回队列自带字段。
    function gatherArmySummary(armyDatas) {
      var out = { count: 0, byRes: {}, busy: [], resVia: '', unknownRes: 0 };
      var gatherType = qgEnumNum('PsArmyType', 'GATHER_NEW_RES');
      if (gatherType === null) gatherType = GATHER_NEW_RES_FALLBACK;
      var viaBits = [];
      function addVia(v) { if (v && viaBits.indexOf(v) === -1) viaBits.push(v); }
      try {
        (Array.isArray(armyDatas) ? armyDatas : []).forEach(function (a0) {
          if (!a0) return;
          var a = (a0.marchData && typeof a0.marchData === 'object') ? a0.marchData : a0;
          var atN = topNumOf(safeFieldOf(a, 'armyType'));
          var stN = topNumOf(safeFieldOf(a, 'setoutType'));
          // 官方的 armyDatas 带 armyType；老快照/自造回包可能只有 setoutType（同一个枚举值 35）。
          var kindN = (atN !== null) ? atN : stN;
          if (kindN === null || kindN !== gatherType) return;
          out.count++;
          addVia(atN !== null ? 'armyType' : 'setoutType');
          var metaId = safeFieldOf(a, 'resMetaId');
          if (metaId === null || metaId === undefined) metaId = safeFieldOf(a, 'metaId');
          var resName = qgResTypeOfMeta(metaId);
          if (resName) addVia('CfgNewResRefresh.type');
          if (!resName) {
            resName = String(safeFieldOf(a, 'resType') || safeFieldOf(a, 'resourceType') || safeFieldOf(a, 'id') || '').toUpperCase();
            if (resName) addVia('queue-field');
          }
          if (!resName) { out.unknownRes++; addVia('res-unknown'); return; }
          out.byRes[resName] = (out.byRes[resName] || 0) + 1;
        });
      } catch (eA) { warnSwallowed('18-quick-gather/gatherArmySummary', eA); }
      out.busy = Object.keys(out.byRes);
      out.resVia = viaBits.length > 0 ? viaBits.join('+') : 'none';
      return out;
    }

    // 有效采集队数 = armyDatas 现有 GATHER_NEW_RES + 本轮已派出但 armyDatas 还没反映的队。
    // 避免重复计数用「多重集差额」：本轮开始时的基线（baseGather）到现在的增量 = 已反映的本轮队伍，
    // 同资源类型的已发数减去已反映数，剩下的才是还在路上的（本轮刚发完、服务端还没回写 armyDatas）。
    function gatherEffectiveOf(armyDatas, sentRes, baseGather) {
      var sum = gatherArmySummary(armyDatas);
      var sentCounts = {};
      var sentList = [];
      (Array.isArray(sentRes) ? sentRes : []).forEach(function (r) {
        var k = String(r || '').toUpperCase();
        if (k === '') return;
        sentCounts[k] = (sentCounts[k] || 0) + 1;
        sentList.push(k);
      });
      var base = (baseGather && baseGather.byRes) ? baseGather.byRes : {};
      var pendingRes = [];
      Object.keys(sentCounts).forEach(function (k) {
        var reflected = (sum.byRes[k] || 0) - (typeof base[k] === 'number' ? base[k] : 0);
        if (reflected < 0) reflected = 0;
        var pending = sentCounts[k] - reflected;
        if (pending < 0) pending = 0;
        for (var i = 0; i < pending; i++) pendingRes.push(k);
      });
      var busyMap = {};
      Object.keys(sum.byRes).forEach(function (k) { busyMap[k] = true; });
      pendingRes.forEach(function (k) { busyMap[k] = true; });
      return {
        existingCount: sum.count, existingBusy: Object.keys(sum.byRes), unknownRes: sum.unknownRes,
        sentCount: sentList.length, sentRes: sentList,
        pendingCount: pendingRes.length, pendingRes: pendingRes,
        effective: sum.count + pendingRes.length,
        busy: Object.keys(busyMap),
        resVia: sum.resVia
      };
    }

    // 官方 quickGatherRes 的资源轮询：跳过已在采集的同类型资源。
    // triedRes：本轮已经搜过且没有结果的资源类型。官方逻辑是「搜不到就换下一个」，
    // 所以这里把它们排到后面；四种都试过仍无结果由调用方停止本轮并提示。
    // extra：{ sentRes, baseGather } —— 本轮已派出的资源（排队中、还没反映到 armyDatas）。
    function pickRes(order, armyDatas, triedRes, extra) {
      var ord = Array.isArray(order) && order.length ? order : ['FOOD', 'WOOD', 'WATER', 'IRON'];
      var ex = (extra && typeof extra === 'object') ? extra : {};
      var tried = {};
      (Array.isArray(triedRes) ? triedRes : []).forEach(function (r) { tried[String(r)] = true; });
      var gather = gatherEffectiveOf(armyDatas, ex.sentRes, ex.baseGather);
      var busy = {};
      gather.busy.forEach(function (k) { busy[String(k)] = true; });
      var free = [];
      for (var i = 0; i < ord.length; i++) {
        if (!busy[String(ord[i])]) free.push(String(ord[i]));
      }
      var diag = {
        busy: gather.busy, resVia: gather.resVia, resCount: gather.effective,
        existingGather: gather.existingCount, pendingGather: gather.pendingCount,
        sentRes: gather.sentRes, unknownGatherRes: gather.unknownRes
      };
      if (free.length === 0) return { res: '', skippedBusy: gather.busy, all: true, exhausted: false, tried: Object.keys(tried), gather: diag };
      // 未试过的优先；都试过时返回第一个空闲类型（由调用方判断 exhausted 并停止）。
      var untried = free.filter(function (r) { return !tried[r]; });
      var next = untried.length > 0 ? untried[0] : free[0];
      return { res: next, skippedBusy: gather.busy, all: false, exhausted: untried.length === 0, tried: Object.keys(tried), gather: diag };
    }

    // 队列余位对照（SC-01 / SC-03）：local = 本轮有效余位 remainEff，server = 同拍 q.remain。
    // 只读；无 queueBudget 快照或两侧读不到时跳过；按 kind 5s 节流。
    function queueRemainCompare(c, q, remainEff, budgetLeft) {
      if (typeof c.queueBudget !== 'number' || !isFinite(c.queueBudget)) return;
      if (typeof remainEff !== 'number' || !isFinite(remainEff)) return;
      if (!q || typeof q.remain !== 'number' || !isFinite(q.remain)) return;
      var via = (typeof q.via === 'string') ? q.via : '';
      ServerCompare.record('queue-remain', 'queue remain', remainEff, q.remain, {
        tol: 0, throttleMs: 5000,
        localVia: 'quickGather.planTick.remainEff',
        serverVia: via ? ('queue.remain(' + via + ')') : 'queue.remain',
        extra: {
          queueBudgetLeft: budgetLeft, queueRemainRaw: q.remain, queueUsed: q.used, queueLimit: q.limit,
          queueBudget: c.queueBudget, sentSoFar: (c.sentSoFar === undefined ? null : c.sentSoFar), queueVia: via
        }
      });
    }

    // planTick 是纯决策：给定上下文，返回下一步动作；不在此处发任何包。
    function planTick(ctx) {
      var c = ctx || {};
      var out = { action: 'wait', code: '', text: '', resType: '', level: null, unMinedOnly: null, fields: {} };
      if (c.locked === true) { out.action = 'stop'; out.code = CODES.E_LOCKED; out.text = textOf(CODES.E_LOCKED); return out; }
      if (c.protoOk === false) { out.action = 'stop'; out.code = CODES.E_PROTO; out.text = textOf(CODES.E_PROTO) + (c.protoMissing ? ('（缺 ' + c.protoMissing + '）') : ''); return out; }
      var q = c.queue || null;
      if (!q || q.limit === null || q.limit === undefined || q.used === null || q.used === undefined) {
        out.action = 'stop'; out.code = CODES.E_QUEUE_UNKNOWN; out.text = textOf(CODES.E_QUEUE_UNKNOWN);
        out.fields = { queueUsed: q ? q.used : null, queueLimit: q ? q.limit : null };
        return out;
      }
      // 官方 checkQuickGatherCondition：行军队列数 >= MAX_ARMY_NUM 结束。
      if (typeof q.remain === 'number' && q.remain <= 0) {
        out.action = 'stop'; out.code = CODES.E_QUEUE_FULL; out.text = textOf(CODES.E_QUEUE_FULL);
        out.fields = { queueUsed: q.used, queueLimit: q.limit };
        return out;
      }
      // 本轮队列余位 = min(当前 remain, 开局余位快照 - 本轮已派)。服务端没来及把已派的队扣掉时
      // （旧日志里 5 次 alloc 的 remain 一直是旧值），靠快照限住本轮总路数，绝不超过开局余位。
      var budgetLeft = null;
      var remainEff = (typeof c.queueRemain === 'number' && isFinite(c.queueRemain)) ? c.queueRemain : null;
      if (typeof c.queueBudget === 'number' && isFinite(c.queueBudget)) {
        var sentSoFarN = (typeof c.sentSoFar === 'number' && isFinite(c.sentSoFar)) ? c.sentSoFar : 0;
        budgetLeft = Math.max(0, Math.floor(c.queueBudget) - sentSoFarN);
        remainEff = (remainEff === null) ? budgetLeft : Math.min(remainEff, budgetLeft);
      }
      // 本轮余位快照用尽 = 正常收工（不是队列满、也不是上限未知）：不再多派。
      try { queueRemainCompare(c, q, remainEff, budgetLeft); } catch (eCmpQ) { warnSwallowed('18-quick-gather/planTick', eCmpQ); }
      if (budgetLeft !== null && budgetLeft <= 0) {
        out.action = 'stop'; out.code = ''; out.text = '';
        out.fields = {
          reason: 'queue-budget', queueBudget: Math.floor(c.queueBudget), sentSoFar: (c.sentSoFar === undefined ? null : c.sentSoFar),
          queueBudgetLeft: budgetLeft, queueRemain: (typeof q.remain === 'number' ? q.remain : null)
        };
        return out;
      }
      if (c.soldierTotal === 0) { out.action = 'stop'; out.code = CODES.E_NO_SOLDIER; out.text = textOf(CODES.E_NO_SOLDIER); return out; }
      // maxPerRun=null 时上限就是本轮可用余位：读不到（或为 0）这一拍就不搜不发。
      if (c.maxPerRun === null && (remainEff === null || remainEff <= 0)) {
        out.action = 'wait'; out.code = CODES.E_QUEUE_UNKNOWN;
        out.fields = {
          maxPerRun: null, queueRemain: (c.queueRemain === undefined ? null : c.queueRemain),
          queueBudgetLeft: budgetLeft, reason: 'no-queue'
        };
        return out;
      }
      // 官方 checkQuickGatherCondition：有效采集队数（armyDatas 现有 + 本轮已派未反映）>= 4 → 结束。
      // 这是正常完结（官方弹 QuickGather06 就收工），不是失败 —— 文字沿用现有 E_ALL_GATHERING。
      var effGather = gatherEffectiveOf(c.armyDatas, c.sentRes, c.baseGather);
      if (effGather.effective >= QG_MAX_GATHER_TEAMS) {
        out.action = 'stop'; out.code = CODES.E_ALL_GATHERING; out.text = textOf(CODES.E_ALL_GATHERING);
        out.fields = {
          reason: 'all-gathering', cap: QG_MAX_GATHER_TEAMS,
          resCount: effGather.effective, existingGather: effGather.existingCount,
          pendingGather: effGather.pendingCount, sentRes: effGather.sentRes,
          busy: effGather.busy, resVia: effGather.resVia
        };
        return out;
      }
      var pick = pickRes(c.resOrder, c.armyDatas, c.triedRes, { sentRes: c.sentRes, baseGather: c.baseGather });
      if (pick.all) {
        out.action = 'stop'; out.code = CODES.E_ALL_GATHERING; out.text = textOf(CODES.E_ALL_GATHERING);
        out.fields = { reason: 'all-res-busy', resCount: (pick.gather ? pick.gather.resCount : null), busy: pick.skippedBusy, resVia: (pick.gather ? pick.gather.resVia : '') };
        return out;
      }
      // 四种类型都搜过仍无结果：停止本轮并给出用户可见提示（与游戏默认逻辑一致）。
      if (pick.exhausted) {
        out.action = 'stop'; out.code = CODES.E_NO_TARGET; out.text = textOf(CODES.E_NO_TARGET);
        out.fields = { tried: pick.tried, resType: pick.res };
        return out;
      }
      out.resType = pick.res;
      out.level = (typeof c.resLevel === 'number' && isFinite(c.resLevel)) ? Math.max(1, Math.floor(c.resLevel)) : 1;
      out.unMinedOnly = c.unMinedOnly !== false;
      out.action = 'search';
      out.code = CODES.OK;
      out.fields = {
        resType: out.resType, level: out.level, unMinedOnly: out.unMinedOnly,
        queueUsed: q.used, queueLimit: q.limit, queueRemain: q.remain,
        // 诊断：资源是从哪种「未占用」排出来的（busy = 已在采集 + 本轮已派未反映的资源类型）。
        busy: pick.skippedBusy, resVia: (pick.gather ? pick.gather.resVia : ''),
        resCount: (pick.gather ? pick.gather.resCount : null),
        existingGather: (pick.gather ? pick.gather.existingGather : null),
        pendingGather: (pick.gather ? pick.gather.pendingGather : null),
        sentRes: (pick.gather ? pick.gather.sentRes : [])
      };
      return out;
    }

    // ---- 官方数据读取（读不到就返回 null，绝不猜）----
    function qgWin() {
      try { return logicWinOf(); } catch (e0) { return null; }
    }
    function qgEnumNum(enumName, key) {
      try {
        var win = qgWin();
        var en = win && win.sg ? win.sg[enumName] : null;
        if (en && en[key] !== undefined && en[key] !== null) { var n = Number(en[key]); if (isFinite(n)) return n; }
      } catch (e0) { warnSwallowed('18-quick-gather/qgEnumNum', e0); }
      return null;
    }
    // E_NO_CARRY 的退避阶梯：连续读不到携带量说明是数据/配置问题，重试只会空转。
    var NO_CARRY_BACKOFF_MS = [5000, 15000, 60000];
    function noCarryBackoffMs(streak) {
      var n = (typeof streak === 'number' && isFinite(streak) && streak > 0) ? Math.floor(streak) : 1;
      if (n > NO_CARRY_BACKOFF_MS.length) return null;
      return NO_CARRY_BACKOFF_MS[n - 1];
    }
    function qgMaskId(v) { return maskMiddle(v); }
    function qgCfgTable(name) {
      try {
        var win = qgWin();
        var cu = (typeof cfgUtilsTop === 'function') ? cfgUtilsTop(win) : null;
        return cu || null;
      } catch (e0) { return null; }
    }
    function qgCfgById(table, id) {
      try {
        var cu = qgCfgTable();
        if (!cu || typeof cu.GetRawConfigById !== 'function' || id === null || id === undefined) return null;
        var row = null;
        try { row = cu.GetRawConfigById(table, id); } catch (e0) { row = null; }
        if (!row) { var n = topNumOf(id); if (n !== null) { try { row = cu.GetRawConfigById(table, n); } catch (e1) { row = null; } } }
        return row || null;
      } catch (e2) { return null; }
    }
    // CfgNewResRefresh[metaId].type → 资源枚举名（如 FOOD）。
    function qgResTypeOfMeta(metaId) {
      try {
        var table = (typeof cfgEnumKeyTop === 'function') ? cfgEnumKeyTop(qgWin(), 'NewResRefresh') : 'CfgNewResRefresh';
        var row = qgCfgById(table, metaId);
        var t = row ? safeFieldOf(row, 'type') : null;
        if (t === null || t === undefined) return '';
        var n = topNumOf(t);
        var sg = qgWin() ? qgWin().sg : null;
        var cur = sg ? sg.PsCurrency : null;
        if (cur && n !== null) {
          var names = ['FOOD', 'WOOD', 'WATER', 'IRON'];
          for (var i = 0; i < names.length; i++) {
            if (topNumOf(cur[names[i]]) === n) return names[i];
          }
        }
        return String(t);
      } catch (e0) { return ''; }
    }
    // 官方 MapGridContent 在 webpack 模块里（chunks:///_virtual/MapGridContent.ts），
    // 模块导出的是类本身（static get instance() 惰性 new），cc.MapGridContent 只是兜底。
    var QG_MAP_GRID_HINTS = ['chunks:///_virtual/MapGridContent.ts', 'MapGridContent.ts', 'MapGridContent'];
    var QG_SEASON_MGR_HINTS = ['chunks:///_virtual/SeasonMgr.ts', 'SeasonMgr.ts', 'SeasonMgr'];
    var QG_ZF_SEASON_MGR_HINTS = ['chunks:///_virtual/ZFSeasonMgr.ts', 'ZFSeasonMgr.ts', 'ZFSeasonMgr'];
    // sysExportOfTop 取到的有时是模块命名空间、有时就是导出值本身（两种都得能用）。
    function qgSysExportOf(win, exportName, pathHints) {
      try {
        if (!win) return null;
        var exp = sysExportOfTop(win, exportName, pathHints);
        if (exp === null || exp === undefined) return null;
        var inner = null;
        try { inner = exp[exportName]; } catch (e0) { inner = null; }
        return (inner !== null && inner !== undefined) ? inner : exp;
      } catch (e1) { return null; }
    }
    function qgInstOf(cls) {
      if (!cls) return null;
      try { if (cls.instance !== undefined && cls.instance !== null) return cls.instance; } catch (e0) { }
      try { if (cls.Instance !== undefined && cls.Instance !== null) return cls.Instance; } catch (e1) { }
      try { if (cls._instance !== undefined && cls._instance !== null) return cls._instance; } catch (e2) { }
      return cls;
    }
    function qgGridMgrOf() {
      try {
        var win = qgWin();
        // 先走官方 sys 模块导出（真机上 cc.MapGridContent 不存在，只有 module export）。
        var inst = qgInstOf(qgSysExportOf(win, 'MapGridContent', QG_MAP_GRID_HINTS));
        if (inst && typeof inst.getGrid === 'function') return inst;
        var cc = win && win.cc ? win.cc : null;
        var fb = cc && cc.MapGridContent ? qgInstOf(cc.MapGridContent) : null;
        if (fb && typeof fb.getGrid === 'function') return fb;
      } catch (e0) { warnSwallowed('18-quick-gather/qgGridMgrOf', e0); }
      return null;
    }
    function qgGridOf(x, y) {
      try {
        var mgc = qgGridMgrOf();
        if (!mgc) return null;
        return mgc.getGrid(x, y) || null;
      } catch (e0) { return null; }
    }
    function qgOccupyOf(x, y) {
      var g = qgGridOf(x, y);
      var d = g ? safeFieldOf(g, 'occupyData') : null;
      return (d && typeof d === 'object') ? d : null;
    }
    function qgNodeIdOf(occ) {
      if (!occ) return '';
      var u = safeFieldOf(occ, 'uid');
      if (u === null || u === undefined) u = safeFieldOf(occ, 'id');
      if (u === null || u === undefined) u = safeFieldOf(occ, 'nodeId');
      return (u === null || u === undefined) ? '' : String(u);
    }
    // 官方：CfgNewResRefresh[metaId].type → CfgResInfo[type].resCarry，再乘 occupyData.resReversed。
    // 官方口径：CfgNewResRefresh[occupyData.metaId].type → CfgResInfo[type].resCarry × occupyData.resReversed。
    // 只有 resReversed 也读到才算得出，缺任何一项都记未知，不用常数兜底。
    function qgCarryOf(occ) {
      var out = { carry: null, via: '', metaId: '', resType: '', resCarry: null, resReversed: null };
      if (!occ) { out.via = 'no-occupy'; return out; }
      out.resReversed = topNumOf(safeFieldOf(occ, 'resReversed'));
      out.metaId = String(safeFieldOf(occ, 'metaId') || '');
      // 网格有占据数据但读不到 metaId：与「整格没有 occupyData」是两回事，via 必须分开报。
      if (out.metaId === '') { out.via = 'occupy-no-meta'; return out; }
      var nrTable = (typeof cfgEnumKeyTop === 'function') ? cfgEnumKeyTop(qgWin(), 'NewResRefresh') : 'CfgNewResRefresh';
      var nr = qgCfgById(nrTable, out.metaId);
      var type = nr ? safeFieldOf(nr, 'type') : null;
      if (type === null || type === undefined) { out.via = 'newResRefresh-missing'; return out; }
      out.resType = String(type);
      var riTable = (typeof cfgEnumKeyTop === 'function') ? cfgEnumKeyTop(qgWin(), 'ResInfo') : 'CfgResInfo';
      var ri = qgCfgById(riTable, type);
      var rc = ri ? topNumOf(safeFieldOf(ri, 'resCarry')) : null;
      out.resCarry = rc;
      if (rc === null) { out.via = 'resInfo-missing'; return out; }
      if (out.resReversed === null) { out.via = 'resReversed-unknown'; return out; }
      out.carry = rc * out.resReversed;
      out.via = 'CfgNewResRefresh.type→CfgResInfo.resCarry×resReversed';
      return out;
    }
    // 官方 SeasonMgr.instance.getIsInKServer()：true=K 服 / false=非 K 服 / null=读不到。
    function qgIsInKServerOf() {
      try {
        var inst = qgInstOf(qgSysExportOf(qgWin(), 'SeasonMgr', QG_SEASON_MGR_HINTS));
        if (!inst || typeof inst.getIsInKServer !== 'function') return null;
        var v = inst.getIsInKServer();
        if (v === true) return true;
        if (v === false) return false;
        if (v === null || v === undefined) return null;
        return !!v;
      } catch (e0) { return null; }
    }
    // 官方 ZFSeasonMgr.instance.getCurZFSeasonId()：赛季序号（数字）或 null（读不到）。
    function qgCurZFSeasonIdOf() {
      try {
        var inst = qgInstOf(qgSysExportOf(qgWin(), 'ZFSeasonMgr', QG_ZF_SEASON_MGR_HINTS));
        if (!inst || typeof inst.getCurZFSeasonId !== 'function') return null;
        var n = topNumOf(inst.getCurZFSeasonId());
        return (n === null || !isFinite(n)) ? null : n;
      } catch (e0) { return null; }
    }
    // R-21-9（AC-63）：资源搜索等级上限 = 官方 UiMapSearch 的滑块上限（decoded 原文）：
    //   var n = 7; if (SeasonMgr.instance.getIsInKServer()) n = (ZFSeasonMgr.instance.getCurZFSeasonId() >= 3 ? 9 : 8)
    // 非 K 服或读不到 K 状态 → 7；K 服且赛季 ≥3 → 9；K 服其余（含赛季读不到）→ 8。
    // via 记清来源（官方公式 + 分支），不再借用 MobCampProto.searchLevelLimit('mob')（那是流寇搜索的上限）。
    function levelLimitOf() {
      var inK = qgIsInKServerOf();
      if (inK !== true) {
        return {
          max: 7, via: (inK === false) ? 'official-slider:non-kvk' : 'official-default7',
          inK: inK, zfSeasonId: null
        };
      }
      var sid = qgCurZFSeasonIdOf();
      if (sid !== null && sid >= 3) return { max: 9, via: 'official-slider:kvk:3', inK: true, zfSeasonId: sid };
      return {
        max: 8, via: (sid === null) ? 'official-slider:kvk:season-unknown' : 'official-slider:kvk:2',
        inK: true, zfSeasonId: sid
      };
    }
    // 官方容量：Setting.initialTroopCapacity + getHeroSoldierCapacity(heroes) * (1 + RATIO)
    function qgCapacityOf(heroes) {
      var out = { cap: null, via: '', initial: null, heroCap: null, addRatio: null };
      try {
        // 容量算法只存在于 SearchSession 闭包内（50-session-core 的 rallyFormationCapacityOf），
        // 走 SearchSession 导出的 rallyFormationCapacityExport 取值（QuickGather 是另一个闭包）。
        var _capExport = (typeof SearchSession !== 'undefined' && SearchSession) ? SearchSession.rallyFormationCapacityExport : null;
        var capRes = (typeof _capExport === 'function') ? _capExport(heroes) : null;
        if (capRes && typeof capRes.cap === 'number' && isFinite(capRes.cap) && capRes.cap > 0) {
          out.cap = capRes.cap;
          out.via = capRes.via || 'rallyFormationCapacityOf';
          out.initial = capRes.parts ? capRes.parts.initialTroopCapacity : null;
          out.heroCap = capRes.parts ? capRes.parts.heroSoldierCapacity : null;
          out.addRatio = capRes.parts ? capRes.parts.troopUnitCapacityAddRatio : null;
          return out;
        }
        out.via = (capRes && capRes.via) ? String(capRes.via) : 'unknown';
      } catch (e0) { out.via = 'error'; }
      return out;
    }

    var run = {
      active: false, startedAt: 0, sent: 0, skipped: 0,
      resType: '', level: null, unMinedOnly: null,
      phase: 'idle', lastSearch: null, lastSearchAt: 0,
      pendingSearch: null,
      // 官方 quickGatherTarget = { x, y, nodeId, jumpReady }
      target: null, lastCode: '', timer: null, confirmTimer: null,
      lastAlloc: null, lastSend: null,
      // 本轮已搜过且无结果的资源类型：搜不到就换下一个，全部试完停止（不冷却、不原地重试）。
      triedRes: [], lastMaxPerRun: null,
      // 诊断：换资源类型时把上一轮的错误码挪到这里（不进状态行，见 nextResAfterMiss）。
      lastMissCode: '',
      // QP-08：出征被拒后的冷却截止时刻（0 = 不在冷却）。冷却期内不搜索、不出征。
      cooldownUntil: 0,
      // 本轮已派出的资源类型（按派出顺序，允许重复）：armyDatas 还没回写时靠它算有效采集队数。
      sentRes: [],
      // 本轮开始时的 armyDatas 采集队基线（按资源类型计数）：与 sentRes 做多重集差额用。
      baseGather: null,
      // 本轮已派出的武将（下一队选将排除，绝不复用）+ 已派兵种数量（净额用）+ 开局兵基线。
      sentHeroIds: [], sentSoldiersByMeta: {}, baseSoldierRows: null,
      // 本轮开局时的行军队列余位快照（服务端没来及扣时靠它限住本轮总路数）。
      queueBudget: null,
      // 最近一次 planTick 的决策（诊断：resVia / busy / resCount 进 quickgather/search 日志）。
      lastPlan: null,
      // 已被消费过的搜索回包（seq + 报文身份 + 时间）：同一条 GcMapSearch 回包会经两个入口
      // （事件 ON_MAP_SEARCH_RESULT 与 41 的 pending 归属）各来一次，先到的一方登记，
      // 后到的一方据此识别「已消费」而不是误报「没在等 → 丢弃」。
      consumedReplies: []
    };
    // 已消费回包的短窗口（同一条回包的第二个入口通常就在同一拍里到）。
    var CONSUMED_REPLY_TTL_MS = 8000;
    var CONSUMED_REPLY_MAX = 8;
    // 回包身份（nodeId + x + y）：seq 拿不到时用它认「同一条回包」。
    function replyIdentityOf(msg) {
      if (!msg) return '';
      var nidRaw = null;
      try { nidRaw = safeFieldOf(msg, 'nodeId'); } catch (e0) { nidRaw = null; }
      var inner = nidRaw;
      if (nidRaw && typeof nidRaw === 'object') {
        try { inner = safeFieldOf(nidRaw, 'nodeId'); } catch (e1) { inner = nidRaw; }
      }
      var nid = '';
      try {
        if (inner !== null && inner !== undefined) nid = String(typeof inner.valueOf === 'function' ? inner.valueOf() : inner);
      } catch (e2) { nid = ''; }
      var x = null;
      var y = null;
      try { x = topNumOf(safeFieldOf(msg, 'x')); y = topNumOf(safeFieldOf(msg, 'y')); } catch (e3) { x = null; y = null; }
      return nid + '|' + (x === null ? '' : x) + '|' + (y === null ? '' : y);
    }
    function noteConsumedReply(seq, msg) {
      try {
        if (!Array.isArray(run.consumedReplies)) run.consumedReplies = [];
        var nowC = Date.now();
        run.consumedReplies = run.consumedReplies.filter(function (r) {
          return r && typeof r.at === 'number' && (nowC - r.at) <= CONSUMED_REPLY_TTL_MS;
        });
        run.consumedReplies.push({
          seq: (typeof seq === 'number' && isFinite(seq) && seq > 0) ? seq : null,
          at: nowC, identity: replyIdentityOf(msg)
        });
        if (run.consumedReplies.length > CONSUMED_REPLY_MAX) {
          run.consumedReplies = run.consumedReplies.slice(-CONSUMED_REPLY_MAX);
        }
      } catch (eC) { warnSwallowed('18-quick-gather/noteConsumedReply', eC); }
    }
    // 这条回包是不是「刚被另一个入口消费过」的同一份：seq 命中，或者报文身份一致。
    function replyAlreadyConsumed(seqOpt, msg) {
      try {
        var nowC = Date.now();
        var list = Array.isArray(run.consumedReplies) ? run.consumedReplies : [];
        var seq = (typeof seqOpt === 'number' && isFinite(seqOpt) && seqOpt > 0) ? seqOpt : null;
        var ident = replyIdentityOf(msg);
        for (var i = list.length - 1; i >= 0; i--) {
          var r = list[i];
          if (!r || typeof r.at !== 'number') continue;
          if ((nowC - r.at) > CONSUMED_REPLY_TTL_MS) continue;
          if (seq !== null && r.seq !== null && r.seq === seq) return true;
          if (ident !== '||' && r.identity === ident) return true;
        }
      } catch (eR) { warnSwallowed('18-quick-gather/replyAlreadyConsumed', eR); }
      return false;
    }
    // 本轮派出一队采集：把资源类型记进 sentRes（有效采集队数要用）。
    function noteSentRes(deps) {
      var r = String(run.resType || '').toUpperCase();
      if (r === '') return;
      if (!Array.isArray(run.sentRes)) run.sentRes = [];
      run.sentRes.push(r);
      try {
        if (logThrottleOk('quickgather/sent-res', 200)) {
          Logger.debug('quickgather/run', 'quick resource noted', {
            resType: r, sentRes: run.sentRes.slice(), sent: run.sent, via: 'commit'
          });
        }
      } catch (eS) { warnSwallowed('18-quick-gather/noteSentRes', eS); }
    }
    // 本轮开始时的采集队基线（按资源类型计数）。
    function gatherBaseOf(deps) {
      var d = deps || {};
      var ad = [];
      try {
        ad = (typeof d.armyDatasOf === 'function') ? (d.armyDatasOf() || []) : (d.armyDatas || []);
      } catch (e0) { ad = []; }
      var sum = gatherArmySummary(ad);
      return { byRes: sum.byRes, count: sum.count, resVia: sum.resVia, at: Date.now() };
    }
    // 冷却中（QP-08）：状态行逐字「出征被拒绝 · 冷却中」，tick 不发起搜索、不出征。
    function cooldownActive() {
      return (typeof run.cooldownUntil === 'number' && run.cooldownUntil > Date.now());
    }
    // 把一个资源类型记为「本轮已试过」：搜不到 / 被拒之后都不再重复打同一类型（QP-08）。
    function markTriedRes(reason) {
      if (!run.resType) return false;
      if (run.triedRes.indexOf(run.resType) >= 0) return false;
      run.triedRes.push(run.resType);
      try {
        Logger.info('quickgather/run', 'qg res type tried', {
          resType: run.resType, reason: String(reason || ''), tried: run.triedRes.slice()
        });
      } catch (e0) { warnSwallowed('18-quick-gather/markTriedRes', e0); }
      return true;
    }
    // 重试 / 退避窗口的码与 nextResAfterMiss 同口径：只进诊断字段 lastMissCode，不进 lastCode。
    // 运行态的「上次 {code}」段读的是 lastCode，写进去就会在状态行里挂着「上次 E_TARGET_GONE」
    // 这种没落成终态的重试码（与「错误终态行只在真正终态才写」相矛盾）。
    function noteRetryCode(code) {
      var c = String(code || '');
      if (c !== '' && c !== 'OK') run.lastMissCode = c;
      run.lastCode = '';
      return c;
    }
    // 一个资源类型没有结果：记进 triedRes，立刻换下一个类型（受搜索最小间隔约束，由发送层限流）。
    function nextResAfterMiss(deps, reason) {
      var d = deps || _deps || {};
      if (run.resType && run.triedRes.indexOf(run.resType) === -1) run.triedRes.push(run.resType);
      // §3.1 / QP-02：换下一个资源类型 = 本轮还在跑，不是终态。上一轮的错误码只留在诊断字段
      // （lastMissCode），不进 lastCode —— 否则状态行会带着「上次 E_NO_TARGET」这种失败文案
      // 滞留到下一个类型、甚至滞留到后续成功出征（与 QP-08 冷却结束清 lastCode 同口径）。
      // 四种都试完时由 planTick 判 exhausted 走 stop('E_NO_TARGET')，那时 lastCode 才是终态码。
      if (run.lastCode && run.lastCode !== 'OK') run.lastMissCode = run.lastCode;
      run.lastCode = '';
      try {
        Logger.info('quickgather/search', 'quick no result', {
          resType: run.resType, reason: String(reason || ''), tried: run.triedRes.slice()
        });
      } catch (eL) { warnSwallowed('18-quick-gather/nextResAfterMiss', eL); }
      run.phase = 'idle';
      run.target = null;
      run.pendingSearch = null;
      // triedRes 已含全部空闲类型时，下一拍 tick 会由 planTick 判 exhausted 并停止。
      tick(d);
      return { ok: false, reason: String(reason || ''), tried: run.triedRes.slice() };
    }
    function queueRemainNow() {
      try {
        var qNow = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._rallyMarchQueueOf === 'function') ? SearchSession._rallyMarchQueueOf() : null;
        if (qNow && typeof qNow.remain === 'number') return qNow.remain;
      } catch (eQ) { warnSwallowed('18-quick-gather/queueRemainNow', eQ); }
      return null;
    }
    // ---- 派队计算（武将 / 士兵 / 队列余位）——
    // 用户反馈「没足够的队伍」：官方 UiMapSearch.quickGatherRes 是**回包驱动**的（onArmySetout 回包到了
    // 客户端状态已刷新才派下一队），我们不等回包就续派，就必须自己记账：
    //   · 武将：本轮已派出的 + armyDatas 里正在行军的，选将时排除（每队取剩下的最强 3 人）；
    //   · 士兵：本轮已派但服务端/客户端还没反映的量从当前可用里扣掉（已反映的部分不重复扣）；
    //   · 队列余位：开局余位快照减去本轮已派，服务端没来及扣时也不超过开局余位。
    function heroIdOfEntryTop(h) {
      if (h === null || h === undefined) return '';
      if (typeof h === 'object') {
        var id = safeFieldOf(h, 'heroId');
        if (id === null || id === undefined) id = safeFieldOf(h, 'id');
        if (id === null || id === undefined) id = safeFieldOf(h, 'heroID');
        if (id === null || id === undefined) id = safeFieldOf(h, 'metaId');
        if (id === null || id === undefined) return '';
        return String(id);
      }
      return String(h);
    }
    function heroListIdsOfTop(list, add) {
      if (!list || typeof list !== 'object') return;
      if (Array.isArray(list)) { list.forEach(function (h) { add(heroIdOfEntryTop(h)); }); return; }
      if (typeof list.forEach === 'function' && typeof list.get === 'function') {
        list.forEach(function (v, k) { add(heroIdOfEntryTop(v) || String(k)); });
        return;
      }
      Object.keys(list).forEach(function (k) {
        var v = list[k];
        add((v && typeof v === 'object') ? heroIdOfEntryTop(v) : '');
        add(k);
      });
    }
    // 本轮不可复用的武将：sentHeroIds（本轮已派出）+ 当前 armyDatas 里正在行军的（heros/heroIds/heroes）。
    // 返回去重后的 id 数组（供 66 的 pickHeroes 传给 SearchSession._rallyDefaultHeroesOf 排除）。
    function heroExcludeIdsOf(deps0) {
      var out = [];
      var seen = {};
      function add(v) {
        var s = String(v === null || v === undefined ? '' : v).trim();
        if (s === '' || s === '0' || seen[s]) return;
        seen[s] = true;
        out.push(s);
      }
      try { (Array.isArray(run.sentHeroIds) ? run.sentHeroIds : []).forEach(add); } catch (e0) { warnSwallowed('18-quick-gather/heroExcludeIdsOf#sent', e0); }
      try {
        var d = deps0 || _deps || {};
        var arr = null;
        try { arr = (typeof d.armyDatasOf === 'function') ? (d.armyDatasOf() || []) : (d.armyDatas || []); } catch (eArr) { arr = []; }
        (Array.isArray(arr) ? arr : []).forEach(function (a0) {
          if (!a0 || typeof a0 !== 'object') return;
          var a = (a0.marchData && typeof a0.marchData === 'object') ? a0.marchData : a0;
          heroListIdsOfTop(safeFieldOf(a, 'heros'), add);
          heroListIdsOfTop(safeFieldOf(a, 'heroIds'), add);
          heroListIdsOfTop(safeFieldOf(a, 'heroes'), add);
        });
      } catch (e1) { warnSwallowed('18-quick-gather/heroExcludeIdsOf#army', e1); }
      return out;
    }
    // 诊断用：当前可用武将池大小（已拥有且 heroStates===0，未排除）；读不到返回 null（不猜）。
    function qgHeroPoolSize() {
      try {
        var win = qgWin();
        var cc = win && win.cc ? win.cc : null;
        var me = (cc && cc.ME) ? cc.ME : (win ? win.ME : null);
        var sys = me && me.heroSystem ? me.heroSystem : null;
        if (!sys || typeof sys.getAllHasHero !== 'function') return null;
        var list = sys.getAllHasHero() || [];
        if (!Array.isArray(list)) return null;
        var n = 0;
        list.forEach(function (h) {
          if (!h) return;
          if (topNumOf(safeFieldOf(h, 'heroStates')) !== 0) return;
          n++;
        });
        return n;
      } catch (e0) { return null; }
    }
    // 士兵行表归一化：deps.citySoldierRows 可能是 {key: {lv, count}} 也可能是 {key: number}。
    function soldierRowsNormOf(raw) {
      var out = {};
      if (!raw || typeof raw !== 'object') return out;
      var take = function (k, v) {
        var cnt = null;
        var lv = null;
        if (v && typeof v === 'object') {
          cnt = topNumOf(safeFieldOf(v, 'count'));
          if (cnt === null) cnt = topNumOf(v);
          lv = topNumOf(safeFieldOf(v, 'lv'));
          if (lv === null) lv = topNumOf(safeFieldOf(v, 'level'));
        } else {
          cnt = topNumOf(v);
        }
        if (cnt === null || !(cnt > 0)) return;
        out[String(k)] = { lv: (lv === null ? 0 : Math.floor(lv)), count: Math.floor(cnt) };
      };
      try {
        if (Array.isArray(raw)) { raw.forEach(function (v, i) { take(i, v); }); return out; }
        if (typeof raw.forEach === 'function' && typeof raw.get === 'function') { raw.forEach(function (v, k) { take(k, v); }); return out; }
        Object.keys(raw).forEach(function (k) { take(k, raw[k]); });
      } catch (e0) { warnSwallowed('18-quick-gather/soldierRowsNormOf', e0); }
      return out;
    }
    // 本轮兵额净额：把「本轮已派但服务端/客户端还没反映」的兵从当前可用里扣掉。
    //   reflected   = max(0, base[k] - cur[k])      已反映（服务端/客户端自己扣过了，不再重复扣）
    //   unreflected = max(0, sent[k] - reflected)   还没反映（这一部分必须我们自己扣）
    //   net         = max(0, cur[k] - unreflected)  本队可用的净额
    // 这样「服务端已更新」不双扣、「服务端还没更新（旧日志同值）」也不超用。
    function soldierNetOf(deps0) {
      var d = deps0 || _deps || {};
      var out = { via: 'none', rows: null, byLevel: null, total: 0, pending: 0, reflected: 0, sent: 0, baseTotal: null, curTotal: 0 };
      if (typeof d.citySoldierRows !== 'function') return out;
      var curRaw = null;
      try { curRaw = d.citySoldierRows(); } catch (e0) { curRaw = null; }
      if (!curRaw || typeof curRaw !== 'object') return out;
      var cur = soldierRowsNormOf(curRaw);
      var base = (run.baseSoldierRows && typeof run.baseSoldierRows === 'object') ? run.baseSoldierRows : null;
      var sent = (run.sentSoldiersByMeta && typeof run.sentSoldiersByMeta === 'object') ? run.sentSoldiersByMeta : {};
      var keys = {};
      Object.keys(cur).forEach(function (k) { keys[k] = true; });
      if (base) Object.keys(base).forEach(function (k) { keys[k] = true; });
      Object.keys(sent).forEach(function (k) { keys[k] = true; });
      var rows = {};
      var byLevel = {};
      var total = 0;
      var pending = 0;
      var reflectedAll = 0;
      var sentAll = 0;
      var baseTotal = 0;
      var curTotal = 0;
      Object.keys(keys).forEach(function (k) {
        var c = cur[k] ? cur[k].count : 0;
        var b = base ? (base[k] ? base[k].count : 0) : c;
        var s = (typeof sent[k] === 'number' && isFinite(sent[k]) && sent[k] > 0) ? sent[k] : 0;
        var reflected = Math.max(0, b - c);
        var unreflected = Math.max(0, s - reflected);
        var net = Math.max(0, c - unreflected);
        var lv = cur[k] ? cur[k].lv : ((base && base[k]) ? base[k].lv : 0);
        curTotal += c;
        baseTotal += b;
        sentAll += s;
        reflectedAll += reflected;
        pending += unreflected;
        if (net > 0) {
          rows[k] = { lv: lv, count: net };
          byLevel[String(lv)] = (byLevel[String(lv)] || 0) + net;
          total += net;
        }
      });
      out.via = base ? 'rows-base' : 'rows-current';
      out.rows = rows;
      out.byLevel = byLevel;
      out.total = total;
      out.pending = pending;
      out.reflected = reflectedAll;
      out.sent = sentAll;
      out.baseTotal = base ? baseTotal : null;
      out.curTotal = curTotal;
      return out;
    }
    // 摊派结果不得超过各兵种的净额（官方按等级摊派，可用不足时只能带走有的这些）。
    function clampFormationOf(formMap, rows) {
      var out = {};
      if (!formMap || typeof formMap !== 'object') return out;
      var norm = rows ? soldierRowsNormOf(rows) : null;
      Object.keys(formMap).forEach(function (k) {
        var n = topNumOf(formMap[k]);
        if (n === null || n <= 0) return;
        var lim = (norm && norm[k]) ? norm[k].count : null;
        var take = (lim === null) ? n : Math.min(n, lim);
        if (take > 0) out[k] = take;
      });
      return out;
    }
    // 本轮余位快照（开局时取一次）：服务端没来及把已派出的队扣掉时，靠它兜住上限。
    function queueBudgetOf(deps0) {
      var d = deps0 || {};
      var q = null;
      try { q = (typeof d.queueOf === 'function') ? d.queueOf() : d.queue; } catch (e0) { q = null; }
      if (!q) { try { q = d.queue || null; } catch (e1) { q = null; } }
      if (!q || typeof q.remain !== 'number' || !isFinite(q.remain) || q.remain < 0) return null;
      return Math.floor(q.remain);
    }
    function queueBudgetLeftOf() {
      if (typeof run.queueBudget !== 'number' || !isFinite(run.queueBudget)) return null;
      return Math.max(0, Math.floor(run.queueBudget) - (run.sent || 0));
    }
    // ---- 状态行（QP-02 / §2.1 / §3.1）：唯一一套复合模板 ----
    //   {阶段} · {资源} Lv{等级} · 已派 {k} 路 · 余 {n} 队 · 上次 {结果码}
    // 段间固定 ' · '；读不到的字段整段省略，不写「未知」（「上次」缺省不写）。
    // 资源段：{资源} Lv{等级}；资源读不到整段省略，只有资源没有等级时只写资源名。
    var QG_RES_ZH = { FOOD: '食物', WOOD: '木材', WATER: '水源', IRON: '铁矿' };
    function resSegOf() {
      var res = run.resType ? String(run.resType).toUpperCase() : '';
      if (res === '') return '';
      var resZh = QG_RES_ZH[res] || '';
      if (resZh === '') return '';
      var lvNum = (run.level === null || run.level === undefined) ? null : Number(run.level);
      if (lvNum !== null && isFinite(lvNum)) return resZh + ' Lv' + Math.round(lvNum);
      return resZh;
    }
    // 「已派 {k} 路」：sent 恒是已知数字（0 也是已知值，不当成缺失字段）。
    function sentSegOf() { return '已派 ' + (run.sent || 0) + ' 路'; }
    function remainSegOf() {
      var n = queueRemainNow();
      return (n === null || n === undefined) ? '' : ('余 ' + n + ' 队');
    }
    // 「上次 {结果码}」：OK 读作「成功」，其余写码本身（错误终态的段首已经是中文，不重复写一遍）。
    function lastSegOf() {
      var c = String(run.lastCode || '');
      if (c === '') return '';
      if (c === 'OK') return '上次 成功';
      return '上次 ' + (textOf(c) || '失败');
    }
    function joinSegs(list) {
      return (list || []).filter(function (s) { return s !== '' && s !== null && s !== undefined; }).join(' · ');
    }
    // 空闲行（§3.1）：`空闲 · {资源} Lv{等级} · 余 {n} 队 · 上次 {结果码}`；全缺时只剩「空闲」。
    // 不再写「未运行」也不写「未知」：前者不在设计里，后者已被 QP-02 否掉。
    function idleStateText() {
      return joinSegs(['空闲', resSegOf(), remainSegOf(), lastSegOf()]);
    }
    // 错误终态：`{textOf(code)} · 已派 {k} 路 · 上次 {code}`；
    // QP-08 的冷却行与 QP-07 的锁定行是逐字固定行，不拼尾段。
    // 正常完结码（E_ALL_GATHERING：官方 checkQuickGatherCondition 收到 4 支采集队就收工）不算错误：
    // 状态行给中文提示 + 已派路数，不挂「上次 E_…」错误码（正常到 4 队不该看起来像出错）。
    var NORMAL_END_CODES = { E_ALL_GATHERING: true };
    function isNormalEndCode(code) { return !!(code && NORMAL_END_CODES[String(code)]); }
    function errorStateText(code) {
      var c = String(code || '');
      var head = textOf(c) || '操作失败';
      if (c === CODES.E_SETOUT_REJECTED || c === CODES.E_LOCKED) return head;
      if (isNormalEndCode(c)) return joinSegs([head, sentSegOf()]);
      return joinSegs([head, sentSegOf()]);
    }
    // 运行中的阶段词表（QP-02 固定 6 个）：搜索中 / 等待搜索结果 / 跳转目标 / 出征中 / 等待出征回包 / 已派出。
    function stageWordOf() {
      if (run.phase === 'search') return '搜索中';
      if (run.phase === 'wait-result') return '等待搜索结果';
      if (run.phase === 'jump') return '跳转目标';
      if (run.phase === 'setout') return '出征中';
      if (run.phase === 'wait-setout-reply') return '等待出征结果';
      if (run.phase === 'done') return '已派出';
      return '';
    }
    // M-1（design §3.1 / spec §4.6）：运行态**恒有阶段段**。phase 落在 'idle' 的那些等待窗口
    // （E_NO_CARRY 退避 5s/15s/60s、搜索发包失败 1s 重试、E_TARGET_GONE 1s 重试、E_NO_SOLDIER 3s 重试）
    // 里 active 仍是 true，卡片按钮此时就是「停止」（66-ui-overview-cards 按 active 判定），
    // 状态行若退回空闲行就是同一屏的自相矛盾。所以这档固定落到已登记的阶段词「等待搜索结果」，
    // **不新增阶段词**（QP-02 的 6 个词表不变），空闲行只在 active===false 时出现。
    var IDLE_RUN_STAGE_WORD = '等待搜索结果';
    function stateText() {
      // QP-08：冷却期是逐字固定行，不拼任何尾段。
      if (cooldownActive()) return textOf(CODES.E_SETOUT_REJECTED) || CODES.E_SETOUT_REJECTED;
      // 设计 §3.1：错误终态行只在**真正终态**才写 —— 本轮已经结束（stop 把 lastCode 落成终态码）。
      // 运行中（active）不写终态行：E_NO_TARGET 只有四种资源类型都试过仍无结果才落成终态，
      // 没试完时换下一个资源类型继续跑（`nextResAfterMiss` 已把上一轮的错误码移出 lastCode，
      // 与 QP-08 冷却结束清 lastCode 同口径），状态行继续走运行态复合模板。
      if (!run.active) {
        if (run.lastCode && run.lastCode !== 'OK') return errorStateText(run.lastCode);
        return idleStateText();
      }
      // 运行中但这一拍没有阶段词（退避/重试等待窗口、刚换资源类型）：用已登记的阶段词兜底，
      // 绝不落回空闲行 —— active=true 时状态行段首只能是阶段词。
      var stage = stageWordOf();
      if (stage === '') stage = IDLE_RUN_STAGE_WORD;
      return joinSegs([stage, resSegOf(), sentSegOf(), remainSegOf(), lastSegOf()]);
    }
    function stop(code, deps) {
      var wasActive = run.active;
      var phaseBefore = run.phase;
      run.active = false;
      run.phase = 'idle';
      run.lastCode = String(code || '');
      run.cooldownUntil = 0;
      cancelTimers(deps);
      run.target = null;
      // 停止/结束必须把自己那条在途搜索的 pending 一起摘掉（41 的 owner=quick 条目 → 留墓碑）：
      // 只清 pendingSearch 不通知 41，那条请求在 TTL 内仍算「quick 在途」，迟到的回包会被归属成
      // quick 再交回来（此时没人等它）。摘掉之后迟到回包按 abandoned 丢弃。
      var seqOut = (run.pendingSearch && run.pendingSearch.seq !== undefined) ? run.pendingSearch.seq : null;
      if (run.pendingSearch) {
        var released = false;
        try {
          if (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto._releaseSearchPendingOf === 'function') {
            released = MobCampProto._releaseSearchPendingOf('quick', seqOut) === true;
          }
        } catch (eRelStop) { released = false; }
        try {
          Logger.info('quickgather/run', 'qg released pending search', {
            code: String(code || ''), released: released, pendingSeq: (seqOut === null ? null : seqOut),
            phase: phaseBefore, sent: run.sent
          });
        } catch (eRelLog) { warnSwallowed('18-quick-gather/stop', eRelLog); }
        run.pendingSearch = null;
      }
      if (wasActive) {
        try {
          Logger.info('quickgather/run', 'quick gather finished', {
            code: String(code || ''), sent: run.sent, skipped: run.skipped,
            elapsedMs: run.startedAt ? (Date.now() - run.startedAt) : 0,
            sentRes: (run.sentRes || []).slice(),
            normalEnd: isNormalEndCode(code),
            // 本轮派队记账（武将/士兵预留 + 队列余位快照）一并留痕，便于对日志核账。
            sentHeroes: (run.sentHeroIds || []).slice(),
            sentSoldiers: soldierSentTotalOf(),
            queueBudget: run.queueBudget, queueBudgetLeft: queueBudgetLeftOf(),
            via: 'stop'
          });
        } catch (eL) { warnSwallowed('18-quick-gather/stop', eL); }
      }
      // 本轮结束：已派资源/武将/士兵预留与开局基线一并清掉（下一轮重新记）。
      run.sentRes = [];
      run.baseGather = null;
      run.sentHeroIds = [];
      run.sentSoldiersByMeta = {};
      run.baseSoldierRows = null;
      run.queueBudget = null;
      return { ok: !code, code: String(code || ''), sent: run.sent, skipped: run.skipped };
    }
    // 本轮已派出的兵数合计（诊断用）。
    function soldierSentTotalOf() {
      var n = 0;
      try {
        Object.keys(run.sentSoldiersByMeta || {}).forEach(function (k) {
          var v = topNumOf(run.sentSoldiersByMeta[k]);
          if (v !== null && v > 0) n += v;
        });
      } catch (e0) { warnSwallowed('18-quick-gather/soldierSentTotalOf', e0); }
      return n;
    }
    function cancelTimers(deps) {
      var d = deps || {};
      ['timer', 'confirmTimer'].forEach(function (k) {
        var id = run[k];
        if (id === null || id === undefined) return;
        try { if (d.cancelTimer) d.cancelTimer(id); else clearTimeout(id); } catch (e0) { }
        run[k] = null;
      });
    }
    function start(deps) {
      var d = deps || {};
      if (run.active) return { ok: true, already: true };
      run.active = true;
      run.startedAt = Date.now();
      run.sent = 0; run.skipped = 0; run.lastCode = '';
      run.lastMissCode = '';
      run.lastSearch = null; run.lastSearchAt = 0; run.pendingSearch = null; run.target = null;
      run.lastAlloc = null; run.lastSend = null;
      run.triedRes = [];
      run.cooldownUntil = 0;
      // 本轮已派资源与开局基线（有效采集队数 = armyDatas 现有 + 本轮已派未反映）。
      run.sentRes = [];
      run.baseGather = gatherBaseOf(d);
      // 派队计算的三个开局快照 —— 已派武将（选将排除）、城内兵基线（净额）、队列余位（本轮路数上限）。
      run.sentHeroIds = [];
      run.sentSoldiersByMeta = {};
      run.baseSoldierRows = (function () {
        try { return (typeof d.citySoldierRows === 'function') ? soldierRowsNormOf(d.citySoldierRows()) : null; } catch (eBs) { return null; }
      })();
      run.queueBudget = queueBudgetOf(d);
      run.lastPlan = null;
      run.consumedReplies = [];
      // 新一次开始不继承上一轮的 E_NO_CARRY 连败计数（与 _reset 一致）：否则「上一轮失败 4 次停掉、
      // 用户再点开始」第一拍就再停，退避从 60s 而不是 5s 起算。
      run.noCarryStreak = 0;
      run.phase = 'idle';
      try {
        Logger.info('quickgather/run', 'qg started', {
          resType: '', level: (runtime.config.quickGather || {}).resLevel,
          unMinedOnly: (runtime.config.quickGather || {}).unMinedOnly,
          queueUsed: d.queue ? d.queue.used : null, queueLimit: d.queue ? d.queue.limit : null,
          queueRemain: d.queue ? d.queue.remain : null, queueVia: d.queue ? d.queue.via : '',
          queueBudget: run.queueBudget,
          soldierBaseTotal: (function () {
            var t = 0;
            Object.keys(run.baseSoldierRows || {}).forEach(function (k) { t += (run.baseSoldierRows[k] || {}).count || 0; });
            return t;
          })(),
          heroPoolSize: qgHeroPoolSize()
        });
      } catch (eS) { warnSwallowed('18-quick-gather/start', eS); }
      tick(d);
      return { ok: true };
    }
    function schedule(deps, ms, idOpt) {
      var d = deps || {};
      if (run.timer !== null && run.timer !== undefined) {
        try { if (d.cancelTimer) d.cancelTimer(run.timer); else clearTimeout(run.timer); } catch (e0) { }
      }
      var fn = function () { run.timer = null; tick(d); };
      run.timer = d.setTimer ? d.setTimer(fn, ms, idOpt || 'quickGather.tick') : setTimeout(fn, ms);
      return run.timer;
    }
    var _deps = null;
    function setDeps(d) { _deps = d || null; }

    // ---- 官方 @ onSearchResult：回包驱动 ----
    // 回包归属：43-mobcamp-attack 的 GcArmySetout 处理里，先问 mobSelfSendTakeOf（我们发的包才有一段归属窗口），
    // 再交给 noteSetoutReply；GcMapSearch 由 41-mobcamp-reply-peek 的 attributePending() 按 pending.quick 判断。
    //
    // 两个入口共用同一套归属校验（阻塞-1）：MsgBus 回包路径（41 handleSearchReply 里已按 pending
    // 归属核验过，会带上 { owner: 'quick' }）与 Notifier 事件路径（ON_MAP_SEARCH_RESULT 直接把
    // 游戏事件丢进来，必须自己核验）。核验不过的回包不能推进采集，也不能静默吞掉。
    function qgReplyNodeTypeOf(msg) {
      try {
        if (!msg) return null;
        var raw = safeFieldOf(msg, 'nodeId');
        if (raw && typeof raw === 'object') return topNumOf(safeFieldOf(raw, 'nodeType'));
        return topNumOf(safeFieldOf(msg, 'nodeType'));
      } catch (e0) { return null; }
    }
    // 没在等时，quick 归属的回包只能**丢弃**并留痕：它不属于营寨管线，交过去会在
    // mobHunt 候选里凭空造出一条 nodeType=NEW_RES 的伪流寇。
    //
    // 节流键按「谁在记（via）+ 为什么（why）」分桶：与 41 的 pending 记录各自独立计数，
    // 否则先写的一方会把另一方的记录吞掉（Evaluator 必须修-3）。
    function logQuickReplyDiscarded(msg, why, via) {
      try {
        var v = String(via || 'event');
        var w = String(why || 'not-waiting');
        if (!logThrottleOk('quickgather/reply-ignored|' + v + '|' + w, 3000)) return false;
        Logger.info('quickgather/reply-ignored', 'quick dropped', {
          ignored: true, discarded: true, why: w,
          owner: 'quick', nodeType: qgReplyNodeTypeOf(msg),
          expectNodeType: qgNewResNodeType(),
          pendingSeq: (run.pendingSearch && run.pendingSearch.seq !== undefined) ? run.pendingSearch.seq : null,
          resType: run.resType || '', level: run.level, via: v,
          active: !!run.active, phase: run.phase, sent: run.sent
        });
        return true;
      } catch (e0) { return false; }
    }
    // PsMapNodeType.NEW_RES：枚举读不到时用固定协议值兜底（与 41 的 newNodeResNodeType 同源）。
    function qgNewResNodeType() {
      var n = qgEnumNum('PsMapNodeType', 'NEW_RES');
      return (n === null) ? NEW_RES_NODE_TYPE_FALLBACK : n;
    }
    function noteSearchReply(msg, opts) {
      var o0 = (opts && typeof opts === 'object') ? opts : {};
      // 只有确实在等自己那条搜索回包时才认领。
      if (!run.active || run.phase !== 'wait-result' || !run.pendingSearch) {
        // 同一份 GcMapSearch 回包会经两个入口各来一次（事件 ON_MAP_SEARCH_RESULT 与 41 的 MsgBus
        // 归属）：先到的一方消费并登记 seq/报文身份，后到的一方是同一份回包的**第二次经过**，
        // 不是「没在等的外来回包」。这种情况直接认领（owner=quick 返回 true，41 记 consumed=true），
        // 只留一条 debug，不再写 reply-ignored/discarded 误报（真机日志里那条 not-waiting）。
        if (replyAlreadyConsumed(o0.seq, msg)) {
          try {
            if (logThrottleOk('quickgather/reply-consumed|dup', 1000)) {
              Logger.debug('quickgather/search', 'quick search reply already consumed (duplicate entry)', {
                consumed: true, duplicate: true, alreadyConsumed: true, resType: run.resType || '',
                level: run.level, via: String(o0.via || 'event'),
                pendingSeq: (o0.seq === undefined ? null : o0.seq),
                active: !!run.active, phase: run.phase, sent: run.sent, cameraMoved: false
              });
            }
          } catch (eDupS) { warnSwallowed('18-quick-gather/noteSearchReply#dup', eDupS); }
          return String(o0.owner || '') === 'quick';
        }
        // 没在等：41 已按 pending 把这条回包归属成 quick（owner='quick'）时必须丢弃；
        // 这条记录的**实际产生方是 41**（41-mobcamp-reply-peek 的 handleSearchReply 写
        // quickgather/reply-ignored: pending / expectNodeType / pendingSeq / via:'pending'），
        // 18 这里再记一遍只会和 41 抢同一个节流窗口、把 41 那条吞掉（Evaluator 必须修-3），
        // 所以本路径只判定归属、不重复留痕。
        // 事件入口没有归属信息，只在 nodeType 指向 NEW_RES 时留一条丢弃痕迹（其余是别人的回包）。
        if (String(o0.owner || '') === 'quick') return false;
        var nt0 = qgReplyNodeTypeOf(msg);
        var want0 = qgNewResNodeType();
        if (nt0 !== null && nt0 === want0) logQuickReplyDiscarded(msg, 'not-waiting', 'event');
        return false;
      }
      msg = msg || null;
      var pend = run.pendingSearch;
      var o = (opts && typeof opts === 'object') ? opts : {};
      var gate = null;
      try {
        if (o.owner !== undefined && o.owner !== null) {
          // 调用方（41 的 pending 归属路径）已经核验过归属，直接采信它的结论。
          gate = { ok: (String(o.owner) === 'quick'), owner: String(o.owner), why: 'attributed-owner' };
        } else if (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto._quickReplyOwnerOk === 'function') {
          gate = MobCampProto._quickReplyOwnerOk(msg, pend.seq);
        } else {
          gate = { ok: false, owner: '', why: 'no-owner-gate' };
        }
      } catch (eGate) { gate = { ok: false, owner: '', why: 'owner-gate-error' }; }
      if (!gate || gate.ok !== true) {
        // 外来 owner 的搜索回包（营寨 owner 的资源回包、别人的搜索等）不能推进一键采集：
        // 忽略并记节流日志，队列/相位保持不变，等下一条属于自己的回包。
        try {
          if (logThrottleOk('quickgather/reply-ignored|' + String((gate && gate.why) || 'unknown'), 3000)) {
            Logger.info('quickgather/reply-ignored', 'qg foreign search', {
              ignored: true, why: (gate && gate.why) || 'unknown',
              owner: (gate && gate.owner) || '', nodeType: (gate && gate.nodeType === undefined) ? null : (gate && gate.nodeType),
              expectNodeType: (gate && gate.expectNodeType === undefined) ? null : (gate && gate.expectNodeType),
              pendingSeq: (pend.seq === undefined ? null : pend.seq),
              resType: pend.resType, level: pend.level, via: String(o.via || 'event'),
              phase: run.phase
            });
          }
        } catch (eIgn) { warnSwallowed('18-quick-gather/noteSearchReply', eIgn); }
        return false;
      }
      run.pendingSearch = null;
      cancelTimerField('timer', _deps);
      // 这条回包已被本入口消费：登记 seq/报文身份，让同一份回包从另一个入口再进来时
      // 识别成「已消费」而不是误报「没在等 → 丢弃」。
      noteConsumedReply((pend && typeof pend.seq === 'number') ? pend.seq : o.seq, msg);
      var x = topNumOf(safeFieldOf(msg, 'x'));
      var y = topNumOf(safeFieldOf(msg, 'y'));
      var nidRaw = safeFieldOf(msg, 'nodeId');
      var nid = '';
      if (nidRaw && typeof nidRaw === 'object') {
        var inner = safeFieldOf(nidRaw, 'nodeId');
        if (inner !== undefined && inner !== null) nid = String(typeof inner.valueOf === 'function' ? inner.valueOf() : inner);
      } else if (nidRaw !== null && nidRaw !== undefined) {
        nid = String(typeof nidRaw.valueOf === 'function' ? nidRaw.valueOf() : nidRaw);
      }
      try {
        Logger.info('quickgather/search', 'quick gather search reply', {
          resType: pend.resType, level: pend.level, unMinedOnly: pend.unMinedOnly,
          cacheHit: false, nodes: nid !== '' ? 1 : 0, ok: true,
          x: x, y: y, nodeId: qgMaskId(nid), empty: (nid === '' && x === null)
        });
      } catch (eL) { warnSwallowed('18-quick-gather/noteSearchReply', eL); }
      if (nid === '' && x === null) {
        // 空结果：不原地重试同一类型，立刻换下一个资源类型（全试完由 planTick 停止并提示）。
        run.skipped++;
        run.lastCode = 'E_NO_TARGET';
        nextResAfterMiss(_deps, 'empty-reply');
        return true;
      }
      onSearchResult([{ x: x, y: y, nodeId: nid }], _deps);
      return true;
    }
    function cancelTimerField(name, deps) {
      var id = run[name];
      if (id === null || id === undefined) return;
      try { if (deps && deps.cancelTimer) deps.cancelTimer(id); else clearTimeout(id); } catch (e0) { }
      run[name] = null;
    }
    // 官方 onSearchResult 的资源分支：记 quickGatherTarget → jumpToMapPos → 回调里 0.3s 后读网格。
    function onSearchResult(nodes, deps) {
      if (!run.active) return { ok: false, reason: 'not-active' };
      var d = deps || _deps || {};
      // 回包已到达：清掉在途标记与防呆超时，后续只按本次结果推进。
      if (run.pendingSearch) {
        run.pendingSearch = null;
        cancelTimerField('timer', d);
      }
      // 同一时刻只处理一个目标：已在跳转/出征/等回包时不重复开新目标。
      if (run.phase === 'jump' || run.phase === 'setout' || run.phase === 'wait-setout-reply') {
        return { ok: false, reason: 'busy', phase: run.phase };
      }
      // 官方 checkQuickGatherCondition 在派兵前再查一次：已 4 条采集 / 队列满 → 结束本轮。
      try {
        var qNow = (typeof d.queueOf === 'function') ? d.queueOf() : d.queue;
        if (qNow && typeof qNow.remain === 'number' && qNow.remain <= 0) {
          return stop('E_QUEUE_FULL', d);
        }
        // maxPerRun=null 的上限是「本轮可用余位」（min(remain, 开局快照-已派)）：读不到就不出征（与 tick 门禁一致）。
        var capNow = maxPerRunOf(d);
        if (capNow.max <= 0) {
          // 本轮余位快照发满 → 正常收工，不再发游戏必拒的出征包。
          if (capNow.via === 'queue-budget') return stop('', d);
          try { Logger.warn('quickgather/run', 'qg no queue', { code: 'E_QUEUE_UNKNOWN', via: capNow.via, remain: (capNow.remain === undefined ? null : capNow.remain) }); } catch (eLq) { }
          return { ok: false, reason: 'no-queue' };
        }
        // 官方 checkQuickGatherCondition 的另一半：有效采集队数到 4 队上限 → 本轮正常收工。
        var effSearch = gatherEffectiveOf(
          (typeof d.armyDatasOf === 'function') ? (d.armyDatasOf() || []) : (d.armyDatas || []),
          run.sentRes, run.baseGather
        );
        if (effSearch.effective >= QG_MAX_GATHER_TEAMS) {
          try {
            Logger.info('quickgather/run', 'qg finished', {
              code: CODES.E_ALL_GATHERING, reason: 'all-gathering', cap: QG_MAX_GATHER_TEAMS,
              resCount: effSearch.effective, existingGather: effSearch.existingCount,
              pendingGather: effSearch.pendingCount, sentRes: (run.sentRes || []).slice(),
              sent: run.sent, skipped: run.skipped, normalEnd: true
            });
          } catch (eLe) { warnSwallowed('18-quick-gather/onSearchResult#cap', eLe); }
          run.target = null;
          run.phase = 'idle';
          return stop(CODES.E_ALL_GATHERING, d);
        }
      } catch (eQn) { warnSwallowed('18-quick-gather/onSearchResult', eQn); }
      var list = Array.isArray(nodes) ? nodes : [];
      if (list.length === 0) {
        run.skipped++;
        return nextResAfterMiss(d, 'empty-list');
      }
      var n = list[0] || {};
      if (typeof n.x !== 'number' || typeof n.y !== 'number') {
        run.skipped++;
        run.lastCode = 'E_NO_TARGET';
        return nextResAfterMiss(d, 'no-coords');
      }
      run.target = { x: n.x, y: n.y, nodeId: String(n.nodeId || ''), jumpReady: false };
      run.phase = 'jump';
      var t = run.target;
      var jumped = false;
      try {
        jumped = (typeof d.jumpToPos === 'function') ? !!d.jumpToPos(n.x, n.y, function onJumped() {
          // 官方：跳转回调里 scheduleOnce(onQuickGatherJumpDelay, .3)
          if (!run.active || run.target !== t) return;
          run.timer = (d.setTimer ? d.setTimer(function () {
            run.timer = null;
            t.jumpReady = true;
            onQuickGatherMapUpdate();
          }, 300, 'quickGather.jump-delay') : setTimeout(function () {
            t.jumpReady = true;
            onQuickGatherMapUpdate();
          }, 300));
        }) : false;
      } catch (eJ) { jumped = false; }
      if (!jumped) {
        // 跳转不可用时也不猜网格：直接按 jumpReady 立即读一次（occupyData 由 uid 校验兜底）。
        t.jumpReady = true;
        onQuickGatherMapUpdate();
      }
      return { ok: true, target: { x: n.x, y: n.y } };
    }
    // 官方 onQuickGatherMapUpdate：读网格 → uid===nodeId → carry → sendMarchMsg。
    function onQuickGatherMapUpdate() {
      var d = _deps || {};
      var t = run.target;
      if (!run.active || !t || !t.jumpReady) return { ok: false, reason: 'not-ready' };
      var occ = qgOccupyOf(t.x, t.y);
      var uid = qgNodeIdOf(occ);
      // 读到了占据数据但不是自己的目标 → 官方 i.uid===e.nodeId 不成立，换下一个。
      if (occ && t.nodeId !== '' && uid !== t.nodeId) {
        try {
          Logger.info('quickgather/alloc', 'quick grid not ours', {
            nodeId: qgMaskId(t.nodeId), gridUid: qgMaskId(uid), occupy: true,
            x: t.x, y: t.y, carry: null, soldierTotal: null, heroes: [], via: 'occupy-uid-mismatch'
          });
        } catch (eL0) { warnSwallowed('18-quick-gather/onQuickGatherMapUpdate', eL0); }
        run.target = null;
        run.phase = 'idle';
        // 1s 重试窗口不是终态：只进诊断字段 lastMissCode，不进「上次」段（见 noteRetryCode）。
        noteRetryCode('E_TARGET_GONE');
        schedule(d, 1000);
        return { ok: false, reason: 'E_TARGET_GONE' };
      }
      // 官方 onQuickGatherMapUpdate 在这里也会 checkQuickGatherCondition() 再出征：
      // 有效采集队数到 4 队上限就收工（正常完结），绝不再发第 5 队。
      try {
        var effNow = gatherEffectiveOf(
          (typeof d.armyDatasOf === 'function') ? (d.armyDatasOf() || []) : (d.armyDatas || []),
          run.sentRes, run.baseGather
        );
        if (effNow.effective >= QG_MAX_GATHER_TEAMS) {
          try {
            Logger.info('quickgather/run', 'qg finished', {
              code: CODES.E_ALL_GATHERING, reason: 'all-gathering', cap: QG_MAX_GATHER_TEAMS,
              resCount: effNow.effective, existingGather: effNow.existingCount, pendingGather: effNow.pendingCount,
              sentRes: (run.sentRes || []).slice(), sent: run.sent, skipped: run.skipped, normalEnd: true
            });
          } catch (eLc) { warnSwallowed('18-quick-gather/onQuickGatherMapUpdate#cap', eLc); }
          run.target = null;
          run.phase = 'idle';
          return stop(CODES.E_ALL_GATHERING, d);
        }
      } catch (eCapNow) { warnSwallowed('18-quick-gather/onQuickGatherMapUpdate#capCheck', eCapNow); }
      var carryInfo = qgCarryOf(occ);
      // 网格读不到携带量时，用 deps 提供的目标携带量（真机同样读网格，读不到仍返回 null）。
      if (carryInfo.carry === null && typeof d.capacity === 'function') {
        var capTarget = null;
        try { capTarget = d.capacity({ x: t.x, y: t.y }); } catch (eCapT) { capTarget = null; }
        if (typeof capTarget === 'number' && isFinite(capTarget) && capTarget > 0) {
          carryInfo.carry = capTarget;
          carryInfo.via = (carryInfo.via ? carryInfo.via + '+' : '') + 'deps.capacity';
        }
      }
      if (carryInfo.carry === null) {
        run.noCarryStreak = (run.noCarryStreak || 0) + 1;
        var backoff = noCarryBackoffMs(run.noCarryStreak);
        try {
          Logger.warn('quickgather/alloc', 'quick carry unknown', {
            nodeId: qgMaskId(t.nodeId), carry: null, soldierTotal: null, heroes: [],
            via: carryInfo.via || 'carry-unknown', metaId: carryInfo.metaId || '',
            resType: carryInfo.resType || '', resCarry: carryInfo.resCarry, resReversed: carryInfo.resReversed,
            streak: run.noCarryStreak, backoffMs: backoff, x: t.x, y: t.y
          });
        } catch (eL1) { warnSwallowed('18-quick-gather/onQuickGatherMapUpdate', eL1); }
        run.target = null;
        run.phase = 'idle';
        // 退避重试窗口不是终态：只进诊断字段 lastMissCode（落成终态时由 stop('E_NO_CARRY') 写 lastCode）。
        noteRetryCode('E_NO_CARRY');
        // 读不到携带量是数据问题，不是瞬时抖动：指数退避，连续多次仍读不到就停止，不再 1s 静默空转。
        if (backoff === null) {
          try { Logger.warn('quickgather/run', 'qg carry unknown', { code: 'E_NO_CARRY', streak: run.noCarryStreak }); } catch (eL1b) { }
          return stop('E_NO_CARRY', d);
        }
        schedule(d, backoff, 'quickGather.no-carry-retry');
        return { ok: false, reason: 'E_NO_CARRY' };
      }
      run.noCarryStreak = 0;
      return sendMarchMsg(t.x, t.y, carryInfo.carry, carryInfo);
    }
    // QP-08：出征被拒（服务端拒绝 / 回包 code 非 0）→ 结束这一路、进入 rejectCooldownMs 冷却：
    // 冷却期内不发起搜索、不出征（tick 直接返回 cooldown，状态行逐字「出征被拒绝 · 冷却中」）；
    // 冷却结束后下一轮从**下一个资源类型**开始（被拒的类型记进 triedRes，不重复打同一类型）。
    function enterRejectCooldown(deps, why) {
      var d = deps || _deps || {};
      var cfg = runtime.config.quickGather || {};
      var coolMs = (typeof cfg.rejectCooldownMs === 'number' && isFinite(cfg.rejectCooldownMs) && cfg.rejectCooldownMs > 0)
        ? Math.floor(cfg.rejectCooldownMs) : 60000;
      run.skipped++;
      run.lastCode = 'E_SETOUT_REJECTED';
      run.target = null;
      run.phase = 'idle';
      run.cooldownUntil = Date.now() + coolMs;
      markTriedRes(why || 'setout-rejected');
      schedule(d, coolMs, 'quickGather.reject-cooldown');
      try {
        Logger.warn('quickgather/send', 'quick setout cd', {
          code: 'E_SETOUT_REJECTED', why: String(why || ''), resType: run.resType,
          cooldownMs: coolMs, next: 'next-res-type', tried: run.triedRes.slice(),
          sent: run.sent, skipped: run.skipped
        });
      } catch (e0) { warnSwallowed('18-quick-gather/enterRejectCooldown', e0); }
      return { ok: false, reason: 'E_SETOUT_REJECTED', cooldownMs: coolMs };
    }
    // 官方 sendMarchMsg(x, y, resCarry*resReversed)
    function sendMarchMsg(x, y, carry, carryInfo) {
      var d = _deps || {};
      var heroes = [];
      try { heroes = (typeof d.pickHeroes === 'function') ? (d.pickHeroes() || []) : []; } catch (eH) { heroes = []; }
      if (!Array.isArray(heroes)) heroes = [];
      // 选将排除集（本轮已派 + 当前已在行军的武将）：只在日志里做诊断 —— 真正的排除在选将层
      // （51b 的 getDefaultHeroFormation 复刻 + 66 的 pickHeroes 把这份清单传进去）。
      var excludedIds = [];
      try { excludedIds = heroExcludeIdsOf(d); } catch (eEx0) { excludedIds = []; }
      var heroPoolSize = qgHeroPoolSize();
      // 可用武将 0 人（已派 + 已在行军的都排除后）→ 本地停止本轮，绝不发游戏必拒的包
      // （官方 getDefaultHeroFormation 也会在没人可派时返回空，游戏随后弹「没足够的队伍」）。
      if (heroes.length === 0) {
        run.skipped++;
        try {
          Logger.warn('quickgather/send', 'qg stopped: no available heroes', {
            code: CODES.E_NO_TEAM, nodeId: qgMaskId(String(run.target ? run.target.nodeId : '')),
            heroes: [], heroPoolSize: heroPoolSize, heroesExcluded: excludedIds.length,
            heroesSentReserved: (run.sentHeroIds || []).length, heroesReserved: excludedIds.slice(0, 6),
            ok: false, err: 'no-team', sent: run.sent, resType: run.resType
          });
        } catch (eNT) { warnSwallowed('18-quick-gather/sendMarchMsg#noTeam', eNT); }
        run.target = null;
        run.phase = 'idle';
        return stop(CODES.E_NO_TEAM, d);
      }
      var cap = qgCapacityOf(heroes);
      var alloc = null;
      var via = '';
      var netSoldiers = null;
      // 官方分配结果（含 carryTarget / carryGot / allocationByLv 等对账字段）；只在走官方口径时有值。
      var allocInfo = null;
      try {
        if (typeof d.allocSoldiers === 'function') {
          alloc = d.allocSoldiers(carry, cap.cap, heroes);
          via = (alloc && alloc.via) ? String(alloc.via) : 'deps.allocSoldiers';
        } else {
          // 官方 sendMarchMsg：a = initialTroopCapacity + getHeroSoldierCapacity(heroes)*(1+ratio)（=
          // **总兵量上限**）；o = 城内兵按等级汇总；c = getResCollectDefaultAllocation(carry, a, o)；
          // h = getSoldierFormation(c, r)（r = getSoldierData(false, AUTORECOMMEDSETOUT)）。
          // 读不到容量(cap.cap)就不发：绝不拿「可用兵力全带上」（那会无视容量上限，日志里 soldierTotal 远大于 capacity）。
          var SS = (typeof SearchSession !== 'undefined' && SearchSession) ? SearchSession : null;
          // 城内兵按「本轮已派但还没反映」的净额算 —— 还没扣的我们自己扣，已反映的（base-cur
          // 已经降下来）不再重复扣。净额为空（兵都用完）→ allocation 为空 → 下面的 E_NO_SOLDIER 停。
          netSoldiers = soldierNetOf(d);
          var useNet = (netSoldiers && netSoldiers.via !== 'none');
          var cityByLevel = useNet ? netSoldiers.byLevel
            : ((typeof d.cityByLevel === 'function') ? (d.cityByLevel() || {}) : null);
          var cityRows = useNet ? netSoldiers.rows
            : ((typeof d.citySoldierRows === 'function') ? (d.citySoldierRows() || {}) : null);
          if (cap.cap === null) {
            via = 'capacity-unknown';
          } else if (!SS || typeof SS._rallyResCollectAllocationOf !== 'function'
            || typeof SS._rallySoldierFormationOf !== 'function') {
            via = 'alloc-api-missing';
          } else if (!cityByLevel || !cityRows) {
            via = 'city-soldiers-unknown';
          } else {
            allocInfo = SS._rallyResCollectAllocationOf(carry, cap.cap, cityByLevel);
            var formMap = (allocInfo) ? SS._rallySoldierFormationOf(allocInfo, cityRows) : null;
            // 摊派结果不得超过各兵种的净额（兵不够时只能带走有的这些）。
            if (formMap && cityRows) formMap = clampFormationOf(formMap, cityRows);
            if (formMap && Object.keys(formMap).length > 0) {
              var ft = 0;
              Object.keys(formMap).forEach(function (k) { ft += formMap[k]; });
              alloc = { map: formMap, total: ft, via: 'official-alloc' };
              via = 'official-alloc(' + String((allocInfo && allocInfo.via) || 'none') + ')';
            } else {
              via = 'official-alloc-empty(' + String((allocInfo && allocInfo.via) || 'none') + ')';
            }
          }
        }
      } catch (eA) { alloc = null; }
      var soldiers = alloc && alloc.map ? alloc.map : null;
      var total = alloc && typeof alloc.total === 'number' ? alloc.total : 0;
      var setoutType = qgEnumNum('PsArmyType', 'GATHER_NEW_RES');
      var nodeType = qgEnumNum('PsMapNodeType', 'NEW_RES');
      // 官方分配的对账字段：兵等级→兵数（样例，最多 8 级）、目标运力与已达运力。
      var allocByLv = null;
      if (allocInfo && allocInfo.map && typeof allocInfo.map === 'object') {
        allocByLv = {};
        Object.keys(allocInfo.map).slice(0, 8).forEach(function (k) { if (allocInfo.map[k] > 0) allocByLv[k] = allocInfo.map[k]; });
      }
      var carryGot = (allocInfo && typeof allocInfo.carryGot === 'number') ? allocInfo.carryGot : null;
      var logAlloc = function (okSend, err) {
        try {
          Logger.info('quickgather/alloc', 'quick gather allocated', {
            nodeId: qgMaskId(String(run.target ? run.target.nodeId : '')), carry: carry,
            soldierTotal: total, heroes: heroes.slice(0, 4), via: via || 'unknown',
            capacity: cap.cap, capacityVia: cap.via,
            initialTroopCapacity: cap.initial, heroSoldierCapacity: cap.heroCap, addRatio: cap.addRatio,
            soldierKinds: soldiers ? Object.keys(soldiers).length : 0,
            // 官方 getResCollectDefaultAllocation 对账：目标运力 / 已达运力 / 兵等级分配 / 分配口径。
            carryTarget: carry, carryGot: carryGot,
            allocationByLv: allocByLv,
            allocationTotal: allocInfo ? allocInfo.total : null,
            allocationVia: allocInfo ? allocInfo.via : '',
            carryVia: allocInfo ? allocInfo.carryVia : '',
            capacityOverSoldiers: (cap.cap !== null && typeof total === 'number') ? (total > cap.cap) : null,
            resType: carryInfo ? carryInfo.resType : '', resCarry: carryInfo ? carryInfo.resCarry : null,
            resReversed: carryInfo ? carryInfo.resReversed : null,
            // 派队计算诊断（对账用，不刷屏：每队一次）：
            // 武将池 / 已排除（本轮已派 + 已在行军）/ 士兵净额与未反映的预留 / 队列余位快照。
            heroPoolSize: heroPoolSize,
            heroesExcluded: excludedIds.length,
            heroesSentReserved: (run.sentHeroIds || []).length,
            heroesReserved: excludedIds.slice(0, 6),
            soldiersNetTotal: netSoldiers ? netSoldiers.total : null,
            soldiersReservedPending: netSoldiers ? netSoldiers.pending : null,
            soldiersReflected: netSoldiers ? netSoldiers.reflected : null,
            queueBudget: run.queueBudget,
            queueBudgetLeft: queueBudgetLeftOf()
          });
          Logger.info('quickgather/send', 'quick gather setout', {
            nodeId: qgMaskId(String(run.target ? run.target.nodeId : '')), x: x, y: y,
            setoutType: setoutType, nodeType: nodeType, ok: !!okSend, err: err || '',
            // 与 alloc 日志同源的对账字段：容量 / 实际出兵 / 目标运力与已达运力 / 兵等级分配。
            capacity: cap.cap, soldierTotal: total, carryTarget: carry, carryGot: carryGot,
            allocationByLv: allocByLv
          });
        } catch (eL) { warnSwallowed('18-quick-gather/sendMarchMsg', eL); }
      };
      if (!soldiers || total <= 0) {
        run.skipped++;
        run.lastCode = 'E_NO_SOLDIER';
        logAlloc(false, 'no-soldier');
        run.target = null;
        run.phase = 'idle';
        schedule(d, 3000);
        return { ok: false, reason: 'E_NO_SOLDIER' };
      }
      // 本队的武将/士兵：**发出成功后才入账**（失败/被拒不入预留，见 enterRejectCooldown）。
      run.lastAlloc = {
        carry: carry, total: total, via: via, capacity: cap.cap, capacityVia: cap.via,
        carryGot: carryGot, allocationByLv: allocByLv, allocationVia: (allocInfo ? allocInfo.via : ''),
        heroes: heroes.slice(), soldiers: soldiers
      };
      var r = null;
      try {
        r = d.sendSetout ? d.sendSetout({ x: x, y: y, nodeId: run.target ? run.target.nodeId : '' }, soldiers, heroes) : { ok: false, err: 'no-send-setout' };
      } catch (eS) { r = { ok: false, err: String(eS && eS.message || eS) }; }
      logAlloc(!!(r && r.ok), (r && r.err) || '');
      run.lastSend = { x: x, y: y, ok: !!(r && r.ok), err: (r && r.err) || '', at: Date.now() };
      if (!r || !r.ok) {
        // QP-08：出征被拒 → 结束这一路、进入 rejectCooldownMs 冷却（冷却期内不搜索、不出征），
        // 冷却结束后从下一个资源类型开始（被拒的类型记进 triedRes，不重复打同一类型）。
        return enterRejectCooldown(d, 'send-failed');
      }
      // 官方 sendMsg 之后是 startQuickGatherTimeout（3s）+ 回包 CgArmySetout 再 quickGatherRes()。
      // 我们自己发包时 MsgMgr 没有回包回调：noteSetoutReply 只能靠 GcArmySetout 广播被动到达，
      // 而广播不是 ack（43-mobcamp-attack 的注释也是这么写的）。所以按「发出即一队」继续派下一队，
      // 3s 确认超时只在确实绑定了回包通道（awaitSetoutReply）时才等。
      var canAwaitReply = (d.awaitSetoutReply === true) || (d.setoutReplyBound === true);
      if (!canAwaitReply) {
        commitSent(d);
        return { ok: true, awaitReply: false };
      }
      run.phase = 'wait-setout-reply';
      startConfirmTimeout(d);
      return { ok: true, awaitReply: true };
    }
    // 本次最多派几路：maxPerRun 为数字就用它；为 null 时取本轮可用余位
    // = min(当前 remain, 开局余位快照 - 本轮已派)。当前 remain 更小取更小（服务端已扣过时立刻反映），
    // 服务端还没扣（旧日志里 remain 一直是旧值）时靠快照兜住。读不到就不发，绝不兜底成固定 4 路。
    function maxPerRunOf(deps, cfg0) {
      var cfg = cfg0 || (runtime.config.quickGather || {});
      var d = deps || {};
      var q = null;
      try { q = (typeof d.queueOf === 'function') ? d.queueOf() : d.queue; } catch (eQ) { q = null; }
      var remain = (q && typeof q.remain === 'number' && isFinite(q.remain)) ? q.remain : null;
      var left = queueBudgetLeftOf();
      var effRemain = (left === null) ? remain : ((remain === null) ? left : Math.min(remain, left));
      var out = { max: 0, via: '', remain: remain, budgetLeft: left, effRemain: effRemain };
      if (typeof cfg.maxPerRun === 'number' && isFinite(cfg.maxPerRun) && cfg.maxPerRun > 0) {
        out.max = Math.floor(cfg.maxPerRun); out.via = 'maxPerRun'; return out;
      }
      // 本轮余位快照用尽：正常收工（既不是队列满，也不是上限未知）。
      if (left !== null && left <= 0) { out.max = 0; out.via = 'queue-budget'; return out; }
      if (effRemain === null || effRemain <= 0) { out.max = 0; out.via = 'remain-unknown'; return out; }
      out.max = effRemain; out.via = (left === null) ? 'remain' : 'remain-budget';
      return out;
    }
    // 成功发出一队后入账：武将（下一队选将时排除）+ 兵种数量（下一队的净额扣减）+ 资源类型。
    // 只在**确认发出**后调用：发包失败/被拒不入预留（见 enterRejectCooldown）。
    function recordSentAlloc() {
      try {
        var a = run.lastAlloc || null;
        if (!a) return;
        if (!Array.isArray(run.sentHeroIds)) run.sentHeroIds = [];
        (Array.isArray(a.heroes) ? a.heroes : []).forEach(function (hid) {
          var s = String(hid === null || hid === undefined ? '' : hid).trim();
          if (s === '' || s === '0') return;
          if (run.sentHeroIds.indexOf(s) === -1) run.sentHeroIds.push(s);
        });
        var sol = (a.soldiers && typeof a.soldiers === 'object') ? a.soldiers : null;
        if (!sol) return;
        if (!run.sentSoldiersByMeta || typeof run.sentSoldiersByMeta !== 'object') run.sentSoldiersByMeta = {};
        Object.keys(sol).forEach(function (k) {
          var n = topNumOf(sol[k]);
          if (n === null || n <= 0) return;
          var key = String(k);
          run.sentSoldiersByMeta[key] = (run.sentSoldiersByMeta[key] || 0) + n;
        });
      } catch (eR) { warnSwallowed('18-quick-gather/recordSentAlloc', eR); }
    }
    // 派出一队之后的收尾：按本轮余位快照 / 固定路数上限决定「继续下一队」还是结束本轮。
    // 返回 true = 本轮已停（不再排下一拍），false = 继续。
    function afterSentOf(deps) {
      var d = deps || _deps || {};
      var cfg = runtime.config.quickGather || {};
      var cap = maxPerRunOf(d, cfg);
      run.lastMaxPerRun = {
        max: cap.max, via: cap.via, remain: (cap.remain === undefined ? null : cap.remain),
        budgetLeft: cap.budgetLeft
      };
      if (cap.max <= 0) {
        // 本轮余位快照发满：正常收工（不是队列满/未知）。
        if (cap.via === 'queue-budget') { stop('', d); return true; }
        try {
          Logger.warn('quickgather/run', 'quick gather: no queue', {
            code: (cap.remain === 0 ? 'E_QUEUE_FULL' : 'E_QUEUE_UNKNOWN'), via: cap.via,
            remain: (cap.remain === undefined ? null : cap.remain), sent: run.sent
          });
        } catch (eL0) { warnSwallowed('18-quick-gather/afterSentOf', eL0); }
        stop(cap.remain === 0 ? 'E_QUEUE_FULL' : 'E_QUEUE_UNKNOWN', d);
        return true;
      }
      // 配置了固定路数上限（maxPerRun）时按它收口。
      if (typeof cfg.maxPerRun === 'number' && isFinite(cfg.maxPerRun) && cfg.maxPerRun > 0 && run.sent >= cap.max) {
        stop('', d);
        return true;
      }
      return false;
    }
    // 回包入口之外的「已发出即计数」路径：没有回包通道时按发出算一队。
    // 官方是在 CgArmySetout 回包里才 quickGatherRes() 派下一队；没有 ack 时用一个短间隔代替，
    // 不立刻重搜（队列/网格在服务端确认前还没更新，立刻搜会拿到同一个目标）。
    function commitSent(deps) {
      var d = deps || _deps || {};
      run.sent++;
      noteSentRes(d);
      recordSentAlloc();
      run.target = null;
      run.phase = 'done';
      var cfg = runtime.config.quickGather || {};
      if (afterSentOf(d)) return;
      schedule(d, (typeof cfg.postSetoutGapMs === 'number' && cfg.postSetoutGapMs > 0) ? cfg.postSetoutGapMs : 800, 'quickGather.next');
    }
    function startConfirmTimeout(d) {
      cancelTimerField('confirmTimer', d);
      var ms = (runtime.config.quickGather || {}).confirmTimeoutMs || 3000;
      var cb = function () {
        run.confirmTimer = null;
        if (run.phase !== 'wait-setout-reply') return;
        try { Logger.warn('quickgather/send', 'setout t/o', { nodeId: qgMaskId(String(run.target ? run.target.nodeId : '')), ok: false, err: 'E_CONFIRM_TIMEOUT' }); } catch (e0) { }
        run.phase = 'idle';
        run.target = null;
        run.lastCode = 'E_CONFIRM_TIMEOUT';
        stop('E_CONFIRM_TIMEOUT', d);
      };
      run.confirmTimer = d.setTimer ? d.setTimer(cb, ms, 'quickGather.confirm-timeout') : setTimeout(cb, ms);
    }
    // 出征回包的 setoutType：回包可能是 { msg, via, ... }（mobUnpack 口径），也可能是裸消息。
    function qgSetoutTypeOf(res) {
      if (!res || typeof res !== 'object') return null;
      var src = (res.msg && typeof res.msg === 'object') ? res.msg : res;
      var st = topNumOf(safeFieldOf(src, 'setoutType'));
      if (st === null) {
        var md = safeFieldOf(src, 'marchData');
        if (md && typeof md === 'object') st = topNumOf(safeFieldOf(md, 'setoutType'));
      }
      return st;
    }
    // CgArmySetout 回包：官方在回包里 quickGatherRes() 派下一队。
    // 官方 UiMapSearch.onArmySetout 只认 setoutType === PsArmyType.GATHER_NEW_RES(35)：
    // 417 是广播，集结加入(11)/发起(77) 之类的回包跟采集出征无关，绝不能被当成确认（阻塞-1）。
    function noteSetoutReply(res) {
      if (!run.active || run.phase !== 'wait-setout-reply') return false;
      var st = qgSetoutTypeOf(res);
      var want = qgEnumNum('PsArmyType', 'GATHER_NEW_RES');
      if (want === null) want = GATHER_NEW_RES_FALLBACK;
      if (st === null || st !== want) {
        try {
          if (logThrottleOk('quickgather/setout-ignored|' + String(st), 3000)) {
            Logger.info('quickgather/reply-ignored', 'qg foreign setout', {
              ignored: true, why: (st === null ? 'setoutType-unreadable' : 'setoutType-mismatch'),
              setoutType: st, expectSetoutType: want, via: 'noteSetoutReply',
              pendingSeq: (run.pendingSearch && run.pendingSearch.seq !== undefined) ? run.pendingSearch.seq : null,
              phase: run.phase
            });
          }
        } catch (eSt) { warnSwallowed('18-quick-gather/noteSetoutReply', eSt); }
        return false;
      }
      cancelTimerField('confirmTimer', _deps);
      var code = null;
      try {
        if (res && typeof res === 'object') {
          var m = (res.msg && typeof res.msg === 'object') ? res.msg : null;
          var src = m || res;
          if (src.code !== undefined && src.code !== null) code = topNumOf(src.code);
          else if (src.result !== undefined && src.result !== null) code = topNumOf(src.result);
        }
      } catch (e0) { code = null; }
      if (code !== null && code !== 0) {
        // 回包 code 非 0 = 服务端拒绝出征：与发包失败同一条 QP-08 路径（冷却 + 下一资源类型）。
        try { Logger.warn('quickgather/send', 'quick setout rej', { code: code, ok: false, err: 'E_SETOUT_REJECTED' }); } catch (e1) { }
        enterRejectCooldown(_deps, 'reply-code-' + code);
        return true;
      }
      run.sent++;
      noteSentRes(_deps);
      recordSentAlloc();
      run.target = null;
      run.phase = 'done';
      if (afterSentOf(_deps)) return true;
      // 同一调用栈里继续下一队（官方也是在回包回调里直接 quickGatherRes()）。
      run.phase = 'idle';
      try { tick(_deps); } catch (eNext) { }
      return true;
    }
    // 一次 tick：门禁 → 搜索。回包到达后由 noteSearchReply → onSearchResult → onQuickGatherMapUpdate → sendMarchMsg 推进。
    function tick(deps) {
      var d = deps || _deps || {};
      if (!run.active) return { action: 'idle' };
      // QP-08：冷却期内不发起搜索、不出征（无论这一拍是谁唤起的）。
      if (cooldownActive()) return { action: 'cooldown', until: run.cooldownUntil };
      // 冷却刚结束（或本该结束）：清掉冷却态，下一轮从下一个资源类型开始（resType 已在 triedRes 里）。
      if (run.cooldownUntil) {
        run.cooldownUntil = 0;
        if (run.lastCode === CODES.E_SETOUT_REJECTED) run.lastCode = '';
      }
      var cfg = runtime.config.quickGather || {};
      if (runtime.locked) return stop('E_LOCKED', d);
      if (run.phase === 'wait-result' || run.phase === 'jump' || run.phase === 'wait-setout-reply') return { action: run.phase };
      var q0 = null;
      try { q0 = (typeof d.queueOf === 'function' ? d.queueOf() : d.queue) || null; } catch (eQ0) { q0 = null; }
      var plan = planTick({
        locked: !!runtime.locked,
        protoOk: (typeof d.protoOk === 'function') ? !!d.protoOk() : true,
        protoMissing: (typeof d.protoMissing === 'function') ? d.protoMissing() : '',
        queue: q0,
        soldierTotal: (typeof d.soldierTotal === 'function') ? d.soldierTotal() : 1,
        resOrder: cfg.resOrder, armyDatas: (typeof d.armyDatasOf === 'function' ? d.armyDatasOf() : d.armyDatas) || [],
        // 本轮已派出的资源 + 开局基线：armyDatas 还没回写时也按「有效采集队数」判 official 4 队上限。
        sentRes: (run.sentRes || []).slice(), baseGather: run.baseGather,
        resLevel: cfg.resLevel, unMinedOnly: cfg.unMinedOnly, triedRes: run.triedRes.slice(),
        maxPerRun: (typeof cfg.maxPerRun === 'number' && isFinite(cfg.maxPerRun) && cfg.maxPerRun > 0) ? cfg.maxPerRun : null,
        queueRemain: (q0 && typeof q0.remain === 'number') ? q0.remain : null,
        // 本轮余位快照 + 已派路数 → planTick 算「本轮可用余位 = min(remain, 快照-已派)」。
        queueBudget: run.queueBudget, sentSoFar: run.sent
      });
      run.lastPlan = {
        resType: plan.resType || '', resVia: (plan.fields || {}).resVia || '',
        busy: (plan.fields || {}).busy || [], resCount: (plan.fields || {}).resCount,
        existingGather: (plan.fields || {}).existingGather, pendingGather: (plan.fields || {}).pendingGather,
        sentRes: (plan.fields || {}).sentRes || (run.sentRes || []).slice(), at: Date.now()
      };
      if (plan.action === 'stop') {
        // 正常完结（有效采集队数到 4 队上限 / 本轮余位发满）不是错误：写 INFO 并标 normalEnd，不写 WARN。
        try {
          var normalPlanEnd = isNormalEndCode(plan.code) || plan.code === '';
          var stopFields = Object.assign({ sent: run.sent, normalEnd: normalPlanEnd, sentRes: (run.sentRes || []).slice() }, plan.fields || {});
          if (normalPlanEnd) Logger.info('quickgather/run', 'qg finished', stopFields);
          else Logger.warn('quickgather/run', 'qg stopped', Object.assign({ code: plan.code, text: plan.text }, stopFields));
        } catch (eW) { warnSwallowed('18-quick-gather/tick-stop-log', eW); }
        return stop(plan.code, d);
      }
      // M-1（design §3.1 / spec §4.6）：`maxPerRun=null` 且 remain 读不到（`E_QUEUE_UNKNOWN`）不是等待态，
      // 文档写的是「停止 + WARN」—— 状态行 `队列上限未知，暂停 · 已派 {k} 路 · 上次 E_QUEUE_UNKNOWN`。
      // 旧实现保持 active=true 空转，状态行落成空闲行，与按钮「停止」和文档终态行两头矛盾。
      if (plan.action === 'wait') {
        var waitCode = plan.code || '';
        if (waitCode === CODES.E_QUEUE_UNKNOWN) {
          try {
            Logger.warn('quickgather/run', 'qg stopped', {
              code: waitCode, text: textOf(waitCode), fields: plan.fields || {}, sent: run.sent
            });
          } catch (eWq) { warnSwallowed('18-quick-gather/tick', eWq); }
          return stop(waitCode, d);
        }
        run.phase = 'idle';
        run.lastCode = waitCode;
        return { action: 'wait', code: waitCode, fields: plan.fields || {} };
      }
      run.resType = plan.resType;
      run.level = plan.level;
      run.unMinedOnly = plan.unMinedOnly;
      return doSearch(d);
    }
    function doSearch(d) {
      var now = Date.now();
      if (run.pendingSearch) return { action: 'search-in-flight' };
      run.phase = 'search';
      var r = null;
      try { r = d.sendSearch ? d.sendSearch(run.resType, run.level, run.unMinedOnly) : { ok: false, err: 'no-send-search' }; } catch (eS) { r = { ok: false, err: String(eS && eS.message || eS) }; }
      run.lastSearchAt = now;
      var _lp = run.lastPlan || {};
      try {
        Logger.info('quickgather/search', 'quick gather search', {
          resType: run.resType, level: run.level, unMinedOnly: run.unMinedOnly,
          cacheHit: false, ms: Math.max(0, Date.now() - now), nodes: null, ok: !!(r && r.ok),
          sent: !!(r && r.ok), err: (r && (r.err || r.skipped)) || '',
          // 诊断：资源是怎么从「未 busy」里挑出来的（resVia = armyDatas 采集队/资源类型的读法）。
          resVia: _lp.resVia || '', busy: _lp.busy || [],
          resCount: (typeof _lp.resCount === 'number' ? _lp.resCount : null),
          existingGather: (typeof _lp.existingGather === 'number' ? _lp.existingGather : null),
          pendingGather: (typeof _lp.pendingGather === 'number' ? _lp.pendingGather : null)
        });
      } catch (eL) { warnSwallowed('18-quick-gather/doSearch', eL); }
      if (!r || !r.ok) {
        // throttle 是短间隔限流（1s 后自己重试），不是「没派出去」的失败：
        // 计进 skipped 会把正常派满 4 队的这一轮显示成一堆失败。
        var failWhy = String((r && (r.err || r.skipped)) || '');
        if (failWhy === 'throttle') {
          run.phase = 'idle';
          schedule(d, 1000);
          try {
            Logger.debug('quickgather/search', 'quick search throttled', {
              resType: run.resType, level: run.level, err: failWhy, skipped: run.skipped
            });
          } catch (eLt) { warnSwallowed('18-quick-gather/doSearch#throttle', eLt); }
          return { action: 'search-throttled', err: failWhy };
        }
        run.skipped++;
        run.phase = 'idle';
        schedule(d, 1000);
        return { action: 'search-failed', err: failWhy };
      }
      run.pendingSearch = { resType: run.resType, level: run.level, unMinedOnly: run.unMinedOnly, at: now, quick: true, seq: (r && r.seq) ? r.seq : null };
      run.phase = 'wait-result';
      // 官方等待回包是异步的；这里的超时只防呆（回包不到不无限等）。
      var ms = (runtime.config.quickGather || {}).searchTimeoutMs || 5000;
      var cb = function () {
        run.timer = null;
        if (run.phase !== 'wait-result') return;
        run.skipped++;
        var released = false;
        // 放弃这条请求就必须同时摘掉它的 pending，否则迟到的回包会被算到下一条请求头上。
        try {
          if (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto._releaseSearchPendingOf === 'function') {
            released = MobCampProto._releaseSearchPendingOf('quick', run.pendingSearch ? run.pendingSearch.seq : null) === true;
          }
        } catch (eRel) { released = false; }
        run.pendingSearch = null;
        run.phase = 'idle';
        run.lastCode = 'E_NO_TARGET';
        try { Logger.warn('quickgather/search', 'search t/o', { resType: run.resType, level: run.level, released: released, next: 'next-res-type' }); } catch (eT) { }
        // 超时也不再原地重试同一类型，也不冷却：直接换下一个资源类型。
        nextResAfterMiss(d, 'timeout');
      };
      run.timer = d.setTimer ? d.setTimer(cb, ms, 'quickGather.search-timeout') : setTimeout(cb, ms);
      return { action: 'search-sent' };
    }
    // 官方 UiMapSearch 监听的是游戏事件，不是消息号：
    //   m.listen(f.ON_MAP_SEARCH_RESULT, this.onSearchResult, this)
    //   m.listen(f.ON_MAP_ARMY_SETOUT,   this.onArmySetout,   this)
    // 跟着官方走：监听同一对事件，避免和游戏抢 GcMapSearch 的 msgKey。
    var _eventBound = null;
    function bindGameEvents(notifier) {
      var nf = notifier || null;
      if (!nf || typeof nf.listen !== 'function') return false;
      if (_eventBound === nf) return true;
      try {
        nf.listen('ON_MAP_SEARCH_RESULT', function (msg) {
          try { noteSearchReply(msg); } catch (e0) { }
        });
        nf.listen('ON_MAP_ARMY_SETOUT', function (res) {
          try { noteSetoutReply(res); } catch (e1) { }
        });
        _eventBound = nf;
        try { Logger.info('quickgather/event', 'qg listeners', { via: 'Notifier.listen', events: 'ON_MAP_SEARCH_RESULT,ON_MAP_ARMY_SETOUT' }); } catch (eL) { }
        return true;
      } catch (eBind) { return false; }
    }
    // 兼容旧调用名。
    function bindVisibleData(notifier) { return bindGameEvents(notifier); }
    function onVisibleData(uid, nodeId, deps) {
      // 回包驱动后不再等可见数据确认；保留 API 供旧调用方，明确回 false。
      void uid; void nodeId; void deps;
      return { ok: false, reason: 'not-used' };
    }
    function onConfirmTimeout(deps) { stop('E_CONFIRM_TIMEOUT', deps); }
    function findGridUidOf(x, y) { return qgNodeIdOf(qgOccupyOf(x, y)) || null; }
    return {
      CODES: CODES, TEXT: TEXT, textOf: textOf, pickRes: pickRes, planTick: planTick,
      start: start, stop: stop, tick: tick, stateText: stateText, state: function () { return run; },
      onSearchResult: onSearchResult, onVisibleData: onVisibleData, onConfirmTimeout: onConfirmTimeout,
      onQuickGatherMapUpdate: onQuickGatherMapUpdate, sendMarchMsg: sendMarchMsg,
      setDeps: setDeps, noteSearchReply: noteSearchReply, noteSetoutReply: noteSetoutReply,
      bindVisibleData: bindVisibleData, bindGameEvents: bindGameEvents, findGridUidOf: findGridUidOf,
      levelLimitOf: levelLimitOf,
      _occupyOf: qgOccupyOf, _gridOf: qgGridOf, _gridMgrOf: qgGridMgrOf,
      _carryOf: qgCarryOf, _capacityOf: qgCapacityOf, _resTypeOfMeta: qgResTypeOfMeta, _maskId: qgMaskId,
      // 官方 4 队上限 / 采集队统计 / 回包已消费自检（供 41 与单测用）。
      _MAX_GATHER_TEAMS: QG_MAX_GATHER_TEAMS,
      _gatherSummaryOf: gatherArmySummary,
      _gatherEffectiveOf: gatherEffectiveOf,
      _replyConsumedOf: replyAlreadyConsumed,
      // 派队计算的诊断/自检（武将排除集、士兵净额、队列余位快照）—— 66 的 pickHeroes 与单测用。
      _heroExcludeIdsOf: heroExcludeIdsOf,
      _heroPoolSizeOf: qgHeroPoolSize,
      _soldierNetOf: soldierNetOf,
      _queueBudgetLeftOf: queueBudgetLeftOf,
      _maxPerRunOf: maxPerRunOf,
      _reset: function () {
        run.active = false; run.phase = 'idle'; run.lastCode = ''; run.sent = 0; run.skipped = 0;
        run.lastSearch = null; run.lastSearchAt = 0; run.timer = null; run.confirmTimer = null;
        run.pendingSearch = null; run.target = null; run.lastAlloc = null; run.lastSend = null;
        run.triedRes = []; run.lastMaxPerRun = null; run.cooldownUntil = 0;
        run.lastMissCode = ''; run.noCarryStreak = 0;
        run.sentRes = []; run.baseGather = null; run.lastPlan = null; run.consumedReplies = [];
        run.sentHeroIds = []; run.sentSoldiersByMeta = {}; run.baseSoldierRows = null; run.queueBudget = null;
      }
    };
  })();
