    // =====================================================================
    // 「自动召唤孙策/华佗 + 自动集结攻打」（七擒孟获 / SEVEN_CAPTURE）
    //
    // 运行模型（与打流寇 / 山贼营寨同款，没有启用开关）：
    //   总览页自己的那张卡上的「开始」按钮 → SummonRally.start()，
    //   独立运行态 SummonRally.session.running + 自己的定时任务 'summon-rally.session'；
    //   不依赖也不改动 rally / 地图查找会话。
    //
    // 停止（同一次「停止」的处理：清 timer、running=false、写日志、通知面板刷新）：
    //   · 召唤道具库存为 0              → reason=item-empty
    //   · 体力 < CfgWorldBoss.energyCost → reason=stamina-insufficient
    //   （体力或消耗读不到时保守不发并记 skip，不停止运行）
    //   · 锁定 / 无档案 / 总开关关闭      → enforceGuards 自动停止并写 hint
    //
    // 串行门闸：runtime.summonRally 状态单例 + 调度器只有一条 'summon-rally.session' +
    //   持久化 sgbh_summon_rally_v1（重启后同一等待窗内不重复召唤）。
    // =====================================================================
    var SUMMON_RALLY_KEY = 'sgbh_summon_rally_v1';
    var SUMMON_SETOUT_CONFIRM_MS = 25000;
    var SUMMON_BOSS_WAIT_RETRY_MAX = 1;
    var SUMMON_BACKOFF_MS = 60000;
    var SUMMON_TASK_ID = 'summon-rally.session';

    function summonRallySession() {
      if (!runtime.summonRallySession || typeof runtime.summonRallySession !== 'object') {
        runtime.summonRallySession = { running: false, timer: null, startedAt: 0, tickCount: 0, lastHint: '' };
      }
      return runtime.summonRallySession;
    }
    function summonRallyIsRunning() { return !!summonRallySession().running; }
    // 开始前的门禁（与 MobCampProto.startBlockOf 同款：禁用原因直接当提示文案）
    function summonRallyBlockOf() {
      var prof = profile();
      if (runtime.locked) return { disabled: true, hint: '已锁定，无法开始' };
      if (!prof) return { disabled: true, hint: '未获取到当前登录档案，无法开始' };
      if (prof.masterEnabled === false) return { disabled: true, hint: '本配置已停用，无法开始' };
      var cfg = summonRallyCfgOf(prof);
      if (String(cfg.targetBossId || '') === '') return { disabled: true, hint: '未选目标英雄：请到「集结」页选择' };
      if (String(cfg.presetKey || '') === '') return { disabled: true, hint: '未选出征预设队伍：请到「集结」页选一队' };
      return { disabled: false, hint: '' };
    }
    // 状态变化后通知面板重画（总览页那张卡 + 集结页的状态行）
    function summonRallyNotify() {
      try { if (typeof window.__sgbhRefreshSummonRally === 'function') window.__sgbhRefreshSummonRally(); } catch (e0) { }
    }
    function summonRallyArmTimer() {
      var ss = summonRallySession();
      try { if (Scheduler.has(SUMMON_TASK_ID)) Scheduler.remove(SUMMON_TASK_ID); } catch (e0) { }
      var ms = 3000;
      try { ms = summonRallyCfgOf(profile()).pollMs; } catch (e1) { ms = 3000; }
      if (!(typeof ms === 'number' && isFinite(ms) && ms > 0)) ms = 3000;
      ss.timer = Scheduler.add({
        id: SUMMON_TASK_ID, level: 'M', scenario: 'rally', intervalMs: ms,
        run: function () { try { if (summonRallyIsRunning()) summonRallySendMaybe(null, { source: 'timer' }); } catch (eT) { } }
      });
      return ss.timer;
    }
    function summonRallyStart(reason) {
      var ss = summonRallySession();
      if (ss.running) return { ok: true, already: true };
      var blk = summonRallyBlockOf();
      if (blk.disabled) {
        ss.lastHint = blk.hint;
        Logger.info('summon-rally/state', 'summon rally start blocked', { reason: String(reason || ''), blocked: blk.hint });
        summonRallyNotify();
        return { ok: false, blocked: blk.hint };
      }
      summonRallyReset('session-start');
      ss.running = true; ss.startedAt = Date.now(); ss.tickCount = 0; ss.lastHint = '';
      summonRallyArmTimer();
      Logger.info('summon-rally/state', 'summon session started', { reason: String(reason || '') });
      // 启动即跑一拍（与 MobCampProto.start 同款），把这一拍的结果一并返回给调用方/测试
      var first = summonRallySendMaybe(null, { source: 'session-start' });
      summonRallyNotify();
      return { ok: true, out: first };
    }
    // 停止：清 timer + running=false。reason 为空表示用户点了「停止」。
    function summonRallyStop(reason, why, fields) {
      var ss = summonRallySession();
      var wasRunning = !!ss.running;
      var r = String(reason || '');
      try { if (Scheduler.has(SUMMON_TASK_ID)) Scheduler.remove(SUMMON_TASK_ID); } catch (e0) { }
      ss.timer = null;
      ss.running = false;
      if (wasRunning) {
        var f = { reason: r, why: String(why || ''), tickCount: ss.tickCount, sends: summonRallyState().sends || 0 };
        if (fields && typeof fields === 'object') Object.keys(fields).forEach(function (k) { f[k] = fields[k]; });
        Logger.info(r === '' ? 'summon-rally/state' : 'summon-rally/stop',
          r === '' ? 'summon rally session stopped' : 'summon rally stopped', f);
      }
      summonRallyNotify();
      return { ok: true, wasRunning: wasRunning };
    }
    function summonRallyToggle(reason) {
      return summonRallyIsRunning() ? summonRallyStop('', 'manual') : summonRallyStart(reason);
    }
    // 守卫：锁定 / 无档案 / 总开关关闭 → 自动停止并写 hint（与 MobCampProto.enforceGuards 同款）
    function summonRallyEnforceGuards(reason) {
      var ss = summonRallySession();
      if (!ss.running) return '';
      var prof = profile();
      var why = '';
      if (runtime.locked) why = '已锁定';
      else if (!prof) why = '没有当前登录档案';
      else if (prof.masterEnabled === false) why = '总开关已停用';
      if (why === '') return '';
      ss.lastHint = '已停止（' + why + '）';
      summonRallyStop('', why, { guard: String(reason || ''), guardZh: why });
      return why;
    }

    function summonRallyState() {
      if (!runtime.summonRally || typeof runtime.summonRally !== 'object') {
        runtime.summonRally = {
          phase: 'IDLE', target: null,
          lastSendAt: 0, lastLaunchAt: 0, lastSummonAt: 0, inFlight: false,
          retry: 0, waitUntil: 0, backoffUntil: 0,
          stopReason: '', stopAt: 0, sends: 0, launchSends: 0,
          setoutNoChange: 0, queueUsedBefore: null,
          lastSkip: '', lastResult: null
        };
      }
      return runtime.summonRally;
    }
    function summonRallyReset(reason) {
      var st = summonRallyState();
      var had = (st.phase !== 'IDLE' || st.stopReason !== '');
      st.phase = 'IDLE';
      st.inFlight = false; st.retry = 0; st.waitUntil = 0; st.backoffUntil = 0;
      st.setoutNoChange = 0; st.queueUsedBefore = null;
      st.lastSkip = ''; st.lastResult = null; st.stopReason = ''; st.stopAt = 0;
      // 一轮会话结束/开始时清掉召唤冷却（否则新会话的第一拍还要白等 15s）。
      st.lastSendAt = 0; st.lastLaunchAt = 0; st.lastSummonAt = 0;
      if (had && String(reason || '') !== '') {
        Logger.info('summon-rally/state', 'summon rally state reset', { reason: String(reason || ''), phase: st.phase });
      }
      return st;
    }

    function summonRallyCfgOf(prof) {
      var r = null;
      try { r = rallyCfgOf(prof); } catch (e0) { r = null; }
      var raw = (r && r.summonRally) ? r.summonRally : null;
      return normalizeSummonRally(raw, defaultSummonRally());
    }

    function summonLogicWin() {
      return logicWinOf();
    }
    function summonIdText(v) {
      if (v === null || v === undefined) return '';
      var raw = v;
      try { if (v.valueOf && v.valueOf() !== v) raw = v.valueOf(); } catch (e0) { raw = v; }
      var s = String(raw).trim();
      if (s === '' || s === 'undefined' || s === 'null') return '';
      return s.slice(0, 60);
    }

    // ── 1. 目标解析：CfgPveEventGroup 全量行（含后续赛季）→ 首领 / 奖励英雄 / 召唤道具 ──
    function summonTargetRows() {
      var out = { rows: [], via: '' };
      try {
        var win = summonLogicWin();
        var peg = cfgRawListTop(win, 'PveEventGroup');
        out.via = peg.via || '';
        (Array.isArray(peg.rows) ? peg.rows : []).forEach(function (r) {
          if (!r || typeof r !== 'object') return;
          var bossId = summonIdText(sysFieldOf(r, 'bossId'));
          var heroId = summonIdText(sysFieldOf(r, 'rewardHero'));
          var itemId = summonIdText(sysFieldOf(r, 'summonItem'));
          if (bossId === '' && heroId === '' && itemId === '') return;
          var bossName = '';
          var heroName = '';
          try { if (bossId !== '') bossName = worldBossNameTop(win, bossId) || ''; } catch (eBn) { bossName = ''; }
          try { if (heroId !== '') heroName = heroNameTop(win, heroId) || ''; } catch (eHn) { heroName = ''; }
          if (/^(武将|编号)#/.test(heroName)) heroName = '';
          out.rows.push({
            bossId: bossId, bossName: bossName, heroId: heroId, heroName: heroName, summonItem: itemId
          });
        });
      } catch (e) { warnSwallowed('52e-session-summon-rally/summonTargetRows', e); }
      return out;
    }
    function summonItemNameOf(itemId) {
      if (String(itemId || '') === '') return '';
      var nm = '';
      try { nm = cfgDisplayNameTop(summonLogicWin(), 'Item', itemId, ['name', 'lName', 'nameKey']) || ''; } catch (e) { nm = ''; }
      if (/^(物品|编号)#/.test(nm)) return '';
      return nm;
    }
    // 配置里选的目标 → 具体一组 {bossId, bossName, heroId, heroName, summonItem}。
    // 先按 bossId 匹配；旧存档 / 手改存成英雄 id 时再按 rewardHero 兜一次。
    function summonTargetOf(cfgOpt) {
      var cfg = (cfgOpt && typeof cfgOpt === 'object') ? cfgOpt : summonRallyCfgOf(profile());
      var want = summonIdText(cfg.targetBossId);
      var out = {
        ok: false, bossId: '', bossName: '', heroId: '', heroName: '',
        summonItem: '', itemName: '', rows: 0, via: '', skip: ''
      };
      var list = summonTargetRows();
      out.rows = list.rows.length;
      out.via = list.via;
      if (list.rows.length === 0) { out.skip = 'no-target-config'; return out; }
      if (want === '') { out.skip = 'target-not-selected'; return out; }
      var hit = null;
      var i = 0;
      for (i = 0; i < list.rows.length && !hit; i++) {
        if (list.rows[i].bossId === want) hit = list.rows[i];
      }
      for (i = 0; i < list.rows.length && !hit; i++) {
        if (list.rows[i].heroId === want) hit = list.rows[i];
      }
      if (!hit) { out.skip = 'target-not-found'; return out; }
      out.bossId = hit.bossId;
      out.bossName = hit.bossName;
      out.heroId = hit.heroId;
      out.heroName = hit.heroName;
      out.summonItem = hit.summonItem;
      out.itemName = summonItemNameOf(hit.summonItem);
      if (out.summonItem === '') { out.skip = 'summon-item-missing'; return out; }
      out.ok = true;
      return out;
    }

    // ── 2. 道具库存（BagData.data.getItemCountByMetaId）──
    function summonItemStockOf(metaId) {
      var out = { count: null, via: '' };
      try {
        var r = bagItemCountTop(summonLogicWin(), metaId);
        out.count = (r && r.count !== undefined) ? r.count : null;
        out.via = (r && r.via) ? r.via : '';
      } catch (e) { warnSwallowed('52e-session-summon-rally/summonItemStockOf', e); }
      return out;
    }

    // ── 4. Boss 在位：MengHuoData.Ins.isHaveBoss() / getBossPos() + 网格复核 ──
    function summonBossPosOf() {
      var out = { valid: false, x: null, y: null, isHaveBoss: null, via: '' };
      try {
        var r = mengHuoInstTop(summonLogicWin());
        if (!r || !r.inst) { out.via = 'no-meng-huo-data'; return out; }
        var inst = r.inst;
        var has = null;
        try {
          var hf = sysFieldOf(inst, 'isHaveBoss');
          has = (typeof hf === 'function') ? sysBoolOf(hf.call(inst)) : sysBoolOf(hf);
        } catch (e0) { has = null; }
        out.isHaveBoss = has;
        out.via = r.via + '.isHaveBoss';
        var pos = null;
        try {
          var pf = sysFieldOf(inst, 'getBossPos');
          pos = (typeof pf === 'function') ? pf.call(inst) : pf;
        } catch (e1) { pos = null; }
        if (pos && typeof pos === 'object') {
          var x = protoNum(safeFieldOf(pos, 'x'));
          var y = protoNum(safeFieldOf(pos, 'y'));
          // 官方 isHaveBoss() 对 0 坐标返回假 —— 这里同口径：坐标必须为正数才算在位。
          if (x !== null && y !== null && x > 0 && y > 0) { out.x = x; out.y = y; out.valid = true; }
        }
        if (!out.valid && has === true) out.via = out.via + ':coords-unreadable';
      } catch (e) { warnSwallowed('52e-session-summon-rally/summonBossPosOf', e); }
      return out;
    }
    function summonSevenNodeTypeOf() {
      var nt = null;
      try {
        var sg = protoSg();
        nt = protoEnumNumOf(sg && sg.PsMapNodeType, 'SEVEN_CATCH_MH');
      } catch (e) { nt = null; }
      return (nt === null) ? 32 : nt;
    }
    function summonSevenArmyTypeOf() {
      var at = null;
      try {
        var sg = protoSg();
        at = protoEnumNumOf(sg && sg.PsArmyType, 'RALLY_SEVEN_CAPTURE');
      } catch (e) { at = null; }
      return (at === null) ? 90 : at;
    }
    // 二级复核（MapSevenCatchMHData）：nodeType=32 / _metaId=bossId / _name 命中 Boss 名，三选二。
    // 网格读不到时 via 里体现（unavailable ），上层「不猜消失、也不发集结」。
    function summonVerifyBossNodeOf(pos, tgt) {
      var out = { ok: false, via: '', nodeTypeNum: null, metaId: '', hits: 0,
        rallyTimeRaw: '', configIds: [], timeMetaId: '', timeMetaVia: '' };
      if (!pos || pos.valid !== true) { out.via = 'no-coords'; return out; }
      var g = protoGridOccupyOf(pos.x, pos.y);
      out.via = (g && g.via) ? g.via : '';
      var d = (g && g.data && typeof g.data === 'object') ? g.data : null;
      if (!d) { out.via = out.via || 'no-occupy-data'; return out; }
      out.nodeTypeNum = protoNum(safeFieldOf(d, 'nodeType'));
      // 官方七擒孟获发起集结：configIds = targetNodeData.meta.rallyTime.split('|')，
      // 默认 selectIndex=0 → massConfigId / timeMetaId = 第一个配置 id（绝非 '-1'）。
      try {
        var rtRaw = '';
        var rtVia = '';
        var metaKeys = ['meta', 'npcMeta'];
        for (var mi = 0; mi < metaKeys.length && rtRaw === ''; mi++) {
          var mo = safeFieldOf(d, metaKeys[mi]);
          if (!mo || typeof mo !== 'object') continue;
          var rv = safeFieldOf(mo, 'rallyTime');
          if (rv !== null && rv !== undefined && String(rv).trim() !== '') {
            rtRaw = String(rv).trim();
            rtVia = out.via + '.' + metaKeys[mi] + '.rallyTime';
          }
        }
        if (rtRaw === '') {
          var rv2 = safeFieldOf(d, 'rallyTime');
          if (rv2 !== null && rv2 !== undefined && String(rv2).trim() !== '') {
            rtRaw = String(rv2).trim();
            rtVia = out.via + '.rallyTime';
          }
        }
        if (rtRaw === '' && tgt && tgt.bossId !== '') {
          try {
            var bcfg = (typeof protoCfgAllianceBossOf === 'function') ? protoCfgAllianceBossOf(tgt.bossId) : null;
            if (bcfg && bcfg.rallyTime && String(bcfg.rallyTime).trim() !== '') {
              rtRaw = String(bcfg.rallyTime).trim();
              rtVia = 'CfgAllianceBoss(' + tgt.bossId + ').rallyTime';
            }
          } catch (eBcfg) { warnSwallowed('52e-session-summon-rally/summonVerifyBossNodeOf#cfg', eBcfg); }
        }
        if (rtRaw !== '') {
          out.rallyTimeRaw = rtRaw;
          out.configIds = rtRaw.split('|').map(function (x) { return String(x).trim(); }).filter(function (x) { return x !== ''; });
          if (out.configIds.length > 0) { out.timeMetaId = out.configIds[0]; out.timeMetaVia = rtVia; }
        }
      } catch (eRt) { warnSwallowed('52e-session-summon-rally/summonVerifyBossNodeOf', eRt); }
      var metaRaw = safeFieldOf(d, 'metaId');
      if (metaRaw === null || metaRaw === undefined || metaRaw === '') metaRaw = safeFieldOf(d, '_metaId');
      out.metaId = summonIdText(metaRaw);
      var nameRaw = safeFieldOf(d, '_name');
      var nameKey = (nameRaw === null || nameRaw === undefined) ? '' : String(nameRaw);
      var nodeName = '';
      if (nameKey !== '') {
        try {
          var win = summonLogicWin();
          var t = cfgRowLangTextTop(win, cfgUtilsTop(win), nameKey);
          nodeName = (t && t.value) ? String(t.value) : '';
        } catch (eNm) { nodeName = ''; }
      }
      var hits = 0;
      var wantNt = summonSevenNodeTypeOf();
      if (out.nodeTypeNum !== null && out.nodeTypeNum === wantNt) hits++;
      if (out.metaId !== '' && tgt && tgt.bossId !== '' && out.metaId === tgt.bossId) hits++;
      if (nodeName !== '' && tgt && tgt.bossName !== '' && nodeName === tgt.bossName) hits++;
      out.hits = hits;
      out.ok = (hits >= 2);
      return out;
    }
    function summonBossReadyOf(tgt) {
      var pos = summonBossPosOf();
      var node = summonVerifyBossNodeOf(pos, tgt);
      return {
        ready: !!(pos.valid && node.ok),
        pos: pos, node: node,
        unverified: !!(pos.valid && !node.ok)
      };
    }

    // ── 5. 体力 / 出征消耗（读不到就跳过，不硬停）──
    function summonStaminaOf(tgt) {
      var out = { value: null, via: '', cost: null, costVia: '', enough: null };
      try {
        var st = (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto.staminaOf === 'function')
          ? MobCampProto.staminaOf() : null;
        var sv = (st && st.value !== undefined && st.value !== null) ? topNumOf(st.value) : null;
        if (sv !== null) { out.value = sv; out.via = String((st && st.via) || ''); }
      } catch (e) { warnSwallowed('52e-session-summon-rally/summonStaminaOf', e); }
      try {
        var win = summonLogicWin();
        var cu = cfgUtilsTop(win);
        if (cu && typeof cu.GetRawConfigById === 'function' && tgt && tgt.bossId !== '') {
          var table = 'CfgWorldBoss';
          try { table = cfgEnumKeyTop(win, 'WorldBoss'); } catch (eEn) { table = 'CfgWorldBoss'; }
          var row = null;
          try { row = cu.GetRawConfigById(table, Number(tgt.bossId)); } catch (e1) { row = null; }
          if (!row && !isFinite(Number(tgt.bossId))) {
            try { row = cu.GetRawConfigById(table, tgt.bossId); } catch (e2) { row = null; }
          }
          if (row) {
            var c = protoNum(safeFieldOf(row, 'energyCost'));
            if (c !== null) { out.cost = c; out.costVia = 'ConfigUtils.GetRawConfigById(' + table + ').energyCost'; }
          }
        }
      } catch (e3) { warnSwallowed('52e-session-summon-rally/summonStaminaOf', e3); }
      if (out.value !== null && out.cost !== null) out.enough = (out.value >= out.cost);
      return out;
    }

    // ── 6. 该坐标是否已有集结（不重复发起）──
    function summonBossRallyExistsOf(pos) {
      if (!pos || pos.valid !== true) return null;
      var px = null;
      try { px = protoProxy(); } catch (e0) { px = null; }
      if (px && typeof px.isRally === 'function') {
        try {
          var v = px.isRally(pos.x, pos.y, false);
          if (v === true || v === false) return v;
        } catch (e1) { warnSwallowed('52e-session-summon-rally/summonBossRallyExistsOf', e1); }
      }
      try {
        var arr = (px && Array.isArray(px.massDatas)) ? px.massDatas : null;
        for (var i = 0; arr && i < arr.length; i++) {
          var md = arr[i];
          if (!md || typeof md !== 'object') continue;
          var ri = md.rallyInfo;
          if (!ri || typeof ri !== 'object') continue;
          var d = ri.defender || ri.attacker || null;
          if (d && protoNum(d.x) === pos.x && protoNum(d.y) === pos.y) return true;
        }
      } catch (e2) { warnSwallowed('52e-session-summon-rally/summonBossRallyExistsOf', e2); }
      return null;
    }

    // ── 7. 预设队伍（单选一个 presetKey；不补队）──
    function summonPresetOf(key) {
      var k = String(key || '').trim();
      if (k === '') return null;
      var cache = null;
      try { cache = rallyCacheLoad(); } catch (e0) { cache = null; }
      var presets = (cache && Array.isArray(cache.presets)) ? cache.presets : [];
      for (var i = 0; i < presets.length; i++) {
        var p = presets[i];
        if (!p || typeof p !== 'object') continue;
        var pk = '';
        try { pk = rallyPresetKeyOf(p); } catch (e1) { pk = ''; }
        if (pk === k) return p;
      }
      return null;
    }
    function summonPresetHeroIdsOf(preset) {
      var out = [];
      try {
        var hids = (preset && Array.isArray(preset.heroIds)) ? preset.heroIds : [];
        hids.forEach(function (x) {
          var s = String(x === null || x === undefined ? '' : x).trim();
          if (s === '' || s === '0') return;
          if (out.indexOf(s) === -1) out.push(s);
        });
      } catch (e) { warnSwallowed('52e-session-summon-rally/summonPresetHeroIdsOf', e); }
      return out;
    }

    // ── 8. 持久化（防重启重复召唤；换号忽略、跨天作废）──
    function summonPersistLoad() {
      try {
        var raw = storageGet(SUMMON_RALLY_KEY, null);
        if (!raw || typeof raw !== 'object') return null;
        var pid = String(runtime.currentProfileId || (lastQueriedPlayerId && lastQueriedPlayerId.value ? String(lastQueriedPlayerId.value) : ''));
        if (raw.profileId && pid && String(raw.profileId) !== pid) return null;
        return raw;
      } catch (e) { warnSwallowed('52e-session-summon-rally/summonPersistLoad', e); return null; }
    }
    function summonPersistSave(rec) {
      try {
        storageSet(SUMMON_RALLY_KEY, {
          profileId: String(runtime.currentProfileId || ''),
          dayKey: String(rec.dayKey || ''),
          bossId: String(rec.bossId || ''),
          summonItem: String(rec.summonItem || ''),
          phase: String(rec.phase || ''),
          summonedAt: Number(rec.summonedAt || 0),
          waitUntil: Number(rec.waitUntil || 0),
          launchedAt: Number(rec.launchedAt || 0),
          sends: Number(rec.sends || 0)
        });
        return true;
      } catch (e) { warnSwallowed('52e-session-summon-rally/summonPersistSave', e); return false; }
    }

    function summonSkipLog(skip, fields) {
      var key = 'summon-rally/skip:' + String(skip || '');
      if (!logThrottleOk(key, 10000)) return;
      var f = { skip: String(skip || '') };
      if (fields && typeof fields === 'object') Object.keys(fields).forEach(function (k) { f[k] = fields[k]; });
      Logger.info('summon-rally/skip', 'summon rally skipped', f);
    }
    function summonLaunchResultLog(ok, fields) {
      var f = { ok: !!ok };
      if (fields && typeof fields === 'object') Object.keys(fields).forEach(function (k) { f[k] = fields[k]; });
      Logger.info('summon-rally/launch-result', ok ? 'summon rally launch confirmed' : 'summon rally launch unconfirmed', f);
    }

    // 硬停 = 与用户点「停止」同一套处理（清 timer、running=false、写 summon-rally/stop、通知面板刷新）。
    // 用户重新点「开始」即可再试。
    function summonHardStopOf(st, reason, fields) {
      var r = String(reason || '');
      st.phase = 'STOPPED';
      st.stopReason = r;
      st.stopAt = Date.now();
      st.waitUntil = 0; st.retry = 0;
      var hintZh = (r === 'item-empty') ? '召唤令用完了'
        : (r === 'stamina-insufficient') ? '体力不足'
        : r;
      summonRallySession().lastHint = '已停止（' + hintZh + '）';
      summonRallyStop(r, 'hard-stop', fields);
    }

    // ── 9. 只读探针（一个包都不发；UI 状态行与诊断都用它）──
    function summonRallyProbe(reason, quiet) {
      var st = summonRallyState();
      var out = {
        ok: false, reason: String(reason || ''), readOnly: true, sent: false, at: Date.now(),
        phase: st.phase, stopReason: st.stopReason || '',
        targetBossId: '', targetOk: false, bossId: '', bossName: '', heroName: '',
        summonItem: '', itemName: '', itemCount: null,
        stamina: null, energyCost: null,
        isHaveBoss: null, bossX: null, bossY: null, bossPosVia: '',
        nodeOk: false, nodeVia: '', bossReady: false, bossUnverified: false,
        presetKey: '', presetFound: false, heroCount: 0, soldierTotal: 0, sendEnabled: false
      };
      try {
        var cfg = summonRallyCfgOf(profile());
        out.targetBossId = String(cfg.targetBossId || '');
        out.presetKey = String(cfg.presetKey || '');
        var tgt = summonTargetOf(cfg);
        out.targetOk = tgt.ok;
        out.bossId = tgt.bossId; out.bossName = tgt.bossName; out.heroName = tgt.heroName;
        out.summonItem = tgt.summonItem; out.itemName = tgt.itemName;
        out.itemCount = summonItemStockOf(tgt.summonItem).count;
        var stm = summonStaminaOf(tgt);
        out.stamina = stm.value;
        out.energyCost = stm.cost;
        var boss = summonBossReadyOf(tgt);
        out.isHaveBoss = boss.pos.isHaveBoss;
        out.bossX = boss.pos.x; out.bossY = boss.pos.y; out.bossPosVia = boss.pos.via;
        out.nodeOk = boss.node.ok; out.nodeVia = boss.node.via;
        out.bossReady = boss.ready; out.bossUnverified = boss.unverified;
        var preset = summonPresetOf(cfg.presetKey);
        out.presetFound = !!preset;
        if (preset) {
          out.heroCount = summonPresetHeroIdsOf(preset).length;
          var plan = null;
          try { plan = rallySoldierPlanOf(preset, null); } catch (ePl) { plan = null; }
          out.soldierTotal = plan ? (plan.sendTotal || 0) : 0;
        }
        out.sendEnabled = summonSendEnabledNow();
        out.ok = true;
        if (quiet !== true && logThrottleOk('summon-rally/probe', 3000)) {
          Logger.info('summon-rally/probe', 'summon probe', out);
        }
      } catch (e) { warnSwallowed('52e-session-summon-rally/summonRallyProbe', e); }
      return out;
    }

    // 状态文案（总览页那张卡与集结页状态行共用一份，避免两处各写一遍）
    var SUMMON_PHASE_ZH = {
      IDLE: '待机', NEED_SUMMON: '等待召唤', WAIT_BOSS: '等待首领', BOSS_READY: '准备发起',
      RALLY_ACTIVE: '集结进行中', WAIT_SETOUT: '等待出征结果', COOLDOWN: '冷却中', STOPPED: '已停止'
    };
    var SUMMON_STOP_ZH = { 'item-empty': '召唤令用完', 'stamina-insufficient': '体力不足' };
    function summonStatusTextsOf(st) {
      var p = st.probe || {};
      var target = p.heroName || p.bossName || '未选择目标';
      var none = function (v) { return (v === null || v === undefined); };
      var item = (none(p.itemCount) ? '未获取到' : (p.itemCount + ' 个')) + (p.itemName ? ('（' + p.itemName + '）') : '');
      var stamina = (none(p.stamina) ? '未获取到' : String(p.stamina)) + (none(p.energyCost) ? '' : (' / 消耗 ' + p.energyCost));
      var boss = p.bossReady ? '在位' : (p.isHaveBoss === true ? '在位（位置未确认）' : (p.isHaveBoss === false ? '不在位' : '未知'));
      var phaseZh = SUMMON_PHASE_ZH[String(p.phase || 'IDLE')] || '待机';
      var stopZh = SUMMON_STOP_ZH[String(st.stopReason || '')] || '';
      return {
        target: target, item: item, stamina: stamina, boss: boss,
        phase: phaseZh + (stopZh ? ('（' + stopZh + '）') : ''),
        rows: ['目标英雄：' + target, '召唤道具：' + item, '体力：' + stamina, '首领：' + boss]
      };
    }

    // 面板用状态快照：运行态 + 门禁 + 提示 + 只读探针（不发包）
    function summonRallyStatusOf() {
      var ss = summonRallySession();
      var st = summonRallyState();
      var blk = { disabled: false, hint: '' };
      try { blk = summonRallyBlockOf(); } catch (eB) { blk = { disabled: false, hint: '' }; }
      var p = summonRallyProbe('status', true);
      return {
        running: !!ss.running, startedAt: ss.startedAt || 0, tickCount: ss.tickCount || 0,
        hint: String(ss.lastHint || ''), block: blk, phase: st.phase,
        stopReason: String(st.stopReason || ''), probe: p
      };
    }

    // ── 10. 发起集结（CgArmySetout：setoutType=90 / nodeType=32 / timeMetaId='-1' / 只用 1 个预设）──
    function summonLaunchSendOf(st, tgt, pos, preset, heroIds, plan, cfg, now) {
      var out = { sent: false, msgType: null, setoutType: null, nodeType: null, error: '', via: '',
        timeMetaId: '', timeMetaVia: '', rallyTimeRaw: '', configIds: [] };
      var armyType = summonSevenArmyTypeOf();
      // nodeType 优先用网格 occupyData 读到的真实值，枚举只作兜底。
      var nodeType = summonSevenNodeTypeOf();
      try {
        if (typeof pos.nodeTypeNum === 'number' && isFinite(pos.nodeTypeNum)) nodeType = pos.nodeTypeNum;
      } catch (eNt) { /* 枚举兜底 */ }
      out.setoutType = armyType;
      out.nodeType = nodeType;
      try {
        var sg = protoSg();
        var pkt = (sg && sg.CgArmySetout) ? new sg.CgArmySetout() : null;
        var msgType = summonProtoMsgTypeOf('CgArmySetout');
        var mm = null;
        try { mm = protoMsgMgr(); } catch (e0) { mm = null; }
        var timeMeta = (pos && pos.timeMetaId !== undefined && pos.timeMetaId !== null) ? String(pos.timeMetaId).trim() : '';
        if (!pkt) out.error = 'packet-construct-failed';
        else if (msgType === null) out.error = 'msg-type-missing';
        else if (!mm || typeof mm.sendMsg !== 'function') out.error = 'no-msg-mgr';
        else if (timeMeta === '') out.error = 'time-meta-unresolved';
        else {
          pkt.setoutType = armyType;
          pkt.nodeType = nodeType;
          pkt.x = pos.x;
          pkt.y = pos.y;
          pkt.timeMetaId = timeMeta;
          pkt.heroes = heroIds.slice();
          pkt.soldiers = plan.sendMap;
          pkt.isTrusteeship = false;
          pkt.enableRallyRecommend = false;
          try { pkt.hideInfo = 0; } catch (eHi) { /* 字段缺就跳过 */ }
          try {
            var ccI = (summonLogicWin() && summonLogicWin().cc) ? summonLogicWin().cc.Int64 : null;
            if (ccI) pkt.rallyId = new ccI(0);
          } catch (eRid) { warnSwallowed('52e-session-summon-rally/summonLaunchSendOf', eRid); }
          try { pkt.serverType = protoServerTypeOf(); } catch (eSrv) { /* 读不到就不带 */ }
          mm.sendMsg(pkt, msgType);
          out.sent = true;
          out.msgType = msgType;
          out.via = 'MsgMgr.sendMsg(CgArmySetout)';
          out.timeMetaId = timeMeta;
          out.timeMetaVia = String(pos.timeMetaVia || '');
          out.rallyTimeRaw = String(pos.rallyTimeRaw || '');
          out.configIds = (pos.configIds || []).slice();
        }
      } catch (e1) { out.error = truncText(errMsgOf(e1), 80); }
      return out;
    }

    // WAIT_SETOUT：队列已用数 +1 / 该点出现集结 / 预设武将转在出征 —— 任一成立即确认。
    // 连续 3 次无变化（或窗口过期）→ 记 launch-result ok:false：网格空 → target-gone，否则 unaccepted 退避重试。
    function summonSetoutConfirmOf(out, st, tgt, pos, cfg, now) {
      out.phase = st.phase;
      var q = null;
      try { q = rallyMarchQueueOf(); } catch (eQ) { q = null; }
      var usedNow = (q && typeof q.rawUsed === 'number') ? q.rawUsed : ((q && typeof q.used === 'number') ? q.used : null);
      var before = (typeof st.queueUsedBefore === 'number') ? st.queueUsedBefore : null;
      var queueUp = (usedNow !== null && before !== null && usedNow > before);
      var rallySeen = (summonBossRallyExistsOf(pos) === true);
      var busyNow = false;
      try {
        var heroIds = st.target && Array.isArray(st.target.heroIds) ? st.target.heroIds : [];
        var b = (heroIds.length > 0) ? normalPresetHeroBusyOf(heroIds) : null;
        busyNow = !!(b && b.busy);
      } catch (eB) { busyNow = false; }
      if (queueUp || rallySeen || busyNow) {
        st.phase = 'RALLY_ACTIVE';
        st.setoutNoChange = 0;
        st.lastResult = { ok: true, queueUsedBefore: before, queueUsedNow: usedNow, rallySeen: rallySeen, heroesBusy: busyNow, at: now };
        out.phase = st.phase;
        out.skip = '';
        out.sent = true;
        summonLaunchResultLog(true, {
          queueUsedBefore: before, queueUsedNow: usedNow, rallySeen: rallySeen, heroesBusy: busyNow,
          x: pos.x, y: pos.y, waitedMs: Math.max(0, now - (st.lastSendAt || now))
        });
        return out;
      }
      st.setoutNoChange = (st.setoutNoChange || 0) + 1;
      var noChangeNow = st.setoutNoChange;
      // 以完整等待窗为准：服务端广播/队列刷新可能晚于 2 拍（真机曾 9s 误判 unaccepted）。
      if (now < (st.waitUntil || 0)) {
        out.skip = 'awaiting-confirm';
        return out;
      }
      var nodeNow = summonVerifyBossNodeOf(pos, tgt);
      var reason = nodeNow.ok ? 'unaccepted' : 'server-rejected:target-gone';
      st.phase = 'COOLDOWN';
      st.backoffUntil = now + cfg.launchCooldownMs;
      st.lastResult = { ok: false, reason: reason, preSendVerifyVia: nodeNow.via, at: now };
      st.setoutNoChange = 0;
      out.phase = st.phase;
      out.skip = reason;
      summonLaunchResultLog(false, {
        reason: reason, preSendVerifyVia: nodeNow.via, noChange: noChangeNow,
        queueUsedBefore: before, queueUsedNow: usedNow, x: pos.x, y: pos.y
      });
      return out;
    }

    function summonLaunchMaybeOf(out, st, tgt, boss, cfg, now) {
      var pos = { x: boss.pos.x, y: boss.pos.y, valid: true, nodeTypeNum: boss.node.nodeTypeNum,
        timeMetaId: boss.node.timeMetaId || '', timeMetaVia: boss.node.timeMetaVia || '',
        rallyTimeRaw: boss.node.rallyTimeRaw || '', configIds: (boss.node.configIds || []).slice() };
      // 已有集结 → 不重复发起
      if (summonBossRallyExistsOf(pos) === true) {
        st.phase = 'RALLY_ACTIVE';
        out.phase = st.phase;
        out.skip = 'boss-rally-exists';
        summonSkipLog('boss-rally-exists', { x: pos.x, y: pos.y, bossId: tgt.bossId });
        return out;
      }
      var q = null;
      try { q = rallyMarchQueueOf(); } catch (eQ) { q = null; }
      if (q && typeof q.remain === 'number' && q.remain <= 0) {
        st.phase = 'COOLDOWN';
        st.backoffUntil = now + cfg.launchCooldownMs;
        out.phase = st.phase;
        out.skip = 'march-queue-full';
        summonSkipLog('march-queue-full', { used: q.used, limit: q.limit, remain: q.remain });
        return out;
      }
      var presetKey = String(cfg.presetKey || '');
      out.presetKey = presetKey;
      var preset = summonPresetOf(presetKey);
      if (!preset) {
        st.phase = 'COOLDOWN';
        out.phase = st.phase;
        out.skip = (presetKey === '') ? 'preset-not-selected' : 'preset-missing';
        summonSkipLog(out.skip, { presetKey: presetKey });
        return out;
      }
      var heroIds = summonPresetHeroIdsOf(preset);
      // 孙策集结队伍允许不上武将：heroes 按预设原样传（0–3 名都发），不再因武将数量拦截。
      var plan = null;
      try { plan = rallySoldierPlanOf(preset, null); } catch (ePlan) { plan = null; }
      if (!plan || !(plan.sendTotal > 0)) {
        st.phase = 'COOLDOWN';
        out.phase = st.phase;
        out.skip = 'soldiers-empty';
        summonSkipLog('soldiers-empty', { presetKey: presetKey, soldiers: plan ? plan.sendTotal : null });
        return out;
      }
      var busy = null;
      try { busy = normalPresetHeroBusyOf(heroIds); } catch (eBusy) { busy = null; }
      if (busy && busy.busy) {
        st.phase = 'COOLDOWN';
        st.backoffUntil = now + cfg.launchCooldownMs;
        out.phase = st.phase;
        out.skip = 'preset-heroes-busy';
        summonSkipLog('preset-heroes-busy', {
          presetKey: presetKey, heroCount: heroIds.length,
          heroBusyCount: busy.heroBusyCount || 0, heroMissingCount: busy.heroMissingCount || 0, via: String(busy.via || '')
        });
        return out;
      }
      if ((now - (st.lastLaunchAt || 0)) < cfg.launchCooldownMs) {
        out.phase = st.phase;
        out.skip = 'cooldown';
        return out;
      }
      st.inFlight = true;
      var sendRes = null;
      try {
        sendRes = summonLaunchSendOf(st, tgt, pos, preset, heroIds, plan, cfg, now);
      } catch (eS) {
        sendRes = { sent: false, msgType: null, error: truncText(errMsgOf(eS), 80) };
      }
      st.inFlight = false;
      out.tried = true;
      out.sent = !!(sendRes && sendRes.sent);
      out.sentKind = 'launch';
      out.msgType = sendRes ? sendRes.msgType : null;
      out.sendVia = sendRes ? String(sendRes.via || '') : '';
      out.setoutType = sendRes ? sendRes.setoutType : null;
      out.nodeType = sendRes ? sendRes.nodeType : null;
      out.timeMetaId = sendRes ? String(sendRes.timeMetaId || '') : String(pos.timeMetaId || '');
      out.timeMetaVia = sendRes ? String(sendRes.timeMetaVia || '') : '';
      out.rallyTimeRaw = sendRes ? String(sendRes.rallyTimeRaw || '') : '';
      out.configIds = sendRes ? (sendRes.configIds || []).slice() : (pos.configIds || []).slice();
      out.heroCount = heroIds.length;
      out.soldierTotal = plan.sendTotal;
      if (!out.sent) {
        st.phase = 'COOLDOWN';
        st.backoffUntil = now + cfg.launchCooldownMs;
        out.phase = st.phase;
        var sendErr = sendRes ? String(sendRes.error || '') : 'error';
        out.skip = (sendErr === 'time-meta-unresolved') ? 'time-meta-unresolved' : 'launch-send-failed';
        summonSkipLog(out.skip, {
          error: sendErr, setoutType: out.setoutType, nodeType: out.nodeType,
          x: pos.x, y: pos.y, bossId: tgt.bossId,
          timeMetaId: pos.timeMetaId || '', timeMetaVia: pos.timeMetaVia || '',
          rallyTimeRaw: pos.rallyTimeRaw || '', configIds: (pos.configIds || []).slice(),
          nodeVia: boss && boss.node ? String(boss.node.via || '') : '',
          nodeMetaId: boss && boss.node ? String(boss.node.metaId || '') : ''
        });
        return out;
      }
      st.lastSendAt = now;
      st.lastLaunchAt = now;
      st.launchSends = (st.launchSends || 0) + 1;
      st.phase = 'WAIT_SETOUT';
      st.waitUntil = now + SUMMON_SETOUT_CONFIRM_MS;
      st.setoutNoChange = 0;
      st.queueUsedBefore = (q && typeof q.rawUsed === 'number') ? q.rawUsed : ((q && typeof q.used === 'number') ? q.used : null);
      st.target = { bossId: tgt.bossId, heroName: tgt.heroName || tgt.bossName, heroIds: heroIds.slice(), presetKey: presetKey };
      out.phase = st.phase;
      out.skip = '';
      summonPersistSave({
        dayKey: localDateKey(now), bossId: tgt.bossId, summonItem: tgt.summonItem,
        phase: st.phase, summonedAt: st.lastSummonAt || 0, waitUntil: st.waitUntil,
        launchedAt: now, sends: st.sends || 0
      });
      Logger.info('summon-rally/send', 'summon launch sent', {
        kind: 'launch', bossId: tgt.bossId, x: pos.x, y: pos.y,
        setoutType: out.setoutType, nodeType: out.nodeType, timeMetaId: pos.timeMetaId || '',
        msgType: out.msgType, heroCount: heroIds.length, soldierTotal: plan.sendTotal,
        presetKey: presetKey, heroIdsMasked: heroIds.map(function (x) { return protoMaskId(x); })
      });
      return out;
    }

    // ── 11. 状态机主入口（调度器 'rally.summon-rally' 每拍调一次）──
    function summonRallySendMaybe(rcfg, sendCtx) {
      var st = summonRallyState();
      var out = {
        tried: false, sent: false, sentKind: '', phase: st.phase, skip: '', skipReason: '',
        readOnly: false, stopped: false, stopReason: st.stopReason || '',
        bossId: '', heroName: '', summonItem: '', itemCount: null, presetKey: '',
        x: null, y: null, at: Date.now(), src: String((sendCtx && sendCtx.source) || '')
      };
      var now = out.at;
      // 进入本拍时的 phase：区分「页面上第一次判断」（可能刚从持久化恢复）与「进度内重试」。
      var entryPhase = st.phase;
      var prof = profile();
      var ss = summonRallySession();
      // 运行前提：总览页那张卡上的「开始」按钮（独立运行态，没有启用开关）
      if (!ss.running) { out.skip = 'not-running'; return out; }
      if (st.inFlight) { out.skip = 'in-flight'; return out; }
      // 守卫：锁定 / 无档案 / 总开关关闭 → 自动停止（写 hint）
      if (summonRallyEnforceGuards('tick') !== '') { out.skip = 'guard-stopped'; return out; }
      // 页面隐藏：一包都不发，也不动状态（回来接着走）
      if (document.hidden) { out.skip = 'gui-gate'; return out; }
      ss.tickCount = (ss.tickCount || 0) + 1;
      if (now < (st.backoffUntil || 0)) { out.skip = 'cooldown'; return out; }

      var cfg = (rcfg && typeof rcfg === 'object' && rcfg.summonRally) ? rcfg.summonRally : summonRallyCfgOf(prof);
      var tgt = summonTargetOf(cfg);
      out.bossId = tgt.bossId;
      out.heroName = tgt.heroName || tgt.bossName;
      out.summonItem = tgt.summonItem;
      out.presetKey = String(cfg.presetKey || '');
      if (!tgt.ok) {
        // 没选目标 / 配置读不到：不发，不硬停（等设置页选好或配置可读）
        out.skip = tgt.skip || 'no-target-config';
        if (tgt.skip !== 'target-not-selected') summonSkipLog(out.skip, { targetBossId: String(cfg.targetBossId || ''), rows: tgt.rows, via: tgt.via });
        return out;
      }
      // 注意：这里**不**用「当日英雄集结次数」（rallyDaily*，非吕布 50 次奖励上限）预拦。
      // 那 50 次统计的是「每日参与/加入英雄集结奖励次数」，不是召唤令 / 发起集结的次数上限；
      // 次数满 50 时照样应该尝试召唤与发起，由服务端判定是否拒绝（拒绝会落到下面的退避/冷却）。
      var boss = summonBossReadyOf(tgt);
      out.x = boss.pos.valid ? boss.pos.x : null;
      out.y = boss.pos.valid ? boss.pos.y : null;
      st.target = { bossId: tgt.bossId, heroName: out.heroName, summonItem: tgt.summonItem, heroIds: (st.target && st.target.heroIds) || [], presetKey: out.presetKey };

      // ── 集结进行中：等 Boss 消失 ──
      if (st.phase === 'RALLY_ACTIVE') {
        if (boss.ready) { out.phase = st.phase; out.skip = 'rally-active'; return out; }
        st.phase = 'COOLDOWN';
        st.backoffUntil = now + cfg.itemPollMs;
        out.phase = st.phase;
        out.skip = 'target-gone';
        Logger.info('summon-rally/target-gone', 'boss gone', { x: out.x, y: out.y, gridVia: boss.node.via });
        return out;
      }
      // ── Boss 在位 + 网格复核通过 → 发起集结 ──
      if (boss.ready) {
        if (st.phase === 'WAIT_SETOUT') {
          // 等待窗内继续确认；窗口过期也走 confirm 落 ok:false 再进冷却（不能直接回 BOSS_READY 重发）。
          return summonSetoutConfirmOf(out, st, tgt, { x: out.x, y: out.y, valid: true, nodeTypeNum: boss.node.nodeTypeNum }, cfg, now);
        }
        st.phase = 'BOSS_READY';
        out.phase = st.phase;
        return summonLaunchMaybeOf(out, st, tgt, boss, cfg, now);
      }
      // ── 在位但网格读不到：不猜消失，也不发集结 ──
      if (boss.unverified) {
        st.phase = 'WAIT_BOSS';
        out.phase = st.phase;
        out.skip = 'boss-unverified';
        summonSkipLog('boss-unverified', {
          x: out.x, y: out.y, gridVia: boss.node.via, hits: boss.node.hits,
          nodeTypeNum: boss.node.nodeTypeNum, nodeMetaId: boss.node.metaId
        });
        return out;
      }
      // ── Boss 不在位 → 该召唤了 ──
      // 等 Boss 窗口（上一拍刚发过召唤）：期间不重发；超时只重发 1 次，再失败进冷却。
      // 只有「真的发过召唤、带等待窗」的 WAIT_BOSS 才计重试（网格读不到时的 WAIT_BOSS 没有等待窗）
      var wasWait = (st.phase === 'WAIT_BOSS' && (st.waitUntil || 0) > 0);
      if (wasWait) {
        if (now < (st.waitUntil || 0)) { out.phase = st.phase; out.skip = 'waiting-boss'; return out; }
        st.retry = (st.retry || 0) + 1;
        if (st.retry > SUMMON_BOSS_WAIT_RETRY_MAX) {
          st.phase = 'COOLDOWN';
          st.backoffUntil = now + SUMMON_BACKOFF_MS;
          st.retry = 0;
          out.phase = st.phase;
          out.skip = 'boss-not-appeared';
          Logger.info('summon-rally/wait', 'summon boss did not appear', {
            isHaveBoss: boss.pos.isHaveBoss, gridVia: boss.node.via,
            waitedMs: Math.max(0, now - (st.lastSummonAt || now)), sends: st.sends || 0
          });
          return out;
        }
      }
      st.phase = 'NEED_SUMMON';
      out.phase = st.phase;
      // ── 硬停 1：召唤道具库存为 0 ──
      var stock = summonItemStockOf(tgt.summonItem);
      out.itemCount = stock.count;
      if (stock.count !== null && stock.count <= 0) {
        summonHardStopOf(st, 'item-empty', {
          summonItem: tgt.summonItem, itemName: tgt.itemName, count: stock.count,
          itemVia: stock.via, bossId: tgt.bossId, heroName: out.heroName
        });
        out.phase = st.phase; out.stopped = true; out.stopReason = st.stopReason; out.skip = 'stopped';
        return out;
      }
      if (stock.count === null) {
        // 库存读不到：保守不发，也不硬停
        out.skip = 'item-unknown';
        summonSkipLog('item-unknown', { summonItem: tgt.summonItem, itemVia: stock.via });
        return out;
      }
      // ── 硬停 2：体力不足 ──
      var stm = summonStaminaOf(tgt);
      out.stamina = stm.value;
      out.staminaCost = stm.cost;
      if (stm.enough === false) {
        summonHardStopOf(st, 'stamina-insufficient', {
          stamina: stm.value, cost: stm.cost, costVia: stm.costVia, staminaVia: stm.via,
          summonItem: tgt.summonItem, bossId: tgt.bossId
        });
        out.phase = st.phase; out.stopped = true; out.stopReason = st.stopReason; out.skip = 'stopped';
        return out;
      }
      if (stm.enough === null) {
        // 消耗或体力读不到：保守不发，不硬停
        out.skip = 'stamina-unknown';
        summonSkipLog('stamina-unknown', {
          stamina: stm.value, staminaVia: stm.via, cost: stm.cost, costVia: stm.costVia
        });
        return out;
      }
      // ── 重启防重复：只在「本次会话的第一拍」（进入时 phase 还是 IDLE）认持久化记录，
      //    同一 dayKey + bossId 的等待窗内不重发召唤；进度内的重发由上面的等待窗/重试管。
      var dayKey = localDateKey(now);
      var rec = (entryPhase === 'IDLE') ? summonPersistLoad() : null;
      if (rec && String(rec.dayKey || '') === dayKey && String(rec.bossId || '') === tgt.bossId
        && String(rec.phase || '') === 'WAIT_BOSS' && Number(rec.waitUntil || 0) > now) {
        st.phase = 'WAIT_BOSS';
        st.waitUntil = Number(rec.waitUntil || 0);
        out.phase = st.phase;
        out.skip = 'summon-already-today';
        summonSkipLog('summon-already-today', {
          dayKey: dayKey, bossId: tgt.bossId, waitMs: Number(rec.waitUntil || 0) - now
        });
        return out;
      }
      // ── 发召唤包 ──
      st.inFlight = true;
      var sendRes = null;
      try { sendRes = summonSendSummonPkt(tgt.summonItem); } catch (eS) {
        sendRes = { sent: false, via: '', msgType: null, error: truncText(errMsgOf(eS), 80) };
      }
      st.inFlight = false;
      out.tried = true;
      out.sent = !!(sendRes && sendRes.sent);
      out.sentKind = 'summon';
      out.msgType = sendRes ? sendRes.msgType : null;
      out.sendVia = sendRes ? String(sendRes.via || '') : '';
      st.lastSendAt = now;
      if (!out.sent) {
        st.phase = 'COOLDOWN';
        st.backoffUntil = now + cfg.itemPollMs;
        out.phase = st.phase;
        out.skip = 'summon-send-failed';
        summonSkipLog('summon-send-failed', {
          error: sendRes ? String(sendRes.error || '') : 'error',
          via: out.sendVia, msgType: out.msgType, summonItem: tgt.summonItem
        });
        return out;
      }
      st.lastSummonAt = now;
      st.sends = (st.sends || 0) + 1;
      st.phase = 'WAIT_BOSS';
      st.waitUntil = now + cfg.bossWaitMs;
      out.phase = st.phase;
      out.skip = '';
      summonPersistSave({
        dayKey: dayKey, bossId: tgt.bossId, summonItem: tgt.summonItem,
        phase: st.phase, summonedAt: now, waitUntil: st.waitUntil, sends: st.sends
      });
      Logger.info('summon-rally/send', 'summon packet sent', {
        kind: 'summon', bossId: tgt.bossId, heroName: out.heroName,
        summonItem: tgt.summonItem, itemName: tgt.itemName, itemCount: stock.count,
        msgType: out.msgType, via: out.sendVia, retries: st.retry || 0,
        waitMs: cfg.bossWaitMs, sends: st.sends
      });
      return out;
    }

    // 导出面（53-session-launch-sweep 的 SearchSession 导出只挂两行：SummonProto / SummonRally）
    var SummonRally = {
      session: summonRallySession,
      start: summonRallyStart, stop: summonRallyStop, toggle: summonRallyToggle,
      isRunning: summonRallyIsRunning, enforceGuards: summonRallyEnforceGuards,
      blockOf: summonRallyBlockOf,
      statusOf: summonRallyStatusOf, statusTexts: summonStatusTextsOf,
      probe: summonRallyProbe, maybe: summonRallySendMaybe,
      state: summonRallyState, reset: summonRallyReset,
      cfgOf: summonRallyCfgOf, targetOf: summonTargetOf, rows: summonTargetRows,
      TASK_ID: SUMMON_TASK_ID
    };
