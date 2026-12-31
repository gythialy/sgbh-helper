  // 总览页末尾两张卡：一键采集（quick-gather，动作类）与网络延时（只读）。
  // 纯逻辑分别在 18-quick-gather.js / 16-net-latency.js；这里只做 DOM 与控件读写。
  // _uk / elc / el / TW / swRowOf / fieldRow 与 enableRowIn 一样由 65-ui-config-io.js 在同一闭包
  // 顶层声明并赋值（65 先执行），这里不再重复声明（重复 var 会被 ESLint 报 no-redeclare）。

  var _overviewCards = null;

  function buildQuickGatherCard(parent, deps) {
    var d = deps || {};
    var saveCfg = (typeof d.save === 'function') ? d.save : function () { };
    var card = parent;
    var qgHead = d.head || null;
    if (!qgHead) card.appendChild(elc('div', TW.cardT, '一键采集'));

    var qg = function () { return (runtime.config && runtime.config.quickGather) || {}; };
    // 卡片不再有启用开关与确认块（用户明确不需要）——
    // 控件顺序固定：标题「一键采集」→ 资源等级行 → 只要未开采 → 动作行 -toggle → -state。
    var lvlRow = elc('div', 'flex flex-wrap items-center gap-2 my-1', '');
    var qgLab = elc('span', TW.meta + ' flex-none whitespace-nowrap', '资源等级');
    qgLab.style.width = '80px';
    lvlRow.appendChild(qgLab);
    var lvlRange = document.createElement('input');
    lvlRange.type = 'range'; lvlRange.min = '1'; lvlRange.max = '1'; lvlRange.step = '1';
    lvlRange.className = 'flex-1 min-w-0 accent-sky-400';
    lvlRange.setAttribute('data-sgbh-quick-gather-level', '1');
    var lvlVal = elc('span', TW.meta + ' flex-none whitespace-nowrap', 'Lv1');
    lvlVal.style.width = '96px';
    lvlVal.style.textAlign = 'right';
    lvlVal.setAttribute('data-sgbh-quick-gather-level-value', '1');
    lvlRow.appendChild(lvlRange); lvlRow.appendChild(lvlVal);
    card.appendChild(lvlRow);
    lvlRange.addEventListener('input', function () { lvlVal.textContent = 'Lv' + String(lvlRange.value); });
    lvlRange.addEventListener('change', function () {
      var v = parseInt(lvlRange.value, 10);
      if (!isFinite(v) || v < 1) v = 1;
      var mx = parseInt(lvlRange.max, 10);
      if (isFinite(mx) && mx > 0 && v > mx) v = mx;
      runtime.config.quickGather.resLevel = v;
      lvlRange.value = String(v);
      lvlVal.textContent = 'Lv' + String(v);
      saveCfg();
      Logger.info('config/change', 'quick gather level changed', { level: v });
    });

    var unmRow = elc('div', 'flex flex-wrap items-center gap-3 my-1', '');
    var unmChk = document.createElement('input');
    unmChk.type = 'checkbox';
    unmChk.setAttribute('data-sgbh-quick-gather-unmined', '1');
    var unmLab = elc('label', TW.chk + ' my-0', '只要未开采');
    unmLab.appendChild(unmChk);
    unmRow.appendChild(unmLab);
    card.appendChild(unmRow);
    unmChk.addEventListener('change', function () {
      runtime.config.quickGather.unMinedOnly = !!unmChk.checked;
      saveCfg();
    });

    var toggleBtn = elc('button', TW.btnP, '开始'); toggleBtn.type = 'button';
    toggleBtn.setAttribute('data-sgbh-quick-gather-toggle', '1');
    if (qgHead) qgHead.appendChild(toggleBtn);
    else card.appendChild(toggleBtn);
    var stateEl = elc('div', TW.meta, ''); stateEl.setAttribute('data-sgbh-quick-gather-state', '1');
    card.appendChild(stateEl);

    var running = false;
    function refreshQg() {
      var c = qg();
      unmChk.checked = c.unMinedOnly !== false;
      // R-21-9：等级上限只接受 QuickGather.levelLimitOf() 读到的值（官方 7 / K 服 8 / K 服 season≥3 → 9）。
      var lim = null;
      try { lim = QuickGather.levelLimitOf(); } catch (eLimQg) { lim = null; }
      // 等级上限读不到时按官方默认 7 兜底：滑块恒可用（不再有 max=1 / 禁用分支，见 feature-spec QG-LEVEL）。
      var mxReal = (lim && typeof lim.max === 'number' && isFinite(lim.max) && lim.max > 0) ? Math.floor(lim.max) : 7;
      lvlRange.max = String(mxReal);
      var lv = (typeof c.resLevel === 'number' && c.resLevel > 0) ? Math.floor(c.resLevel) : 1;
      var mxKnown = !(lim && lim.via === 'official-default7');
      var lvShow = lv;
      if (lvShow > mxReal) { lvShow = mxReal; if (mxKnown) c.resLevel = lvShow; }
      if (lvShow < 1) lvShow = 1;
      lvlRange.value = String(lvShow); lvlVal.textContent = 'Lv' + String(lvShow);
      var locked = !!runtime.locked;
      var protoMiss = qgProtoMissingOf();
      // 门禁只有两条：锁定 / 协议缺失（不再有「启用开关」这一层）。
      toggleBtn.disabled = locked || protoMiss !== '';
      if (locked) toggleBtn.title = '已锁定，无法采集';
      else if (protoMiss !== '') toggleBtn.title = '游戏功能暂未就绪，无法采集';
      else toggleBtn.title = '';
      var qState = {};
      try { qState = QuickGather.state() || {}; } catch (eSt0) { qState = {}; }
      running = qState.active === true;
      toggleBtn.textContent = running ? '停止' : '开始';
      // 锁定态逐字固定；其余一律按 QuickGather.stateText()（空闲/阶段/错误终态同一套复合模板）。
      stateEl.textContent = locked ? '已锁定 · 仅可查看' : QuickGather.stateText();
    }
    // 逐项核对一键采集依赖的协议/枚举，返回缺失项（逗号分隔）；空串表示齐全。
    function qgProtoMissingOf() {
      var miss = [];
      try {
        var win = runtime.discovered && runtime.discovered.logicWin;
        var sg = win ? win.sg : null;
        if (!sg || typeof sg.CgMapSearch !== 'function') miss.push('CgMapSearch');
        if (!sg || typeof sg.CgArmySetout !== 'function') miss.push('CgArmySetout');
        if (!sg || !sg.PsSearchType || sg.PsSearchType.New_Res === undefined) miss.push('PsSearchType.New_Res');
        if (!sg || !sg.PsArmyType || sg.PsArmyType.GATHER_NEW_RES === undefined) miss.push('PsArmyType.GATHER_NEW_RES');
        if (!sg || !sg.PsMapNodeType || sg.PsMapNodeType.NEW_RES === undefined) miss.push('PsMapNodeType.NEW_RES');
      } catch (e0) { miss.push('probe-error'); }
      return miss.join(',');
    }
    function qgEnumOf(enumName, key) {
      try {
        var sg = (runtime.discovered && runtime.discovered.logicWin) ? runtime.discovered.logicWin.sg : null;
        var en = sg ? sg[enumName] : null;
        if (en && en[key] !== undefined && en[key] !== null) {
          var n = Number(en[key]);
          if (isFinite(n)) return n;
        }
      } catch (e0) { warnSwallowed('66-ui-overview-cards/qgEnumOf', e0); }
      var fb = { PsSearchType: { New_Res: 5 }, PsArmyType: { GATHER_NEW_RES: 35 }, PsMapNodeType: { NEW_RES: 15 } };
      return (fb[enumName] && fb[enumName][key] !== undefined) ? fb[enumName][key] : null;
    }
    // 官方的 armyDatas（MapArmyManager）与行军队列每 tick 都会变，必须现读，不能在开跑时快照。
    function qgArmyDatasNow() {
      try {
        var winA = logicWinOf();
        var ccA = winA && winA.cc ? winA.cc : null;
        var mma = ccA && ccA.MapArmyManager ? (ccA.MapArmyManager.instance || ccA.MapArmyManager.Instance || ccA.MapArmyManager) : null;
        var ad = mma ? (mma.armyDatas || mma._armyDatas) : null;
        if (ad && typeof ad.forEach === 'function') { var outA = []; ad.forEach(function (v) { outA.push(v); }); return outA; }
        if (Array.isArray(ad)) return ad.slice();
      } catch (eArr) { warnSwallowed('66-ui-overview-cards/qgArmyDatasNow', eArr); }
      return [];
    }
    function qgQueueNow() {
      try { return SearchSession._rallyMarchQueueOf(); } catch (eQ) { return null; }
    }
    function qgDeps() {
      return {
        queue: qgQueueNow(),
        queueOf: qgQueueNow,
        armyDatas: qgArmyDatasNow(),
        armyDatasOf: qgArmyDatasNow,
        // 官方：jumpToMapPos(x, y, .2, cb, true, ['UILevelHUD','UiMapSearch'])
        jumpToPos: function (x, y, cb) {
          try {
            if (typeof mapJumpToGridTop !== 'function') return false;
            var ok = mapJumpToGridTop(x, y);
            if (!ok) return false;
            var pr = (typeof mapJumpLastPromiseTop === 'function') ? mapJumpLastPromiseTop() : null;
            var done = function () { try { if (typeof cb === 'function') cb(); } catch (eCb0) { } };
            if (pr && typeof pr.then === 'function') { pr.then(done, done); return true; }
            done();
            return true;
          } catch (eJ) { return false; }
        },
        soldierTotal: function () {
          try {
            var src = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._availSoldierSourceOf === 'function') ? SearchSession._availSoldierSourceOf() : null;
            var m = src ? src.map : null;
            var tot = 0;
            function addV(v) { tot += Number(v && typeof v === 'object' ? (v.count !== undefined ? v.count : v) : v) || 0; }
            if (m && typeof m === 'object') {
              if (typeof m.forEach === 'function' && typeof m.get === 'function') m.forEach(function (v) { addV(v); });
              else Object.keys(m).forEach(function (k) { addV(m[k]); });
            }
            return tot;
          } catch (eSt) { return 0; }
        },
        protoOk: function () { return qgProtoMissingOf() === ''; },
        protoMissing: function () { return qgProtoMissingOf(); },
        sendSearch: function (res, level, unMined) {
          try {
            // 与山贼营寨同一套 CgMapSearch：走营寨搜索通道，回包由同一条链分派。
            if (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto._quickSearchOf === 'function') {
              var qr = MobCampProto._quickSearchOf('res', level, 'quick-gather', res, unMined);
              // seq 必须带回去：事件入口的归属核验要拿它去对 pending 归属（阻塞-1），
              // 丢了 seq 就只剩 nodeType 一层校验。
              return (qr && qr.ok) ? { ok: true, seq: (qr.seq || 0) } : { ok: false, err: (qr && (qr.skipped || qr.err)) || 'send-failed' };
            }
            return { ok: false, err: 'no-search-path' };
          } catch (eS) { return { ok: false, err: String(eS && eS.message || eS) }; }
        },
        // GcArmySetout 是广播而不是 ack：不去等它，否则确认超时会把整轮停掉。
        // 若以后能拿到真正的 ack 回调，再改成 awaitSetoutReply: true。
        awaitSetoutReply: false,
        sendSetout: function (target, soldiers, heroes) {
          try {
            var pkt = new runtime.discovered.logicWin.sg.CgArmySetout();
            pkt.setoutType = qgEnumOf('PsArmyType', 'GATHER_NEW_RES');
            pkt.nodeType = qgEnumOf('PsMapNodeType', 'NEW_RES');
            pkt.x = target.x; pkt.y = target.y;
            pkt.heroes = heroes.slice();
            pkt.soldiers = soldiers;
            pkt.isTrusteeship = false;
            try { pkt.serverType = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._mobServerTypeOf === 'function') ? SearchSession._mobServerTypeOf().value : undefined; } catch (eSt2) { }
            var _sendFn = (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto._mobSendPacket === 'function') ? MobCampProto._mobSendPacket : null;
            if (!_sendFn) return { ok: false, err: 'no-send-path' };
            var so = _sendFn(pkt, 'CgArmySetout');
            return (so && so.ok) ? { ok: true } : { ok: false, err: (so && (so.err || so.skipped)) || 'send-failed' };
          } catch (eS2) { return { ok: false, err: String(eS2 && eS2.message || eS2) }; }
        },
        availableSoldiers: function () { try { var src2 = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._availSoldierSourceOf === 'function') ? SearchSession._availSoldierSourceOf() : null; return src2 ? src2.map : null; } catch (eAv) { return null; } },
        cityByLevel: function () {
          try { var r = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._rallyCitySoldiersByLevelOf === 'function') ? SearchSession._rallyCitySoldiersByLevelOf() : null; return r ? (r.byLevel || {}) : {}; } catch (eCb) { return {}; }
        },
        // 城内兵明细（现读）：{soldierMetaId: {lv, count}}，lv 来自每条 SoldierData 自己的 lv/level
        // （官方 getSoldierData(AUTORECOMMEDSETOUT) 的每条就是 {soldierMetaId, count, lv}）。
        // 老数据只有裸数字时才按 lv 0 记；绝不把全部兵压成 0 级。
        citySoldierRows: function () {
          try {
            var src3 = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._availSoldierSourceOf === 'function') ? SearchSession._availSoldierSourceOf() : null;
            var plain3 = {};
            var m3 = src3 ? src3.map : null;
            var take3 = function (k, v) {
              var sv = soldierCntLvTop(v);
              plain3[String(k)] = { lv: sv.lv, count: (sv.cnt === null || !(sv.cnt > 0)) ? 0 : Math.floor(sv.cnt) };
            };
            if (m3 && typeof m3 === 'object') {
              if (isMapLike(m3)) m3.forEach(function (v, k) { take3(k, v); });
              else Object.keys(m3).forEach(function (k) { take3(k, m3[k]); });
            }
            return plain3;
          } catch (eCs) { return {}; }
        },
        capacity: function (target) {
          // 目标格可携带量读不到就返回 null（按可用兵力全带），绝不猜一个数字。
          // 网格读取与 18 的 onQuickGatherMapUpdate 同一条路径（sysExport 的 MapGridContent，
          // cc.MapGridContent 只作兜底）—— 两边读法必须一致，否则「网格读得到、capacity 读不到」。
          try {
            if (!target || typeof target.x !== 'number' || typeof target.y !== 'number') return null;
            var occC = null;
            try { occC = (typeof QuickGather._occupyOf === 'function') ? QuickGather._occupyOf(target.x, target.y) : null; } catch (eOccC) { occC = null; }
            var ci = QuickGather._carryOf(occC);
            return (ci && ci.carry !== null && ci.carry > 0) ? ci.carry : null;
          } catch (eCap) { return null; }
        },
        pickHeroes: function () {
          // 完全按官方逻辑选将（不看预设出征队伍），但排除**已被占用**的武将（本轮已派 + 已在行军）：
          // 官方每派一队后靠回包刷新状态才选下一队，我们不等回包连派，不排除就会反复用同一组，
          // 游戏报「没足够的队伍」。可用不足时与官方一致（返回 1–2 人，0 人 → 18 本地停 E_NO_TEAM）。
          try {
            if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._rallyDefaultHeroesOf === 'function') {
              var excl = null;
              try {
                if (typeof QuickGather !== 'undefined' && QuickGather && typeof QuickGather._heroExcludeIdsOf === 'function') {
                  excl = QuickGather._heroExcludeIdsOf();
                }
              } catch (eEx) { excl = null; }
              var dh = SearchSession._rallyDefaultHeroesOf(excl);
              return (dh && dh.ids) ? dh.ids.slice() : [];
            }
          } catch (eDh) { warnSwallowed('66-ui-overview-cards/pickHeroes', eDh); }
          return [];
        },
        setTimer: function (fn, ms, idOpt) { return Scheduler.after({ id: String(idOpt || 'quickGather.tick'), level: 'L', scenario: 'quickgather', delayMs: Math.max(50, ms || 100), run: fn }); },
        cancelTimer: function (id) { try { Scheduler.remove(id); } catch (eCt) { } }
      };
    }
    toggleBtn.addEventListener('click', function () {
      // 门禁只有锁定与协议缺失两条；一键采集不再有「启用开关」，点击即开始/停止（不写任何 enabled 配置）。
      if (runtime.locked || qgProtoMissingOf() !== '') return;
      if (QuickGather.state().active) {
        QuickGather.stop('', qgDeps());
        running = false;
      } else {
        var depsNow = qgDeps();
        QuickGather.setDeps(depsNow);
        try {
          // mobNotifier 在 MobCampProto 闭包里，走它的导出；取不到再退回 cc.Notifier。
          var nfQg = (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto._mobNotifier === 'function') ? MobCampProto._mobNotifier() : null;
          if (!nfQg) { var winQg = runtime.discovered && runtime.discovered.logicWin; var ccQg = winQg && winQg.cc; nfQg = ccQg && ccQg.Notifier ? ccQg.Notifier : null; }
          QuickGather.bindGameEvents(nfQg);
        } catch (eNfQg) { warnSwallowed('66-ui-overview-cards/addV', eNfQg); }
        QuickGather.start(depsNow);
      }
      refreshQg();
    });

    _overviewCards = _overviewCards || {};
    _overviewCards.refreshQuickGather = refreshQg;
    refreshQg();
    return card;
  }


  // 网络延时压缩成一行，挂在「当前数据」卡栅格下方（满行）；关闭开关时写关闭说明。
  function buildNetLatencyCard(parent) {
    var box = elc('div', TW.meta, '网络延时 暂无');
    box.setAttribute('data-sgbh-net-latency', '1');
    box.style.flex = '1 1 100%';
    parent.appendChild(box);
    var renderNet = function () {
      var cfg = (runtime.config && runtime.config.netLatency) ? runtime.config.netLatency : {};
      if (cfg.showInDebug === false) {
        box.textContent = '网络延时 已关闭（设置 → 网络延时）';
        return;
      }
      var snap = NetLatency.read();
      box.textContent = NetLatency.summaryText ? NetLatency.summaryText(snap) : '网络延时 暂无';
      if (cfg.logChanges === true) {
        var sig = [snap.rttAvgMs, snap.samples, snap.serverTimeAgeMs, snap.confidence].join('|');
        if (sig !== renderNet._sig) {
          renderNet._sig = sig;
          if (Scheduler._throttleLog('net/latency', 30000, function () {
            Logger.info('net/latency', 'net latency changed', {
              rttAvgMs: snap.rttAvgMs, samples: snap.samples, oneWayMs: snap.oneWayMs,
              offsetUncMs: snap.offsetUncMs, serverTimeAgeMs: snap.serverTimeAgeMs,
              confidence: snap.confidence, via: snap.via
            });
          })) { }
        }
      }
    };
    renderNet();
    _overviewCards = _overviewCards || {};
    _overviewCards.refreshNetLatency = renderNet;
    return box;
  }
