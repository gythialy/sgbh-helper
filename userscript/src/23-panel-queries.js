  var PanelQueries = (function () {
    var _pqLogAt = {};
    function pqLogThrottled(key, gapMs, fn) {
      var nowMs = Date.now();
      var k = String(key || '');
      var last = _pqLogAt[k] || 0;
      if ((nowMs - last) < gapMs) return false;
      _pqLogAt[k] = nowMs;
      try { fn(); } catch (e) { }
      return true;
    }
    var _treasureSavedSig = '';
    var _treasureSavedAt = 0;
    var _treasureScanLogSig = '';
    var _treasureCandLogSig = '';
    var _caravanCandLogSig = '';
    var _rallyCandLogSig = '';
    var _treasureSavedMergeSig = '';
    var _rallyStoreSig = '';
    var _listPointerDown = false;
    var _listRenderPending = false;
    var _listFlushTimer = null;


    // 到期/状态判定的「现在」：优先官方服务器时钟（宝藏在 finishTime / rewardTime 上是否到点
    // 全按服务器时间轴），读不到才回退本地 Date.now()。本地时钟慢几秒时按本地判会把
    // 已到点的坑位晚几秒才转 claim、也把过期条目多留几秒。
    function treasureNowMsOfLocal() {
      try {
        if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._treasureNowMsOf === 'function') {
          var v = SearchSession._treasureNowMsOf();
          if (typeof v === 'number' && isFinite(v) && v > 0) return v;
        }
      } catch (eNowQ) { warnSwallowed('23-panel-queries/treasureNowMsOfLocal', eNowQ); }
      return Date.now();
    }

    // id 脱敏（3***3）：日志 / 卡片都不写完整 id。
    // 提到 PanelQueries 顶层 —— 之前只在 findTreasureCandidates 内部声明，
    // computeCaravanTop5 / caravan goto 引用它会抛 ReferenceError（大日志里 candidates items 恒空）。
    function maskIdOfLocal(v) { return maskMiddle(v); }

    // 品质名：优先配置里的品质名（CfgCaravanList/语言表），读不到回退「品质 N」。
    function caravanQualityLabelOf(q) {
      var qn = Number(q);
      if (!isFinite(qn) || qn <= 0) return '';
      var lab = '';
      try { lab = caravanQualityLabelTop(qn); } catch (e0) { lab = ''; }
      return lab || ('品质 ' + qn);
    }

    function qualityScore(text) {
      var t = String(text || '');
      if (/金色|传奇|legendary|legend|gold/i.test(t)) return 5;
      if (/紫/.test(t)) return 4;
      if (/蓝/.test(t)) return 3;
      if (/绿/.test(t)) return 2;
      if (/白/.test(t)) return 1;
      return 0;
    }

    function parseRewardCount(labels, fallbackText) {
      var hay = (labels || []).join(' ') + ' ' + (fallbackText || '');
      var nums = hay.match(/\d+/g) || [];
      var best = 0;
      nums.forEach(function (n) {
        var v = parseInt(n, 10);
        if (isFinite(v) && v > best && v < 100000) best = v;
      });
      return best;
    }

    // 马车清单「只要传奇」（覆盖上一版「全部品质」的口径）：
    //   proto 行：legendary===true 且 quality===5（两个字段都来自 CfgCaravanList，缺一不认）；
    //   registry / 面板（场景）行：quality===5，或 quality 读不到但文本明确写「传奇/legendary」。
    // 未知品质（0）、史诗(4)、精良(3)、优良(2)、普通(1) 一律不进候选。
    // 数量仍不设上限：发现多少传奇就列多少。
    function caravanLegendaryOf(c) {
      if (!c || typeof c !== 'object') return false;
      var q = Number(c.quality);
      var qKnown = isFinite(q) && q > 0;
      if (String(c.qualitySource || '') === 'proto') return c.legendary === true && q === 5;
      if (qKnown) return q === 5;
      var hay = (c.labels || []).join(' ') + ' ' + (c.qualityLabel || '');
      return /传奇|legendary/i.test(hay);
    }

    // 渲染门禁（防御）：缓存/外部塞进来的旧快照同样只显示传奇。
    // 旧 proto 快照没带 legendary 字段时按 quality===5 判（computeCaravanTop5 产出的条目一定带 legendary）。
    function caravanLegendaryVisibleOf(c) {
      if (!c) return false;
      if (String(c.qualitySource || '') === 'proto' && c.legendary === undefined) return Number(c.quality) === 5;
      return caravanLegendaryOf(c);
    }

    // 场景（面板）行的真实马车身份：必须有结构化马车数据，光凭「文本里出现马车/停留」不算
    // （孙策那类特殊英雄目标也有 marchData，但没有马车结构，绝不能被当马车候选）。
    function caravanPanelStructuredOk(cs, caravanId) {
      if (String(caravanId || '') !== '') return true;
      if (!cs || typeof cs !== 'object') return false;
      if (String(cs.caravanId || '') !== '') return true;
      if (String(cs.metaId || '') !== '') return true;
      if (typeof cs.wagonCount === 'number' && cs.wagonCount > 0) return true;
      if (typeof cs.bePlunderCount === 'number' && isFinite(cs.bePlunderCount)) return true;
      if (String(cs.armyKind || '') !== '') return true;
      return /CARAVAN/i.test(String(cs.armyType || ''));
    }

    function collectCaravanNodes(ctx) {
      var nodes = [];
      SceneWalker.walkActiveScene(ctx, function (node) {
        var path = '';
        try { path = SceneWalker.pathOf(node); } catch (e) { path = ''; }
        if (/_pool|_template/i.test(path)) return;
        var nm3 = '';
        try { nm3 = node.name || ''; } catch (e2) { nm3 = ''; }
        // 只认真正的马车分支/命名（与 22-map-sampler detectType 同一套词，不加裸 /march/）：
        // 孙策等「特殊英雄目标」也是 march 节点，裸 march 会把它们收成马车候选。
        var _isCaravanNode = /caravan|mapWagon|caravantrade|alliancecaravan|马车/i.test(path + ' ' + nm3);
        if (!_isCaravanNode) {
          // 结构化马车数据（组件里真有 marchData 的马车字段）才放行：普通 marching / 特殊目标没有这些字段。
          try {
            var _comps = nodeComponentsOf(node);
            for (var _ci = 0; _ci < _comps.length; _ci++) {
              var _c0 = _comps[_ci];
              var _md0 = (_c0 && _c0.marchData && typeof _c0.marchData === 'object') ? _c0.marchData : null;
              if (!_md0) continue;
              if (_md0.caravanTrade || _md0.caravanPlunder || _md0.allianceCaravanPlunder) { _isCaravanNode = true; break; }
            }
          } catch (e) { warnSwallowed('23-panel-queries/collectCaravanNodes', e); }
        }
        if (_isCaravanNode) {
          nodes.push({ node: node, path: path });
        }
      });
      return nodes;
    }

    function caravanPanelNodeKeyOf(node, fallbackPath) { return nodeKeyOfTop(node, 'fallback:', fallbackPath); }

    // 宝藏倒计时对照（SC-09 / AC-11）：官方 UI 倒计时文本解析（已到期 → 0；X天 HH:MM:SS / HH:MM:SS → 秒）
    // 只与「恰好 1 条可算候选 + 恰好 1 条可解析文本 + 30s 窗口外」同拍成立时才记录。
    // 场景遍历受 30s 节流约束（窗口内不遍历）；不读脚本自己渲染的候选卡文本。
    var _treasureCountdownWalkAt = 0;

    function treasureCountdownSecOf(text) {
      var t = String(text || '').replace(/\s+/g, ' ').trim();
      if (t === '') return null;
      if (/已到期/.test(t)) return 0;
      var m = t.match(/(\d{1,3})\s*天\s*(\d{1,2})\s*:\s*([0-5]\d)\s*:\s*([0-5]\d)/);
      if (m) return parseInt(m[1], 10) * 86400 + parseInt(m[2], 10) * 3600 + parseInt(m[3], 10) * 60 + parseInt(m[4], 10);
      var m2 = t.match(/(?:^|[^\d:])(\d{1,2})\s*:\s*([0-5]\d)\s*:\s*([0-5]\d)(?![\d:])/);
      if (m2) return parseInt(m2[1], 10) * 3600 + parseInt(m2[2], 10) * 60 + parseInt(m2[3], 10);
      return null;
    }

    // 候选池口径（规格 §3.6 / AC-11 改写）：真机当拍有 33–35 条可算 treasureRemainSecOf 的候选，
    // 「恰好 1 条」永远不成立 → 旧口径 0 条。现在按「不造 mismatch」的三段判定：
    //   · 唯一候选 → 直接对照（原口径）；
    //   · 多候选 → 容差带（±2s）里恰 1 条 → 用它记 match；多条 → 歧义不记录；
    //   · 容差带里一条都没有 → 取最近一条：差 ≥ 60s（明显差异）才记 mismatch，差 < 60s 抖动带不记录。
    var TREASURE_REMAIN_TOL = 2;
    var TREASURE_REMAIN_FAR_SEC = 60;

    function treasureRemainCompare(resultList) {
      var cands = [];
      (resultList || []).forEach(function (it) {
        var r = null;
        try {
          r = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession.treasureRemainSecOf === 'function')
            ? SearchSession.treasureRemainSecOf(it) : null;
        } catch (eR) { warnSwallowed('23-panel-queries/treasureRemainSecOf', eR); r = null; }
        if (r === null || typeof r !== 'number' || !isFinite(r)) return;
        cands.push({ it: it, sec: r });
      });
      if (cands.length === 0) return;
      var now = Date.now();
      if ((now - _treasureCountdownWalkAt) < 30000) return;
      _treasureCountdownWalkAt = now;
      var ctx = null;
      try { ctx = FrameDiscovery.getLogicCtx(); } catch (eCtx) { warnSwallowed('23-panel-queries/treasureRemainCtx', eCtx); ctx = null; }
      if (!ctx || !ctx.scene) return;
      var texts = [];
      SceneWalker.walkActiveScene(ctx, function (node) {
        if (texts.length >= 8) return;
        var comp = null;
        try { comp = SceneWalker.getLabelComponent(ctx.cc, node); } catch (eComp) { comp = null; }
        if (!comp) return;
        var raw = '';
        try { raw = (typeof comp.string === 'string') ? comp.string : (typeof comp.text === 'string' ? comp.text : ''); } catch (eTxt) { raw = ''; }
        var sec = treasureCountdownSecOf(raw);
        if (sec === null) return;
        texts.push({ text: truncText(String(raw).replace(/\s+/g, ' ').trim(), 40), sec: sec });
      });
      if (texts.length === 0) return;
      var srvSec = null;
      var srvText = '';
      var pick = null;
      if (texts.length === 1) {
        srvSec = texts[0].sec;
        srvText = texts[0].text;
        var within = [];
        cands.forEach(function (c) { if (Math.abs(c.sec - srvSec) <= TREASURE_REMAIN_TOL) within.push(c); });
        if (cands.length === 1) pick = { c: cands[0], via: 'sole' };
        else if (within.length === 1) pick = { c: within[0], via: 'within-tol' };
        else if (within.length > 1) return;
        else {
          var near = null;
          cands.forEach(function (c) {
            if (!near || Math.abs(c.sec - srvSec) < Math.abs(near.sec - srvSec)) near = c;
          });
          if (!near || Math.abs(near.sec - srvSec) < TREASURE_REMAIN_FAR_SEC) return;
          pick = { c: near, via: 'nearest-far' };
        }
      } else {
        // 多文本：只接受「候选 ↔ 文本」在 ±tol 内都唯一的配对，避免多行倒计时造出假 mismatch。
        for (var ti = 0; ti < texts.length && !pick; ti++) {
          var tSec = texts[ti].sec;
          var cMatches = [];
          cands.forEach(function (c) { if (Math.abs(c.sec - tSec) <= TREASURE_REMAIN_TOL) cMatches.push(c); });
          if (cMatches.length !== 1) continue;
          var tMatches = 0;
          texts.forEach(function (tx) { if (Math.abs(tx.sec - cMatches[0].sec) <= TREASURE_REMAIN_TOL) tMatches++; });
          if (tMatches !== 1) continue;
          srvSec = tSec;
          srvText = texts[ti].text;
          pick = { c: cMatches[0], via: 'multi-text-unique' };
        }
      }
      if (!pick) return;
      var item = pick.c.it;
      var itemKey = '';
      try {
        if (item.id !== undefined && item.id !== null && String(item.id) !== '') itemKey = maskIdOfLocal(item.id);
        else itemKey = truncText(String(item.instanceId || ''), 40);
      } catch (eKey) { itemKey = ''; }
      ServerCompare.record('treasure-remain-sec', 'treasure remain ' + itemKey, pick.c.sec, srvSec, {
        tol: TREASURE_REMAIN_TOL, throttleMs: 30000,
        localVia: 'treasureRemainSecOf(finishMs|sec)', serverVia: 'scene-text:treasure-countdown',
        extra: { text: srvText, items: cands.length, texts: texts.length, itemKey: itemKey, pick: pick.via }
      });
    }

    var lastQueryAt = 0;
    function queryGuard(name) {
      var now = Date.now();
      Logger.info('query/click', 'query button clicked', { name: name, locked: !!runtime.locked, scene: runtime.lastSceneName || '' });
      if (now - lastQueryAt < 1000) { Logger.debug('query/skip', 'query skipped (cooldown)', { name: name }); return false; }
      lastQueryAt = now;
      return true;
    }

    // 马车当前动态坐标：优先读路线缓存（按当前服务器时间沿 route 重算，随时间前进）；
    // 缓存 miss 时退回已入缓存的候选行；都无则返回 null。候选行快照会滞后，不能优先于路线缓存。
    function latestCaravanCoordsOf(caravanId) {
      var cid = String(caravanId || '');
      if (cid === '') return null;
      try {
        if (typeof CaravanProto !== 'undefined' && CaravanProto && typeof CaravanProto._locCacheGet === 'function') {
          var qe = CaravanProto._locCacheGet(cid);
          if (qe && typeof qe.x === 'number' && typeof qe.y === 'number' && isFinite(qe.x) && isFinite(qe.y)) {
            return { x: Math.round(qe.x), y: Math.round(qe.y), via: qe.via || 'loc-cache', isRoute: qe.isRoute === true, ratio: (typeof qe.ratio === 'number' ? qe.ratio : null) };
          }
        }
      } catch (eQ) { warnSwallowed('23-panel-queries/latestCaravanCoordsOf', eQ); }
      var list = [];
      try { list = (runtime.candidatesStore && Array.isArray(runtime.candidatesStore.caravan)) ? runtime.candidatesStore.caravan : []; } catch (e0) { list = []; }
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (!c) continue;
        if (String(c.caravanId || '') !== cid && String(c.instanceId || '') !== cid) continue;
        var x = (typeof c.x === 'number' && isFinite(c.x)) ? c.x : ((typeof c.mapX === 'number' && isFinite(c.mapX)) ? c.mapX : null);
        var y = (typeof c.y === 'number' && isFinite(c.y)) ? c.y : ((typeof c.mapY === 'number' && isFinite(c.mapY)) ? c.mapY : null);
        if (x === null || y === null) return null;
        return { x: Math.round(x), y: Math.round(y), via: 'candidates-store', isRoute: false, ratio: (typeof c.ratio === 'number' ? c.ratio : null) };
      }
      return null;
    }

    // 马车「直达」：有 caravanId 时优先用当前动态坐标；坐标未知 / 越界都不跳转（不弹「坐标不存在」），
    // 只写 skipped 日志。返回 { jumped, skipped, x, y, via, err, mapBounds, boundsVia }。
    function caravanGotoAttempt(gxIn, gyIn, caravanId) {
      var cid = String(caravanId || '');
      var gx = gxIn;
      var gy = gyIn;
      var livePos = (cid !== '') ? latestCaravanCoordsOf(cid) : null;
      var posVia = livePos ? 'dynamic' : 'attr';
      if (livePos) { gx = livePos.x; gy = livePos.y; }
      var out = null;
      try {
        out = (typeof mapSafeJumpTop === 'function') ? mapSafeJumpTop(gx, gy, { kind: 'caravan' }) : null;
      } catch (eGoto) { out = null; }
      if (!out) {
        var ok0 = false;
        try { ok0 = (typeof mapJumpToGridTop === 'function') ? mapJumpToGridTop(gx, gy) : false; } catch (eGoto2) { ok0 = false; }
        var jr0 = {};
        try { jr0 = mapJumpLastResult(); } catch (eJr0) { jr0 = {}; }
        out = { x: gx, y: gy, jumped: !!ok0, via: jr0.via || '', err: jr0.err || '', skipped: ok0 ? '' : (jr0.err || 'jump-failed'), mapBounds: jr0.mapBounds || null, boundsVia: jr0.boundsVia || '' };
      }
      out.caravanId = cid;
      out.posVia = (livePos && livePos.via) ? ('dynamic:' + livePos.via) : posVia;
      out.liveRatio = (livePos && typeof livePos.ratio === 'number') ? livePos.ratio : null;
      var isBad = (out.skipped === 'no-coords' || out.skipped === 'out-of-bounds');
      try {
        if (isBad) {
          Logger.info('caravan/goto', 'caravan goto skipped', {
            x: (typeof gx === 'number' && isFinite(gx)) ? gx : null,
            y: (typeof gy === 'number' && isFinite(gy)) ? gy : null,
            jumped: false, skipped: out.skipped, err: out.err || out.skipped,
            caravanIdMask: maskIdOfLocal(cid), posVia: posVia,
            mapBounds: out.mapBounds || null, boundsVia: out.boundsVia || '', intent: false
          });
        } else {
          Logger.info('caravan/goto', 'caravan goto clicked', {
            x: gx, y: gy, jumped: !!out.jumped, via: out.via || '', err: out.err || '',
            skipped: out.skipped || '', caravanIdMask: maskIdOfLocal(cid), posVia: posVia,
            mapBounds: out.mapBounds || null, boundsVia: out.boundsVia || '',
            intent: !!out.jumped, intentJumpAt: (function () { try { return Number(window.__sgbhIntentJumpAt || 0); } catch (eIj) { return 0; } })()
          });
        }
      } catch (eLog) { warnSwallowed('23-panel-queries/caravanGotoAttempt', eLog); }
      return out;
    }

    var CARAVAN_DELETE_KEY = 'sgbh_caravan_deleted_v1';
    function caravanDeletedLoad() {
      var out = {}, raw = {};
      try { raw = storageGet(CARAVAN_DELETE_KEY, null) || {}; } catch (e0) { raw = {}; }
      var pre = (runtime.currentProfileId ? String(runtime.currentProfileId) : '') + '|';
      Object.keys(raw).forEach(function (k) { if (k.indexOf(pre) === 0) out[k.slice(pre.length)] = true; });
      return out;
    }
    function caravanDeleteSuppress(cid) {
      var key = String(cid || ''), pid = runtime.currentProfileId ? String(runtime.currentProfileId) : '';
      if (key === '' || pid === '' || runtime.locked) return false;
      var store = {};
      try { store = storageGet(CARAVAN_DELETE_KEY, null) || {}; } catch (e0) { store = {}; }
      store[pid + '|' + key] = Date.now();
      var ok = false;
      try { ok = storageSet(CARAVAN_DELETE_KEY, store); } catch (e1) { ok = false; }
      Logger.info('caravan/delete', 'caravan suppressed', { caravanIdMask: maskIdOfLocal(key), persisted: !!ok });
      return ok;
    }

    function suppressCaravanCandidate(delId) {
      caravanDeleteSuppress(delId);
      var keep = function (c) { return c && String(c.caravanId || c.instanceId || '') !== delId; };
      runtime.candidatesStore.caravan = (runtime.candidatesStore.caravan || []).filter(keep);
      runtime.candidatesStore.caravanInvalid = (runtime.candidatesStore.caravanInvalid || []).filter(keep);
      runtime.caravanInvalidList = (runtime.caravanInvalidList || []).filter(keep);
      runtime.caravanSavedList = (runtime.caravanSavedList || []).filter(keep);
      runtime.mapRegistry.forEach(function (v, mk3) { if (v && v.type === 'caravan' && String(v.instanceId || '') === delId) runtime.mapRegistry.delete(mk3); });
      renderCandidatesPanel();
    }

    // 没有剩余掠夺次数的马车不展示（remainRob / personalRobRemain 显式 ≤0 或 skipRob）；次数未知仍保留。
    function caravanNoRobLeftOf(c) {
      if (!c) return true;
      if (c.skipRob === true) return true;
      if (typeof c.remainRob === 'number' && isFinite(c.remainRob)) return c.remainRob <= 0;
      if (typeof c.personalRobRemain === 'number' && isFinite(c.personalRobRemain)) return c.personalRobRemain <= 0;
      return false;
    }
    function computeCaravanTop5(fromSession) {
      if (!fromSession && !queryGuard('caravan')) return [];
      var _apCar = (typeof activeProfile === 'function') ? activeProfile() : null;
      if (!(_apCar && _apCar.masterEnabled !== false)) {
        Logger.info('caravan/query', 'caravan: profile off', {
          hasProfile: !!_apCar,
          masterEnabled: _apCar ? _apCar.masterEnabled !== false : false
        });
        runtime.candidatesStore.caravan = [];
        if (runtime.boardCounts) runtime.boardCounts.caravanTotal = 0;
        renderCandidatesPanel();
        return [];
      }
      var ctx = FrameDiscovery.getLogicCtx();
      var entries = [];
      // 发现量 vs 保留量：主值（entries / total / listed / goldCount）一律是「只要传奇」筛选后的，
      // 被滤掉的非传奇只进 discovered / filteredNonLegendary 诊断字段。
      var discoveredCount = 0;
      var panelSkipped = 0;
      // 品质分布诊断（不改筛选口径）：filteredNonLegendary 把「已知非传奇」与「quality 读不到(0)」
      // 混成一个数，无法判断是配置查不到还是确实低品质，所以在筛选前按来源分开计数。
      var qDist = { registry: {}, panel: {}, protoList: {} };
      function qFilter(src, c) {
        var q = Number(c && c.quality);
        var key = q > 0 ? String(q) : 'unknown';
        var bag = qDist[src];
        bag[key] = (bag[key] || 0) + 1;
        return caravanLegendaryOf(c);
      }
      runtime.mapRegistry.forEach(function (v) {
        if (v.type !== 'caravan') return;
        var hay = (v.labels || []).join(' ') + ' ' + (v.coords || []).join(' ');
        var isChatCard = !!(v.source && v.source !== 'panel');
        var cs = v.caravanStructured || null;
        var textQuality = qualityScore(hay);
        var carEntry = {
          source: isChatCard ? v.source : 'registry',
          path: v.path,
          _nodeKey: v.nodeKey || '',
          name: v.name,
          labels: v.labels || [],
          coords: v.coords || [],
          quality: (cs && typeof cs.cargoQuality === 'number') ? cs.cargoQuality : (typeof v.quality === 'number' ? v.quality : textQuality),
          qualitySource: (cs && typeof cs.cargoQuality === 'number') ? 'cargo' : 'text',
          reward: typeof v.reward === 'number' ? v.reward : parseRewardCount(v.labels, hay),
          lastSeen: v.lastSeen,
          firstSeen: v.firstSeen,
          instanceId: v.instanceId || '',
          caravanId: v.instanceId || (cs && cs.caravanId) || '',
          keyedBy: 'caravanId',
          fields: v.fields || {},
          samples: (v.samples || []).slice(),
          mapX: (typeof v.mapX === 'number' ? v.mapX : null),
          mapY: (typeof v.mapY === 'number' ? v.mapY : null),
          world: v.world || null,
          frameName: v.name || '',
          caravanStructured: cs,
          armyKind: cs ? (cs.armyKind || '') : '',
          armyType: cs ? (cs.armyType || '') : '',
          metaId: cs ? (cs.metaId || '') : '',
          ownerId: cs ? String(cs.ownerId || '') : '',
          bePlunderCount: cs ? cs.bePlunderCount : null,
          fireActive: cs ? cs.fireActive : null,
          wagonCount: cs ? (cs.wagonCount || 0) : 0,
          remainTime: cs ? cs.remainTime : null,
          endGridX: cs ? cs.endGridX : null,
          endGridY: cs ? cs.endGridY : null
        };
        discoveredCount++;
        // 自己的马车不进候选（归属 roleId == 当前登录角色 id）。
        if (selfIdTextOf() !== '' && carEntry.ownerId !== '' && carEntry.ownerId === selfIdTextOf()) return;
        // 只保留传奇（quality 5）；低品质/未知不显示。
        if (!qFilter('registry', carEntry)) return;
        entries.push(carEntry);
      });
      var liveCarIds = {}, liveCarNodes = {};
      if (ctx) {
        collectCaravanNodes(ctx).forEach(function (item) {
          var labels = [];
          try {
            var stack = [item.node];
            var guard = 0;
            while (stack.length > 0 && labels.length < 12 && guard < 200) {
              var cur = stack.pop();
              guard++;
              if (!cur) continue;
              var comp = SceneWalker.getLabelComponent(ctx.cc, cur);
              if (comp) {
                var t = '';
                try { t = comp.string || ''; } catch (e) { t = ''; }
                t = String(t).replace(/\s+/g, ' ').trim();
                if (t) labels.push(truncText(t, 80));
              }
              var kids = [];
              try { kids = cur.children || []; } catch (e2) { kids = []; }
              for (var i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
            }
          } catch (e3) { warnSwallowed('23-panel-queries/computeCaravanTop5', e3); }
          var hay2 = labels.join(' ') + ' ' + item.path;
          var panelCoordMatch = hay2.match(/X\s*[:：]?\s*(-?\d+)\s*[,，/]?\s*Y\s*[:：]?\s*(-?\d+)/i);
          var panelCoords = panelCoordMatch ? ['X:' + panelCoordMatch[1] + ' Y:' + panelCoordMatch[2]] : [];
          var nm2 = '';
          try { nm2 = item.node.name || ''; } catch (eNm) { nm2 = ''; }
          var panelCs = null;
          try { panelCs = (typeof MapSampler !== 'undefined' && MapSampler && typeof MapSampler._caravanStructuredOf === 'function') ? MapSampler._caravanStructuredOf(item.node, labels) : null; } catch (eCs) { panelCs = null; }
          var panelCaravanId = (panelCs && panelCs.caravanId) ? String(panelCs.caravanId) : '';
          var panelNodeKey = caravanPanelNodeKeyOf(item.node, item.path);
          if (panelCaravanId !== '') liveCarIds[panelCaravanId] = true;
          if (panelNodeKey !== '') liveCarNodes[panelNodeKey] = true;
          var alreadyInEntries = entries.some(function (existingEntry) {
            var exId = String(existingEntry.caravanId || '');
            if (panelCaravanId !== '' || exId !== '') return panelCaravanId !== '' && exId === panelCaravanId;
            return String(existingEntry._nodeKey || '') === panelNodeKey;
          });
          if (alreadyInEntries) return;
          // 场景文本 fallback 必须带真实马车身份/结构（caravanId 或 caravanStructured 的
          // metaId / wagonCount / armyKind…）：没有结构的任意节点文本（孙策那类特殊英雄目标）不进候选。
          if (!caravanPanelStructuredOk(panelCs, panelCaravanId)) {
            // 逐节点 debug 会 6 分钟刷出上千条噪音，只计数（caravan/candidates 的 panelSkipped）。
            panelSkipped++;
            return;
          }
          var panelEntry = {
            source: 'panel',
            path: item.path,
            _nodeKey: panelNodeKey,
            name: nm2,
            frameName: nm2,
            labels: labels,
            coords: panelCoords,
            quality: (panelCs && typeof panelCs.cargoQuality === 'number') ? panelCs.cargoQuality : qualityScore(hay2),
            qualitySource: (panelCs && typeof panelCs.cargoQuality === 'number') ? 'cargo' : 'text',
            reward: parseRewardCount(labels, hay2),
            lastSeen: Date.now(),
            firstSeen: Date.now(),
            instanceId: '',
            caravanId: panelCaravanId,
            keyedBy: 'caravanId',
            fields: {},
            samples: [],
            mapX: panelCoordMatch ? parseInt(panelCoordMatch[1], 10) : null,
            mapY: panelCoordMatch ? parseInt(panelCoordMatch[2], 10) : null,
            world: null,
            caravanStructured: panelCs,
            armyKind: panelCs ? (panelCs.armyKind || '') : '',
            armyType: panelCs ? (panelCs.armyType || '') : '',
            metaId: panelCs ? (panelCs.metaId || '') : '',
            ownerId: panelCs ? String(panelCs.ownerId || '') : '',
            bePlunderCount: panelCs ? panelCs.bePlunderCount : null,
            fireActive: panelCs ? panelCs.fireActive : null,
            wagonCount: panelCs ? (panelCs.wagonCount || 0) : 0,
            remainTime: panelCs ? panelCs.remainTime : null,
            endGridX: panelCs ? panelCs.endGridX : null,
            endGridY: panelCs ? panelCs.endGridY : null
          };
          discoveredCount++;
          if (selfIdTextOf() !== '' && panelEntry.ownerId !== '' && panelEntry.ownerId === selfIdTextOf()) return;
          if (!qFilter('panel', panelEntry)) return;
          entries.push(panelEntry);
        });
      }
      var protoCaravanRaw = [];
      var protoLegendaryCount = 0;
      try {
        if (typeof CaravanProto !== 'undefined' && CaravanProto && typeof CaravanProto.protoCandidates === 'function') {
          protoCaravanRaw = CaravanProto.protoCandidates('computeCaravanTop5') || [];
          protoLegendaryCount = protoCaravanRaw.filter(function (x) { return x && x.legendary; }).length;
        }
      } catch (eProtoCar) { protoCaravanRaw = []; }
      discoveredCount += (protoCaravanRaw || []).length;
      (protoCaravanRaw || []).forEach(function (x) {
        if (!x) return;
        if (x.caravanId) liveCarIds[String(x.caravanId)] = true;
        if (x.nodeKey) liveCarNodes[String(x.nodeKey)] = true;
      });
      try {
        if (typeof CaravanProto !== 'undefined' && CaravanProto && typeof CaravanProto.requestList === 'function') {
          CaravanProto.requestList(fromSession ? 'session' : 'manual-query');
        }
      } catch (eReqList) { warnSwallowed('23-panel-queries/computeCaravanTop5', eReqList); }
      (runtime.caravanSavedList || []).forEach(function (sv) {
        if (!sv) return;
        var sid = String(sv.caravanId || '');
        var snk = String(sv._nodeKey || '');
        var dup = entries.some(function (e) { return (sid && String(e.caravanId || e.instanceId || '') === sid) || (snk && String(e._nodeKey || '') === snk); });
        if (dup) return;
        if (selfIdTextOf() !== '' && sv.ownerId && String(sv.ownerId) === selfIdTextOf()) return;
        entries.push(Object.assign({
          source: 'saved', path: sv.path || 'saved', _nodeKey: snk, name: sid, labels: sv.labels || [], coords: [],
          quality: Number(sv.quality) || 0, qualitySource: sv.qualitySource || 'text', legendary: sv.legendary === true,
          reward: 0, lastSeen: sv.lastSeen || 0, firstSeen: sv.lastSeen || 0, instanceId: sid, caravanId: sid, keyedBy: 'caravanId',
          fields: {}, samples: [], world: null, frameName: sid, caravanStructured: null, fireActive: null,
          wagonCount: 0, remainTime: null, endGridX: null, endGridY: null, cargoText: '', roleName: '',
          armyKind: '', armyType: '', metaId: '', posVia: 'saved', posKind: 'saved', moving: false, ratio: null, fromSaved: true
        }, sv, { source: 'saved', _nodeKey: snk, caravanId: sid, instanceId: sid, mapX: null, mapY: null, x: null, y: null, moving: false, ratio: null, routeRemainingSec: null }));
      });
      var protoEntries = [];
      var protoByCar = {};
      (protoCaravanRaw || []).forEach(function (pc) {
        // 只要传奇：proto 行必须 legendary===true 且 quality===5（都来自 CfgCaravanList；
        // 未知品质 / 史诗(4) / 精良(3) / 优良(2) / 普通(1) 一律不进候选）。
        // 数量不设上限：发现多少传奇就列多少。
        if (!pc) return;
        var cidP = String(pc.caravanId || pc.instanceId || '');
        var qP = (typeof pc.quality === 'number') ? pc.quality : null;
        var labP = (qP === null) ? '' : caravanQualityLabelOf(qP);
        var entryP = {
          source: pc.source || 'protoList',
          path: 'protoList',
          _nodeKey: pc.nodeKey || '',
          name: pc.caravanId || '',
          // 不再硬编码「传奇」：按实际 quality 取配置里的品质名，读不到给空数组。
          labels: (function () { try { var l = (qP === null) ? '' : caravanQualityLabelTop(qP); return l ? [l] : []; } catch (eLb) { return []; } })(),
          qualityLabel: labP,
          coords: [],
          // 品质读不到记 0（未知，排最后）——不再兜底成 5（那会把未知品质伪装成金色）。
          quality: (qP === null ? 0 : qP),
          qualitySource: 'proto',
          // legendary 是 protoCandidates 按 CfgCaravanList.quality===5 算出来的（与 quality 同源）；
          // 两个字段都要，缺一不认（避免字段读错时把非传奇当传奇）。
          legendary: pc.legendary === true,
          qualityNum: qP,
          reward: 0,
          lastSeen: Date.now(),
          firstSeen: Date.now(),
          // 身份是 caravanId（地图坐标只是瞬时派生，不做身份/去重键）
          caravanId: String(pc.caravanId || ''),
          instanceId: String(pc.caravanId || pc.instanceId || pc.metaId || ''),
          keyedBy: 'caravanId',
          fields: {},
          samples: [],
          mapX: pc.mapX || pc.x || pc.gridX || null,
          mapY: pc.mapY || pc.y || pc.gridY || null,
          x: (typeof pc.x === 'number' ? pc.x : null),
          y: (typeof pc.y === 'number' ? pc.y : null),
          posVia: pc.posVia || '',
          posKind: pc.posKind || '',
          moving: pc.moving === true,
          ratio: (typeof pc.ratio === 'number' ? pc.ratio : null),
          isRoute: pc.isRoute === true,
          routeRemainingSec: (typeof pc.routeRemainingSec === 'number' ? pc.routeRemainingSec : null),
          routeEndT: (typeof pc.routeEndT === 'number' ? pc.routeEndT : null),
          world: null,
          frameName: pc.caravanId || '',
          caravanStructured: null,
          armyKind: pc.kind === 'alliance' ? 'alliance' : 'personal',
          armyType: '',
          metaId: pc.metaId || '',
          ownerId: String(pc.ownerId || ''),
          bePlunderCount: (typeof pc.bePlunderCount === 'number' ? pc.bePlunderCount : null),
          remainRob: (typeof pc.remainRob === 'number' ? pc.remainRob : null),
          skipRob: pc.skipRob === true,
          fireActive: null,
          wagonCount: 0,
          remainTime: null,
          endGridX: null,
          endGridY: null,
          fromChat: pc.fromChat === true,
          chatChannel: pc.chatChannel || '',
          senderName: pc.senderName || '',
          sharedAt: pc.sharedAt || null,
          roleName: pc.roleName || '',
          cargoText: truncText(pc.cargoText || '', 120),
          rolePower: (typeof pc.rolePower === 'number' ? pc.rolePower : null),
          roleLevel: (typeof pc.roleLevel === 'number' ? pc.roleLevel : null),
          heroesCount: (typeof pc.heroesCount === 'number' ? pc.heroesCount : null),
          personalRobRemain: (typeof pc.personalRobRemain === 'number' ? pc.personalRobRemain : null),
          durationRemain: (typeof pc.durationRemain === 'number' ? pc.durationRemain : null)
        };
        if (selfIdTextOf() !== '' && entryP.ownerId !== '' && entryP.ownerId === selfIdTextOf()) return;
        if (!qFilter('protoList', entryP)) return;
        if (cidP !== '') protoByCar[cidP] = entryP;
        protoEntries.push(entryP);
      });
      var textCountBefore = entries.length;
      // 注册表/面板行是「旧快照」，同一 caravanId 的 proto 行才有实时坐标；
      // 用 proto 的动态坐标刷新它（mapX/mapY/x/y/predictedX/predictedY/posKind/posVia/moving/ratio），
      // 并按 caravanId 去重（proto 行为准）。
      var seenCar = {};
      var seenNode = {};
      protoEntries.forEach(function (pe) {
        var kPe = String(pe.caravanId || pe.instanceId || '');
        if (kPe !== '') seenCar[kPe] = true;
        if (pe._nodeKey) seenNode[String(pe._nodeKey)] = true;
      });
      var mergedEntries = [];
      entries.forEach(function (e) {
        var cidE = String(e.caravanId || e.instanceId || '');
        if (cidE !== '' && seenCar[cidE]) return;
        var nodeE = String(e._nodeKey || '');
        if (nodeE !== '' && seenNode[nodeE]) return;
        if (cidE !== '') seenCar[cidE] = true;
        if (nodeE !== '') seenNode[nodeE] = true;
        var liveE = (cidE !== '' && protoByCar[cidE]) ? protoByCar[cidE] : null;
        if (liveE) {
          if (typeof liveE.mapX === 'number' && typeof liveE.mapY === 'number') {
            e.mapX = liveE.mapX; e.mapY = liveE.mapY;
            e.x = liveE.mapX; e.y = liveE.mapY;
            e.predictedX = liveE.mapX; e.predictedY = liveE.mapY;
          }
          e.posVia = liveE.posVia || e.posVia || '';
          e.posKind = liveE.posKind || e.posKind || '';
          e.moving = liveE.moving === true;
          e.ratio = liveE.ratio;
          if (liveE.roleName) e.roleName = liveE.roleName;
          if (liveE.cargoText) e.cargoText = liveE.cargoText;
          if (liveE.ownerId) e.ownerId = liveE.ownerId;
          if (typeof liveE.rolePower === 'number') e.rolePower = liveE.rolePower;
          if (typeof liveE.roleLevel === 'number') e.roleLevel = liveE.roleLevel;
          if (typeof liveE.routeEndT === 'number') { e.routeEndT = liveE.routeEndT; e.routeRemainingSec = liveE.routeRemainingSec; }
          if (typeof liveE.heroesCount === 'number') e.heroesCount = liveE.heroesCount;
          if (typeof liveE.personalRobRemain === 'number') e.personalRobRemain = liveE.personalRobRemain;
          if (typeof liveE.remainRob === 'number') e.remainRob = liveE.remainRob;
          if (liveE.skipRob === true) e.skipRob = true;
          if (liveE.source) e.source = liveE.source;
        } else {
          // 没有 proto 行时，旧快照的 x/y 直接取 record 上的地图坐标（要么都没有）
          if (typeof e.mapX === 'number' && typeof e.mapY === 'number') { e.x = e.mapX; e.y = e.mapY; }
          e.moving = false;
        }
        e.caravanId = cidE;
        e.instanceId = cidE || e.instanceId || '';
        mergedEntries.push(e);
      });
      entries = protoEntries.concat(mergedEntries);
      entries.sort(function (a, b) {
        var pa = a.qualitySource === 'proto' ? 1 : 0;
        var pb = b.qualitySource === 'proto' ? 1 : 0;
        if (pb !== pa) return pb - pa;
        if (b.quality !== a.quality) return b.quality - a.quality;
        if (b.reward !== a.reward) return b.reward - a.reward;
        return b.lastSeen - a.lastSeen;
      });
      pqLogThrottled('caravan/proto-merge', 10000, function () {
        Logger.info('caravan/proto-merge', 'caravan merged', {
          qualityDistBySource: qDist,
          protoCount: protoCaravanRaw.length,
          protoLegendary: protoLegendaryCount,
          protoGold: (protoCaravanRaw || []).filter(function (x) { return x && x.quality === 5; }).length,
          protoKept: protoEntries.length,
          textCount: textCountBefore,
          totalMerged: entries.length,
          legendaryOnly: true,
          discovered: discoveredCount,
          filteredNonLegendary: Math.max(0, discoveredCount - (protoEntries.length + textCountBefore))
        });
      });
      // 数量不限制：发现多少传奇就列多少（用户口径「找到的全部显示」）。
      // 旧口径的 topN（含旧存档里的 caravan.topN=5）一律忽略，函数名 computeCaravanTop5
      // 保留只为兼容既有调用点。
      // 品质口径：清单只保留传奇（caravanLegendaryOf 在三个入口各自滤过一次）；
      // 未知品质 / 史诗 / 精良 / 优良 / 普通 一律不进候选，详情请求仍只发传奇（既有策略）。
      // 旧候选只在明确确认无效后清除：位置回包 status!=0，或列表刷新后已不存在于实时来源。
      var delMap = caravanDeletedLoad();
      var verifiedAt = runtime.caravanListVerifiedAt || 0;
      var invalidIds = runtime.caravanInvalidIds || {};
      var dropIds = {}, dropNodes = {}, droppedOld = 0, deletedDropped = 0;
      var invalidNow = [];
      var listCount = runtime.caravanListCount || 0;
      entries = entries.filter(function (c) {
        if (!c) return false;
        var cid = String(c.caravanId || c.instanceId || '');
        var nk = String(c._nodeKey || '');
        var liveHit = !!((cid && liveCarIds[cid]) || (nk && liveCarNodes[nk]));
        // 删除只压旧残留：实时来源（协议/面板）仍在的说明这辆车确实存在，恢复显示。
        if (cid !== '' && delMap[cid] && !liveHit) { dropIds[cid] = true; deletedDropped++; return false; }
        if (liveHit && cid && invalidIds[cid]) delete invalidIds[cid];
        var invalid = !!(cid && !liveHit && invalidIds[cid]);
        var src = String(c.source || '');
        // decode: deliver_goods_system_manager.onGetOtherGoodsWagonDatas 在 otherWagonDatas.length==12 时重排（达到上限不按缺失判无效）。
        if (!invalid && (src === 'registry' || src === 'saved') && verifiedAt > 0
          && (runtime.caravanListParsedAt || 0) >= verifiedAt
          && listCount > 0 && listCount < 12 && (c.lastSeen || 0) <= verifiedAt && !liveHit) invalid = true;
        if (!invalid) return true;
        if (cid) dropIds[cid] = true;
        if (nk) dropNodes[nk] = true;
        droppedOld++;
        // 失效不丢数据：留一份带 __invalid 的副本，清单末尾置灰展示（与宝藏失效一致）。
        try { invalidNow.push(Object.assign({}, c, { __invalid: true })); } catch (eInvP) { warnSwallowed('23-panel-queries/computeCaravanTop5#invalid', eInvP); }
        return false;
      });
      if (droppedOld > 0) {
        runtime.mapRegistry.forEach(function (v, k) {
          if (!v || v.type !== 'caravan') return;
          var vid = String(v.instanceId || '');
          if ((vid && dropIds[vid]) || (v.nodeKey && dropNodes[String(v.nodeKey)])) runtime.mapRegistry.delete(k);
        });
      }
      var noRobDropped = 0;
      entries = entries.filter(function (c) {
        if (c.plunderExhausted || (typeof c.bePlunderCount === 'number' && c.bePlunderCount >= 2)) {
          invalidNow.push(Object.assign({}, c, { __invalid: true, statusText: '已被抢满' }));
          return false;
        }
        if (!caravanNoRobLeftOf(c)) return true;
        noRobDropped++;
        return false;
      });
      // 失效马车清单（运行期）：本轮失效的 + 之前失效且仍未被实时来源确认恢复的；
      // 实时来源重新命中或出现在有效清单里即移除（恢复有效）。
      var validIdSet = {};
      entries.forEach(function (c) {
        var k = String((c && (c.caravanId || c.instanceId)) || '');
        if (k !== '') validIdSet[k] = true;
      });
      var invalidSeen = {};
      var invalidList = [];
      invalidNow.forEach(function (c) {
        var k = String(c.caravanId || c.instanceId || '');
        if (k === '' || invalidSeen[k]) return;
        invalidSeen[k] = true;
        invalidList.push(c);
      });
      (runtime.caravanInvalidList || []).forEach(function (c) {
        if (!c) return;
        var k = String(c.caravanId || c.instanceId || '');
        if (k === '' || invalidSeen[k]) return;
        if (validIdSet[k] || liveCarIds[k] || (c._nodeKey && liveCarNodes[String(c._nodeKey)])) return;
        invalidSeen[k] = true;
        invalidList.push(c);
      });
      runtime.caravanInvalidList = invalidList;
      try {
        if (!runtime.candidatesStore) runtime.candidatesStore = {};
        runtime.candidatesStore.caravanInvalid = invalidList;
      } catch (eInvA) { warnSwallowed('23-panel-queries/computeCaravanTop5#invalidStore', eInvA); }
      var top = entries;
      // 重新登录后旧快照（saved / registry）的坐标是上次会话的：本次会话有位置缓存就套用，
      // 没有就发一次只读位置请求（有效→回包写缓存刷新坐标；status!=0→invalidIds 剔除）。
      try {
        var _snapNeed = [];
        top.forEach(function (t) {
          if (!t) return;
          var sT = String(t.source || '');
          if (sT !== 'saved' && sT !== 'registry') return;
          if (String(t.armyKind || '') === 'alliance') return;
          var cidT = String(t.caravanId || t.instanceId || '');
          if (cidT === '') return;
          var ceT = null;
          try { ceT = CaravanProto._locCacheGet(cidT); } catch (eLc) { ceT = null; }
          if (ceT && typeof ceT.x === 'number' && typeof ceT.y === 'number') {
            t.x = ceT.x; t.y = ceT.y; t.mapX = ceT.x; t.mapY = ceT.y;
            t.posVia = ceT.via || 'loc-query';
            t.posKind = ceT.isRoute ? 'route' : 'query';
            t.moving = ceT.moving === true;
            if (typeof ceT.ratio === 'number') t.ratio = ceT.ratio;
            if (ceT.isRoute) { t.routeEndT = ceT.routeEndT; t.routeRemainingSec = ceT.routeRemainingSec; }
            return;
          }
          _snapNeed.push({ caravanId: cidT, wagonId: cidT, kind: 'personal', metaId: String(t.metaId || '') });
        });
        if (_snapNeed.length > 0 && typeof CaravanProto !== 'undefined' && CaravanProto && typeof CaravanProto._requestLocations === 'function') {
          CaravanProto._requestLocations(_snapNeed, 'caravan-snapshot-refresh');
        }
      } catch (eSnapLoc) { warnSwallowed('23-panel-queries/computeCaravanTop5#snap-loc', eSnapLoc); }
      var filteredNonLegendaryCount = Math.max(0, discoveredCount - (protoEntries.length + textCountBefore));
      var nowCar = Date.now();
      top.forEach(function (t) {
        var vel = null;
        var spd = null;
        var samplesSorted = (t.samples || []).filter(function (s) { return s && typeof s.x === 'number' && typeof s.y === 'number' && typeof s.at === 'number'; });
        if (samplesSorted.length >= 2) {
          samplesSorted.sort(function (a, b) { return a.at - b.at; });
          var sPrev = samplesSorted[samplesSorted.length - 2];
          var sLast = samplesSorted[samplesSorted.length - 1];
          var dtMs = sLast.at - sPrev.at;
          if (dtMs >= 1000) {
            var vx = (sLast.x - sPrev.x) / dtMs * 1000;
            var vy = (sLast.y - sPrev.y) / dtMs * 1000;
            vel = { vx: vx, vy: vy };
            spd = Math.sqrt(vx * vx + vy * vy);
          }
        }
        t.velocity = vel;
        t.speed = spd;
        var ageMs = t.lastSeen ? (nowCar - t.lastSeen) : null;
        t.posState = (ageMs !== null && ageMs <= 120000) ? 'sampled' : 'stale';
        // x/y 是本 tick 的动态坐标（路线缓存/地图数据算出来的）；mapX/mapY 同步过去，
        // 没有速度样本时 predicted 就是当前动态坐标（不再只在首次 merge 时快照一次）。
        var liveX = (typeof t.x === 'number' && isFinite(t.x)) ? t.x : ((typeof t.mapX === 'number' && isFinite(t.mapX)) ? t.mapX : null);
        var liveY = (typeof t.y === 'number' && isFinite(t.y)) ? t.y : ((typeof t.mapY === 'number' && isFinite(t.mapY)) ? t.mapY : null);
        if (liveX !== null && liveY !== null) {
          t.x = liveX; t.y = liveY;
          t.mapX = liveX; t.mapY = liveY;
        }
        if (vel && ageMs !== null && ageMs <= 120000 && typeof t.mapX === 'number' && typeof t.mapY === 'number') {
          t.predictedX = t.mapX + vel.vx * (ageMs / 1000);
          t.predictedY = t.mapY + vel.vy * (ageMs / 1000);
        } else if (vel && ageMs !== null && ageMs <= 120000 && t.world && typeof t.world.x === 'number') {
          t.predictedX = t.world.x + vel.vx * (ageMs / 1000);
          t.predictedY = t.world.y + vel.vy * (ageMs / 1000);
        } else if (liveX !== null && liveY !== null) {
          t.predictedX = liveX;
          t.predictedY = liveY;
        } else {
          t.predictedX = null;
          t.predictedY = null;
        }
      });
      var noPosDropped = 0;
      entries = top = top.filter(function (c) { if (c.mapX != null || c.source === 'saved') return true; noPosDropped++; invalidList.push(Object.assign({}, c, { __invalid: true })); return false; });
      runtime.candidatesStore.caravan = top;
      runtime.caravanSavedList = top;
      runtime._caravanListComputedPid = runtime.currentProfileId ? String(runtime.currentProfileId) : '';
      try { if (typeof MapSampler !== 'undefined' && MapSampler && typeof MapSampler._persistRegistry === 'function') MapSampler._persistRegistry(false); } catch (eCarP) { warnSwallowed('23-panel-queries/computeCaravanTop5#persist', eCarP); }
      try {
        if (!runtime.boardCounts) runtime.boardCounts = { caravanTotal: null, treasureCount: null };
        runtime.boardCounts.caravanTotal = (top || []).length;
      } catch (eBc) { warnSwallowed('23-panel-queries/computeCaravanTop5', eBc); }
      var _carCandSig = [noPosDropped, entries.length, (top || []).length, discoveredCount, filteredNonLegendaryCount, deletedDropped, noRobDropped, invalidList.length, panelSkipped, JSON.stringify(qDist), (top || []).slice(0, 8).map(function (t) { return String(t.quality) + '|' + String(t.metaId || '') + '|' + String(t.caravanId || t.instanceId || '') + '|' + String(t.source || ''); }).join(',')].join('~');
      if (logThrottleOk('caravan/candidates', _carCandSig === _caravanCandLogSig ? 60000 : 3000)) {
        _caravanCandLogSig = _carCandSig;
        Logger.info('caravan/candidates', 'caravan candidates', {
        qualityDistBySource: qDist,
        // 主值一律是「只要传奇」筛选后的：total = listed = goldCount（无上限，不截断）。
        total: entries.length,
        listed: (top || []).length,
        limitedByTopN: false,
        legendaryOnly: true,
        // 发现量 vs 被滤掉的非传奇：只作诊断，不参与 total/listed/goldCount。
        discovered: discoveredCount,
        filteredNonLegendary: filteredNonLegendaryCount,
        deletedSuppressed: deletedDropped,
        noRobFiltered: noRobDropped,
        invalidKept: invalidList.length,
        panelSkipped: panelSkipped,
        session: !!(runtime.searchSession),
        goldCount: (top || []).filter(function (t) { return Number(t.quality) === 5; }).length,
        // 明细同样是日志样例（前 8 条），条数以 total/listed 为准。
        items: top.slice(0, 8).map(function (t) {
          return { quality: t.quality, metaId: t.metaId || '', caravanIdMask: maskIdOfLocal(t.caravanId || t.instanceId || ''), cargoText: truncText(t.cargoText || '', 40), source: t.source || '' };
        })
        });
      }
      renderCandidatesPanel();
      return top;
    }

    function parseRemainSec(text) {
      var m = String(text || '').match(/(\d{1,3})\s*:\s*([0-5]\d)/);
      if (!m) return null;
      return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    }

    function parseBonusPercent(labels) {
      var hay = labels.join(' ');
      var m = hay.match(/(\d+(?:\.\d+)?)\s*%/);
      if (m) return parseFloat(m[1]);
      if (/加成/.test(hay)) {
        var n = hay.match(/(\d+(?:\.\d+)?)/);
        if (n) return parseFloat(n[1]);
      }
      return null;
    }

    function parseSlots(labels) {
      var hay = labels.join(' ');
      var m = hay.match(/(\d+)\s*\/\s*(\d+)/);
      if (!m) return null;
      return { used: parseInt(m[1], 10), total: parseInt(m[2], 10) };
    }

    function subtreeTexts(ctx, node, limit) {
      return MapSampler._collectLabels(ctx, node, limit);
    }

    function hasButton(ctx, node) {
      var found = false;
      var stack = [node];
      while (stack.length > 0 && !found) {
        var cur = stack.pop();
        if (!cur) continue;
        try {
          if (ctx.cc && ctx.cc.Button && typeof cur.getComponent === 'function' && cur.getComponent(ctx.cc.Button)) { found = true; break; }
        } catch (e) { }
        try {
          if (typeof cur.getComponent === 'function' && cur.getComponent('cc.Button')) { found = true; break; }
        } catch (e2) { }
        var kids = [];
        try { kids = cur.children || []; } catch (e3) { kids = []; }
        for (var i = 0; i < kids.length; i++) stack.push(kids[i]);
      }
      return found;
    }

    function buttonTexts(ctx, node) {
      var out = [];
      var stack = [node];
      var guard = 0;
      while (stack.length > 0 && out.length < 6 && guard < 300) {
        var cur = stack.pop();
        guard++;
        if (!cur) continue;
        var isBtn = false;
        try { isBtn = !!(ctx.cc && ctx.cc.Button && typeof cur.getComponent === 'function' && cur.getComponent(ctx.cc.Button)); } catch (e) { isBtn = false; }
        if (!isBtn) {
          try { isBtn = !!(typeof cur.getComponent === 'function' && cur.getComponent('cc.Button')); } catch (e2) { isBtn = false; }
        }
        if (isBtn) {
          var t = '';
          try { t = SceneWalker.labelTextOf(cur, ctx.cc); } catch (e3) { t = ''; }
          out.push(t || '(button)');
        }
        var kids = [];
        try { kids = cur.children || []; } catch (e4) { kids = []; }
        for (var i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
      }
      return out;
    }

    // ---- 集结候选：统一 key / 层级 / 排序 / 合并去重（UI 场景候选 + 协议 massDatas 候选共用）----
    function rallyCandidateKeyOf(c) {
      if (!c || typeof c !== 'object') return '';
      var uid = idTextOf(c.uid);
      if (uid !== '') return 'uid:' + uid;
      var p = String(c.path || '');
      var i = String(c.initiator || '');
      if (p !== '' || i !== '') return 'ui:' + p + '|' + i;
      return '';
    }

    function rallyCandidateLayerOf(c) {
      if (!c || typeof c !== 'object') return 2;
      if (typeof c.layer === 'number' && isFinite(c.layer)) return c.layer;
      var srcs = Array.isArray(c.followSources) ? c.followSources : [];
      if (srcs.indexOf('starLive') !== -1 || srcs.indexOf('starStorage') !== -1 || c.collectTimeHit === true) return 0;
      if (c.nameHit === true || c.priority === true) return 1;
      return 2;
    }

    function rallyCandidateIsLvbu(c) {
      return !!(c && (c.joinCard === 'lvbu' || c.joinTargetKey === 'lvbu'));
    }

    function rallyCandidateCompare(a, b) {
      var la = rallyCandidateLayerOf(a);
      var lb = rallyCandidateLayerOf(b);
      if (la !== lb) return la - lb;
      var ca = (a && a.canArrive === false) ? 0 : 1;
      var cb = (b && b.canArrive === false) ? 0 : 1;
      if (ca !== cb) return cb - ca;
      var aLv = rallyCandidateIsLvbu(a);
      var bLv = rallyCandidateIsLvbu(b);
      var oa = !aLv || (a && typeof a.leftSoldier === 'number' && isFinite(a.leftSoldier) && a.leftSoldier >= (a.availSendTotal || 0));
      var ob = !bLv || (b && typeof b.leftSoldier === 'number' && isFinite(b.leftSoldier) && b.leftSoldier >= (b.availSendTotal || 0));
      if (oa !== ob) return oa ? -1 : 1;
      var ab = (a && typeof a.bonus === 'number' && isFinite(a.bonus)) ? a.bonus : -1;
      var bb = (b && typeof b.bonus === 'number' && isFinite(b.bonus)) ? b.bonus : -1;
      if (bb !== ab) return bb - ab;
      if (aLv !== bLv) return aLv ? -1 : 1;
      if (aLv) return 0;
      var ra = (a && typeof a.remainSec === 'number' && isFinite(a.remainSec)) ? a.remainSec : -1;
      var rb = (b && typeof b.remainSec === 'number' && isFinite(b.remainSec)) ? b.remainSec : -1;
      if (rb !== ra) return rb - ra;
      var sa = (a && a.slots && typeof a.slots.total === 'number' && typeof a.slots.used === 'number') ? (a.slots.total - a.slots.used) : -1;
      var sb = (b && b.slots && typeof b.slots.total === 'number' && typeof b.slots.used === 'number') ? (b.slots.total - b.slots.used) : -1;
      if (sb !== sa) return sb - sa;
      var ka = rallyCandidateKeyOf(a);
      var kb = rallyCandidateKeyOf(b);
      if (ka < kb) return -1;
      if (ka > kb) return 1;
      return 0;
    }

    // 合并 UI 候选与协议候选：按唯一 key 去重（协议候选覆盖同 key 的 UI 项），再统一排序。
    function mergeRallyCandidates(uiList, protoList) {
      var merged = [];
      var at = {};
      var stat = {
        uiCount: (uiList || []).length, protoCount: (protoList || []).length,
        mergedCount: 0, dupDropped: 0, protoOverrodeUi: 0, keyless: 0
      };
      function add(list, fromProto) {
        (list || []).forEach(function (c) {
          if (!c || typeof c !== 'object') return;
          var k = rallyCandidateKeyOf(c);
          if (k === '') { merged.push(c); stat.keyless++; return; }
          if (hasOwnOf(at, k)) {
            stat.dupDropped++;
            if (fromProto) { merged[at[k]] = c; stat.protoOverrodeUi++; }
            return;
          }
          at[k] = merged.length;
          merged.push(c);
        });
      }
      add(uiList, false);
      add(protoList, true);
      merged.sort(rallyCandidateCompare);
      stat.mergedCount = merged.length;
      return { items: merged, stat: stat };
    }

    // 界面候选清洗：场景里任何带 Button 的 mass/rally 节点都会进候选，
    // 但其中混着「集结攻击」「(button)」「取消集结」这类不是「可加入的集结条目」的按钮，
    // 且 slots 读不到时无法判断是否满员。只有「有加入类按钮 + 发起来源可读」才放行点击。
    var RALLY_UI_JOIN_TEXTS = ['加入', '参加', '参与'];
    // 候选项文本混着倒计时（43:15:23 / 12:34）与占位文本：发起人取第一个非时间、非占位的文本。
    var RALLY_UI_TIME_TEXT_RE = /^\d{1,3}:\d{2}(?::\d{2})?$|^\d+\s*(?:天|小时|分|秒)/;
    function rallyUiInitiatorOf(texts) {
      if (!Array.isArray(texts)) return '';
      for (var i = 0; i < texts.length; i++) {
        var t = String(texts[i] === null || texts[i] === undefined ? '' : texts[i]).trim();
        if (t === '' || t === '(button)' || RALLY_UI_TIME_TEXT_RE.test(t)) continue;
        return t;
      }
      return '';
    }
    var RALLY_UI_BLOCK_TEXTS = ['取消', '攻击', '创建', '发起', '集结攻击', '撤退', '解散', '一键', '前往', '查看'];
    function rallyUiCandidateSanitize(item) {
      var out = { ok: false, reason: '', joinButtons: [], blockButtons: [], initiator: '' };
      if (!item || typeof item !== 'object') { out.reason = 'not-object'; return out; }
      var btns = Array.isArray(item.buttons) ? item.buttons : [];
      var initiator = String(item.initiator || '').trim();
      out.initiator = initiator;
      for (var i = 0; i < btns.length; i++) {
        var b = String(btns[i] === null || btns[i] === undefined ? '' : btns[i]).trim();
        if (b === '') continue;
        if (b === '(button)') { if (out.blockButtons.indexOf('(button)') === -1) out.blockButtons.push('(button)'); continue; }
        var isJoin = RALLY_UI_JOIN_TEXTS.some(function (w) { return b.indexOf(w) !== -1; });
        if (isJoin) { out.joinButtons.push(b); continue; }
        var isBlock = RALLY_UI_BLOCK_TEXTS.some(function (w) { return b.indexOf(w) !== -1; });
        if (isBlock && out.blockButtons.indexOf(b) === -1) out.blockButtons.push(b);
      }
      if (!initiator || initiator === '(button)' || RALLY_UI_TIME_TEXT_RE.test(initiator)) { out.reason = 'initiator-unreadable'; return out; }
      if (out.joinButtons.length === 0) { out.reason = 'no-join-button'; return out; }
      // 同一节点同时有「加入」与「取消/攻击」时无法确定点哪个 → 不点。
      if (out.blockButtons.length > 0) { out.reason = 'ambiguous-buttons'; return out; }
      if (!item.slots || typeof item.slots.used !== 'number' || typeof item.slots.total !== 'number') { out.reason = 'slots-unreadable'; return out; }
      out.ok = true;
      out.reason = 'ok';
      return out;
    }

    function findRallyCandidates(fromSession) {
      if (!fromSession && !queryGuard('rally')) return [];
      var ctx = FrameDiscovery.getLogicCtx();
      if (!ctx) {
        Logger.warn('rally/candidates', 'rally query: no logic ctx', {});
        runtime.candidatesStore.rally = [];
        renderCandidatesPanel();
        return [];
      }
      var results = [];
      var seenNodes = new Set();
      var _apRally0 = (typeof activeProfile === 'function') ? activeProfile() : null;
      var rallyCfg0 = (_apRally0 && _apRally0.rally) ? normalizeRallyCached(_apRally0.rally) : (runtime.config && runtime.config.rally ? runtime.config.rally : {});
      // rallyEffectiveFilterOf / rallyAutoFilterOf 都在 51-session-preset-cap 的 SearchSession 闭包里，
      // 只能走 SearchSession 的导出（rallyEffectiveFilterExport / rallyAutoFilterExport）。
      var _rallyEffFn = (typeof SearchSession !== 'undefined' && SearchSession) ? SearchSession.rallyEffectiveFilterExport : null;
      var _eff0 = (typeof _rallyEffFn === 'function') ? _rallyEffFn(rallyCfg0) : { minRemainSec: rallyCfg0.minRemainSec || 0, maxRemainSec: rallyCfg0.maxRemainSec, minBonusPercent: rallyCfg0.minBonusPercent };
      var _rallyAutoFn = (typeof SearchSession !== 'undefined' && SearchSession) ? SearchSession.rallyAutoFilterExport : null;
      var _auto0 = null;
      try { _auto0 = (typeof _rallyAutoFn === 'function') ? _rallyAutoFn(rallyCfg0) : null; } catch (eAuto0) { _auto0 = null; }
      var minRemain0 = _eff0.minRemainSec;
      var maxRemain0 = _eff0.maxRemainSec;
      var minBonus0 = _eff0.minBonusPercent;
      SceneWalker.walkActiveScene(ctx, function (node) {
        if (seenNodes.has(node)) return;
        var path = '';
        try { path = SceneWalker.pathOf(node); } catch (e) { path = ''; }
        if (/_pool|_template/i.test(path)) return;
        if (!/mass|rally|集结/i.test(path)) return;
        if (!hasButton(ctx, node)) return;
        seenNodes.add(node);
        var texts = subtreeTexts(ctx, node, 12);
        var btns = buttonTexts(ctx, node);
        var hay = texts.join(' ');
        var remain = parseRemainSec(hay);
        var bonus = parseBonusPercent(texts);
        var slots = parseSlots(texts);
        var initiator = '';
        // 白名单（按昵称匹配）已移除：发起人昵称只用于显示，不再做关注匹配/优先级。
        var nameHit = false;
        initiator = rallyUiInitiatorOf(texts);
        var priority = false;
        var inWindow = false;
        if (remain !== null && typeof remain === 'number') {
          var maxBound = (maxRemain0 === null || maxRemain0 === undefined) ? Infinity : maxRemain0;
          inWindow = (remain >= minRemain0 && remain <= maxBound);
        } else {
          inWindow = true;
        }
        var bonusOk = false;
        if (minBonus0 === null || minBonus0 === undefined) bonusOk = true;
        else if (typeof bonus === 'number' && isFinite(bonus)) bonusOk = (bonus >= minBonus0);
        else bonusOk = true;
        var slotsFull = !!(slots && typeof slots.used === 'number' && typeof slots.total === 'number' && slots.used >= slots.total);
        var followSourcesUi = [];
        try {
          var _pjUi = (rallyCfg0.protocolJoin && typeof rallyCfg0.protocolJoin === 'object') ? rallyCfg0.protocolJoin : {};
          var _cacheUi = (typeof rallyCacheLoad === 'function') ? null : null;
          void _cacheUi;
          void _pjUi;
        } catch (eUi) { warnSwallowed('23-panel-queries/findRallyCandidates', eUi); }
        results.push({
          path: truncText(path, 80),
          initiator: truncText(initiator, 80),
          remainSec: remain,
          bonus: bonus,
          leftSoldier: null,
          slots: slots,
          buttons: btns,
          priority: priority,
          nameHit: nameHit,
          followSources: followSourcesUi,
          inWindow: inWindow,
          bonusOk: bonusOk,
          slotsFull: slotsFull,
          _node: node
        });
      });
      results.sort(rallyCandidateCompare);
      runtime.candidatesStore.rally = results;
      Logger.verbose('rally/scan', 'rally scan done', { scannedScene: runtime.lastSceneName || '', rawCount: results.length });
      var _rCandSig = [results.length, (_auto0 && _auto0.marchTimeUnknown === true) ? 1 : 0, (_auto0 && _auto0.marchSecVia) ? String(_auto0.marchSecVia) : 'none', results.filter(function (r) { return r && r.tooFarAway === true; }).length, results.slice(0, 12).map(function (r) { return [String(r.uid || r.path || r.initiator || ''), String(r.bonus), r.slots ? (r.slots.used + '/' + r.slots.total) : '', (r.buttons || []).slice(0, 3).join('/'), String(r.priority), String(r.inWindow), String(r.bonusOk), String(r.slotsFull), String(r.nameHit)].join('|'); }).join(',')].join('~');
      if (logThrottleOk('rally/candidates', _rCandSig === _rallyCandLogSig ? 60000 : 3000)) {
        _rallyCandLogSig = _rCandSig;
        Logger.info('rally/candidates', 'rally candidates', {
        count: results.length,
        // 行军时间来源（marchSecVia）跟 autoFilter 的返回值一起给出：_marchSecLastVia 是
        // 51-session-preset-cap 闭包内的局部变量，跨闭包只能读 rallyAutoFilterOf 的返回结果。
        marchTimeUnknown: !!(_auto0 && _auto0.marchTimeUnknown === true),
        marchSecVia: (_auto0 && _auto0.marchSecVia) ? String(_auto0.marchSecVia) : 'none',
        tooFarAwayCount: results.filter(function (r) { return r && r.tooFarAway === true; }).length,
        items: results.slice(0, 12).map(function (r) {
          return {
            initiator: r.initiator, remainSec: r.remainSec, bonus: r.bonus,
            slots: r.slots ? (r.slots.used + '/' + r.slots.total) : null,
            priority: r.priority, buttons: r.buttons.slice(0, 3), path: r.path,
            nameHit: !!r.nameHit, inWindow: !!r.inWindow, bonusOk: !!r.bonusOk, slotsFull: !!r.slotsFull
          };
        })
        });
      }
      renderCandidatesPanel();
      return results;
    }

    // 每 tick 统一写入集结候选：UI 候选 + 协议候选 → 去重 → 排序 → 落 store（不再简单 concat 累加）。
    function setRallyCandidates(uiList, protoList) {
      var r = mergeRallyCandidates(uiList, protoList);
      var prevCount = (runtime.candidatesStore.rally || []).length;
      runtime.candidatesStore.rally = r.items;
      var sig = r.items.map(rallyCandidateKeyOf).join(',');
      if (sig !== _rallyStoreSig) {
        _rallyStoreSig = sig;
        pqLogThrottled('rally/candidates-merge', 5000, function () {
          Logger.info('rally/candidates-merge', 'rally candidates merged', {
            event: 'merge',
            uiCount: r.stat.uiCount, protoCount: r.stat.protoCount,
            mergedCount: r.stat.mergedCount, dupDropped: r.stat.dupDropped,
            protoOverrodeUi: r.stat.protoOverrodeUi, keyless: r.stat.keyless,
            prevCount: prevCount
          });
        });
      }
      return r;
    }

    var TREASURE_UNVERIFIED_TTL_MS = 1800000;

    function findTreasureCandidates(fromSession, restoreReason) {
      if (!fromSession && !queryGuard('treasure')) return [];
      var _apTre = (typeof activeProfile === 'function') ? activeProfile() : null;
      if (!(_apTre && _apTre.masterEnabled !== false)) {
        Logger.info('treasure/query', 'profile off', {
          hasProfile: !!_apTre,
          masterEnabled: _apTre ? _apTre.masterEnabled !== false : false
        });
        runtime.candidatesStore.treasure = [];
        if (runtime.boardCounts) runtime.boardCounts.treasureCount = 0;
        Logger.debug('treasure/saved', 'treasure query skipped', {
          event: 'keep-on-disable', key: TREASURE_SAVED_KEY,
          savedCount: (function () { try { return treasureSavedLoad(null, 'disabled').items.length; } catch (eSvD) { return 0; } })()
        });
        renderCandidatesPanel();
        return [];
      }
      var results = [];
      var rows = [];
      var errors = [];
      try {
        rows = (typeof AntiqueProto !== 'undefined' && AntiqueProto && typeof AntiqueProto.protoCandidates === 'function')
          ? (AntiqueProto.protoCandidates('findTreasureCandidates') || [])
          : [];
      } catch (eRows) {
        rows = [];
        errors.push('protoCandidates: ' + errMsgOf(eRows));
      }
      var allyListLoaded = !!(rows && rows.allyListLoaded === true);
      var liveAllyCount = 0;
      rows.forEach(function (r0) { if (r0 && r0.ally === true) liveAllyCount++; });
      if (liveAllyCount === 0 && !runtime.locked) {
        try {
          if (typeof AntiqueProto !== 'undefined' && AntiqueProto && typeof AntiqueProto.requestAlliancePits === 'function') {
            AntiqueProto.requestAlliancePits('treasure-candidates');
          }
        } catch (eAllyReq) { warnSwallowed('23-panel-queries/findTreasureCandidates', eAllyReq); }
      }
      var stat = {
        self: 0, ally: 0, rob: 0,
        suppressed: 0, qualityFiltered: 0,
        allyQualityFiltered: 0, robQualityFiltered: 0,
        ownGotoSkipped: 0, stateRecomputed: 0, droppedExpired: 0, droppedSuppressed: 0, droppedDone: 0,
        droppedUnknownState: 0
      };
      function antiqueItemOf(row) {
        var own = row.own === true;
        var ally = row.ally === true;
        var stateKey = String(row.state || '');
        var statusText = antiqueStatusTextOf(stateKey, own, ally, row);
        var remainAt = null;
        if (stateKey === 'time') remainAt = row.finishTime;
        else if (stateKey === 'claim') remainAt = row.rewardTime;
        var kindTag = row.kind || 'rob';
        var idStr = idTextOf(row.id);
        var hasGrid = (typeof row.gridX === 'number' && typeof row.gridY === 'number');
        var instanceId = 'antique:' + kindTag + ':' + (idStr || (hasGrid ? (row.gridX + ',' + row.gridY) : ''));
        return {
          path: truncText(row.path || row.source || '', 120),
          owner: truncText(row.roleName || '', 80),
          status: statusText,
          texts: [],
          x: row.x, y: row.y, mapX: row.x, mapY: row.y,
          gridX: row.gridX, gridY: row.gridY,
          gridKey: '',
          own: own, ally: ally,
          locked: false,
          completed: stateKey === 'claim',
          state: stateKey,
          stateKey: stateKey,
          stateLabel: statusText,
          stateRaw: row.stateRaw,
          stateVia: row.stateVia || '',
          quality: row.quality || '',
          qualityNum: row.qualityNum,
          qualityLabel: row.qualityLabel || '',
          rewardText: row.rewardText || '',
          ownerText: row.roleName || '',
          statusText: statusText,
          instanceId: instanceId,
          suppressKey: '',
          id: idStr,
          idMask: maskIdOfLocal(idStr),
          metaId: row.metaId || '',
          treasureType: null,
          treasureKind: kindTag,
          finishTime: row.finishTime,
          rewardTime: row.rewardTime,
          remainAt: remainAt,
          starLevel: row.starLevel,
          roleName: row.roleName || '',
          ownerTag: row.ownerTag || '',
          roleIdMask: row.roleIdMask || '',
          allianceIdMask: maskIdOfLocal(row.allianceId || ''),
          source: row.source || 'antique',
          gridVia: row.gridVia || '',
          fromChat: row.fromChat === true,
          chatChannel: row.chatChannel || '',
          chatChannels: (row.chatChannels || []).slice(),
          senderName: row.senderName || '',
          senders: (row.senders || []).slice(),
          sharedAt: row.sharedAt || null,
          structured: true,
          markedRob: false,
          helpersCount: row.helpersCount || 0,
          helperSelf: row.helperSelf === true,
          helpedAny: row.helpedAny === true,
          robbersCount: row.robbersCount || 0,
          robberSelf: row.robberSelf === true,
          robLimit: row.robLimit === true,
          _node: row.node || null
        };
      }
      treasureMarkedLoad();
      // 状态/到期判定（time→claim、过期剔除）统一用官方服务器时钟；读不到才回退 Date.now()。
      // 同一函数里的缓存/查询/落盘节流（logThrottleOk、treasureLiveScanAt、写盘间隔）都是
      // 本地耗时，继续用 Date.now()。
      var nowMsT = treasureNowMsOfLocal();
      var inactiveItems = [];
      var chatTreStat = { chatShareCount: 0, chatAdded: 0, chatDropped: 0, chatDedupDropped: 0, chatReasons: {}, chatExpiredAgeMs: 0, chatChannel: { alliance: 0, world: 0 }, chatErr: '' };
      try {
        if (typeof ChatProto !== 'undefined' && ChatProto && typeof ChatProto.treasureShares === 'function') {
          var _liveIds = [];
          rows.forEach(function (r0) { if (r0 && r0.id !== undefined && r0.id !== null && r0.id !== '') _liveIds.push(String(r0.id)); });
          var _chatTre = ChatProto.treasureShares('findTreasureCandidates', { liveIds: _liveIds });
          chatTreStat.chatShareCount = (_chatTre.stat && _chatTre.stat.raw) || 0;
          chatTreStat.chatDropped = (_chatTre.stat && _chatTre.stat.dropped) || 0;
          chatTreStat.chatDedupDropped = (_chatTre.stat && _chatTre.stat.dedupDropped) || 0;
          chatTreStat.chatReasons = (_chatTre.stat && _chatTre.stat.reasons) || {};
          chatTreStat.chatExpiredAgeMs = (_chatTre.stat && _chatTre.stat.expiredAgeMs) || 0;
          chatTreStat.chatErr = ((_chatTre.scan && _chatTre.scan.err) || (_chatTre.stat && _chatTre.stat.reason) || '');
          (_chatTre.rows || []).forEach(function (cr) {
            if (!cr) return;
            if (cr.chatChannel === 'world') chatTreStat.chatChannel.world++;
            else if (cr.chatChannel === 'alliance') chatTreStat.chatChannel.alliance++;
            chatTreStat.chatAdded++;
            rows.push(cr);
          });
        }
      } catch (eChatTre) { chatTreStat.chatErr = truncText(errMsgOf(eChatTre), 60); }
      var rawLiveKeys = {};
      rows.forEach(function (row) {
        var item = antiqueItemOf(row);
        item.suppressKey = treasureSuppressKey(item);
        // 自己的条目自动执行（到点领取）不依赖人工标记。
        item.markedRob = (item.own === true) ? false : isTreasureMarkedRob(item);
        treasureMergeKeysOf(item).forEach(function (k) { if (k !== '') rawLiveKeys[k] = 1; });
        if (row.kind === 'self') stat.self++;
        else if (row.kind === 'ally') stat.ally++;
        else stat.rob++;
        if (treasureCandidatePass(item, stat, nowMsT, inactiveItems)) results.push(item);
      });
      var liveCount = results.length;
      var _pidT = treasureProfileId();
      var savedEntry = { pid: _pidT, at: 0, items: [], profile: treasureSavedMask(_pidT) };
      try { savedEntry = treasureSavedLoad(_pidT, 'findTreasureCandidates'); } catch (eSvL) { savedEntry = { pid: _pidT, at: 0, items: [], profile: '' }; }
      var savedCount = savedEntry.items.length;
      var merged = [];
      var seenKeys = {};
      function keyOfTreasure(it) {
        if (!it) return '';
        return String(it.suppressKey || treasureSuppressKey(it) || it.instanceId || '');
      }
      // 稳定去重 key：suppressKey / instanceId / kind+grid（live 命中任一 key 即覆盖同 key 的 saved 项）。
      function treasureMergeKeysOf(it) {
        var keys = [];
        if (!it) return keys;
        var k = String(it.suppressKey || treasureSuppressKey(it) || '');
        if (k !== '') keys.push(k);
        var iid = String(it.instanceId || '');
        if (iid !== '' && keys.indexOf(iid) === -1) keys.push(iid);
        var kind = String(it.treasureKind || (it.own ? 'self' : (it.ally ? 'ally' : 'rob')));
        var gx = (typeof it.gridX === 'number') ? it.gridX : it.x;
        var gy = (typeof it.gridY === 'number') ? it.gridY : it.y;
        if (typeof gx === 'number' && isFinite(gx) && typeof gy === 'number' && isFinite(gy)) {
          keys.push('grid:' + kind + ':' + gx + ',' + gy);
        }
        return keys;
      }
      var mergeStat = { live: 0, saved: 0, liveOverSaved: 0, savedRestored: 0, dupInLive: 0, savedAllyDropped: 0 };
      results.forEach(function (it) {
        var keys = treasureMergeKeysOf(it);
        var dup = false;
        keys.forEach(function (k) { if (seenKeys[k]) dup = true; });
        if (dup) { mergeStat.dupInLive++; return; }
        keys.forEach(function (k) { seenKeys[k] = 'live'; });
        it.fromSaved = false;
        mergeStat.live++;
        merged.push(it);
      });
      var savedRestoredCount = 0;
      savedEntry.items.forEach(function (raw) {
        if (!raw || typeof raw !== 'object') return;
        var k0 = raw.suppressKey || treasureSuppressKey(raw) || (raw.instanceId ? ('id:' + raw.instanceId) : '');
        if (k0 === '') return;
        mergeStat.saved++;
        var sKeys = treasureMergeKeysOf(raw);
        if (sKeys.indexOf(k0) === -1) sKeys.push(k0);
        // 仅当登录后的盟友列表已加载时，缺失的旧盟友快照才视为已确认无效。
        if (allyListLoaded && raw.ally === true && raw.own !== true) { mergeStat.savedAllyDropped++; return; }
        var covered = false;
        var rawCovered = false;
        sKeys.forEach(function (k) {
          if (seenKeys[k]) covered = true;
          if (rawLiveKeys[k]) rawCovered = true;
        });
        if (covered || rawCovered) { mergeStat.liveOverSaved++; return; }
        var item = {};
        TREASURE_SAVED_FIELDS.forEach(function (f) {
          if (hasOwnOf(raw, f)) item[f] = raw[f];
        });
        item.suppressKey = treasureSuppressKey(item) || String(k0);
        item.fromSaved = true;
        item.savedAt = topNumOf(raw.lastSeen) || (savedEntry.at || 0);
        item.sourceOrig = raw.source || '';
        item.source = 'saved';
        item.markedRob = (item.own === true) ? false : isTreasureMarkedRob(item);
        item.texts = Array.isArray(raw.texts) ? raw.texts : [];
        item._node = null;
        // 旧快照缺 state/stateKey 时先标待确认（unverified）；超过 TREASURE_UNVERIFIED_TTL_MS 仍未被实时来源确认 → 丢弃且不回写。
        var keyS = String(treasureStatePass(item, nowMsT).stateKey || '');
        if (keyS !== 'time' && keyS !== 'claim' && keyS !== 'goto') {
          stat.droppedUnknownState = (stat.droppedUnknownState || 0) + 1;
          if ((nowMsT - (item.savedAt || 0)) > TREASURE_UNVERIFIED_TTL_MS) { stat.droppedStaleUnverified = (stat.droppedStaleUnverified || 0) + 1; return; }
          item.__invalid = true;
          item.__invalidReason = 'unverified';
          item.statusText = item.statusText || '状态未知';
        }
        if (!treasureCandidatePass(item, stat, nowMsT, inactiveItems)) return;
        if (!item.statusText) {
          item.statusText = antiqueStatusTextOf(item.stateKey || item.state || '', item.own === true, item.ally === true, item);
        }
        sKeys.forEach(function (k) { seenKeys[k] = 'saved'; });
        savedRestoredCount++;
        mergeStat.savedRestored++;
        merged.push(item);
      });
      var resultList = merged;
      var inactiveMerged = [];
      var inactiveSeen = {};
      inactiveItems.forEach(function (itI) {
        if (!itI) return;
        var keysI = treasureMergeKeysOf(itI);
        var dupI = false;
        keysI.forEach(function (kI) { if (seenKeys[kI] || inactiveSeen[kI]) dupI = true; });
        if (dupI) return;
        keysI.forEach(function (kI) { inactiveSeen[kI] = 'invalid'; });
        inactiveMerged.push(itI);
      });
      var droppedSuppressed = stat.droppedSuppressed || 0;
      var droppedExpired = stat.droppedExpired || 0;
      var droppedUnknownState = stat.droppedUnknownState || 0;
      // 记下本次「实时扫描」（live，不是 saved 快照）命中的 id —— 52b 仅把它当 savedVia 诊断；
      // 人工标记的未过期 saved 目标仍可发送（等 GcAntiquePit* 回包 code===0 才标完成）。
      try {
        var _liveIdMap = {};
        merged.forEach(function (itL) {
          if (!itL || itL.fromSaved === true) return;
          var idL = String(itL.id || '').trim();
          if (idL !== '') _liveIdMap[idL] = true;
        });
        runtime.treasureLiveScanAt = Date.now();
        runtime.treasureLiveScanIds = _liveIdMap;
      } catch (eLiveIds) { warnSwallowed('23-panel-queries/findTreasureCandidates', eLiveIds); }
      runtime.candidatesStore.treasure = resultList;
      runtime.candidatesStore.treasureInvalid = inactiveMerged;
      try {
        runtime.treasureFilterStats = {
          at: Date.now(), qualityFiltered: stat.qualityFiltered || 0,
          allyQualityFiltered: stat.allyQualityFiltered || 0,
          robQualityFiltered: stat.robQualityFiltered || 0
        };
      } catch (eTfs) { warnSwallowed('23-panel-queries/findTreasureCandidates', eTfs); }
      try {
        if (!runtime.boardCounts) runtime.boardCounts = { caravanTotal: null, treasureCount: null };
        runtime.boardCounts.treasureCount = resultList.length + inactiveMerged.length;
      } catch (eBcT) { warnSwallowed('23-panel-queries/findTreasureCandidates', eBcT); }
      try {
        var sigNow = resultList.length + '|' + resultList.map(function (t) { return keyOfTreasure(t); }).join(',');
        var sigChanged = (sigNow !== _treasureSavedSig);
        var writeReason = '';
        if (droppedSuppressed > 0 || droppedExpired > 0) writeReason = 'clean';
        else if (sigChanged) writeReason = 'change';
        else if ((Date.now() - _treasureSavedAt) >= TREASURE_SAVED_MIN_WRITE_GAP_MS && resultList.length > 0) writeReason = 'interval';
        if (writeReason !== '' && _pidT) {
          var wrote = treasureSavedWrite(_pidT, resultList, writeReason);
          _treasureSavedSig = sigNow;
          _treasureSavedAt = Date.now();
          if (logThrottleOk('treasure/saved:save', 3000)) Logger.info('treasure/saved', 'candidates snapshot saved', {
            event: 'save', reason: writeReason, savedCount: wrote.count, mergedCount: resultList.length,
            droppedExpired: droppedExpired, droppedSuppressed: droppedSuppressed, droppedUnknownState: droppedUnknownState,
            ok: wrote.ok, why: wrote.why || ''
          });
        }
      } catch (eSvW) { warnSwallowed('23-panel-queries/treasureMergeKeysOf', eSvW); }
      try {
        var mergeSig = [savedCount, liveCount, resultList.length, droppedExpired, droppedSuppressed, savedRestoredCount, stat.qualityFiltered, stat.stateRecomputed || 0].join('/');
        if (mergeSig !== _treasureSavedMergeSig) {
          _treasureSavedMergeSig = mergeSig;
          if (logThrottleOk('treasure/saved:merge', 5000)) Logger.info('treasure/saved', 'treasure merged with saved', {
            event: 'merge', reason: String(restoreReason || ''), savedCount: savedCount, liveCount: liveCount,
            mergedCount: resultList.length, restoredFromSaved: savedRestoredCount,
            droppedExpired: droppedExpired, droppedSuppressed: droppedSuppressed, droppedUnknownState: droppedUnknownState,
            ownGotoSkipped: stat.ownGotoSkipped || 0, locked: !!runtime.locked
          });
        }
      } catch (eMergeLog) { warnSwallowed('23-panel-queries/treasureMergeKeysOf', eMergeLog); }
      // 扫描日志降噪：候选刷新 ~0.4s 一次，无脑全量 DEBUG 会把日志缓冲打满（25min 190 条）。
      // 计数签名变了立刻记（5s 节流），没变化只按 60s 心跳记一条。
      var scanLogSig = [stat.self, stat.ally, stat.rob, stat.suppressed, stat.qualityFiltered,
        stat.allyQualityFiltered || 0, stat.robQualityFiltered || 0, stat.ownGotoSkipped || 0,
        stat.stateRecomputed || 0, droppedExpired, droppedUnknownState, stat.droppedDone || 0,
        stat.droppedStaleUnverified || 0, resultList.length, errors.length].join('/');
      if (logThrottleOk('treasure/scan', scanLogSig === _treasureScanLogSig ? 60000 : 5000)) {
        _treasureScanLogSig = scanLogSig;
        Logger.debug('treasure/scan', 'treasure scan done', {
          rawCount: resultList.length, self: stat.self, ally: stat.ally, rob: stat.rob,
          droppedExpired: stat.droppedExpired || 0, droppedUnknownState: droppedUnknownState, droppedDone: stat.droppedDone || 0,
          droppedStaleUnverified: stat.droppedStaleUnverified || 0,
          errors: errors.slice(0, 6)
        });
      }
      // 不可用原因细分只落日志（PD-05）：键直接取 treasureUsableOf 的 reason，样本最多 1 条。
      var usableCount = 0;
      var unusableReasons = {};
      var unusableSample = null;
      try {
        resultList.forEach(function (tU) {
          var u = treasureUsableOf(tU, nowMsT);
          if (u.usable) { usableCount++; return; }
          // reason 恒非空；万一缺字段按既有枚举 unknown-state 记，保证 Σ + usableCount 闭合。
          var why = String(u.reason || 'unknown-state');
          unusableReasons[why] = (unusableReasons[why] || 0) + 1;
          if (unusableSample) return;
          var isObj = !!(tU && typeof tU === 'object');
          unusableSample = {
            why: why,
            x: isObj ? ((typeof tU.x === 'number') ? tU.x : ((typeof tU.gridX === 'number') ? tU.gridX : null)) : null,
            y: isObj ? ((typeof tU.y === 'number') ? tU.y : ((typeof tU.gridY === 'number') ? tU.gridY : null)) : null,
            stateKey: String(u.stateKey || ''),
            own: isObj && tU.own === true,
            ally: isObj && tU.ally === true,
            source: isObj ? String(tU.source || '') : '',
            fromSaved: isObj && tU.fromSaved === true
          };
        });
      } catch (eUcT) { usableCount = 0; }
      var _treLogItems = resultList.slice(0, 8).map(function (t) {
        return { idMask: t.idMask || '', own: t.own === true, ally: t.ally === true, stateKey: t.stateKey || t.state || '', qualityNum: t.qualityNum, rewardText: truncText(t.rewardText || '', 40), roleName: truncText(t.roleName || '', 24), ownerTag: t.ownerTag || '', markedRob: t.markedRob === true, source: t.source || '' };
      });
      var _treCandSig = [resultList.length, usableCount, stat.self, stat.ally, stat.rob, droppedExpired, droppedSuppressed, savedRestoredCount, !!runtime.locked, JSON.stringify(unusableReasons), JSON.stringify(_treLogItems)].join('^');
      pqLogThrottled('treasure/candidates', _treCandSig === _treasureCandLogSig ? 60000 : 10000, function () {
      _treasureCandLogSig = _treCandSig;
      Logger.info('treasure/candidates', 'treasure candidates', {
        count: resultList.length, usableCount: usableCount,
        hiddenUnusableCount: Math.max(0, resultList.length - usableCount),
        unusableReasons: unusableReasons, unusableSample: unusableSample,
        selfCount: stat.self, allyCount: stat.ally, robCount: stat.rob,
        chatAddedCount: chatTreStat.chatAdded, chatDroppedCount: chatTreStat.chatDropped,
        droppedExpiredCount: droppedExpired, droppedSuppressedCount: droppedSuppressed,
        savedRestoredCount: savedRestoredCount, locked: !!runtime.locked,
        items: _treLogItems
      });
      });
      renderCandidatesPanel();
      try {
        if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._treasureAutoTaskEvaluate === 'function') {
          SearchSession._treasureAutoTaskEvaluate(String(restoreReason || (fromSession ? 'refresh' : 'candidates')));
        }
      } catch (eAutoTask2) { warnSwallowed('23-panel-queries/findTreasureCandidates', eAutoTask2); }
      try { treasureRemainCompare(resultList); } catch (eCmpT) { warnSwallowed('23-panel-queries/findTreasureCandidates', eCmpT); }
      return resultList;
    }

    function renderCandidatesPanel() {
      if (!runtime.panels) return;
      var carBox = runtime.panels.mapCarListEl || null;
      var treBox = runtime.panels.mapTreListEl || null;
      // 隐藏壳 candLegacyShell 挂在「地图查找」卡内、与两份清单同级；委托必须挂在壳的祖先上，
      // 否则壳内点击冒泡不到清单容器，treasure/share 日志永远不出现（PD-02 / SH-5）。
      var resultBox = null;
      try {
        resultBox = (runtime.panels.root && typeof runtime.panels.root.querySelector === 'function')
          ? runtime.panels.root.querySelector('[data-sgbh-result-session]')
          : null;
      } catch (eResultBox) { resultBox = null; }
      if (!carBox && !treBox) return;
      if (_listPointerDown) { _listRenderPending = true; return; }
      _listRenderPending = false;
      function esc(v) { return escapeHtml(v === null || v === undefined ? '' : String(v)); }
      function sectionHeadHtml(title, count, tailText) {
        return '<div style="margin:10px 0 4px;display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;">'
          + '<span data-sgbh-section-title="' + esc(title) + '" style="flex:0 0 auto;white-space:nowrap;font-size:13px;font-weight:600;color:#e2e8f0;">' + esc(title) + ' (' + count + ')</span>'
          + (tailText ? '<span data-sgbh-section-tail="' + esc(title) + '" style="flex:1 1 auto;min-width:0;font-size:11px;color:#94a3b8;text-align:right;white-space:normal;overflow-wrap:anywhere;">' + esc(tailText) + '</span>' : '')
          + '</div>';
      }
      function sectionOpenHtml(key) { return '<div data-sgbh-board-section="' + esc(key) + '">'; }
      function sectionCloseHtml() { return '</div>'; }
      function emptyLineHtml(text, key) {
        return '<div' + (key ? ' data-sgbh-board-empty="' + esc(key) + '"' : '')
          + ' style="font-size:12px;color:#64748b;border:1px solid #1e293b;border-radius:6px;padding:6px;margin:2px 0 4px;overflow-wrap:anywhere;">'
          + esc(text) + '</div>';
      }
      function cardHtml(mainHtml, valueHtml, detailHtml, detailTitle, rightHtml, titleAttr, styleExtra) {
        return '<div style="border:1px solid #1e293b;border-radius:8px;padding:6px 8px;margin:4px 0;' + (styleExtra || '') + '"' + (titleAttr ? ' title="' + esc(titleAttr) + '"' : '') + '>'
          + '<div style="font-size:13px;font-weight:600;color:#f1f5f9;min-width:0;overflow-wrap:anywhere;line-height:1.4;">' + mainHtml + '</div>'
          + '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-top:3px;min-width:0;font-size:12px;color:#94a3b8;overflow-wrap:anywhere;line-height:1.5;">' + (valueHtml || '') + '</div>'
          + '<div style="display:flex;flex-wrap:wrap;align-items:flex-start;gap:4px 8px;margin-top:3px;">'
          + '<div' + (detailTitle ? ' title="' + esc(detailTitle) + '"' : '') + ' style="flex:1 1 140px;min-width:0;font-size:12px;color:#94a3b8;line-height:1.5;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">' + (detailHtml || '') + '</div>'
          + '<div style="flex:none;display:flex;flex-wrap:wrap;gap:8px;">' + (rightHtml || '') + '</div>'
          + '</div>'
          + '</div>';
      }
      // 马车倒计时结束时刻（毫秒）：绝对锚 routeEndT 优先（proto 路线快照）；再取 caravanStructured endTime /
      // lastSeen+remainTime；相对 routeRemainingSec 必须以采样时刻 lastSeen 为基准（decode MapWorldMarchArmyData.ts：remainTime/endTime 毫秒）。
      function caravanRemainFinishMsOf(c) {
        if (!c) return null;
        if (typeof c.routeEndT === 'number' && isFinite(c.routeEndT) && c.routeEndT > 0) return c.routeEndT;
        var cs = c.caravanStructured || null;
        if (cs) {
          if (typeof cs.endTime === 'number' && isFinite(cs.endTime) && cs.endTime > 0) return cs.endTime;
          if (typeof cs.remainTime === 'number' && isFinite(cs.remainTime) && cs.remainTime > 0) {
            var baseS = (typeof c.lastSeen === 'number' && c.lastSeen > 0) ? c.lastSeen : null;
            if (baseS !== null) return baseS + Math.round(cs.remainTime);
          }
        }
        // 只有相对秒时必须以采样时刻为基准；没有采样时刻就不显示（不能加渲染时刻，否则重渲染回跳）。
        if (typeof c.routeRemainingSec === 'number' && isFinite(c.routeRemainingSec) && c.routeRemainingSec > 0) {
          var baseR = (typeof c.lastSeen === 'number' && c.lastSeen > 0) ? c.lastSeen : null;
          if (baseR !== null) return baseR + Math.round(c.routeRemainingSec * 1000);
        }
        return null;
      }
      var _lockView = !!runtime.locked;
      var _emptyCaravan = '当前无候选；勾选本次目标后点「开始」。';
      var _emptyTreasure = '当前没有宝藏候选。';
      // 清单按 candidatesStore.caravan 渲染（已按 quality 降序，不截断：发现多少传奇显示多少）。
      // 只显示传奇：这里是渲染门禁，缓存里混进的非传奇/旧错条目一律不显示。
      var _caravanItems = (runtime.candidatesStore.caravan || []).filter(function (c) {
        return !!c && caravanLegendaryVisibleOf(c);
      }).concat((runtime.candidatesStore.caravanInvalid || []).filter(function (c) {
        return !!c && c.__invalid === true && caravanLegendaryVisibleOf(c);
      }));
      var _treasureItems = (runtime.candidatesStore.treasure || []).concat(runtime.candidatesStore.treasureInvalid || []);
      var carHtml = '';
      carHtml += sectionOpenHtml('caravan');
      carHtml += sectionHeadHtml('马车候选', _caravanItems.length);
      if (_caravanItems.length === 0) carHtml += emptyLineHtml(_emptyCaravan, 'caravan');
      var _carNowMs = treasureNowMsOfLocal();
      _caravanItems.forEach(function (c) {
        var qNum = Number(c.quality);
        var qName = '';
        try { if (isFinite(qNum) && qNum > 0) qName = caravanQualityLabelTop(qNum); } catch (eQ0) { qName = ''; }
        if (!qName) qName = (isFinite(qNum) && qNum > 0) ? ('品质 ' + qNum) : '品质未知';
        var qLegend = /传奇|金色|legend|gold/i.test(String(qName)) || (isFinite(qNum) && qNum >= 5);
        var qColor = qLegend ? '#fbbf24' : ((isFinite(qNum) && qNum === 4) ? '#c084fc' : '#94a3b8');
        var kindTxt = c.armyKind === 'alliance' ? '同盟' : (c.armyKind === 'personal' ? '个人' : ((typeof c.armyType === 'string' && /ALLIANCE_CARAVAN_TRADE/i.test(c.armyType)) ? '同盟' : ''));
        var _ownerName = String(c.roleName || '').trim();
        if (_ownerName.length > 16) _ownerName = _ownerName.slice(0, 16) + '…';
        var ownTxt = (kindTxt || '马车') + (_ownerName ? (' · ' + _ownerName) : '');
        var hasXY = (typeof c.mapX === 'number' && isFinite(c.mapX) && typeof c.mapY === 'number' && isFinite(c.mapY));
        var _ratioNum = (typeof c.ratio === 'number' && isFinite(c.ratio)) ? c.ratio : null;
        var _moving = (c.moving === true) || (_ratioNum !== null && _ratioNum > 0 && _ratioNum < 1)
          || (hasXY && typeof c.predictedX === 'number' && typeof c.predictedY === 'number'
            && (Math.abs(c.predictedX - c.mapX) >= 1 || Math.abs(c.predictedY - c.mapY) >= 1));
        var _invalidC = c.__invalid === true;
        var stateTxt = _invalidC ? (c.statusText || '已失效') : (_moving ? '移动中' : (hasXY ? '停留' : '位置未知'));
        var stateColor = (!_invalidC && _moving) ? '#38bdf8' : '#94a3b8';
        var mainBits = [esc(ownTxt), '<span style="color:' + stateColor + ';">' + esc(stateTxt) + '</span>', '<span style="color:' + qColor + ';">' + esc(qName) + '</span>'];
        var valueBits = [];
        var _carGotoId = String(c.caravanId || c.instanceId || '');
        if (hasXY) {
          var _cgx = Math.round(c.mapX);
          var _cgy = Math.round(c.mapY);
          valueBits.push('<button type="button" data-sgbh-caravan-goto="' + esc(_cgx + ',' + _cgy) + '" data-sgbh-caravan-goto-id="' + esc(_carGotoId) + '"' + (_lockView ? ' disabled' : '') + ' title="跳到坐标 ' + _cgx + ',' + _cgy + '" style="background:none;border:0;padding:0;margin:0;font:inherit;color:#7dd3fc;text-decoration:underline;text-underline-offset:2px;cursor:pointer;">坐标 ' + _cgx + ', ' + _cgy + '</button>');
        } else {
          valueBits.push('坐标未知');
        }
        if (typeof c.rolePower === 'number' && isFinite(c.rolePower)) valueBits.push('<span style="color:#f1f5f9;font-weight:400;">战力 ' + esc(String(Math.round(c.rolePower))) + '</span>');
        else if (typeof c.heroesCount === 'number' && isFinite(c.heroesCount)) valueBits.push('队伍 ' + esc(String(c.heroesCount)));
        var _carLv = Number(c.roleLevel);
        if (isFinite(_carLv) && _carLv > 0) valueBits.push('等级 ' + Math.round(_carLv));
        if (typeof c.remainRob === 'number' && isFinite(c.remainRob) && c.remainRob > 0) valueBits.push('可掠夺 ' + c.remainRob + ' 次');
        else if (typeof c.remainRob !== 'number' && typeof c.personalRobRemain === 'number' && isFinite(c.personalRobRemain) && c.personalRobRemain > 0) valueBits.push('剩余 ' + c.personalRobRemain + ' 次');
        if (typeof c.bePlunderCount === 'number' && isFinite(c.bePlunderCount) && c.bePlunderCount > 0) valueBits.push('已被掠夺 ' + c.bePlunderCount + ' 次');
        if (c.fireActive === true) valueBits.push('<span style="color:#fbbf24;">已被抢</span>');
        var _carFinishMs = caravanRemainFinishMsOf(c);
        if (_carFinishMs !== null) {
          var _carRemLab = treasureRemainLabelOf(Math.ceil((_carFinishMs - _carNowMs) / 1000));
          if (_carRemLab) valueBits.push('<span data-sgbh-caravan-remain="1" data-finish-ms="' + esc(String(Math.round(_carFinishMs))) + '">' + esc(_carRemLab) + '</span>');
        }
        if (c.source === 'saved' || c.fromSaved === true) valueBits.push('本地缓存');
        var detailBits = ['货物：' + esc(c.cargoText || '未获取到')];
        if (c.fromChat === true && c.fromSaved !== true) {
          var _chLab = c.chatChannel === 'alliance' ? '盟友分享' : (c.chatChannel === 'world' ? '世界分享' : '聊天分享');
          var _shareNm = String(c.senderName || '').trim();
          if (_shareNm.length > 12) _shareNm = _shareNm.slice(0, 12) + '…';
          detailBits.push(_chLab + (_shareNm ? (' · ' + esc(_shareNm)) : ''));
        }
        var _titleParts = ['归属：' + ownTxt, '状态：' + stateTxt, '品质：' + qName];
        if (_carLv > 0) _titleParts.push('等级：' + Math.round(_carLv));
        if (c.cargoText) _titleParts.push('货物：' + String(c.cargoText));
        var titleAttr = _titleParts.join(' · ');
        var detailTitle = c.cargoText ? String(c.cargoText) : '';
        var _cDelId = _carGotoId;
        var _cDelBtn = _cDelId ? ('<button class="btnDSm" data-sgbh-caravan-delete="' + esc(_cDelId) + '"' + (_lockView ? ' disabled' : '') + ' title="' + (_lockView ? '已锁定' : '') + '">删除</button>') : '';
        var _cardStyleC = _invalidC ? 'border-color:#334155;background:#0f172a;opacity:0.55;filter:grayscale(1);' : '';
        carHtml += cardHtml(mainBits.join(' · '), valueBits.join(' · '), detailBits.join(' · '), detailTitle, _cDelBtn, titleAttr, _cardStyleC);
      });
      carHtml += sectionCloseHtml();

      var treHtml = '';
      treHtml += sectionOpenHtml('treasure');
      var _treasureTailBits = [];
      var _tcNow = runtime.searchSessionLastCounts || null;
      if (_tcNow) {
        if (_tcNow.helpStr) _treasureTailBits.push('帮助 ' + _tcNow.helpStr);
        else if (typeof _tcNow.protectRemain === 'number' && isFinite(_tcNow.protectRemain)) _treasureTailBits.push('帮助 ' + _tcNow.protectRemain);
        if (_tcNow.robStr) _treasureTailBits.push('抢劫 ' + _tcNow.robStr);
        else if (typeof _tcNow.robRemain === 'number' && isFinite(_tcNow.robRemain)) _treasureTailBits.push('抢劫 ' + _tcNow.robRemain);
        if (typeof _tcNow.searchRemain === 'number' && isFinite(_tcNow.searchRemain)) {
          _treasureTailBits.push('寻宝 ' + _tcNow.searchRemain + (typeof _tcNow.searchMax === 'number' && isFinite(_tcNow.searchMax) ? ('/' + _tcNow.searchMax) : ''));
        }
      }
      // 渲染时的过期/到点过滤也按服务器时钟（与 findTreasureCandidates 同一口径），
      // 读不到才回退本地 Date.now()。
      var _treasureNowMs = treasureNowMsOfLocal();
      var _treasureVisible = [];
      var _treFilter = runtime.treQualityFilter || { gold: true, purple: true };
      var _showGold = _treFilter.gold !== false;
      var _showPurple = _treFilter.purple !== false;
      var _treasureGroups = [
        { key: 'treasure-own', title: '宝藏候选（自己）', items: [] },
        { key: 'treasure-ally', title: '宝藏候选（盟友）', items: [] },
        { key: 'treasure-other', title: '宝藏候选（他人）', items: [] }
      ];
      _treasureItems.forEach(function (t) {
        if (!t) return;
        var passT = null;
        try { passT = treasureStatePass(t, _treasureNowMs); } catch (eTsp) { passT = null; }
        var invalidNow = t.__invalid === true || !!(passT && passT.expired);
        if (!t.own) {
          if (t.ally) { if (t.helperSelf === true || t.helpedAny === true) invalidNow = true; }
          else if (t.robberSelf === true || t.helpedAny === true || t.robLimit === true) invalidNow = true;
        }
        if (invalidNow) {
          t.__invalid = true;
          if (!t.__invalidReason) t.__invalidReason = (passT && passT.expired) ? 'expired' : 'done';
        }
        // 品级筛选只作用于盟友/他人；自己的条目不做品级筛选。
        if (t.own !== true) {
          var qnT = treasureQualityNumOf(t);
          if (qnT === 5 && !_showGold) return;
          if (qnT === 4 && !_showPurple) return;
          if (qnT !== 5 && qnT !== 4 && !(_showGold && _showPurple)) return;
        }
        _treasureVisible.push(t);
      });
      _treasureVisible.forEach(function (t) {
        var giT = (t.own === true) ? 0 : ((t.ally === true) ? 1 : 2);
        _treasureGroups[giT].items.push(t);
      });
      _treasureGroups.forEach(function (g) { g.items.sort(treasureSortCompare); });
      _treasureGroups.forEach(function (g, gi) {
        treHtml += sectionOpenHtml(g.key);
        treHtml += sectionHeadHtml(g.title, g.items.length, gi === 0 ? _treasureTailBits.join(' · ') : '');
        if (g.items.length === 0) treHtml += emptyLineHtml(_emptyTreasure, g.key);
        g.items.forEach(function (t) {
        var _treName = String(t.roleName || t.ownerText || t.owner || '').trim();
        var _invalidT = t.__invalid === true;
        var ownTxt = t.own ? '自己' : (t.ally ? (_treName ? ('盟友 · ' + _treName) : '盟友') : (t.ownerTag || '未获取到'));
        var qv2 = String(t.quality || '');
        var qnLbl = treasureQualityNumOf(t);
        var qTxt = t.qualityLabel ? String(t.qualityLabel) : ((qv2 === 'legend' || qv2 === 'gold' || qnLbl === 5) ? '金色' : ((qv2 === 'purple' || qnLbl === 4) ? '紫色' : ''));
        if (!qTxt && qnLbl !== null && qnLbl !== undefined) qTxt = '品级 ' + qnLbl;
        var qColor = (qv2 === 'legend' || qv2 === 'gold' || qnLbl === 5) ? '#fbbf24' : ((qv2 === 'purple' || qnLbl === 4) ? '#c084fc' : '#94a3b8');
        var sTxt = antiqueStatusTextOf(t.stateKey || t.state || '', t.own === true, t.ally === true, t);
        if (_invalidT && t.__invalidReason === 'expired') sTxt = t.statusText || '已失效';
        else if (_invalidT && t.statusText) sTxt = t.statusText;
        var sColor = '#94a3b8';
        if (!_invalidT) {
          if (sTxt === '可收取' || sTxt === '可派遣' || sTxt === '可抢劫') sColor = '#fbbf24';
          else if (sTxt === '可帮助') sColor = '#38bdf8';
        }
        var titleBitsT = [esc(ownTxt)];
        if (sTxt) titleBitsT.push('<span style="color:' + sColor + ';">' + esc(sTxt) + '</span>');
        if (qTxt) titleBitsT.push('<span style="color:' + qColor + ';">' + esc(qTxt) + '</span>');
        var _treLv = -1;
        try { _treLv = treasureLevelOf(t); } catch (eLvT) { _treLv = -1; }
        if (_treLv > 0) titleBitsT.push('<span style="color:#94a3b8;font-weight:400;">等级 ' + esc(_treLv) + '</span>');
        var subBitsT = [];
        var hasGridT = (typeof t.gridX === 'number' && typeof t.gridY === 'number');
        var hasXYT = (typeof t.x === 'number' && typeof t.y === 'number');
        var _gotoX = hasGridT ? Math.round(t.gridX) : (hasXYT ? Math.round(t.x) : null);
        var _gotoY = hasGridT ? Math.round(t.gridY) : (hasXYT ? Math.round(t.y) : null);
        function _treasureCoordLinkTxt(labelTxt) {
          return '<button type="button" data-sgbh-treasure-goto="' + esc(_gotoX + ',' + _gotoY) + '"' + (_lockView ? ' disabled' : '') + ' title="跳到坐标 ' + _gotoX + ',' + _gotoY + '" style="background:none;border:0;padding:0;margin:0;font:inherit;color:#7dd3fc;text-decoration:underline;text-underline-offset:2px;cursor:pointer;">' + esc(labelTxt) + '</button>';
        }
        if (hasGridT) subBitsT.push(_treasureCoordLinkTxt('格 ' + Math.round(t.gridX) + ':' + Math.round(t.gridY)));
        if (hasXYT && (!hasGridT || Math.round(t.x) !== Math.round(t.gridX) || Math.round(t.y) !== Math.round(t.gridY))) subBitsT.push(_treasureCoordLinkTxt('X:' + Math.round(t.x) + ' Y:' + Math.round(t.y)));
        if (!hasGridT && !hasXYT) subBitsT.push('坐标未知');
        var _stateKeyT = String(t.stateKey || t.state || '');
        var remT = null;
        if (_stateKeyT === 'time') {
          try { remT = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession.treasureRemainSecOf === 'function') ? SearchSession.treasureRemainSecOf(t) : null; } catch (eR0) { remT = null; }
        }
        if (typeof remT === 'number') {
          var _remTxt = treasureRemainLabelOf(remT);
          if (_remTxt) {
            // 倒计时包成带 data 的 span：ui.treasure-remain-tick 每秒只改它的文本。
            // 列表本身约 10s 才重渲染一次，光靠渲染时的静态文本，倒计时最多落后一整个刷新间隔。
            var _finMsT = null;
            try { _finMsT = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession.treasureRemainFieldsOf === 'function') ? SearchSession.treasureRemainFieldsOf(t).finishMs : null; } catch (eFinT) { _finMsT = null; }
            var _finAttrT = (typeof _finMsT === 'number' && isFinite(_finMsT) && _finMsT > 0) ? (' data-finish-ms="' + esc(String(Math.round(_finMsT))) + '"') : '';
            subBitsT.push('<span data-sgbh-treasure-remain="1"' + _finAttrT + '>' + esc(_remTxt) + '</span>');
          }
        }
        // 人数只对 live 行显示（saved 快照不含这些字段，读到 0 不等于没有）。
        if (t.ally === true && t.fromSaved !== true && typeof t.helpersCount === 'number' && isFinite(t.helpersCount) && t.helpersCount > 0) subBitsT.push('已被帮助 ' + t.helpersCount + ' 人');
        if (!t.own && !t.ally && t.fromSaved !== true && typeof t.robbersCount === 'number' && isFinite(t.robbersCount) && t.robbersCount > 0) subBitsT.push('已被掠夺 ' + t.robbersCount + ' 次');
        if (gi === 2) {
          var _srcLabelT = treasureSourceLabelOf(t);
          if (_srcLabelT) {
            var _shareNmT = (t.fromChat === true) ? String(t.senderName || '').trim() : '';
            if (_shareNmT.length > 12) _shareNmT = _shareNmT.slice(0, 12) + '…';
            subBitsT.push('来源：' + esc(_srcLabelT) + (_shareNmT ? (' · ' + esc(_shareNmT)) : ''));
          }
        }
        if (t.fromSaved === true && gi !== 2) subBitsT.push('本地缓存');
        var _isOwnT = t.own === true;
        var _markWord = t.ally ? '帮助' : '抢劫';
        if (!_isOwnT && t.markedRob) subBitsT.push('<span style="color:#fbbf24;">已标记' + _markWord + '</span>');
        var key = t.suppressKey || treasureSuppressKey(t);
        var _dis = _lockView ? ' disabled' : '';
        var safeBitsT = '';
        var _blockedClaimT = _stateKeyT === 'claim' && ((t.ally && (t.helperSelf || t.helpedAny)) || (!t.own && !t.ally && (t.robberSelf || t.helpedAny || t.robLimit)));
        // 自己不需要人工标记，只有盟友/他人靠标记进入自动任务。
        var _markableT = !_isOwnT && !_invalidT && /^(claim|time)$/.test(_stateKeyT) && !_blockedClaimT;
        if (_markableT) safeBitsT += '<button class="btnSm" data-sgbh-treasure-markrob="' + esc(key) + '"' + _dis + ' title="' + (_lockView ? '已锁定' : '') + '">' + (t.markedRob ? ('取消标记' + _markWord) : ('标记' + _markWord)) + '</button>';
        var rightBitsT = '';
        if (safeBitsT) rightBitsT += '<span style="display:flex;flex-wrap:wrap;gap:8px;">' + safeBitsT + '</span>';
        rightBitsT += '<span style="display:flex;flex-wrap:wrap;gap:8px;margin-left:8px;">'
          + '<button class="btnDSm" data-sgbh-treasure-delete="' + esc(key) + '"' + _dis + ' title="' + (_lockView ? '已锁定' : '') + '">删除</button>'
          + '</span>';
        var _titlePartsT = ['归属：' + ownTxt, '状态：' + sTxt];
        if (_treLv > 0) _titlePartsT.push('等级：' + _treLv);
        var titleAttrT = _titlePartsT.join(' · ');
        var _cardStyleT = _invalidT ? 'border-color:#334155;background:#0f172a;opacity:0.55;filter:grayscale(1);' : ((!_isOwnT && t.markedRob) ? 'border-color:#f59e0b;background:#2a2110;' : '');
        var _detailBitsT = '奖励：' + esc(t.rewardText || '未获取到');
        var _detailTitleT = t.rewardText ? String(t.rewardText) : '';
        treHtml += cardHtml(titleBitsT.join(' · '), subBitsT.join(' · '), _detailBitsT, _detailTitleT, rightBitsT, titleAttrT, _cardStyleT);
        });
        treHtml += sectionCloseHtml();
      });

      // 宝藏历史记录（跨天保留，来自 13 的 sgbh_treasure_ops_history_v1）：
      // 只读文本行（无按钮、不跳格），最多显示最近 100 条；头部计数/tail 用全量统计。
      // 隐私口径同 13：只出现掩码（idMask）与截断后的目标名，绝不输出完整 id。
      var _histAll = [];
      try { if (typeof treasureOpsHistoryOf === 'function') _histAll = treasureOpsHistoryOf('render') || []; } catch (eHist) { _histAll = []; }
      var _histOk = 0, _histFail = 0, _histSent = 0;
      for (var _hi = 0; _hi < _histAll.length; _hi++) {
        var _hr = _histAll[_hi];
        if (!_hr || typeof _hr !== 'object') continue;
        if (_hr.result === 'ok') _histOk++;
        else if (_hr.result === 'failed') _histFail++;
        else _histSent++;
      }
      var _histShown = _histAll.slice(0, 100);
      var _histTail = '成功 ' + _histOk + ' · 失败 ' + _histFail + ' · 待定 ' + _histSent;
      if (_histAll.length > _histShown.length) _histTail += ' · 显示最近 ' + _histShown.length + ' / 共 ' + _histAll.length;
      treHtml += sectionOpenHtml('treasure-history');
      treHtml += sectionHeadHtml('宝藏历史记录', _histAll.length, _histTail);
      if (_histShown.length === 0) treHtml += emptyLineHtml('暂无宝藏历史记录。', 'treasure-history');
      _histShown.forEach(function (r) {
        var histAct = (r.action === 'rob') ? '抢劫' : ((r.action === 'help') ? '帮助' : String(r.action || ''));
        var histRes = (r.result === 'ok') ? '成功' : ((r.result === 'failed') ? '失败' : '待定');
        var histColor = (r.result === 'ok') ? '#34d399' : ((r.result === 'failed') ? '#f87171' : '#fbbf24');
        var histBits = [];
        var histWhen = (String(r.date || '') + ' ' + String(r.time || '')).trim();
        histBits.push(esc(histWhen !== '' ? histWhen : '—'));
        if (histAct !== '') histBits.push(esc(histAct));
        if (String(r.target || '') !== '') histBits.push(esc(r.target));
        if (String(r.idMask || '') !== '') histBits.push(esc(r.idMask));
        histBits.push('<span style="color:' + histColor + ';">' + esc(histRes) + '</span>');
        treHtml += '<div data-sgbh-treasure-history-row="1" style="font-size:12px;color:#94a3b8;border-bottom:1px solid #1e293b;padding:4px 0;overflow-wrap:anywhere;">' + histBits.join(' · ') + '</div>';
      });
      treHtml += sectionCloseHtml();

      function paintList(el, htmlText) {
        if (!el) return;
        if (el.__sgbhListHtml === htmlText) return;
        el.__sgbhListHtml = htmlText;
        el.innerHTML = htmlText;
      }
      paintList(carBox, carHtml);
      paintList(treBox, treHtml);

      function saveTreasureSnapshot(reason) {
        try {
          var pidS = treasureProfileId();
          if (!pidS) return;
          var wrote = treasureSavedWrite(pidS, runtime.candidatesStore.treasure || [], reason || 'button');
          _treasureSavedSig = (runtime.candidatesStore.treasure || []).length + '|' + (runtime.candidatesStore.treasure || []).map(function (t) { return t.suppressKey || treasureSuppressKey(t); }).join(',');
          _treasureSavedAt = Date.now();
          Logger.info('treasure/saved', 'treasure snapshot', {
            event: 'save', reason: String(reason || 'button'), key: TREASURE_SAVED_KEY,
            profile: treasureSavedMask(pidS), savedCount: wrote.count, ok: wrote.ok, why: wrote.why || ''
          });
        } catch (eSnap) { warnSwallowed('23-panel-queries/saveTreasureSnapshot', eSnap); }
      }
      function _releaseListPointer() {
        _listPointerDown = false;
        if (!_listRenderPending) return;
        if (_listFlushTimer !== null) { try { Scheduler.remove('ui.list-flush'); } catch (eFt) { } }
        _listFlushTimer = Scheduler.after({
          // 纯界面补偿性重渲染：没有游戏侧 deadline，不该占 H 预算位（每拍 3 个名额）；
          // 降到 L（P3 有每 4 拍保底配额）与其它 UI 刷新同档，Q2 起不再抢在 Q0/高优任务前。
          id: 'ui.list-flush', level: 'L', scenario: 'ui', delayMs: 0,
          run: function () {
            _listFlushTimer = null;
            if (_listPointerDown || !_listRenderPending) return;
            _listRenderPending = false;
            try { renderCandidatesPanel(); } catch (eFr) { }
          }
        });
      }
      function _actionButtonOf(ev, root, attr) {
        var t = ev && ev.target ? ev.target : null;
        var depth = 0;
        while (t && t !== root && depth < 8) {
          try { if (t.getAttribute && t.getAttribute(attr) !== null) return t; } catch (eAt) { }
          t = t.parentNode || null;
          depth++;
        }
        return null;
      }
      function bindContainerOnce(el) {
        if (!el || el.__sgbhListBound) return;
        el.__sgbhListBound = true;
        el.addEventListener('mousedown', function () { _listPointerDown = true; });
        el.addEventListener('touchstart', function () { _listPointerDown = true; }, { passive: true });
        el.addEventListener('mouseup', _releaseListPointer);
        el.addEventListener('touchend', _releaseListPointer);
        el.addEventListener('mouseleave', _releaseListPointer);
        el.addEventListener('click', function (ev) {
          try {
            var btn = _actionButtonOf(ev, el, 'data-sgbh-treasure-delete');
            if (btn) {
              var keyD = btn.getAttribute('data-sgbh-treasure-delete');
              var targetD = (runtime.candidatesStore.treasure || []).concat(runtime.candidatesStore.treasureInvalid || []).filter(function (t) { return (t.suppressKey || treasureSuppressKey(t)) === keyD; })[0];
              if (targetD) suppressTreasureCandidate(targetD);
              runtime.candidatesStore.treasure = (runtime.candidatesStore.treasure || []).filter(function (t) { return (t.suppressKey || treasureSuppressKey(t)) !== keyD; });
              runtime.candidatesStore.treasureInvalid = (runtime.candidatesStore.treasureInvalid || []).filter(function (t) { return (t.suppressKey || treasureSuppressKey(t)) !== keyD; });
              try { if (runtime.boardCounts && typeof runtime.boardCounts.treasureCount === 'number' && runtime.boardCounts.treasureCount > 0) runtime.boardCounts.treasureCount--; } catch (eBcD) { }
              saveTreasureSnapshot('delete');
              renderCandidatesPanel();
              return;
            }
            btn = _actionButtonOf(ev, el, 'data-sgbh-treasure-markrob');
            if (btn) {
              var keyM = btn.getAttribute('data-sgbh-treasure-markrob');
              var targetM = (runtime.candidatesStore.treasure || []).filter(function (t) { return (t.suppressKey || treasureSuppressKey(t)) === keyM; })[0];
              if (targetM) {
                if (targetM.markedRob) { if (unmarkTreasureRobCandidate(targetM)) targetM.markedRob = false; }
                else if (markTreasureRobCandidate(targetM)) targetM.markedRob = true;
              }
              saveTreasureSnapshot('markrob');
              try { PanelQueries.findTreasureCandidates(true); } catch (eFresh) { }
              renderCandidatesPanel();
              try {
                if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._treasureAutoTaskEvaluate === 'function') {
                  SearchSession._treasureAutoTaskEvaluate('markrob');
                }
              } catch (eAutoTask) { warnSwallowed('23-panel-queries/bindContainerOnce', eAutoTask); }
              return;
            }
            btn = _actionButtonOf(ev, el, 'data-sgbh-caravan-delete');
            if (btn) {
              var delId = String(btn.getAttribute('data-sgbh-caravan-delete') || '');
              if (delId !== '') suppressCaravanCandidate(delId);
              return;
            }
            btn = _actionButtonOf(ev, el, 'data-sgbh-caravan-goto');
            if (btn) {
              var xy = String(btn.getAttribute('data-sgbh-caravan-goto') || '').split(',');
              var cid = String(btn.getAttribute('data-sgbh-caravan-goto-id') || '');
              caravanGotoAttempt(Number(xy[0]), Number(xy[1]), cid);
              return;
            }
            btn = _actionButtonOf(ev, el, 'data-sgbh-treasure-goto');
            if (btn) {
              var xyT = String(btn.getAttribute('data-sgbh-treasure-goto') || '').split(',');
              var gxT = Number(xyT[0]);
              var gyT = Number(xyT[1]);
              if (!isFinite(gxT) || !isFinite(gyT)) {
                try { Logger.warn('treasure/goto', 'goto invalid coords', { raw: String(btn.getAttribute('data-sgbh-treasure-goto') || '').slice(0, 30) }); } catch (eBadT) { }
                return;
              }
              var okT = false;
              try { okT = (typeof mapJumpToGridTop === 'function') ? mapJumpToGridTop(gxT, gyT) : false; } catch (eGotoT) { okT = false; }
              var jrT = {};
              try { jrT = mapJumpLastResult(); } catch (eJrT) { jrT = {}; }
              try {
                Logger.info('treasure/goto', 'treasure goto clicked', {
                  x: gxT, y: gyT, jumped: !!okT, ok: !!okT, via: jrT.via || '', err: jrT.err || '',
                  intent: !!jrT.intent, intentJumpAt: (function () { try { return Number(window.__sgbhIntentJumpAt || 0); } catch (eIjT) { return 0; } })()
                });
              } catch (eLogT) { warnSwallowed('23-panel-queries/bindContainerOnce', eLogT); }
              return;
            }
            btn = _actionButtonOf(ev, el, 'data-sgbh-treasure-share');
            if (btn) {
              // 分享协议未确认前只记日志、不发包、不建次数计数（PD-01 / PD-02）。
              Logger.info('treasure/share', 'share channel pending', { key: truncText(btn.getAttribute('data-sgbh-treasure-share') || '', 80), channel: 'pending-protocol' });
            }
          } catch (eListClick) { warnSwallowed('23-panel-queries/bindContainerOnce', eListClick); }
        });
      }
      bindContainerOnce(carBox);
      bindContainerOnce(treBox);
      bindContainerOnce(resultBox);
    }

    // 每秒倒计时 tick：只改 [data-sgbh-treasure-remain] 节点的文本（服务器时钟 + 官方 ceil 口径）。
    // 不重渲染整表、不碰其它节点：候选列表本身仍由候选事件驱动重渲染，节点被替换后这里自动作用到新节点。
    // rootEl / nowMsOpt 是给测试注入用的；生产调用不带参数（document + 服务器时钟）。
    function updateTreasureRemainTexts(rootEl, nowMsOpt) {
      var nodes = [];
      try {
        var root = rootEl || null;
        var qRoot = (root && typeof root.querySelectorAll === 'function') ? root : ((typeof document !== 'undefined' && document && typeof document.querySelectorAll === 'function') ? document : null);
        if (qRoot) {
          var aN = qRoot.querySelectorAll('[data-sgbh-treasure-remain]') || [];
          var bN = qRoot.querySelectorAll('[data-sgbh-caravan-remain]') || [];
          for (var qi = 0; qi < aN.length; qi++) nodes.push(aN[qi]);
          for (var qj = 0; qj < bN.length; qj++) nodes.push(bN[qj]);
        }
      } catch (eQ) { nodes = []; }
      if (!nodes || nodes.length === 0) return 0;
      var nowMs = nowMsOpt;
      if (typeof nowMs !== 'number' || !isFinite(nowMs)) nowMs = treasureNowMsOfLocal();
      var changed = 0;
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        if (!node) continue;
        var rawFin = null;
        try { rawFin = node.getAttribute ? node.getAttribute('data-finish-ms') : null; } catch (eG) { rawFin = null; }
        // 没有绝对结束时间（字段本身是秒数）→ 无从按服务器时钟重算，保持渲染时的文本不动。
        if (rawFin === null || rawFin === undefined || rawFin === '') continue;
        var finMs = Number(rawFin);
        if (!isFinite(finMs) || finMs <= 0) continue;
        var label = treasureRemainLabelOf(Math.ceil((finMs - nowMs) / 1000));
        if (!label) continue;
        try {
          if (node.textContent === label) continue;
          node.textContent = label;
        } catch (eW) { continue; }
        changed++;
      }
      return changed;
    }

    return {
      computeCaravanTop5: computeCaravanTop5,
      _caravanDeleteSuppress: caravanDeleteSuppress,
      caravanGoto: caravanGotoAttempt,
      latestCaravanCoords: latestCaravanCoordsOf,
      findRallyCandidates: findRallyCandidates,
      rallyUiCandidateSanitize: rallyUiCandidateSanitize,
      rallyUiInitiatorOf: rallyUiInitiatorOf,
      setRallyCandidates: setRallyCandidates,
      mergeRallyCandidates: mergeRallyCandidates,
      rallyCandidateKeyOf: rallyCandidateKeyOf,
      rallyCandidateLayerOf: rallyCandidateLayerOf,
      rallyCandidateCompare: rallyCandidateCompare,
      findTreasureCandidates: findTreasureCandidates,
      restoreTreasureCandidates: function (reason) {
        var out = [];
        try { out = findTreasureCandidates(true, String(reason || 'restore')) || []; } catch (eRst) { out = runtime.candidatesStore.treasure || []; }
        try {
          Logger.info('treasure/saved', 'treasure restored (unlock)', {
            event: 'restore', reason: String(reason || ''), key: TREASURE_SAVED_KEY,
            profile: treasureSavedMask(treasureProfileId()), mergedCount: (out || []).length,
            locked: !!runtime.locked
          });
        } catch (eRstLog) { warnSwallowed('23-panel-queries/restoreTreasureCandidates', eRstLog); }
        try {
          if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._treasureAutoTaskEvaluate === 'function') {
            SearchSession._treasureAutoTaskEvaluate(String(reason || 'restore'));
          }
        } catch (eAutoRst) { warnSwallowed('23-panel-queries/restoreTreasureCandidates', eAutoRst); }
        return out || [];
      },
      saveTreasureCandidatesSnapshot: function (reason) {
        var pidS = treasureProfileId();
        if (!pidS) return { ok: false, why: 'no-profile', count: 0 };
        var wrote = treasureSavedWrite(pidS, runtime.candidatesStore.treasure || [], String(reason || 'manual'));
        Logger.info('treasure/saved', 'treasure snapshot saved', {
          event: 'save', reason: String(reason || 'manual'), key: TREASURE_SAVED_KEY,
          profile: treasureSavedMask(pidS), savedCount: wrote.count, ok: wrote.ok, why: wrote.why || ''
        });
        return wrote;
      },
      renderCandidatesPanel: renderCandidatesPanel,
      updateTreasureRemainTexts: updateTreasureRemainTexts,
      treasureUsableOf: treasureUsableOf,
      treasureLevelOf: treasureLevelOf,
      treasureSortCompare: treasureSortCompare,
      treasureQualitySortOf: treasureQualitySortOf,
      treasureRemainSortOf: treasureRemainSortOf,
      treasureStatePass: treasureStatePass,
      _rallyProtoState: function () { return { seen: runtime.rallyProtoSeen || null, pending: runtime.rallyProtoPending || null }; },
      // 马车口径自检钩子：只读，供单测直接断言「只要传奇」「孙策/march 不算马车」。
      _collectCaravanNodes: collectCaravanNodes,
      _caravanLegendaryOf: caravanLegendaryOf,
      _caravanPanelStructuredOk: caravanPanelStructuredOk
    };
  })();

  // 只读：寻宝只走藏宝图模型与新协议常量，不读 inBattleField、不发旧 TreasureProto 协议
