    var treasureAutoLastRefreshAt = 0;
    var treasureAutoSkipLoggedAt = 0;
    // 诊断口径（不是门禁）：一条目标是从实时扫描来的（live），还是旧 saved 快照里的
    // （fromSaved/source==='saved'，再分「最近一次实时扫描里还有它 → live-scan」和
    // 「只在快照里 → saved-marked」）。旧实现把 saved-marked 一律判 stale-saved 跳过，
    // 真机日志核实那是误伤：人工标记的 time 条目本来就只存在于快照里（liveCount 13 /
    // savedRestored 16），到点那一拍每 30s 打一条 WARN「skipped: stale saved snapshot」，
    // CgAntiquePitRob 一次都没发出去（整份日志无 auto-action sent / 无 auto-reply）。
    // 现在发不发只由「人工标记 + 到点 + 次数 + 冷却 + 未过期」决定，成功仍只认回包
    // code===0（PD-04），所以「不在最近 live 扫描里」不再构成跳过理由 —— 这里只负责
    // 给 sent 记录标 savedVia，便于日志回溯来源。
    var TREASURE_LIVE_SCAN_TTL_MS = 60000;
    function treasureSavedViaOf(item, idText) {
      if (!item || typeof item !== 'object') return { savedVia: 'live', scanAgeMs: null, liveScanHit: false };
      if (item.fromSaved !== true && String(item.source || '') !== 'saved') {
        return { savedVia: 'live', scanAgeMs: 0, liveScanHit: false };
      }
      var at = Number(runtime.treasureLiveScanAt || 0);
      var ageMs = (at > 0) ? Math.max(0, Date.now() - at) : null;
      if (ageMs !== null && ageMs <= TREASURE_LIVE_SCAN_TTL_MS) {
        var ids = runtime.treasureLiveScanIds || null;
        var idKey = String(idText || item.id || '').trim();
        if (ids && idKey !== '' && ids[idKey] === true) return { savedVia: 'live-scan', scanAgeMs: ageMs, liveScanHit: true };
      }
      return { savedVia: 'saved-marked', scanAgeMs: ageMs, liveScanHit: false };
    }
    // 宝藏自动任务的「场景窗口」模型（按场景排班：只在临期窗口内占高优）：
    //   · 空闲兜底 = treasure.auto-watch（L / 15s，非 urgent）：有标记 pending 就挂着，每 15s 评估一次；
    //   · 临期窗口 = 最近到期 ≤ TREASURE_URGENT_WINDOW_MS 才把 treasure.auto-task 注册成
    //     H + urgent 的一次性任务，delayMs 对齐到 finishTime 那一拍（不是提前 30s 就每秒轮询）；
    //   · 到点/发送/冷却中 → treasure.auto-task 每 1000ms 自续重试（run 内用 Scheduler.after 重排）；
    //   · 退出窗口（不再临期且无到点/冷却）→ 摘掉 auto-task 只留 watch；pending=0 → 两个都摘。
    // 无窗口时系统里不得存在常驻 urgent 宝藏任务（否则每拍都被一个空转的 urgent 占队）。
    var treasureAutoTask = {
      active: false, watching: false, armed: false, startedAt: 0, lastEndAt: 0,
      timer: null, watchTimer: null, reason: '', pending: 0, delayMs: 0, windowMs: 0,
      nearestDueAt: null, dueNow: false, lastRun: null, armedDueAt: 0
    };
    // armed / disarmed 日志降噪：候选刷新 ~0.4s 一次，同一状态每拍重记会刷屏。
    // 签名（到点或未到点 / 最近到期秒 / 待办数）变化必记一条，同签名 30s 内不重复记。
    var treasureAutoLogSig = '';
    var treasureAutoLogAt = 0;
    function treasureAutoTaskLog(msg, sig, payload) {
      var t = Date.now();
      if (sig === treasureAutoLogSig && (t - treasureAutoLogAt) < 30000) return false;
      treasureAutoLogSig = sig;
      treasureAutoLogAt = t;
      Logger.info('treasure/auto-task', msg, payload);
      return true;
    }
    var TREASURE_AUTO_TASK_MS = 1000;        // 到点/冷却期的自续重试间隔
    var TREASURE_AUTO_WATCH_MS = 15000;      // 空闲兜底评估间隔（L）
    var TREASURE_URGENT_WINDOW_MS = 30000;   // 临期窗口：距最近到期 ≤30s 才升 urgent
    // 到点 grace：先对齐下一刻整秒（服务端状态按整秒切换；真机 finishTime+260ms 仍 code:9），
    // 再只加按条目稳定的 10–100ms 抖动（无固定基线，含端点，避免多条目标同毫秒发包，TD-01）。
    var TREASURE_CLAIM_GRACE_JITTER_MIN_MS = 10;
    var TREASURE_CLAIM_GRACE_JITTER_MS = 100;
    function treasureAutoGraceOf(item) {
      var s = String((item && (item.id || item.id64)) || '') + '|' + String(Number(item && item.finishTime) || 0);
      var h = 2166136261;
      for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      var span = TREASURE_CLAIM_GRACE_JITTER_MS - TREASURE_CLAIM_GRACE_JITTER_MIN_MS + 1;
      return TREASURE_CLAIM_GRACE_JITTER_MIN_MS + ((h >>> 0) % span);
    }
    // 服务器时钟不确定度（RTT/2）：只给 fromSaved 快照的到期余量用。
    function treasureAutoOffsetUncMsOf() {
      try {
        var v = Number((NetLatency.read() || {}).offsetUncMs);
        if (isFinite(v) && v > 0) return v;
      } catch (e0) { warnSwallowed('52b/treasureAutoOffsetUncMsOf', e0); }
      return 0;
    }
    var TREASURE_SAVED_GRACE_SLACK_MS = 400;
    function treasureAutoDueAtOf(item) {
      var fin = Number(item && item.finishTime);
      if (!(isFinite(fin) && fin > 0)) return null;
      var secBoundary = Math.ceil(fin / 1000) * 1000;
      var grace = treasureAutoGraceOf(item);
      // fromSaved 快照没有实时状态（靠时钟直发）：把时钟不确定度 RTT/2 并入到期余量，再加一档保险
      // （真机 finishTime 过了 0.5s、dueDelta 16ms 就发仍吃 code 9：服务端切 claim 比整秒晚）。
      if (treasureAutoIsSavedItem(item)) {
        var unc = treasureAutoOffsetUncMsOf();
        if (unc > grace) grace = unc;
        grace += TREASURE_SAVED_GRACE_SLACK_MS;
      }
      return secBoundary + grace;
    }
    function treasureAutoIsSavedItem(item) {
      return !!(item && (item.fromSaved === true || String(item.source || '') === 'saved'));
    }
    // 自己条目按状态自动进入任务列表（不需要人工标记）；盟友/他人需人工标记。
    function treasureAutoBlockedOf(action, id) {
      return !!(runtime.treasureAutoBlocked && id && runtime.treasureAutoBlocked[action + ':' + id]);
    }
    function treasureAutoSelectedOf(item) {
      if (!item || typeof item !== 'object') return false;
      return item.own === true || item.markedRob === true;
    }
    function treasureAutoRawStateOf(item) {
      if (!item || typeof item !== 'object') return '';
      if (item.serverStateKey !== undefined && item.serverStateKey !== null && item.serverStateKey !== '') return String(item.serverStateKey);
      return String(item.stateKey || item.state || '');
    }
    function treasureAutoRecDiagOf(item, nowSrv) {
      var fin = Number(item && item.finishTime);
      var due = treasureAutoDueAtOf(item);
      return {
        rawStateKey: treasureAutoRawStateOf(item),
        serverStateKey: (item && item.serverStateKey !== undefined && item.serverStateKey !== null) ? String(item.serverStateKey) : '',
        stateKey: String((item && (item.stateKey || item.state)) || ''),
        finishDeltaMs: (isFinite(fin) && fin > 0) ? Math.round(nowSrv - fin) : null,
        dueDeltaMs: (due !== null) ? Math.round(nowSrv - due) : null
      };
    }
    function treasureAutoCoolingOf(key, sentAt, retryN, nowLocal) {
      var nextMap = runtime.treasureAutoNextAt;
      var nextAt = nextMap ? Number(nextMap[key]) : 0;
      if (isFinite(nextAt) && nextAt > 0) return nowLocal < nextAt;
      var cooldownMs = Math.min(300000, 30000 * Math.pow(2, Math.max(0, Number(retryN || 0) - 1)));
      return !!(sentAt && (nowLocal - Number(sentAt)) < cooldownMs);
    }
    // 到点仍在 time 的 live 条目：主动刷新盟友藏宝图，等服务器数据变成 claim 再发（真机先发吃 code:9）。
    function treasureAutoRequestDueRefresh(list, nowSrv) {
      var hitId = '';
      for (var i = 0; i < (list || []).length; i++) {
        var it = list[i];
        if (!it || typeof it !== 'object') continue;
        if (!treasureAutoSelectedOf(it) || it.fromChat === true) continue;
        if (treasureAutoRawStateOf(it) !== 'time') continue;
        if (treasureAutoIsSavedItem(it)) continue;
        var fin = Number(it.finishTime);
        if (isFinite(fin) && fin > 0 && nowSrv >= fin) { hitId = String(it.id || it.id64 || ''); break; }
      }
      if (hitId === '') return false;
      var rr = null;
      try {
        if (typeof AntiqueProto !== 'undefined' && AntiqueProto && typeof AntiqueProto.requestAlliancePits === 'function') {
          rr = AntiqueProto.requestAlliancePits('treasure-due');
        }
      } catch (eReq) { warnSwallowed('52b/treasureAutoRequestDueRefresh', eReq); }
      if (logThrottleOk('treasure/auto-action|due-refresh', 3000)) {
        Logger.info('treasure/auto-action', 'treasure due refresh', {
          idMask: protoMaskId(hitId), ok: !!(rr && rr.ok), throttled: !!(rr && rr.throttled),
          rawStateKey: 'time', finishTime: Number((list && list[0] && list[0].finishTime) || 0)
        });
      }
      return true;
    }
    function treasureAutoTaskState() { return treasureAutoTask; }
    function treasureAutoTaskClearTimer() {
      // 摘掉 urgent 的一次性任务（含自续链）：清理/降级/停止共用同一条路，避免留下孤儿任务。
      try { if (Scheduler.has('treasure.auto-task')) Scheduler.remove('treasure.auto-task'); } catch (e0) { warnSwallowed('52b-session-treasure-auto/treasureAutoTaskClearTimer', e0); }
      treasureAutoTask.timer = null;
      treasureAutoTask.armed = false;
      treasureAutoTask.armedDueAt = 0;
    }
    function treasureAutoTaskClearWatch() {
      try { if (Scheduler.has('treasure.auto-watch')) Scheduler.remove('treasure.auto-watch'); } catch (e1) { warnSwallowed('52b-session-treasure-auto/treasureAutoTaskClearWatch', e1); }
      treasureAutoTask.watchTimer = null;
      treasureAutoTask.watching = false;
    }
    // 空闲兜底：任何 pending 期间都挂一条 L / 15s 的评估任务（不占 urgent、不吃预算），
    // 没有 session.map-tick（地图查找未启动）时也靠它把临期窗口拉起来。
    function treasureAutoTaskEnsureWatch() {
      if (treasureAutoTask.watching && Scheduler.has('treasure.auto-watch')) return false;
      treasureAutoTask.watching = true;
      treasureAutoTask.watchTimer = Scheduler.add({
        id: 'treasure.auto-watch', level: 'L', scenario: 'treasure', intervalMs: TREASURE_AUTO_WATCH_MS,
        run: function () {
          if (document.hidden || runtime.locked) return;
          try { treasureAutoTaskEvaluate('watch'); } catch (eW) { warnSwallowed('52b-session-treasure-auto/treasure.auto-watch', eW); }
        }
      });
      return true;
    }
    // 窗口判定：pending 条目里最早的到期时刻 + 是否有「已到点待发」。全部按服务器时钟算
    // （finishTime/rewardTime 在服务器时间轴上），读不到才回退 Date.now()。
    function treasureAutoWindowOf(list) {
      var st = treasureAutoPendingOf(list);
      var nowSrv = treasureNowMsOf();
      var nearest = null;
      var dueNow = false;
      var waiting = 0;
      var retryLocal = null;
      var nowLocalW = Date.now();
      (list || []).forEach(function (item) {
        if (!item || typeof item !== 'object') return;
        if (!treasureAutoSelectedOf(item)) return;
        if (item.fromChat === true) return;
        var passW = null;
        try { passW = treasureStatePass(item, nowSrv); } catch (eW0) { warnSwallowed('52b/treasureStatePass', eW0); passW = null; }
        if (passW && passW.expired) return;
        var actW = (item.own === true) ? 'reward' : (item.ally === true ? 'help' : 'rob');
        if (actW === 'help' && (item.helperSelf === true || item.helpedAny === true)) return;
        if (actW === 'rob' && (item.robberSelf === true || item.helpedAny === true || item.robLimit === true)) return;
        var stK = String(item.stateKey || item.state || '');
        if (stK !== 'time' && stK !== 'claim') return;
        // 窗口一律以「finishTime + grace」为到期时刻（TD-01）：urgent 任务到点后还要等 grace，
        // 提前 1s 醒来也只会被 maybeAutoAct 判 waiting 空转。
        var dueW = treasureAutoDueAtOf(item);
        if (stK === 'time' && dueW === null) return;
        // code 9 重试计划（本地时钟）：未到期不算到点，把 nextAt 计入最近唤醒点。
        var nxW = runtime.treasureAutoNextAt ? Number(runtime.treasureAutoNextAt[actW + ':' + String(item.id || item.id64 || '').trim()] || 0) : 0;
        if (isFinite(nxW) && nxW > nowLocalW) {
          if (retryLocal === null || nxW < retryLocal) retryLocal = nxW;
          waiting++;
          return;
        }
        if (dueW !== null) {
          if (nearest === null || dueW < nearest) nearest = dueW;
          if (nowSrv >= dueW) dueNow = true; else waiting++;
          return;
        }
        dueNow = true;
      });
      var remainMs = (nearest === null) ? null : Math.max(0, nearest - nowSrv);
      var retryRemainMs = (retryLocal === null) ? null : Math.max(0, retryLocal - Date.now());
      var soonest = remainMs;
      if (retryRemainMs !== null && (soonest === null || retryRemainMs < soonest)) soonest = retryRemainMs;
      return {
        pending: st.pending, byAction: st.byAction, nearestDueAt: nearest, remainMs: remainMs,
        retryAt: retryLocal, retryRemainMs: retryRemainMs,
        dueNow: dueNow, waiting: waiting, nowSrv: nowSrv,
        windowMs: TREASURE_URGENT_WINDOW_MS,
        open: dueNow || (soonest !== null && soonest <= TREASURE_URGENT_WINDOW_MS),
        delayMs: (soonest === null) ? 0 : Math.max(16, Math.min(soonest, 30000))
      };
    }
    // 注册/重排一次性 urgent 任务：delayMs 对齐到 finishTime 那一拍（到点/冷却期用 1000ms 自续）。
    function treasureAutoTaskArm(delayMs, reason) {
      if (treasureAutoTask.armed && Scheduler.has('treasure.auto-task')) return false;
      var d = Math.round(Number(delayMs) || 0);
      if (!(isFinite(d) && d > 0)) d = 16;
      if (d < 16) d = 16;                      // 与调度器定时器下限一致，不排 0ms 热循环
      treasureAutoTask.armed = true;
      treasureAutoTask.delayMs = d;
      treasureAutoTask.armedDueAt = Date.now() + d;
      treasureAutoTask.reason = String(reason || '');
      try {
        treasureAutoTask.timer = Scheduler.after({
          id: 'treasure.auto-task', level: 'H', scenario: 'treasure', urgent: true, delayMs: d,
          run: function () {
            // 一次性：跑完即被调度器摘掉，要续就由本函数重新注册下一代（run 内重排是既有模式）。
            treasureAutoTask.timer = null;
            treasureAutoTask.armed = false;
            if (document.hidden || runtime.locked) return;
            try { treasureAutoTaskTick('urgent'); } catch (eTk) { warnSwallowed('52b-session-treasure-auto/treasure.auto-task', eTk); }
          }
        });
      } catch (eArm) {
        treasureAutoTask.armed = false;
        treasureAutoTask.armedDueAt = 0;
        treasureAutoTask.timer = null;
        warnSwallowed('52b-session-treasure-auto/treasureAutoTaskArm', eArm);
        return false;
      }
      return true;
    }
    // 统一收口：按当前窗口决定「挂 urgent（对齐到期）/ 摘掉回到 watch」，调用方不必各判一次。
    function treasureAutoTaskReconcile(reason, winOpt) {
      var win = winOpt || treasureAutoWindowOf(runtime.candidatesStore.treasure || []);
      treasureAutoTask.pending = win.pending;
      treasureAutoTask.nearestDueAt = win.nearestDueAt;
      treasureAutoTask.dueNow = win.dueNow;
      treasureAutoTask.windowMs = win.windowMs;
      if (win.pending <= 0) {
        if (treasureAutoTask.active) treasureAutoTaskStop('no-pending-marked');
        return win;
      }
      treasureAutoTask.active = true;
      treasureAutoTaskEnsureWatch();
      if (!win.open) {
        // 窗口外：不得存在 auto-task（哪怕曾经挂过），只留 L 级 watch 继续评估。
        if (treasureAutoTask.armed || Scheduler.has('treasure.auto-task')) {
          treasureAutoTaskClearTimer();
          treasureAutoTask.delayMs = 0;
          treasureAutoTaskLog('treasure auto task disarmed (outside window)',
            'disarmed|' + Math.round(Number(win.nearestDueAt || 0) / 1000) + '|' + win.pending, {
              reason: String(reason || ''), windowMs: win.windowMs, delayMs: 0, pending: win.pending,
              byAction: win.byAction, nearestInMs: win.remainMs, urgent: false, level: 'H',
              watchMs: TREASURE_AUTO_WATCH_MS, source: String(reason || '')
            });
        }
        return win;
      }
      // 窗口内：到点/冷却 → 1000ms 自续；未到点 → 对齐到期时刻（不是提前 30s 就每秒轮询）。
      var want = win.dueNow ? TREASURE_AUTO_TASK_MS : win.delayMs;
      var wantDueAt = Date.now() + want;
      var armedNow = treasureAutoTask.armed && Scheduler.has('treasure.auto-task');
      // 比「绝对到期时刻」而不是比相对 delay：候选刷新只是把同一拍重算一遍（remain 越算越小），
      // 绝对到期不变就不重排；真的把到期提前了（wantDueAt 早于已挂 250ms 以上）才重排。
      if (armedNow && treasureAutoTask.armedDueAt > wantDueAt + 250) { treasureAutoTaskClearTimer(); armedNow = false; }
      if (!armedNow) {
        if (treasureAutoTaskArm(want, reason)) {
          treasureAutoTaskLog('auto task armed',
            'armed|' + (win.dueNow ? 1 : 0) + '|' + Math.round(Number(win.nearestDueAt || 0) / 1000) + '|' + win.pending, {
              reason: String(reason || ''), windowMs: win.windowMs, delayMs: want, pending: win.pending,
              byAction: win.byAction, dueNow: win.dueNow, nearestInMs: win.remainMs,
              urgent: true, level: 'H', scenario: 'treasure', watchMs: TREASURE_AUTO_WATCH_MS
            });
        }
      }
      return win;
    }
    function treasureAutoPendingOf(list) {
      var n = 0;
      var byAction = { reward: 0, help: 0, rob: 0 };
      // 到点判定（time → claim、rewardTime 过期）按官方服务器时钟：finishTime/rewardTime 都在
      // 服务器时间轴上，本地时钟慢几秒会把已到点的坑位判成「还没到」。读不到才回退 Date.now()。
      var nowP = treasureNowMsOf();
      (list || []).forEach(function (item) {
        if (!item || typeof item !== 'object') return;
        if (!treasureAutoSelectedOf(item)) return;
        // 人工标记的明细快照条目（fromSaved）也可执行：抢劫/帮助只要 pit id 有效，服务端判定。
        // 聊天分享条目（fromChat）没有状态字段、无法确认是否可操作，仍跳过。
        if (item.fromChat === true) return;
        var passP = null;
        try { passP = treasureStatePass(item, nowP); } catch (eP) { warnSwallowed('52b/treasureStatePass', eP); passP = null; }
        if (passP && passP.expired) return;
        var idP = String(item.id || item.id64 || '').trim();
        if (item.own === true) {
          var ownStP = String((passP && passP.stateKey) || item.stateKey || item.state || '');
          if (ownStP !== 'time' && ownStP !== 'claim') return;
          if (treasureAutoBlockedOf('reward', idP)) return;
          n++; byAction.reward++; return;
        }
        if (item.ally === true) {
          if (item.helperSelf === true || item.helpedAny === true) return;
          if (treasureAutoBlockedOf('help', idP)) return;
          n++; byAction.help++; return;
        }
        if (item.robberSelf === true || item.helpedAny === true || item.robLimit === true) return;
        if (treasureAutoBlockedOf('rob', idP)) return;
        n++; byAction.rob++;
      });
      return { pending: n, byAction: byAction };
    }
    function treasureAutoTaskStop(reason) {
      if (!treasureAutoTask.active) {
        // 未标记 active 也把可能残留的任务摘干净（防止孤儿任务留在调度器里）。
        treasureAutoTaskClearTimer();
        treasureAutoTaskClearWatch();
        return false;
      }
      var wasUrgent = !!(treasureAutoTask.armed || Scheduler.has('treasure.auto-task'));
      treasureAutoTaskClearTimer();
      treasureAutoTaskClearWatch();
      treasureAutoTask.active = false;
      treasureAutoTask.watching = false;
      treasureAutoTask.pending = 0;
      treasureAutoTask.dueNow = false;
      treasureAutoTask.nearestDueAt = null;
      treasureAutoTask.lastEndAt = Date.now();
      treasureAutoTask.reason = String(reason || '');
      Logger.info('treasure/auto-task', 'treasure auto task stopped', {
        reason: treasureAutoTask.reason, pending: 0, windowMs: TREASURE_URGENT_WINDOW_MS,
        delayMs: 0, urgent: wasUrgent, level: 'H', scenario: 'treasure', watchMs: TREASURE_AUTO_WATCH_MS
      });
      try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eUi) { warnSwallowed('52b/refreshSessionStatus', eUi); }
      return true;
    }
    function treasureAutoTaskStart(reason) {
      if (runtime.locked) return false;
      if (document.hidden) return false;
      var list = runtime.candidatesStore.treasure || [];
      var win = treasureAutoWindowOf(list);
      if (win.pending <= 0) {
        if (treasureAutoTask.active) treasureAutoTaskStop('no-pending-marked');
        return false;
      }
      if (treasureAutoTask.active) {
        // 已在运行（候选刷新/恢复/解锁/会话重启）：按当前窗口重算，既不重复注册也不留旧 urgent。
        treasureAutoTaskReconcile(String(reason || 'start'), win);
        return true;
      }
      treasureAutoTask.active = true;
      treasureAutoTask.startedAt = Date.now();
      treasureAutoTask.pending = win.pending;
      treasureAutoTask.reason = String(reason || '');
      treasureAutoTaskEnsureWatch();
      treasureAutoTaskReconcile(String(reason || 'start'), win);
      Logger.info('treasure/auto-task', 'treasure auto task started', {
        reason: treasureAutoTask.reason, pending: win.pending, byAction: win.byAction,
        windowMs: win.windowMs, delayMs: treasureAutoTask.armed ? treasureAutoTask.delayMs : 0,
        urgent: !!treasureAutoTask.armed, level: 'H', scenario: 'treasure',
        watchMs: TREASURE_AUTO_WATCH_MS, nearestInMs: win.remainMs
      });
      try { treasureAutoTaskTick('start'); } catch (eTk0) { warnSwallowed('52b-session-treasure-auto/treasureAutoTaskStart', eTk0); }
      try { if (typeof UiPanel !== 'undefined' && UiPanel && UiPanel.refreshSessionStatus) UiPanel.refreshSessionStatus(); } catch (eUi0) { warnSwallowed('52b/refreshSessionStatus', eUi0); }
      return true;
    }
    function treasureAutoTaskEvaluate(reason) {
      var win = treasureAutoWindowOf(runtime.candidatesStore.treasure || []);
      treasureAutoTask.pending = win.pending;
      if (win.pending <= 0) {
        if (treasureAutoTask.active) treasureAutoTaskStop('no-pending-marked');
        return false;
      }
      if (!treasureAutoTask.active) return treasureAutoTaskStart(reason);
      // 已在运行（候选刷新/标记变化/watch 评估）：按最新窗口挂 urgent 或摘掉回 watch。
      treasureAutoTaskReconcile(String(reason || 'evaluate'), win);
      return true;
    }
    function treasureAutoTaskTick(source) {
      if (!treasureAutoTask.active) return;
      if (document.hidden || runtime.locked) return;
      // 两个时钟分开口径，别混：
      //   nowT      = 服务器时钟（官方 serverCurrTime，读不到才回退 Date.now()）——只用于
      //               finishTime 到点判定与等待期 nextWaitMs；
      //   nowLocalT = 本地 Date.now()——sentMap/retry 冷却与耗时是「本地单调耗时」，
      //               用服务器时钟会让时钟偏移把冷却窗口压短或拉长。
      var nowT = treasureNowMsOf();
      var nowLocalT = Date.now();
      // 先用现有候选判断是否有可执行的待办；没有就在退避/等待里，不每 3s 全量重扫+重绘。
      // 例外：到点 live time 正在等 server claim 时，本拍先主动刷一次候选，拿到 claim 立即发。
      var curList = runtime.candidatesStore.treasure || [];
      if (treasureAutoRequestDueRefresh(curList, nowT)) {
        try {
          var freshT = PanelQueries.findTreasureCandidates(true);
          if (Array.isArray(freshT)) curList = freshT;
        } catch (eFreshT) { warnSwallowed('52b/treasureAutoTaskTick#refresh', eFreshT); }
      }
      var curPending = treasureAutoPendingOf(curList);
      var readyNow = 0;
      // 等待期 idle 的 skipped 分项：键集与 maybeAutoAct 完全一致（quota 等待期不读次数，恒 0），
      // 让「为什么这一拍不发」在两种 idle 里是同一份词汇表（规格 §3.6）。
      var skippedT = { saved: 0, chat: 0, state: 0, unmarked: 0, done: 0, quota: 0, cooldown: 0, badId: 0, expired: 0, waiting: 0, blocked: 0 };
      var sentMap = runtime.treasureAutoSent || {};
      var retryMap = runtime.treasureAutoRetry || {};
      curList.forEach(function (it) {
        if (!it || typeof it !== 'object') return;
        if (it.fromChat === true) { skippedT.chat++; return; }
        if (!treasureAutoSelectedOf(it)) { skippedT.unmarked++; return; }
        var passT = null;
        try { passT = treasureStatePass(it, nowT); } catch (ePt) { warnSwallowed('52b/treasureStatePass', ePt); passT = null; }
        if (passT && passT.expired) { skippedT.expired++; return; }
        var action = (it.own === true) ? 'reward' : (it.ally === true ? 'help' : 'rob');
        var stK = treasureAutoRawStateOf(it);
        if (stK === 'time') {
          var finT = Number(it.finishTime);
          if (!(isFinite(finT) && finT > 0 && nowT >= finT)) { skippedT.waiting++; return; }
          if (!treasureAutoIsSavedItem(it)) { skippedT.waiting++; return; }
        } else if (stK !== 'claim') { skippedT.state++; return; }
        // grace 内不算可发（TD-01）：否则每 1s 醒来走 maybeAutoAct 也只记 waiting 空转。
        var dueT = treasureAutoDueAtOf(it);
        if (dueT !== null && nowT < dueT) { skippedT.waiting++; return; }
        if (action === 'help' && (it.helperSelf === true || it.helpedAny === true)) { skippedT.done++; return; }
        if (action === 'rob' && (it.robberSelf === true || it.helpedAny === true || it.robLimit === true)) { skippedT.done++; return; }
        var idT = String(it.id || it.id64 || '').trim();
        if (!/^\d{6,20}$/.test(idT)) { skippedT.badId++; return; }
        var keyT = action + ':' + idT;
        if (treasureAutoBlockedOf(action, idT)) { skippedT.blocked++; return; }
        var retryN = Number(retryMap[keyT] || 0);
        if (treasureAutoCoolingOf(keyT, sentMap[keyT], retryN, nowLocalT)) { skippedT.cooldown++; return; }
        readyNow++;
      });
      if (readyNow <= 0 && curPending.pending > 0) {
        treasureAutoTask.pending = curPending.pending;
        // 等待期诊断（30s 节流，独立键，不和 maybeAutoAct 的 idle 日志抢窗口）：
        // 有标记待办但都还没到点/还在冷却时，记清「为什么这一拍不发」——
        // nextFinishAt 取已标记 time 条目里最早的 finishTime，nextWaitMs 是距它的剩余毫秒。
        if (logThrottleOk('treasure/auto-task|waiting', 30000)) {
          var waitAt = null;
          curList.forEach(function (itW) {
            if (!itW || !treasureAutoSelectedOf(itW)) return;
            if (itW.fromChat === true) return;
            var stW = treasureAutoRawStateOf(itW);
            if (stW !== 'time') return;
            var finW = treasureAutoDueAtOf(itW);
            if (finW === null) return;
            if (waitAt === null || finW < waitAt) waitAt = finW;
          });
          Logger.info('treasure/auto-action', 'treasure auto action idle', {
            reason: 'waiting', pending: curPending.pending, waiting: curPending.pending,
            nextFinishAt: waitAt, nextWaitMs: (waitAt === null ? null : Math.max(0, waitAt - nowT)),
            total: curList.length, byAction: curPending.byAction, skipped: skippedT, source: String(source || '')
          });
        }
        // 等待期也要按窗口收口：进入 30s 内就挂 urgent，出去了就摘掉只留 watch。
        treasureAutoTaskReconcile('tick-waiting', treasureAutoWindowOf(curList));
        return;
      }
      var list = null;
      try { list = PanelQueries.findTreasureCandidates(true); } catch (eF) { warnSwallowed('52b/findTreasureCandidates', eF); list = runtime.candidatesStore.treasure || []; }
      if (!list) list = runtime.candidatesStore.treasure || [];
      var pending = treasureAutoPendingOf(list);
      treasureAutoTask.pending = pending.pending;
      if (pending.pending <= 0) { treasureAutoTaskStop('no-pending-marked'); return; }
      var counts = null;
      try { counts = readRemainingCounts(null); } catch (eC) { warnSwallowed('52b/readRemainingCounts', eC); counts = null; }
      try { maybeAutoAct(null, list, counts); } catch (eA) { warnSwallowed('52b/maybeAutoAct', eA); }
      var latest = treasureAutoPendingOf(runtime.candidatesStore.treasure || []);
      treasureAutoTask.pending = latest.pending;
      if (latest.pending <= 0) { treasureAutoTaskStop('no-pending-marked'); return; }
      // 本拍跑完按最新窗口决定续跑节奏：还在窗口内（到点/冷却）→ 1000ms 自续；
      // 窗口已过 → 摘掉 urgent 回 L 级 watch，不再常驻占队。
      treasureAutoTaskReconcile('tick', treasureAutoWindowOf(runtime.candidatesStore.treasure || []));
    }
    function remainingOfAction(counts, action) {
      if (!counts || typeof counts !== 'object') return null;
      var list = action === 'help' ? [counts.helpRemain, counts.protectRemain, counts.remain_Help]
        : (action === 'rob' ? [counts.robRemain, counts.remain_Rob] : []);
      for (var i = 0; i < list.length; i++) {
        if (list[i] === null || list[i] === undefined) continue;
        var n = Number(list[i]);
        if (isFinite(n)) return n;
      }
      return null;
    }
    function maybeAutoAct(ctx, list, counts) {
      void ctx;
      if (runtime.locked) return null;
      // now      = 本地 Date.now()：sentMap 冷却、重试退避、treasureAutoLast* / 节流窗口等
      //            都是本地耗时，时钟偏移不该改变冷却长度；
      // nowSrv   = 官方服务器时钟（读不到才回退 Date.now()）：只用于 time → claim 的到点判定，
      //            finishTime 是服务器时间轴上的值。
      var now = Date.now();
      var nowSrv = treasureNowMsOf();
      if (!runtime.treasureAutoSent || typeof runtime.treasureAutoSent !== 'object') runtime.treasureAutoSent = {};
      var sentMap = runtime.treasureAutoSent;
      if (!runtime.treasureAutoRetry || typeof runtime.treasureAutoRetry !== 'object') runtime.treasureAutoRetry = {};
      var retryMap = runtime.treasureAutoRetry;
      Object.keys(sentMap).forEach(function (k) {
        if (now - Number(sentMap[k] || 0) > 600000) {
          delete sentMap[k]; delete retryMap[k];
          if (runtime.treasureAutoNextAt) delete runtime.treasureAutoNextAt[k];
          if (runtime.treasureAutoCode9N) delete runtime.treasureAutoCode9N[k];
        }
      });
      var buckets = { reward: [], help: [], rob: [] };
      var skipped = { saved: 0, chat: 0, state: 0, unmarked: 0, done: 0, quota: 0, cooldown: 0, badId: 0, expired: 0, blocked: 0 };
      treasureAutoRequestDueRefresh(list, nowSrv);
      (list || []).forEach(function (item) {
        if (!item || typeof item !== 'object') return;
        if (item.fromChat === true) { skipped.chat++; return; }
        var own = item.own === true;
        var ally = item.ally === true;
        var action = own ? 'reward' : (ally ? 'help' : 'rob');
        // 自己条目自动进入执行（不需要标记）；盟友/他人仍需人工标记（与「标记帮助/抢劫」按钮共用 markedRob）。
        if (!own && item.markedRob !== true) { skipped.unmarked++; return; }
        // 过期判定与 treasureStatePass 同一口径（rewardTime / finishTime 在服务器时间轴上）：
        // 调用方给的清单可能没走过 candidatePass，这里再用服务器时钟兜一道，别放宽过期。
        var passA = null;
        try { passA = treasureStatePass(item, nowSrv); } catch (ePassA) { warnSwallowed('52b/treasureStatePass', ePassA); passA = null; }
        if (passA && passA.expired) { skipped.expired = (skipped.expired || 0) + 1; return; }
        var st = treasureAutoRawStateOf(item);
        if (st === 'time') {
          // live 条目必须等服务器数据本身变成 claim 才发；saved 快照没有实时状态，保留按服务器时钟到点放行。
          if (treasureAutoIsSavedItem(item)) {
            var finT = Number(item.finishTime);
            if (isFinite(finT) && finT > 0 && nowSrv >= finT) st = 'claim';
            else { skipped.waiting = (skipped.waiting || 0) + 1; return; }
          } else {
            skipped.waiting = (skipped.waiting || 0) + 1;
            return;
          }
        }
        if (st !== 'claim') { skipped.state++; return; }
        // 到点后 grace 内也不发（TD-01）：服务端此刻还按 time 判，白发会吃 code=9/1 并进 30s 冷却。
        var dueA = treasureAutoDueAtOf(item);
        if (dueA !== null && nowSrv < dueA) { skipped.waiting = (skipped.waiting || 0) + 1; return; }
        if (action === 'help' && (item.helperSelf === true || item.helpedAny === true || item.robberSelf === true || item.robLimit === true)) { skipped.done++; return; }
        if (action === 'rob' && (item.robberSelf === true || item.helpedAny === true || item.robLimit === true)) { skipped.done++; return; }
        var id = String(item.id || item.id64 || '').trim();
        if (!/^\d{6,20}$/.test(id)) { skipped.badId++; return; }
        // saved 旧快照的 help 目标要等 live 扫描确认（TD-02）：真机 help 发早被拒 code=1，
        // 1ms 后 AntiqueInfoAlly 回来把 16 条旧 saved 盟友全丢掉（savedAllyDropped）——该目标
        // 早已不在任何 live 盟友/帮助列表里。rob 的 saved-marked 照发口径不变（TREASURE-SAVED-MARK）。
        if (action === 'help' && (item.fromSaved === true || String(item.source || '') === 'saved')
          && treasureSavedViaOf(item, id).savedVia !== 'live-scan') {
          skipped.waiting = (skipped.waiting || 0) + 1;
          return;
        }
        var remain = remainingOfAction(counts, action);
        if (remain !== null && remain <= 0) {
          skipped.quota++;
          return;
        }
        var key = action + ':' + id;
        if (treasureAutoBlockedOf(action, id)) { skipped.blocked++; return; }
        var retryN = Number(retryMap[key] || 0);
        if (treasureAutoCoolingOf(key, sentMap[key], retryN, now)) { skipped.cooldown++; return; }
        buckets[action].push(item);
      });
      var sentNow = [];
      var failedNow = [];
      var autoApi = (typeof AntiqueProto !== 'undefined' && AntiqueProto && typeof AntiqueProto.autoSend === 'function') ? AntiqueProto : null;
      if (!autoApi) {
        if (now - treasureAutoSkipLoggedAt >= 30000) {
          treasureAutoSkipLoggedAt = now;
          Logger.warn('treasure/auto-action', 'auto action: no autoSend', { skipped: skipped });
        }
        try { runtime.treasureAutoLast = { at: now, sent: 0, failed: 0, skipped: skipped, kinds: [], error: 'no-auto-api' }; } catch (eTal0) { warnSwallowed('52b/maybeAutoAct#last', eTal0); }
        return { ok: false, reason: 'no-auto-api', sent: [], skipped: skipped };
      }
      ['reward', 'help', 'rob'].forEach(function (action) {
        if (!buckets[action].length) return;
        if (action === 'reward' && runtime.treasureAutoLastRewardAt && (now - runtime.treasureAutoLastRewardAt) < 3200) return;
        try { buckets[action].sort(treasureSortCompare); } catch (eSortA) { warnSwallowed('52b/maybeAutoAct#sort', eSortA); }
        var item = buckets[action][0];
        var id = String(item.id || item.id64 || '').trim();
        // 来源诊断（不拦发送）：live / live-scan / saved-marked。旧 stale-saved 门禁已废，
        // 人工标记的 saved 快照条目到点照发，成功与否由回包 code===0 决定。
        var viaInfo = treasureSavedViaOf(item, id);
        var savedVia = viaInfo.savedVia;
        var res = null;
        try { res = autoApi.autoSend(action, item, 'treasure-auto'); } catch (eAuto) {
          res = { ok: false, sent: false, err: String(eAuto && eAuto.message ? eAuto.message : eAuto || '') };
        }
        var okSent = !!(res && res.ok && res.sent !== false);
        var remainHelp = remainingOfAction(counts, 'help');
        var remainRob = remainingOfAction(counts, 'rob');
        if (okSent) {
          var sentKey = action + ':' + id;
          sentMap[sentKey] = now;
          retryMap[sentKey] = Number(retryMap[sentKey] || 0) + 1;
          if (runtime.treasureAutoNextAt) delete runtime.treasureAutoNextAt[sentKey];
          if (action === 'reward') runtime.treasureAutoLastRewardAt = now;
          // PD-04：本地 autoSend 返回 ok 只代表「包发出去了」，不是成功 —— 这里绝不写
          // robberSelf/helperSelf/state、也不写 done 快照。成功只有两条路：
          //   ① 回包 code===0（30-antique-chat 的 handlePitReply → pitConfirmAutoDone 才标 done）；
          //   ② 下一次实时扫描里服务端状态（helpers/robbers）已经反映出来。
          // 未确认前条目留在待执行里，只靠 sentMap 的冷却阶梯（30s→…→300s）防抖重发。
          // 旧实现按 fromSaved 直接本地标 done 并写回快照：回包通道没绑上时等于「本地记成功、
          // 服务端没扣次数」，候选还被 candidatePass 的 droppedDone 删掉。
          var diagS = treasureAutoRecDiagOf(item, nowSrv);
          var rec = {
            action: action, idMask: (res && res.idMask) ? res.idMask : protoMaskId(id),
            via: (res && res.via) ? res.via : '', idArgVia: (res && res.idArgVia) ? res.idArgVia : '',
            own: item.own === true, ally: item.ally === true, state: String(item.stateKey || item.state || ''),
            rawStateKey: diagS.rawStateKey, serverStateKey: diagS.serverStateKey, stateKey: diagS.stateKey,
            finishDeltaMs: diagS.finishDeltaMs, dueDeltaMs: diagS.dueDeltaMs,
            fromSaved: item.fromSaved === true || String(item.source || '') === 'saved',
            savedVia: savedVia, scanAgeMs: (viaInfo.scanAgeMs === undefined ? null : viaInfo.scanAgeMs),
            confirmed: false, awaiting: 'reply',
            helpRemain: remainHelp, robRemain: remainRob
          };
          sentNow.push(rec);
          Logger.info('treasure/auto-action', 'auto action sent', rec);
          // 被旧门禁拦掉的那类目标（人工标记的 saved 快照，不在 live 扫描里）单独留一条 INFO
          // 回溯（30s 节流、独立键），说明为什么会发它；不再是 WARN，也不影响 skipped 语义。
          if (savedVia === 'saved-marked' && logThrottleOk('treasure/auto-action|saved-marked', 30000)) {
            Logger.info('treasure/auto-action', 'auto action: saved marked', {
              reason: 'saved-marked', action: action, idMask: rec.idMask, savedVia: savedVia,
              scanAgeMs: rec.scanAgeMs, pending: (list || []).length, source: String(item.source || '')
            });
          }
        } else {
          sentMap[action + ':' + id] = now - 20000;
          if (runtime.treasureAutoNextAt) delete runtime.treasureAutoNextAt[action + ':' + id];
          var frec = {
            action: action, idMask: (res && res.idMask) ? res.idMask : protoMaskId(id),
            err: (res && res.err) ? String(res.err).slice(0, 80) : 'send-failed',
            via: (res && res.via) ? res.via : ''
          };
          failedNow.push(frec);
          Logger.warn('treasure/auto-action', 'auto action send failed', frec);
        }
      });
      if (sentNow.length > 0 && (now - treasureAutoLastRefreshAt) >= 9000) {
        treasureAutoLastRefreshAt = now;
        try { if (typeof AntiqueProto.requestAlliancePits === 'function') AntiqueProto.requestAlliancePits('treasure-auto-action'); } catch (eTreRef) { warnSwallowed('52b/requestAlliancePits', eTreRef); }
      }
      if (sentNow.length === 0 && failedNow.length === 0 && (skipped.cooldown > 0 || skipped.quota > 0 || skipped.saved > 0 || skipped.waiting > 0 || skipped.unmarked > 0 || skipped.done > 0 || skipped.expired > 0 || skipped.blocked > 0) && (now - treasureAutoSkipLoggedAt) >= 60000) {
        treasureAutoSkipLoggedAt = now;
        Logger.info('treasure/auto-action', 'treasure auto action idle', {
          skipped: skipped, count: (list || []).length,
          helpRemain: remainingOfAction(counts, 'help'), robRemain: remainingOfAction(counts, 'rob')
        });
      }
      try {
        runtime.treasureAutoLast = {
          at: now, sent: sentNow.length, failed: failedNow.length, skipped: skipped,
          helpRemain: remainingOfAction(counts, 'help'), robRemain: remainingOfAction(counts, 'rob')
        };
      } catch (eTal1) { warnSwallowed('52b-session-treasure-auto/maybeAutoAct', eTal1); }
      return { ok: true, sent: sentNow, failed: failedNow, skipped: skipped };
    }
