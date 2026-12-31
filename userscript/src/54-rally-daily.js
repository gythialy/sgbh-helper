  // ===== 集结每日参与计数（非吕布三类各 50 次上限，吕布只计数不限次）=====
  // 计数只统计「脚本自己成功发出的加入」：协议加入 res.ok 之后按目标类型分组 +1；
  // 失败/跳过不计数；每个候选 uid 仍只处理一次。官方今日次数（autoRallyDetail 的
  // dailyJoinRally*RewardTimes）只读合并：有效次数 = max(本地, 官方)，官方读不到时只用本地。
  // 存储按「档案 + 本地日期」分开，跨天自动清零；存储键 RALLY_DAILY_KEY。

  function rallyDailyNumOf(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'boolean') return null;
    if (typeof v === 'string' && v.trim() === '') return null;
    var n = null;
    try { n = topNumOf(v); } catch (e0) { n = null; }
    if (n === null || !isFinite(n) || n < 0) return null;
    return Math.floor(n);
  }

  function rallyDailyGroupOfTargetKey(targetKey) {
    var k = (targetKey === null || targetKey === undefined) ? '' : String(targetKey);
    if (k === '') return '';
    return hasOwnOf(RALLY_DAILY_GROUP_OF_TARGET, k) ? RALLY_DAILY_GROUP_OF_TARGET[k] : '';
  }

  // 候选 → 计数组：优先 joinTargetKey（协议匹配到的目标类型）；缺字段时按 joinCard 兜底（只认吕布）。
  function rallyDailyGroupOfCandidate(cand) {
    if (!cand || typeof cand !== 'object') return '';
    var g = rallyDailyGroupOfTargetKey(cand.joinTargetKey);
    if (g !== '') return g;
    if (cand.joinCard === 'lvbu') return 'lvbu';
    return '';
  }

  function rallyDailyEmptyCounts() {
    return { lvbu: 0, alliance_camp: 0, hero_rally: 0, zhujiu: 0 };
  }

  function rallyDailyCountsNormOf(raw) {
    var out = rallyDailyEmptyCounts();
    if (!raw || typeof raw !== 'object') return out;
    RALLY_DAILY_ALL_GROUPS.forEach(function (g) {
      var n = rallyDailyNumOf(raw[g]);
      if (n !== null) out[g] = n;
    });
    return out;
  }

  // 当前档案：优先运行/登录档案，读不到用 default（与宝藏当日计数同一口径）。
  function rallyDailyProfileId() {
    var pid = '';
    try { pid = (typeof treasureProfileId === 'function') ? treasureProfileId() : ''; } catch (e0) { pid = ''; }
    if (pid) return String(pid);
    try {
      if (runtime && runtime.currentProfileId) return String(runtime.currentProfileId);
    } catch (e1) { }
    return 'default';
  }

  function rallyDailyStoreLoad() {
    var raw = null;
    try { raw = storageGet(RALLY_DAILY_KEY, null); } catch (e0) { raw = null; }
    return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  }

  function rallyDailyStoreSave(store) {
    try { storageSet(RALLY_DAILY_KEY, store); } catch (e0) { }
    return store;
  }

  function rallyDailyEntryOf(store, pid, today) {
    var s = (store && typeof store === 'object') ? store : {};
    var entry = (s[pid] && typeof s[pid] === 'object' && !Array.isArray(s[pid])) ? s[pid] : null;
    if (!entry || String(entry.date || '') !== today) {
      entry = { date: today, counts: rallyDailyEmptyCounts() };
      s[pid] = entry;
    } else {
      entry.counts = rallyDailyCountsNormOf(entry.counts);
    }
    return entry;
  }

  // 今日本地计数（只读；跨天/首次读会写一份清零记录，reload 后不丢）
  function rallyDailyLocalCountsOf(nowMs) {
    var today = localDateKey(typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now());
    var pid = rallyDailyProfileId();
    var store = rallyDailyStoreLoad();
    var before = JSON.stringify(store[pid] || null);
    var entry = rallyDailyEntryOf(store, pid, today);
    if (JSON.stringify(store[pid]) !== before) rallyDailyStoreSave(store);
    return rallyDailyCountsNormOf(entry.counts);
  }

  // 只读：官方今日次数（autoRallyDetail 三项），读失败/读不到一律 null（只用本地，不猜不误停）
  function rallyDailyOfficialCountsFrom(read) {
    var out = { alliance_camp: null, hero_rally: null, zhujiu: null };
    if (!read || typeof read !== 'object' || read.ok !== true) return out;
    if (read.detailPresent === false) return out;
    // proxy.init() 默认 order = -1，表示本次登录还没收到 GcAutoRallyDetail（三项都是默认 0，不是实际值）。
    if (typeof read.officialDetailOrder === 'number' && read.officialDetailOrder < 0) return out;
    var wb = rallyDailyNumOf(read.dailyJoinRallyWorldBossRewardTimes);
    var sc = rallyDailyNumOf(read.dailyJoinRallySevenCaptureRewardTimes);
    var zj = rallyDailyNumOf(read.dailyJoinRallyZhujiuRewardTimes);
    if (wb !== null) out.alliance_camp = wb;
    if (sc !== null) out.hero_rally = sc;
    if (zj !== null) out.zhujiu = zj;
    return out;
  }

  function rallyDailyOfficialCountsOf(nowMs) {
    var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    var cached = runtime.rallyDailyOfficial;
    if (cached && cached.counts && (now - (cached.at || 0)) < RALLY_DAILY_OFFICIAL_TTL_MS) return cached.counts;
    var counts = { alliance_camp: null, hero_rally: null, zhujiu: null };
    var cacheable = false;
    var read = null;
    try {
      if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._protoOfficialAutoRead === 'function') {
        read = SearchSession._protoOfficialAutoRead('rally-daily');
        counts = rallyDailyOfficialCountsFrom(read);
        var anyCount = (counts.alliance_camp !== null || counts.hero_rally !== null || counts.zhujiu !== null);
        // 引擎/代理还没就绪，或本次登录还没收到 GcAutoRallyDetail（order=-1）时都不缓存，下一拍再读。
        cacheable = !!(read && read.ok === true && read.proxyFound === true && anyCount);
        if (read && read.ok === true && read.proxyFound === true && !anyCount) {
          var lastReq = runtime.rallyDailyOfficialReqAt || 0;
          if ((now - lastReq) >= 10000) {
            runtime.rallyDailyOfficialReqAt = now;
            try {
              if (typeof SearchSession._protoOfficialDetailRefresh === 'function') {
                SearchSession._protoOfficialDetailRefresh('daily-counts-missing');
              }
            } catch (eReq) { warnSwallowed('54-rally-daily/rallyDailyOfficialCountsOf', eReq); }
          }
        }
      }
    } catch (e0) { cacheable = false; }
    var detailOrder = (read && typeof read.officialDetailOrder === 'number' && isFinite(read.officialDetailOrder)) ? read.officialDetailOrder : null;
    runtime.rallyDailyOfficial = cacheable ? { at: now, counts: counts, detailOrder: detailOrder } : null;
    return counts;
  }

  // 有效次数：官方计数是收到 GcAutoRallyDetail 时的快照（协议加入不会刷新它），
  // 记录读取时的本地次数作为基线，之后「官方快照 + 本地新增」；官方数值一变就按 max(本地, 官方) 重建基线
  // （允许下降，修正旧快照）。基线随当日计数持久化；非吕布上限 50，显示封顶。
  function rallyDailyEffectiveCountOf(group, localCounts, officialCounts, nowMsOpt, storeOpt, entryOpt) {
    var g = (group === null || group === undefined) ? '' : String(group);
    if (g === '') return 0;
    if (g === 'lvbu') {
      var nl = (localCounts && typeof localCounts.lvbu === 'number' && isFinite(localCounts.lvbu)) ? localCounts.lvbu : 0;
      return nl;
    }
    function clampToLimit(v) { return (v > RALLY_DAILY_LIMIT_NON_LVBU) ? RALLY_DAILY_LIMIT_NON_LVBU : v; }
    var lc = (localCounts && typeof localCounts[g] === 'number' && isFinite(localCounts[g])) ? localCounts[g] : 0;
    var oc = (officialCounts && typeof officialCounts[g] === 'number' && isFinite(officialCounts[g])) ? officialCounts[g] : null;
    var now = (typeof nowMsOpt === 'number' && isFinite(nowMsOpt)) ? nowMsOpt : Date.now();
    var today = localDateKey(now);
    var pid = rallyDailyProfileId();
    var store = storeOpt || rallyDailyStoreLoad();
    var entry = entryOpt || rallyDailyEntryOf(store, pid, today);
    if (!entry.officialAnchor || typeof entry.officialAnchor !== 'object' || Array.isArray(entry.officialAnchor)) entry.officialAnchor = {};
    var anchors = entry.officialAnchor;
    var ag = (anchors[g] && typeof anchors[g] === 'object') ? anchors[g] : null;
    if (ag && lc < (ag.localAt || 0)) ag = null;
    if (oc === null) {
      if (!ag) return clampToLimit(lc);
      return clampToLimit((ag.base || 0) + Math.max(0, lc - (ag.localAt || 0)));
    }
    if (!ag || ag.official !== oc) {
      var base = Math.max(lc, oc);
      anchors[g] = { official: oc, localAt: lc, base: base };
      rallyDailyStoreSave(store);
      return clampToLimit(base);
    }
    return clampToLimit((ag.base || 0) + Math.max(0, lc - (ag.localAt || 0)));
  }

  function rallyDailyLimitReachedOf(group, localCounts, officialCounts, nowMsOpt) {
    var g = (group === null || group === undefined) ? '' : String(group);
    if (g === '' || g === 'lvbu') return false;
    return rallyDailyEffectiveCountOf(g, localCounts, officialCounts, nowMsOpt) >= RALLY_DAILY_LIMIT_NON_LVBU;
  }

  // 成功后 +1（吕布也计数，仅展示不限次）；跨天自动从 0 开始
  function rallyDailyIncrement(group, nowMs) {
    var g = (group === null || group === undefined) ? '' : String(group);
    if (g === '' || RALLY_DAILY_ALL_GROUPS.indexOf(g) === -1) return null;
    var today = localDateKey(typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now());
    var pid = rallyDailyProfileId();
    var store = rallyDailyStoreLoad();
    var entry = rallyDailyEntryOf(store, pid, today);
    entry.counts = rallyDailyCountsNormOf(entry.counts);
    entry.counts[g] = (entry.counts[g] || 0) + 1;
    store[pid] = entry;
    rallyDailyStoreSave(store);
    // 加入成功后主动刷新一次官方快照（内部 10s 节流）：否则 anchor 仍按旧 official 叠加本地 +1，effective 会比 server 多 1。
    try {
      if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._protoOfficialDetailRefresh === 'function') {
        SearchSession._protoOfficialDetailRefresh('daily-inc');
      }
    } catch (eIncRef) { warnSwallowed('54-rally-daily/rallyDailyIncrement', eIncRef); }
    return { group: g, count: entry.counts[g], counts: rallyDailyCountsNormOf(entry.counts), date: today, profile: pid };
  }

  // 四类的今日计数视图（UI / 日志共用）：local / official / effective / limit / full
  function rallyDailyStatusOf(nowMs, officialCountsOpt) {
    var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    var today = localDateKey(now);
    var pid = rallyDailyProfileId();
    // 一次读出 store，下面四组共用，避免每组重复 storageGet/JSON 序列化。
    var storeOnce = rallyDailyStoreLoad();
    var entryOnce = rallyDailyEntryOf(storeOnce, pid, today);
    var localCounts = rallyDailyCountsNormOf(entryOnce.counts);
    var officialCounts = officialCountsOpt || rallyDailyOfficialCountsOf(now);
    // 官方快照的 detailOrder（读取时缓存到 runtime.rallyDailyOfficial）：外部传入 officialCounts 时无从得知，记 null。
    var officialDetailOrder = null;
    if (!officialCountsOpt) {
      var cachedOff = runtime.rallyDailyOfficial;
      if (cachedOff && typeof cachedOff.detailOrder === 'number' && isFinite(cachedOff.detailOrder)) officialDetailOrder = cachedOff.detailOrder;
    }
    var out = {};
    RALLY_DAILY_ALL_GROUPS.forEach(function (g) {
      var isLvbu = (g === 'lvbu');
      var local = (typeof localCounts[g] === 'number' && isFinite(localCounts[g])) ? localCounts[g] : 0;
      var official = null;
      if (!isLvbu) {
        official = (officialCounts && typeof officialCounts[g] === 'number' && isFinite(officialCounts[g])) ? officialCounts[g] : null;
      }
      var effective = rallyDailyEffectiveCountOf(g, localCounts, officialCounts, now, storeOnce, entryOnce);
      var limit = isLvbu ? null : RALLY_DAILY_LIMIT_NON_LVBU;
      var pendingLocal = 0;
      if (!isLvbu) {
        var anchorsS = (entryOnce && entryOnce.officialAnchor && typeof entryOnce.officialAnchor === 'object') ? entryOnce.officialAnchor : null;
        var agS = (anchorsS && anchorsS[g] && typeof anchorsS[g] === 'object') ? anchorsS[g] : null;
        if (agS && local >= (agS.localAt || 0)) pendingLocal = Math.max(0, local - (agS.localAt || 0));
      }
      out[g] = {
        group: g,
        date: today,
        profile: pid,
        local: local,
        official: official,
        effective: effective,
        pendingLocal: pendingLocal,
        limit: limit,
        full: (!isLvbu) && effective >= RALLY_DAILY_LIMIT_NON_LVBU,
        unlimited: isLvbu
      };
    });
    rallyDailyCompare(out, officialDetailOrder);
    return out;
  }

  // 官方每日次数所在字段名（吕布无官方字段，不记录）。
  var RALLY_DAILY_OFFICIAL_FIELD_OF = {
    alliance_camp: 'dailyJoinRallyWorldBossRewardTimes',
    hero_rally: 'dailyJoinRallySevenCaptureRewardTimes',
    zhujiu: 'dailyJoinRallyZhujiuRewardTimes'
  };

  // 有效次数 vs 官方快照：非吕布三组各一条（SC-01 / SC-03），任一侧 nil 不记录（SC-04）。
  // 只比 effective：local 只计脚本自身加入，official 是全账号当日，拿 local 比必然错配。
  function rallyDailyCompare(out, officialDetailOrder) {
    RALLY_DAILY_GROUPS.forEach(function (g) {
      var st = out[g];
      if (!st) return;
      // 本地新增尚未在官方快照里体现（服务端快照滞后）：effective 偏差属预期，跳过比较，避免必然 mismatch WARN。
      if ((st.pendingLocal || 0) > 0) return;
      var effective = (typeof st.effective === 'number' && isFinite(st.effective)) ? st.effective : null;
      var local = (effective !== null) ? effective : ((typeof st.local === 'number' && isFinite(st.local)) ? st.local : null);
      var official = (typeof st.official === 'number' && isFinite(st.official)) ? st.official : null;
      if (local === null || official === null) return;
      try {
        ServerCompare.record('rally-daily-' + g, 'rally daily ' + g, local, official, {
          tol: 0, throttleMs: 60000,
          localVia: 'rally-daily.effective',
          serverVia: 'official.autoRallyDetail.' + RALLY_DAILY_OFFICIAL_FIELD_OF[g],
          extra: { group: g, localRaw: st.local, effective: st.effective, date: st.date, officialDetailOrder: officialDetailOrder }
        });
      } catch (eCmp) { warnSwallowed('54-rally-daily/rallyDailyStatusOf', eCmp); }
    });
  }

  // 单类计数文案：吕布只写计数（监控卡根本不显示吕布次数），
  // 其余三类一律「x/50」——满 50 就是「50/50」，不写「已满」「今日不再参与」之类的字样。
  function rallyDailyCountTextOf(group, status) {
    var g = (group === null || group === undefined) ? '' : String(group);
    var st = (status && typeof status === 'object' && status[g]) ? status[g] : null;
    if (!st) return '';
    if (st.unlimited) return String(st.local);
    return st.effective + '/' + st.limit;
  }
  // ===== 宝藏扫格（camera-only 只读扫格，独立会话任务）=====
    var SWEEP_OFFSETS = [[0, 0], [0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]];

    function treasureSweepState() {
      if (!runtime.treasureSweep || typeof runtime.treasureSweep !== 'object') {
        runtime.treasureSweep = {
          active: false, startedAt: 0, lastEndAt: 0, origin: null, centerGrid: null,
          stepCells: SWEEP_STEP_CELLS_FALLBACK, idx: 0, tries: 0, timer: null,
          steps: 0, found: 0, reason: '', curGridX: null, curGridY: null,
          lastRun: null, runs: 0, aborts: 0, skipped: 0, mapBounds: null, boundsVia: '',
          emptyStreak: 0
        };
      }
      return runtime.treasureSweep;
    }

    function treasureSweepCooldownNowMs() {
      var rt = runtime.treasureSweep;
      var streak = (rt && typeof rt.emptyStreak === 'number') ? rt.emptyStreak : 0;
      var mult = Math.pow(2, Math.min(Math.max(streak, 0), 3));
      return Math.min(SWEEP_EMPTY_MAX_COOLDOWN_MS, SWEEP_COOLDOWN_MS * mult);
    }

    function sweepSceneName() {
      var nm = '';
      try { var c = FrameDiscovery.getLogicCtx(); nm = (c && c.scene && c.scene.name) || ''; } catch (eSc) { nm = ''; }
      return nm || String(runtime.lastSceneName || '');
    }
    // 只有在世界地图场景（slg_worldmap*）才能扫格：城镇/主城场景 getMapPosByScreenPos 给的是 (0,0) 系坐标，扫会按世界坐标拖相机。
    function sweepSceneOk() { return sweepSceneName().indexOf('slg_worldmap') === 0; }

    function treasureSweepEnabledNow() {
      if (runtime.locked || document.hidden) return false;
      if (!sweepSceneOk()) return false;
      var ss = runtime.searchSession;
      if (!ss || ss.mode === 'rally') return false;
      if (!(ss.treasureKinds && ss.treasureKinds.size > 0)) return false;
      var st = runtime.sessionTargets;
      return !!(st && st.robSweep === true);
    }

    function treasureSweepClearTimer(rt) {
      if (rt && rt.timer !== null && rt.timer !== undefined) {
        try { Scheduler.remove('treasure.sweep-scan'); } catch (e0) { }
        rt.timer = null;
        return true;
      }
      return false;
    }

    function treasureSweepOriginOf() {
      try {
        if (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto._campPeekOriginOf === 'function') {
          return MobCampProto._campPeekOriginOf();
        }
      } catch (e0) { warnSwallowed('54-rally-daily/treasureSweepOriginOf', e0); }
      return null;
    }

    function treasureSweepCenterOf(origin) {
      var out = { gridX: null, gridY: null, via: 'none', origin: origin || null };
      if (origin && typeof origin.gridX === 'number' && typeof origin.gridY === 'number') {
        out.gridX = Math.round(origin.gridX);
        out.gridY = Math.round(origin.gridY);
        out.via = 'camera-grid';
        return out;
      }
      if (origin && typeof origin.x === 'number') {
        try {
          if (MobCampProto && typeof MobCampProto._campPeekWorldToGrid === 'function') {
            var g = MobCampProto._campPeekWorldToGrid(origin.x, (typeof origin.z === 'number' ? origin.z : 0));
            if (g && typeof g.x === 'number' && typeof g.y === 'number') {
              out.gridX = Math.round(g.x); out.gridY = Math.round(g.y); out.via = 'camera-world->grid';
              return out;
            }
          }
        } catch (e1) { warnSwallowed('54-rally-daily/treasureSweepCenterOf', e1); }
      }
      var ss = runtime.searchSession;
      if (ss && typeof ss.cityX === 'number' && typeof ss.cityY === 'number') {
        out.gridX = Math.round(ss.cityX); out.gridY = Math.round(ss.cityY); out.via = 'session-city';
        return out;
      }
      if (runtime.mainCity && typeof runtime.mainCity.x === 'number' && typeof runtime.mainCity.y === 'number') {
        out.gridX = Math.round(runtime.mainCity.x); out.gridY = Math.round(runtime.mainCity.y); out.via = 'main-city';
        return out;
      }
      return out;
    }

    function treasureSweepStepCellsOf(origin) {
      try {
        var ortho = origin && typeof origin.ortho === 'number' && isFinite(origin.ortho) && origin.ortho > 0 ? origin.ortho : null;
        if (ortho !== null && MobCampProto && typeof MobCampProto._campPeekGridToWorld === 'function') {
          var w0 = MobCampProto._campPeekGridToWorld(0, 0);
          var w1 = MobCampProto._campPeekGridToWorld(1, 0);
          var perCell = Math.abs((w1 && typeof w1.x === 'number' ? w1.x : 1) - (w0 && typeof w0.x === 'number' ? w0.x : 0));
          if (perCell > 0) {
            var visible = Math.round((2 * ortho) / perCell);
            if (isFinite(visible) && visible >= 20) return Math.min(400, Math.max(20, visible));
          }
        }
      } catch (e0) { warnSwallowed('54-rally-daily/treasureSweepStepCellsOf', e0); }
      return SWEEP_STEP_CELLS_FALLBACK;
    }

    function treasureSweepRestore(rt, label) {
      var out = { restored: false, via: 'none', err: '', current: null, focusCleared: false };
      var origin = rt ? rt.origin : null;
      if (!origin || origin.x === null || origin.x === undefined) {
        out.err = 'no-origin';
        Logger.info('treasure/sw-restore', 'restore skip', {
          sweep: true, step: String(label || ''), restored: false, err: out.err
        });
        return out;
      }
      try {
        if (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto._campPeekRestoreCamera === 'function') {
          out = MobCampProto._campPeekRestoreCamera(origin, 'sweep:' + String(label || ''), true);
        } else {
          out.err = 'no-restore-api';
        }
      } catch (e0) {
        out.err = truncText(errMsgOf(e0), 80);
      }
      Logger.info('treasure/sw-restore', 'restored', {
        sweep: true, step: String(label || ''), restored: !!out.restored,
        err: out.err || '', focusCleared: !!out.focusCleared
      });
      if (!out.restored && !out.err) out.err = 'restore-returned-false';
      return out;
    }

    function campPeekBusyNow() {
      try {
        if (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto.campPeekActive === 'function') {
          return !!MobCampProto.campPeekActive();
        }
        if (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto._campPeekState === 'function') {
          var st = MobCampProto._campPeekState();
          return !!(st && st.active);
        }
      } catch (e0) { warnSwallowed('54-rally-daily/campPeekBusyNow', e0); }
      return false;
    }

    function treasureSweepStart(reason) {
      var rt = treasureSweepState();
      if (rt.active) return { ok: false, reason: 'already-active' };
      if (!treasureSweepEnabledNow()) return { ok: false, reason: 'disabled' };
      if (campPeekBusyNow()) {
        if (logThrottleOk('treasure/sweep-skip:camp-peek', 5000)) {
          Logger.info('treasure/sweep-skip', 'sweep skipped: peek busy', {
            sweep: true, reason: String(reason || ''), skipReason: 'camp-peek-active'
          });
        }
        return { ok: false, reason: 'camp-peek-active' };
      }
      var origin = treasureSweepOriginOf();
      var badOrigin = !!(origin && (origin.fallbackCameraNode === true || String(origin.via || '') === 'fallback:camera-node-position'));
      if (badOrigin) {
        rt.lastEndAt = Date.now();
        if (typeof logThrottleOk !== 'function' || logThrottleOk('treasure/sweep-abort:bad-origin', 30000)) {
          Logger.warn('treasure/sweep-abort', 'bad origin', {
            sweep: true, reason: 'invalid-camera-origin', originVia: origin.via || '',
            originScreen: origin.screen || null, originGrid: { x: origin.gridX, y: origin.gridY, via: origin.gridVia || '' },
            camVia: origin.camVia || '', groundVia: origin.groundVia || ''
          });
        }
        return { ok: false, reason: 'invalid-camera-origin' };
      }
      var center = treasureSweepCenterOf(origin);
      if (center.gridX === null || center.gridY === null) {
        rt.lastEndAt = Date.now();
        Logger.warn('treasure/sweep-abort', 'no center', {
          sweep: true, reason: 'no-center-grid'
        });
        return { ok: false, reason: 'no-center-grid' };
      }
      var stepCells = treasureSweepStepCellsOf(origin);
      rt.active = true;
      rt.startedAt = Date.now();
      rt.origin = origin || null;
      rt.centerGrid = { x: center.gridX, y: center.gridY, via: center.via };
      rt.stepCells = stepCells;
      rt.idx = 0; rt.tries = 0; rt.steps = 0; rt.found = 0;
      rt.curGridX = center.gridX; rt.curGridY = center.gridY;
      rt.reason = String(reason || '');
      rt.runs = (rt.runs || 0) + 1;
      rt.skipped = 0;
      var _bndStart = mapBoundsTop();
      rt.mapBounds = { width: _bndStart.width, height: _bndStart.height, via: _bndStart.via };
      rt.boundsVia = _bndStart.via;
      rt.lastRun = { startedAt: rt.startedAt, reason: rt.reason, center: rt.centerGrid, stepCells: stepCells, maxSteps: SWEEP_MAX_STEPS, found: 0, steps: 0, restored: false, skipped: 0, mapBounds: rt.mapBounds, boundsVia: rt.boundsVia };
      Logger.info('treasure/sweep-start', 'start', {
        sweep: true, scene: sweepSceneName(), stepCells: stepCells, centerGrid: rt.centerGrid,
        mapBounds: rt.mapBounds, boundsVia: rt.boundsVia
      });
      treasureSweepStep();
      return { ok: true, active: rt.active, stepCells: stepCells, centerGrid: rt.centerGrid };
    }

    function treasureSweepStep() {
      var rt = treasureSweepState();
      if (!rt.active) return;
      if (!sweepSceneOk()) { treasureSweepAbort('scene-changed'); return; }
      if (!treasureSweepEnabledNow()) { treasureSweepAbort('disabled'); return; }
      var bnd = mapBoundsTop();
      rt.mapBounds = { width: bnd.width, height: bnd.height, via: bnd.via };
      rt.boundsVia = bnd.via;
      var off = null;
      var gx = 0;
      var gy = 0;
      // 越界的 offset 直接跳过（不发 mapJump，避免游戏弹「坐标不存在」），继续下一个 offset。
      while (true) {
        if (rt.idx >= SWEEP_MAX_STEPS || rt.idx >= SWEEP_OFFSETS.length) { treasureSweepFinish('exhausted'); return; }
        off = SWEEP_OFFSETS[rt.idx];
        gx = Math.round(rt.centerGrid.x + off[0] * rt.stepCells);
        gy = Math.round(rt.centerGrid.y + off[1] * rt.stepCells);
        if (mapGridOutOfBoundsTop(gx, gy, bnd)) {
          rt.skipped = (rt.skipped || 0) + 1;
          Logger.info('treasure/sweep-skip', 'oob', {
            sweep: true,
            gridX: gx, gridY: gy, outOfBounds: true, skippedCount: rt.skipped,
            mapBounds: { width: bnd.width, height: bnd.height, via: bnd.via },
            boundsVia: bnd.via, jumped: false
          });
          rt.idx = (rt.idx || 0) + 1;
          continue;
        }
        break;
      }
      var moved = false;
      var panMs = 0;
      var panVia = 'none(center-already-visible)';
      if (off[0] !== 0 || off[1] !== 0) {
        var pan = (typeof mapPanToGridTop === 'function') ? mapPanToGridTop(gx, gy, rt.stepCells / 140, rt.origin && rt.origin.ortho) : null;
        moved = !!(pan && pan.ok);
        panMs = moved ? Math.round((pan.dur || 0) * 1000) : 0;
        panVia = pan ? ('pan:' + (pan.via || '') + (pan.err ? ':' + pan.err : '')) : 'pan:no-api';
      }
      rt.stepMoved = moved;
      rt.panMs = panMs;
      rt.steps = (rt.steps || 0) + 1;
      rt.curGridX = gx; rt.curGridY = gy;
      Logger.info('treasure/sweep-step', 'step', {
        sweep: true, stepIndex: rt.idx,
        gridX: gx, gridY: gy,
        moved: moved, panVia: panVia, jumped: false,
        outOfBounds: false
      });
      treasureSweepScanStep(rt, SWEEP_STEP_WAIT_MS + panMs);
    }

    function treasureSweepScanStep(rt, delay) {
      treasureSweepClearTimer(rt);
      rt.timer = Scheduler.after({
        id: 'treasure.sweep-scan', level: 'M', scenario: 'treasure', delayMs: delay,
        run: function () {
        rt.timer = null;
        if (!rt.active) return;
        if (!sweepSceneOk()) { treasureSweepAbort('scene-changed'); return; }
        if (!treasureSweepEnabledNow()) { treasureSweepAbort('disabled-mid-step'); return; }
        if (rt.stepMoved) {
          // 相机格优先用官方屏幕中心口径（campPeekOriginOf → getMapPosByScreenPos(windowSize/2)），缺 ground 才退回相机 node 位置。
          var cg = null;
          var og = treasureSweepOriginOf();
          if (og && String(og.via || '').indexOf('player-grid') === 0) og = null;
          if (og && typeof og.gridX === 'number' && typeof og.gridY === 'number') cg = { x: Math.round(og.gridX), y: Math.round(og.gridY) };
          if (!cg && typeof mapCameraGridTop === 'function') cg = mapCameraGridTop();
          if (cg && (Math.abs(cg.x - rt.curGridX) > 8 || Math.abs(cg.y - rt.curGridY) > 8)) {
            treasureSweepAbort('user-moved-camera');
            return;
          }
        }
        var scan = null;
        try {
          scan = (typeof AntiqueProto !== 'undefined' && AntiqueProto && typeof AntiqueProto.collect === 'function') ? AntiqueProto.collect('sweep') : null;
        } catch (eC) { scan = null; }
        var robRows = (scan && scan.rob) ? scan.rob : [];
        var sceneCount = (scan && scan.sceneCount) ? scan.sceneCount : 0;
        var contentCount = (scan && scan.scan && scan.scan.content) || 0;
        Logger.info('treasure/sweep-scan', 'scan', {
          sweep: true, stepIndex: rt.idx,
          gridX: rt.curGridX, gridY: rt.curGridY,
          robCount: robRows.length, contentAntiqueCount: contentCount
        });
        if (robRows.length > 0) {
          rt.found = robRows.length;
          treasureSweepFinish('found');
          return;
        }
        if ((rt.tries || 0) < 1 && sceneCount === 0 && contentCount === 0) {
          rt.tries = (rt.tries || 0) + 1;
          treasureSweepScanStep(rt, Math.max(0, SWEEP_STEP_TIMEOUT_MS - SWEEP_STEP_WAIT_MS) + (rt.panMs || 0));
          return;
        }
        rt.tries = 0;
        rt.idx = (rt.idx || 0) + 1;
        if (rt.idx >= SWEEP_MAX_STEPS) { treasureSweepFinish('exhausted'); return; }
        treasureSweepStep();
        }
      });
    }

    function treasureSweepFinish(reason) {
      var rt = treasureSweepState();
      if (!rt.active) return { ok: true, aborted: false };
      var elapsedMs = rt.startedAt ? Math.max(0, Date.now() - rt.startedAt) : 0;
      var restore = treasureSweepRestore(rt, 'finish:' + String(reason || ''));
      var timerCleared = treasureSweepClearTimer(rt);
      rt.active = false;
      rt.lastEndAt = Date.now();
      rt.reason = String(reason || '');
      if (rt.reason === 'exhausted') {
        if ((rt.found || 0) > 0) rt.emptyStreak = 0;
        else rt.emptyStreak = (rt.emptyStreak || 0) + 1;
      }
      if (rt.lastRun) {
        rt.lastRun.endedAt = rt.lastEndAt; rt.lastRun.reason = rt.reason;
        rt.lastRun.steps = rt.steps || 0; rt.lastRun.found = rt.found || 0;
        rt.lastRun.elapsedMs = elapsedMs; rt.lastRun.restored = !!restore.restored;
        rt.lastRun.skipped = rt.skipped || 0;
      }
      rt.origin = null;
      Logger.info('treasure/sweep-stop', 'stop', {
        sweep: true, reason: rt.reason, elapsedMs: elapsedMs, steps: rt.steps || 0, found: rt.found || 0,
        skippedCount: rt.skipped || 0, emptyStreak: rt.emptyStreak || 0, cooldownMs: treasureSweepCooldownNowMs(),
        mapBounds: rt.mapBounds || null, restored: !!restore.restored
      });
      try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eUi) { }
      return { ok: true, aborted: false, restored: !!restore.restored };
    }

    function treasureSweepAbort(reason) {
      var rt = treasureSweepState();
      if (!rt.active) return { ok: true, aborted: false };
      var elapsedMs = rt.startedAt ? Math.max(0, Date.now() - rt.startedAt) : 0;
      var restore = treasureSweepRestore(rt, 'abort:' + String(reason || ''));
      var timerCleared = treasureSweepClearTimer(rt);
      rt.active = false;
      rt.lastEndAt = Date.now();
      rt.aborts = (rt.aborts || 0) + 1;
      rt.emptyStreak = Math.min(3, (rt.emptyStreak || 0) + 1);
      rt.reason = 'aborted:' + String(reason || '');
      if (rt.lastRun) {
        rt.lastRun.endedAt = rt.lastEndAt; rt.lastRun.reason = rt.reason;
        rt.lastRun.steps = rt.steps || 0; rt.lastRun.restored = !!restore.restored;
      }
      rt.origin = null;
      Logger.info('treasure/sweep-abort', 'abort', {
        sweep: true, reason: String(reason || ''), elapsedMs: elapsedMs, steps: rt.steps || 0,
        restored: !!restore.restored, restoreErr: restore.err || '', abortCount: rt.aborts
      });
      try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eUi2) { }
      return { ok: true, aborted: true, restored: !!restore.restored };
    }

    function treasureSweepMaybeStart(robCount, reason) {
      try {
        if (!treasureSweepEnabledNow()) return false;
        if ((robCount || 0) > 0) return false;
        var rt = treasureSweepState();
        if (rt.active) return false;
        var last = rt.lastEndAt || 0;
        var cooldownMs = treasureSweepCooldownNowMs();
        if (last > 0 && (Date.now() - last) < cooldownMs) return false;
        var started = treasureSweepStart(reason || 'no-rob-candidate');
        return !!(started && started.ok);
      } catch (eMs) { return false; }
    }

    var OFFICIAL_DETAIL_RETRY_MS = 5000;
    var OFFICIAL_DETAIL_RETRY_MAX = 24;
    var _officialDetailRetryCount = 0;
    var _autoDetailReplyBound = null;

    // 类/消息管理器未就绪时不是放弃，而是排一次延迟重试（上限 24 次 ≈ 2 分钟，之后靠正常轮询再触发）。
    function protoOfficialDetailRetryArm(reason) {
      if (runtime.locked || _officialDetailRetryCount >= OFFICIAL_DETAIL_RETRY_MAX) return false;
      if (Scheduler.has('rally.official-detail-retry')) return false;
      _officialDetailRetryCount++;
      Scheduler.after({
        id: 'rally.official-detail-retry', level: 'B', scenario: 'rally', delayMs: OFFICIAL_DETAIL_RETRY_MS,
        run: function () {
          if (runtime.locked) return;
          // protoOfficialDetailRefresh 在 52-session-join 的 SearchSession 闭包里，走导出
          // （与同文件 rallyDailyOfficialCountsOf 里的 SearchSession._protoOfficialDetailRefresh 一致）。
          var r = SearchSession._protoOfficialDetailRefresh('retry:' + String(reason || ''));
          if (r && r.sent) _officialDetailRetryCount = 0;
        }
      });
      return true;
    }
