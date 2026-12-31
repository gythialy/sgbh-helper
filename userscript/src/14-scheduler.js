  // 统一定时调度：四级队列（H 实时 / M 会话 / L 刷新 / B 维护）+ 五档优先级（P0 最高）。
  // 所有周期任务按 level + interval 注册；一次 tick 只服务最高优先级的到期任务，低优先级按配额保底。
  // 时间敏感任务（urgent）另有一套保证：同级最前、不受单拍预算限制、有 deadline 时按 deadline 排序。
  // 每拍都逐任务检查耗时：一旦本拍用满 TICK_MAX_MS 就立刻停手，剩余到期任务顺延到下一拍。
  var Scheduler = (function () {
    var LEVEL_ORDER = ['H', 'M', 'L', 'B'];
    var LEVEL_CFG = {
      H: { budget: 3, maxTaskMs: 40 },
      M: { budget: 2, maxTaskMs: 120 },
      L: { budget: 1, maxTaskMs: 200 },
      B: { budget: 1, maxTaskMs: 500 }
    };
    // 优先级模型：level 只是旧调用方的默认映射，任务可显式声明 priority 覆盖它（旧行为因此不变）。
    var PRIORITY_ORDER = ['P0', 'P1', 'P2', 'P3', 'P4'];
    var LEVEL_PRIORITY = { H: 'P1', M: 'P1', L: 'P3', B: 'P4' };
    // 场景（scenario）：任务属于哪条「时间窗口」。urgent 任务之间按固定场景次序排
    // （集结窗口先于宝藏卡点，其余按会话/界面/维护），不认识的取值一律归到 'other'。
    // 固定次序：rally → treasure → mobcamp → quickgather → session → ui → maintenance → other
    // （discovery / identity 是低优维护类，插在 maintenance 与 other 之间，不改上列八档的相对次序）。
    // 场景只参与 urgent 之间的排序与诊断分组，普通任务仍按级别/到期走。
    var SCENARIO_ORDER = ['rally', 'treasure', 'mobcamp', 'quickgather', 'session', 'ui', 'maintenance', 'discovery', 'identity', 'other'];
    function scenarioOf(v) {
      var s = String(v || '').trim().toLowerCase();
      return SCENARIO_ORDER.indexOf(s) !== -1 ? s : 'other';
    }
    function scenarioRank(t) {
      var i = SCENARIO_ORDER.indexOf((t && t.scenario) || 'other');
      return i === -1 ? (SCENARIO_ORDER.length - 1) : i;
    }
    // 单拍总时长上限：一次 tick 里所有任务加起来最多占这么久，剩下的任务留给下一拍。
    // 取 H 的单任务预算，保证一拍不会把主线程占住几百毫秒。
    var TICK_MAX_MS = 40;
    // urgent 超限后的退避上限：连续超限按 250→500→…→5000ms 递增，避免每次都被同一任务吃满整拍。
    var CAP_BACKOFF_MAX_MS = 5000;
    var tasks = {};
    var byLevel = { H: [], M: [], L: [], B: [] };
    var timer = null;
    var seq = 0;
    var logAt = {};
    var totals = { ticks: 0, runs: 0, errors: 0, late: 0, slow: 0, urgentRuns: 0, deferred: 0, capped: 0, spentMs: 0, maxTickMs: 0 };
    // 任务被摘掉后仍要能追溯它跑过多少 urgent / 顺延多少：stats().retired 保留最近几条。
    var RETIRED_MAX = 10;
    var retired = [];
    // urgent 超限的退避状态按 id 保留：任务在 run 里自重注册（Scheduler.after 同一 id）时，
    // 新任务也必须继承这份限制，否则退避对自续链完全无效。
    var capState = {};

    // 可注入时钟：测试用它把「任务跑了多久」变成确定值，不再依赖真实墙钟（S-G3 抖动）。
    var clockFn = null;
    function nowMs() { return clockFn ? clockFn() : Date.now(); }
    function setClock(fn) { clockFn = (typeof fn === 'function') ? fn : null; }
    function levelOf(v) {
      var s = String(v || 'M').toUpperCase();
      return LEVEL_CFG[s] ? s : 'M';
    }
    // 显式 priority 优先，否则按 level 映射；未知取值一律回落到 level 映射。
    function priorityOf(v, level) {
      var s = String(v || '').toUpperCase();
      if (PRIORITY_ORDER.indexOf(s) !== -1) return s;
      return LEVEL_PRIORITY[level] || 'P1';
    }
    function priorityRank(t) { return PRIORITY_ORDER.indexOf((t && t.priority) || 'P1'); }
    function throttleLog(key, gapMs, fn) {
      var now = nowMs();
      if (now - (logAt[key] || 0) < gapMs) return false;
      logAt[key] = now;
      try { fn(); } catch (e) { }
      return true;
    }
    function jitterOf(t) {
      var pct = (typeof t.jitterPct === 'number' && isFinite(t.jitterPct)) ? t.jitterPct : 0;
      if (pct <= 0) return 0;
      return Math.round(Math.max(0, t.intervalMs || 0) * pct * Math.random());
    }
    // 排序：优先级档位先（P0→P4），同级内 urgent 先，再按旧级别顺序（H→M→L→B）、nextDue、注册顺序。
    // urgent 内部另有一套次序（不与 nextDue 混比）：
    //   ① 有 deadlineAt>0 的排在无 deadline 的之前（有卡点的任务更不能错过）；
    //   ② 都有 deadline 时按 deadlineAt 升序（EDF）；
    //   ③ deadline 相同或都没有时按 scenario 固定次序（rally → treasure → … → other）；
    //   ④ 再按级别、nextDue、注册顺序。
    // 旧实现在 urgent 里比较 `deadlineAt || nextDue`：无 deadline 的 urgent 会拿自己的
    // nextDue（早就过期）去和有 deadline 的任务比，把宝藏卡点排到后面，所以这里拆开。
    function sortQueue(level) {
      byLevel[level].sort(compareTasks);
    }
    function compareTasks(a, b) {
      var pa = priorityRank(a);
      var pb = priorityRank(b);
      if (pa !== pb) return pa - pb;
      var ua = a.urgent ? 1 : 0;
      var ub = b.urgent ? 1 : 0;
      if (ua !== ub) return ub - ua;
      // urgent 之间按 deadline 跨级排序：级别只决定普通任务的节拍，不决定时间敏感任务的先后。
      if (ua === 1) {
        var da = (typeof a.deadlineAt === 'number' && a.deadlineAt > 0) ? a.deadlineAt : 0;
        var db = (typeof b.deadlineAt === 'number' && b.deadlineAt > 0) ? b.deadlineAt : 0;
        if ((da > 0) !== (db > 0)) return (db > 0) ? 1 : -1;
        if (da > 0 && da !== db) return da - db;
        var sa = scenarioRank(a);
        var sb = scenarioRank(b);
        if (sa !== sb) return sa - sb;
      }
      // H 与 M 都映射到 P1：没有这条，M 会抢到 H 前面，旧调用方的「一拍服务最高级别」就被改掉了。
      var la = LEVEL_ORDER.indexOf(a.level);
      var lb = LEVEL_ORDER.indexOf(b.level);
      if (la !== lb) return la - lb;
      return ((a.nextDue || 0) - (b.nextDue || 0)) || (a.seq - b.seq);
    }
    function taskOf(id) { return tasks[String(id || '')] || null; }
    function enabledOf(t) {
      if (!t || t.removed) return false;
      try { return (typeof t.enabled === 'function') ? !!t.enabled() : (t.enabled !== false); } catch (e) { return false; }
    }
    function nextDueOfAll() {
      var min = null;
      LEVEL_ORDER.forEach(function (lv) {
        byLevel[lv].forEach(function (t) {
          if (!enabledOf(t)) return;
          // deadline 只用于排序与抢占，不能参与唤醒时间：tick 仍按 nextDue 判到期，
          // 用已过期的 deadline 会把唤醒压成 0ms，形成每 16ms 空转的热循环。
          var due = t.nextDue;
          if (min === null || due < min) min = due;
        });
      });
      return min;
    }
    var timerDueAt = 0;
    // 定时器相关失败的诊断字段（清句柄失败 / tick 抛错）：节流写 WARN，不改返回值。
    var lastTimerErr = '';
    // 诊断读数 runtime.schedulerTimer 必须只指当前活着的那个定时器句柄：
    // 触发、被重排清掉、stop 三处都置 null，否则面板读到的是早已失效的旧句柄。
    function noteTimerHandle(t) { try { runtime.schedulerTimer = t; } catch (eRt) { } }
    function scheduleLoop(delayMs) {
      var d0 = (typeof delayMs === 'number' && isFinite(delayMs)) ? delayMs : 0;
      if (d0 < 16) d0 = 16;
      if (d0 > 30000) d0 = 30000;
      var wanted = nowMs() + d0;
      if (timer !== null) {
        // 已有定时器时，只有新任务更早才重排，避免高优任务被低优的远期定时器拖住。
        if (timerDueAt > 0 && wanted < (timerDueAt - 5)) {
          try { clearTimeout(timer); } catch (eCt) { lastTimerErr = errMsgOf(eCt); }
          timer = null;
          timerDueAt = 0;
          noteTimerHandle(null);
        } else return timer;
      }
      var d = d0;
      timerDueAt = nowMs() + d;
      timer = setTimeout(function () {
        timer = null;
        timerDueAt = 0;
        noteTimerHandle(null);
        try { tick(); } catch (eTick) {
          lastTimerErr = truncText(errMsgOf(eTick), 80);
          throttleLog('sched/tick-error', 5000, function () {
            Logger.warn('sched/tick-error', 'tick threw', { err: lastTimerErr });
          });
        }
        var nxt = nextDueOfAll();
        if (nxt !== null) scheduleLoop(Math.max(0, nxt - nowMs()));
      }, d);
      noteTimerHandle(timer);
      return timer;
    }
    function add(spec) {
      var sp = spec || {};
      var id = String(sp.id || ('task-' + (++seq)));
      if (tasks[id]) remove(id);
      var lv = levelOf(sp.level);
      var interval = (typeof sp.intervalMs === 'number' && isFinite(sp.intervalMs) && sp.intervalMs > 0) ? Math.round(sp.intervalMs) : 1000;
      var t = {
        id: id, level: lv, priority: priorityOf(sp.priority, lv), intervalMs: interval,
        // 场景标签：只影响 urgent 之间的排序与诊断分组（缺省 other，旧任务不用改）。
        scenario: scenarioOf(sp.scenario),
        minGapMs: (typeof sp.minGapMs === 'number' && isFinite(sp.minGapMs)) ? sp.minGapMs : 0,
        jitterPct: (typeof sp.jitterPct === 'number' && isFinite(sp.jitterPct)) ? sp.jitterPct : 0,
        runWhileHidden: sp.runWhileHidden === true,
        // 时间敏感任务：独占预算、按 deadline 抢占，失败也不因普通任务排队而错过窗口。
        urgent: sp.urgent === true,
        deadlineAt: (typeof sp.deadlineAt === 'number' && isFinite(sp.deadlineAt)) ? sp.deadlineAt : 0,
        enabled: (typeof sp.enabled === 'function') ? sp.enabled : (sp.enabled !== false),
        run: (typeof sp.run === 'function') ? sp.run : function () { },
        once: sp.once === true,
        // 单任务预算覆盖（0=按级别默认）；长任务显式声明，避免每拍触发 slow/cap。
        maxTaskMs: sp.maxTaskMs > 0 ? Math.round(sp.maxTaskMs) : 0,
        nextDue: nowMs() + ((typeof sp.delayMs === 'number' && isFinite(sp.delayMs)) ? Math.max(0, sp.delayMs) : 0),
        seq: ++seq, failures: 0, breakerUntil: 0, breakerLevel: 0, removed: false, cappedUntil: 0,
        // 上次拿到低优配额名额的拍号：同档位多个到期任务靠它轮转，避免队首任务独占配额。
        lastQuotaTick: 0,
        stats: { runs: 0, errors: 0, lastRunAt: 0, lastErrAt: 0, lastError: '', avgMs: 0, maxMs: 0, skipped: 0, late: 0, slow: 0, deferred: 0, urgentRuns: 0, capped: 0 }
      };
      // 同 id 的新一代继承上一代的超限退避：自重注册的 urgent 链不能靠换对象把限制绕掉。
      var cs = capState[id];
      if (cs && cs.until < nowMs() - 60000) { delete capState[id]; cs = null; }
      if (cs && cs.until > nowMs()) {
        t.nextDue = Math.max(t.nextDue, cs.until);
        // 退避期内不许再被拉起：即便调用方的 delayMs 更短，也要等退避结束（跨代生效）。
        t.cappedUntil = cs.until;
      }
      tasks[id] = t;
      byLevel[lv].push(t);
      sortQueue(lv);
      scheduleLoop(Math.max(0, t.nextDue - nowMs()));
      return id;
    }
    function after(spec) {
      var sp = {};
      Object.keys(spec || {}).forEach(function (k) { sp[k] = spec[k]; });
      sp.once = true;
      if (sp.delayMs === undefined && sp.intervalMs !== undefined) sp.delayMs = sp.intervalMs;
      sp.intervalMs = Math.max(1, Number(sp.delayMs || 1));
      return add(sp);
    }
    function remove(id) {
      var t = taskOf(id);
      if (!t) return false;
      t.removed = true;
      delete tasks[t.id];
      var q = byLevel[t.level];
      var idx = q.indexOf(t);
      if (idx !== -1) q.splice(idx, 1);
      // 移除后仍可追溯：urgent 链（Scheduler.after 自重注册）每代都会换新任务对象，
      // 不留档案的话 urgentRuns / deferred 永远只看到最后一代（A6）。
      if (t.stats && (t.stats.runs > 0 || t.stats.deferred > 0)) {
        retired.push({
          id: t.id, level: t.level, at: nowMs(), runs: t.stats.runs, urgentRuns: t.stats.urgentRuns || 0,
          deferred: t.stats.deferred || 0, capped: t.stats.capped || 0, maxMs: t.stats.maxMs || 0
        });
        if (retired.length > RETIRED_MAX) retired = retired.slice(-RETIRED_MAX);
      }
      return true;
    }
    function removePrefix(prefix) {
      var pre = String(prefix || '');
      var ids = Object.keys(tasks).filter(function (id) { return id.indexOf(pre) === 0; });
      ids.forEach(remove);
      return ids.length;
    }
    function has(id) { return !!taskOf(id); }
    function setEnabled(id, on) {
      var t = taskOf(id);
      if (!t) return false;
      var was = enabledOf(t);
      t.enabled = (on !== false);
      // 全部任务停用 → 调度环停摆（nextDueOfAll 为 null，不再排下一次 setTimeout）。
      // 这里重新启用时必须自己把环接上，否则任务永远等不到下一拍（start() 不再被调用）。
      if (!was && enabledOf(t) && timer === null) {
        var nxt = nextDueOfAll();
        if (nxt !== null) scheduleLoop(Math.max(0, nxt - nowMs()));
      }
      return true;
    }
    function setUrgent(id, on, deadlineAt) {
      var t = taskOf(id);
      if (!t) return false;
      t.urgent = (on !== false);
      t.deadlineAt = (t.urgent && typeof deadlineAt === 'number' && isFinite(deadlineAt)) ? deadlineAt : 0;
      sortQueue(t.level);
      return true;
    }
    function nextIntervalOf(t) {
      var base = Math.max(1, t.intervalMs || 1000);
      if (t.minGapMs > base) base = t.minGapMs;
      return base + jitterOf(t);
    }
    function onTaskError(t, e, now) {
      t.failures++;
      t.stats.errors++;
      t.stats.lastErrAt = now;
      t.stats.lastError = truncText(errMsgOf(e), 100);
      if (t.failures >= 5) {
        t.breakerLevel = Math.min(3, (t.breakerLevel || 0) + 1);
        t.breakerUntil = now + Math.min(300000, 60000 * Math.pow(2, t.breakerLevel - 1));
        throttleLog('sched/breaker:' + t.id, 1000, function () {
          Logger.warn('sched/breaker', 'task breaker opened', {
            task: t.id, level: t.level, failures: t.failures, openMs: Math.max(0, t.breakerUntil - now), breakerLevel: t.breakerLevel
          });
        });
      } else {
        var backoff = Math.min(60000, 250 * Math.pow(2, Math.max(0, t.failures - 1)));
        t.nextDue = now + backoff;
        throttleLog('sched/error:' + t.id, 3000, function () {
          Logger.warn('sched/error', 'task failed', {
            task: t.id, level: t.level, failures: t.failures, err: t.stats.lastError, backoffMs: backoff
          });
        });
      }
    }
    function runTask(t, now) {
      if (!enabledOf(t)) {
        t.stats.skipped++;
        t.nextDue = now + Math.max(250, Math.min(t.intervalMs || 1000, 5000));
        return false;
      }
      if (document.hidden && !t.runWhileHidden) {
        t.stats.skipped++;
        t.nextDue = now + (t.intervalMs || 1000);
        return false;
      }
      if (t.breakerUntil > now) {
        t.nextDue = t.breakerUntil;
        return false;
      }
      var started = nowMs();
      t.stats.runs++;
      totals.runs++;
      if (t.urgent) { t.stats.urgentRuns++; totals.urgentRuns++; }
      t.stats.lastRunAt = started;
      var threw = null;
      try { t.run(); }
      catch (e) { threw = e; onTaskError(t, e, now); totals.errors++; }
      var took = Math.max(0, nowMs() - started);
      t.stats.avgMs = t.stats.avgMs ? Math.round((t.stats.avgMs * (t.stats.runs - 1) + took) / t.stats.runs) : took;
      if (took > t.stats.maxMs) t.stats.maxMs = took;
      var lcfg = LEVEL_CFG[t.level] || LEVEL_CFG.M;
      // urgent 任务预算按用途算（加入/发起要快），不按队列级别算。
      var softMax = t.urgent ? LEVEL_CFG.H.maxTaskMs : lcfg.maxTaskMs;
      if (t.maxTaskMs) softMax = t.maxTaskMs;
      if (took > softMax) {
        t.stats.slow++;
        totals.slow++;
        throttleLog('sched/slow:' + t.id, 10000, function () {
          Logger.warn('sched/slow', 'task soft budget', {
            task: t.id, level: t.level, urgent: !!t.urgent, tookMs: took, maxTaskMs: softMax, runs: t.stats.runs
          });
        });
      }
      // 单拍封顶对「已经跑起来的任务」只能事后生效：JS 单线程无法从内部抢占一个同步 run()。
      // 所以这里做的是检测 + 熔断 + 退避，不是抢占：超限任务记真实耗时、计数、并把它的
      // 下一次到期推迟到指数退避之后，让它不能每次都用同一个长任务吃满整拍（A4/A9/C6）。
      var cappedUntil = 0;
      if (took > softMax) {
        var cs0 = capState[t.id] || (capState[t.id] = { streak: 0, until: 0 });
        cs0.streak++;
        var backoffMs = Math.min(CAP_BACKOFF_MAX_MS, 250 * Math.pow(2, cs0.streak - 1));
        // 退避从「任务真正结束」起算：tick 的 now 是本拍入参，可能早于实际结束时刻，
        // 用 now 起算会让退避被已经流逝的耗时吃掉一截。
        cs0.until = Math.max(cs0.until || 0, nowMs() + backoffMs);
        cappedUntil = cs0.until;
        t.cappedUntil = cappedUntil;
        t.stats.capped++;
        totals.capped++;
        // deadline 是「必须做完」的时刻，已经被这次超限用掉了；留着会让它下一拍立刻又被拉起。
        if (t.urgent) t.deadlineAt = 0;
        throttleLog('sched/cap:' + t.id, 10000, function () {
          Logger.warn('sched/cap', 'task backed off', {
            task: t.id, level: t.level, priority: t.priority, urgent: !!t.urgent, spentMs: took,
            maxTaskMs: softMax, tickMaxMs: TICK_MAX_MS, streak: cs0.streak, backoffMs: backoffMs, runs: t.stats.runs
          });
        });
      } else if (capState[t.id]) {
        capState[t.id].streak = 0;
      }
      if (threw === null) {
        t.failures = 0;
        t.breakerLevel = 0;
        if (t.once) {
          // 回调里可能用同一 id 重新注册了下一个任务；只移除自己这一代。
          if (tasks[t.id] === t) remove(t.id);
          return true;
        }
        if (t.removed) return true;
        // 退避必须盖住正常间隔：先算 interval，再无条件取两者较大值。
        // 只在 cappedUntil > nextDue 时覆盖，会让短退避被长 interval 吞掉，退避形同失效。
        t.nextDue = now + nextIntervalOf(t);
        if (cappedUntil > 0) t.nextDue = Math.max(t.nextDue, cappedUntil);
        // deadline 是「这一轮必须做完的时刻」，做完即清，下一轮由调用方重新设。
        if (t.urgent) t.deadlineAt = 0;
      } else if (t.once) {
        // once 任务只跑一次：抛错也不能靠 onTaskError 的退避被反复重试（必须修-4）。
        // 报错已由 onTaskError 记账，这里摘掉自己这一代并留一条 WARN。
        if (tasks[t.id] === t) remove(t.id);
        throttleLog('sched/once-error:' + t.id, 1000, function () {
          Logger.warn('sched/once-error', 'once failed removed', {
            task: t.id, level: t.level, failures: t.failures, errors: t.stats.errors, err: t.stats.lastError
          });
        });
        return true;
      } else if (cappedUntil > 0) {
        t.nextDue = Math.max(t.nextDue || 0, cappedUntil);
      }
      return true;
    }
    // 低优配额：高优持续有活时，P3 每 QUOTA_EVERY.P3 拍至少服务一次、P4 每 QUOTA_EVERY.P4 拍一次。
    // 不用「本轮轮转」是因为轮转只换级别顺序，urgent 段仍会先吃满整拍，低优照样轮不到。
    var QUOTA_EVERY = { P3: 4, P4: 8 };
    var lastQuotaAt = { P3: 0, P4: 0 };
    var tickSeq = 0;
    function quotaEveryOf(pr) { return QUOTA_EVERY[pr] || 0; }
    // 距上次服务已过多少拍：配额判定与对外的 debt 统计共用。
    // 计数从 1 开始，lastQuotaAt 初值 0 天然表示「从未服务」，第一次配额就在第 every 拍。
    function quotaAge(pr, tickNo) {
      var every = quotaEveryOf(pr);
      if (!every) return 0;
      return tickNo - (lastQuotaAt[pr] || 0);
    }
    function quotaDue(pr, tickNo) { return quotaEveryOf(pr) > 0 && quotaAge(pr, tickNo) >= quotaEveryOf(pr); }
    function noteQuota(pr, tickNo) { if (quotaEveryOf(pr)) lastQuotaAt[pr] = tickNo; }
    // 逐任务检查耗时（urgent 也一样）：跑完一个长任务后本拍没有剩余时间，必须立刻停手。
    // 只在「开始前」判一次是不够的，所以要每启动一个任务就重新判。
    function tickSpentOut(tickStart) { return (nowMs() - tickStart) >= TICK_MAX_MS; }
    function deferTask(t, spentMs) {
      t.stats.deferred++;
      totals.deferred++;
      if (t.urgent) throttleLog('sched/urgent-cap:' + t.id, 10000, function () {
        Logger.warn('sched/urgent-cap', 'urgent deferred', {
          task: t.id, level: t.level, priority: t.priority, spentMs: spentMs, tickMaxMs: TICK_MAX_MS, runs: t.stats.runs
        });
      });
    }
    function runOne(t, now, tickStart) {
      if (tickSpentOut(tickStart)) {
        deferTask(t, Math.max(0, nowMs() - tickStart));
        return false;
      }
      var overdue = now - t.nextDue;
      // 一次性任务（after）没有周期可比，几毫秒抖动不算逾期。
      if (!t.once && overdue > (t.intervalMs || 1000) * 3) {
        t.stats.late++;
        totals.late++;
        throttleLog('sched/overdue:' + t.id, 30000, function () {
          Logger.warn('sched/overdue', 'task overdue', {
            task: t.id, level: t.level, urgent: !!t.urgent, overdueMs: overdue, intervalMs: t.intervalMs, runs: t.stats.runs
          });
        });
      }
      runTask(t, now);
      noteQuota(t.priority, tickSeq);
      return true;
    }
    // 出队顺序：优先级档位 → 同级 urgent（带 deadline 按 deadline）→ nextDue → seq。
    // urgent 与普通任务一起排序，否则 urgent 会绕过优先级（H 级 urgent 抢在 P0 前面）。
    function compareDue(a, b) {
      var c = compareTasks(a, b);
      return c;
    }
    function dueOf(t, now) {
      var dl = (typeof t.deadlineAt === 'number' && t.deadlineAt > 0) ? t.deadlineAt : 0;
      if (t.urgent && dl > 0) return (dl <= now || t.nextDue <= now);
      return t.nextDue <= now;
    }
    function readyList(now, pred) {
      var out = [];
      LEVEL_ORDER.forEach(function (lv) {
        byLevel[lv].forEach(function (t) {
          if (!t || t.removed || !enabledOf(t)) return;
          if (!dueOf(t, now)) return;
          if (pred && !pred(t)) return;
          out.push(t);
        });
      });
      out.sort(compareDue);
      return out;
    }
    function tick(nowOpt) {
      var now = (typeof nowOpt === 'number' && isFinite(nowOpt)) ? nowOpt : nowMs();
      totals.ticks++;
      tickSeq++;
      var tickNo = tickSeq;
      var tickStart = nowMs();
      var ranUrgent = 0;
      var ranTotal = 0;
      // 配额拍：P3/P4 各自独立判定，同一拍可能两档都到期。整条配额通道与普通通道互不挤占：
      // 不共享各级 budgetLeft、不共享 TICK_MAX_MS 之外的先后顺序，所以 P4 的配额服务
      // 不可能把 P3 的配额服务挤掉（两者各自都有名额）。
      var quotaHolder = '';
      var quotaRan = [];
      var budgetLeft = {};
      LEVEL_ORDER.forEach(function (lv) { budgetLeft[lv] = LEVEL_CFG[lv].budget; });
      var servedLevel = '';
      var ranPriority = '';
      // 配额通道服务一个档位：不扣各级 budgetLeft（配额本身就是绕开预算保证低优），
      // 按轮转顺序把该档位到期的任务跑掉；第一个名额是预留的（即便本拍已被上一档配额用满
      // 封顶也必须兑现），其余任务在封顶前尽量跑。
      // 返回是否真的服务了。
      function runQuotaTier(qp, now, tickStart) {
        var qList = readyList(now, function (t) { return t.priority === qp; });
        if (qList.length === 0) return false;
        // 同档位多个到期任务轮转：上次拿过配额的排到最后，否则队首任务每次都抢先。
        // 排的是 readyList 的副本，byLevel 的既有顺序不受影响。
        qList.sort(function (a, b) {
          var qa = a.lastQuotaTick || 0;
          var qb = b.lastQuotaTick || 0;
          if (qa !== qb) return qa - qb;
          return compareDue(a, b);
        });
        var served = false;
        for (var qi = 0; qi < qList.length; qi++) {
          var t = qList[qi];
          if (!t || t.removed || !enabledOf(t)) continue;
          // 本档第一个任务不受单拍封顶限制（预留名额）；之后的仍按封顶停手。
          if (served && tickSpentOut(tickStart)) break;
          if (!runOne(t, now, tickStart)) continue;
          served = true;
          t.lastQuotaTick = tickNo;
          quotaRan.push(t.id);
          if (t.urgent) ranUrgent++;
          ranPriority = ranPriority || t.priority;
          ranTotal++;
        }
        return served;
      }
      function runList(list, onlyUrgent) {
        var ran = 0;
        for (var i = 0; i < list.length; i++) {
          var t = list[i];
          if (!t || t.removed) continue;
          if (onlyUrgent && !t.urgent) continue;
          // 一旦本拍用满 TICK_MAX_MS 立即停止本拍，不再启动任何任务（urgent 也不例外），剩余计 deferred。
          if (tickSpentOut(tickStart)) { deferTask(t, Math.max(0, nowMs() - tickStart)); continue; }
          if (!t.urgent) {
            if (budgetLeft[t.level] <= 0) { deferTask(t, Math.max(0, nowMs() - tickStart)); continue; }
          }
          if (!runOne(t, now, tickStart)) continue;
          if (t.urgent) ranUrgent++;
          else { budgetLeft[t.level]--; servedLevel = servedLevel || t.level; }
          ranPriority = ranPriority || t.priority;
          ranTotal++;
          ran++;
        }
        return ran;
      }
      // 1) 配额通道：P4 与 P3 各自独立判定（不是 else-if），同一拍到期就都服务。
      ['P4', 'P3'].forEach(function (qp) {
        if (!quotaDue(qp, tickNo)) return;
        if (runQuotaTier(qp, now, tickStart)) quotaHolder = quotaHolder || qp;
      });
      // 2) urgent 与普通任务合并成一条按优先级排好的队列：urgent 只在同级内优先，
      // 不能整体插到 P0 普通任务前面（否则优先级模型对 urgent 不成立）。
      var all = readyList(now, null);
      // 一拍只服务一个级别（既有节拍）：本拍服务的级别由最高的到期任务决定，
      // 不服务别的级别的普通任务；urgent 跨级豁免，和以前一样。
      var focusLevel = '';
      for (var fi = 0; fi < all.length; fi++) {
        if (!all[fi].urgent) { focusLevel = all[fi].level; break; }
      }
      var queued = all.filter(function (t) { return t.urgent || t.level === focusLevel; });
      runList(queued, false);
      var spent = Math.max(0, nowMs() - tickStart);
      totals.spentMs += spent;
      if (spent > totals.maxTickMs) totals.maxTickMs = spent;
      lastTick = { at: now, spentMs: spent, ran: ranTotal, urgent: ranUrgent, quota: quotaHolder, quotaRuns: quotaRan.slice(), priority: ranPriority };
      return {
        level: servedLevel, ran: ranTotal, at: now, spentMs: spent, urgent: ranUrgent, total: ranTotal,
        lowTurn: !!quotaHolder, quota: quotaHolder, quotaRuns: quotaRan.slice(), priority: ranPriority,
        urgentOnly: ranUrgent > 0 && ranTotal === ranUrgent
      };
    }
    var lastTick = { at: 0, spentMs: 0, ran: 0, urgent: 0, quota: '', priority: '' };
    function stats() {
      var out = {};
      // 场景计数：调试面板/测试据此判断「现在有几个 urgent、哪个场景在占队」。
      var byScenario = {};
      var urgentCount = 0;
      Object.keys(tasks).forEach(function (id) {
        var t = tasks[id];
        var sc = t.scenario || 'other';
        byScenario[sc] = (byScenario[sc] || 0) + 1;
        if (t.urgent) urgentCount++;
        out[id] = {
          level: t.level, priority: t.priority, scenario: sc, intervalMs: t.intervalMs, nextDue: t.nextDue,
          urgent: !!t.urgent, deadlineAt: t.deadlineAt || 0,
          runs: t.stats.runs, errors: t.stats.errors, lastRunAt: t.stats.lastRunAt,
          lastErrAt: t.stats.lastErrAt, lastError: t.stats.lastError,
          avgMs: t.stats.avgMs, maxMs: t.stats.maxMs, skipped: t.stats.skipped, late: t.stats.late, slow: t.stats.slow || 0,
          deferred: t.stats.deferred || 0, urgentRuns: t.stats.urgentRuns || 0,
          capped: t.stats.capped || 0, capStreak: (capState[id] ? capState[id].streak : 0),
          cappedUntil: t.cappedUntil || 0, lastQuotaTick: t.lastQuotaTick || 0,
          consecutiveFailures: t.failures, breakerUntil: t.breakerUntil, breakerLevel: t.breakerLevel,
          enabled: enabledOf(t)
        };
      });
      return {
        totals: {
          ticks: totals.ticks, runs: totals.runs, errors: totals.errors, late: totals.late, slow: totals.slow,
          urgentRuns: totals.urgentRuns, deferred: totals.deferred, capped: totals.capped,
          spentMs: totals.spentMs, maxTickMs: totals.maxTickMs, avgTickMs: totals.ticks ? Math.round(totals.spentMs / totals.ticks) : 0,
          // 定时器侧失败（clearTimeout 失败 / tick 抛错）的最近一条简述：诊断不再只靠 silence。
          lastTimerErr: lastTimerErr || ''
        },
        lastTick: { at: lastTick.at, spentMs: lastTick.spentMs, ran: lastTick.ran, urgent: lastTick.urgent, quota: lastTick.quota, quotaRuns: (lastTick.quotaRuns || []).slice() },
        // 已移除任务的档案：urgent 链每代都被摘掉，只查 tasks 会丢掉历史（A6）。
        retired: retired.slice(),
        // 场景分布 + urgent 总数：调试 UI / 测试用它们判断「有没有窗口外的常驻 urgent」。
        byScenario: byScenario,
        urgentCount: urgentCount,
        tasks: out
      };
    }
    function start() {
      var nxt = nextDueOfAll();
      if (nxt !== null) scheduleLoop(Math.max(0, nxt - nowMs()));
    }
    function stop() {
      if (timer !== null) { try { clearTimeout(timer); } catch (e) { lastTimerErr = truncText(errMsgOf(e), 80); } timer = null; }
      try { runtime.schedulerTimer = null; } catch (e2) { }
    }
    // 调试 UI 用的一行任务详情（保持数组形态，顺序=注册顺序）：字段与 stats().tasks 同源，
    // 空值统一给 0 / 空串，面板折叠详情直接渲染即可，不用再回查 stats。
    function list() {
      return Object.keys(tasks).map(function (id) {
        var t = tasks[id];
        var st = t.stats || {};
        return {
          id: id, scenario: t.scenario || 'other', level: t.level, priority: t.priority,
          urgent: !!t.urgent, deadlineAt: t.deadlineAt || 0, intervalMs: t.intervalMs, nextDue: t.nextDue,
          enabled: enabledOf(t), once: !!t.once,
          runs: st.runs || 0, errors: st.errors || 0, lastRunAt: st.lastRunAt || 0, lastError: st.lastError || '',
          avgMs: st.avgMs || 0, maxMs: st.maxMs || 0, slow: st.slow || 0, deferred: st.deferred || 0,
          capped: st.capped || 0, urgentRuns: st.urgentRuns || 0, skipped: st.skipped || 0, late: st.late || 0,
          breakerUntil: t.breakerUntil || 0
        };
      });
    }
    return {
      LEVELS: LEVEL_ORDER.slice(), LEVEL_CFG: LEVEL_CFG, TICK_MAX_MS: TICK_MAX_MS,
      // 场景固定次序（urgent 同 deadline 时的排序依据）与取值归一化，调试 UI / 测试共用。
      SCENARIOS: SCENARIO_ORDER.slice(), scenarioOf: scenarioOf,
      add: add, after: after, remove: remove, removePrefix: removePrefix, has: has, setEnabled: setEnabled, setUrgent: setUrgent,
      get: taskOf, list: list, stats: stats, tick: tick, start: start, stop: stop, _throttleLog: throttleLog,
      _setClock: setClock, _capState: capState, _retired: function () { return retired.slice(); }
    };
  })();
