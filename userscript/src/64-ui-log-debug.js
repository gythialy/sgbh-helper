      var logPage = el('div', 'display:none;');
      logPage.setAttribute('data-sgbh-tab-page', 'logs');
      var logSettingsWrap = elc('div', TW.card + ' pt-0.5', '');
      var logLevelRow = elc('div', 'flex flex-wrap items-center gap-2 my-2', '');
      logLevelRow.appendChild(elc('span', 'flex-none whitespace-nowrap text-slate-400 text-[13px]', '日志等级'));
      var logLevelSel = document.createElement('select');
      logLevelSel.className = TW.sel + ' w-24 min-w-0 flex-none';
      LEVEL_NAMES.forEach(function (ln) {
        var opt3 = document.createElement('option');
        opt3.value = ln;
        opt3.textContent = ln;
        if (cfg.logLevel === ln) opt3.selected = true;
        logLevelSel.appendChild(opt3);
      });
      logLevelSel.addEventListener('change', function () {
        runtime.config.logLevel = logLevelSel.value;
        saveConfig();
        Logger.info('config/change', 'log level changed', { logLevel: logLevelSel.value });
        try { Logger.renderLogEntries(); } catch (e) { }
      });
      logLevelRow.appendChild(logLevelSel);
      var exportBtn = elc('button', TW.btn, '导出日志');
      exportBtn.type = 'button';
      exportBtn.addEventListener('click', function () { Logger.exportJsonl(); });
      logLevelRow.appendChild(exportBtn);
      var clearLogsBtn = elc('button', TW.btnD, '清空日志');
      clearLogsBtn.type = 'button';
      clearLogsBtn.setAttribute('data-sgbh-log-clear', '1');
      logLevelRow.appendChild(clearLogsBtn);
      var logClearConfirm = elc('div', TW.dangerBox, '');
      logClearConfirm.style.display = 'none';
      logClearConfirm.setAttribute('data-sgbh-log-clear-confirm', '1');
      logClearConfirm.appendChild(elc('div', 'text-xs leading-[1.55] text-red-200 mb-1.5 break-words', '清空面板内日志（已导出的 .jsonl 不受影响），不可撤销。'));
      var _logClearBtns = elc('div', 'flex flex-wrap gap-2', '');
      var logClearConfirmBtn = elc('button', TW.btnD, '确认清空');
      logClearConfirmBtn.type = 'button';
      var logClearCancelBtn = elc('button', TW.btn, '取消');
      logClearCancelBtn.type = 'button';
      _logClearBtns.appendChild(logClearConfirmBtn);
      _logClearBtns.appendChild(logClearCancelBtn);
      logClearConfirm.appendChild(_logClearBtns);
      clearLogsBtn.addEventListener('click', function () { logClearConfirm.style.display = 'block'; });
      logClearCancelBtn.addEventListener('click', function () { logClearConfirm.style.display = 'none'; });
      logClearConfirmBtn.addEventListener('click', function () {
        logClearConfirm.style.display = 'none';
        Logger.clear();
      });
      logSettingsWrap.appendChild(logLevelRow);
      logSettingsWrap.appendChild(logClearConfirm);
      var logToolbar = elc('div', 'flex flex-wrap items-center gap-2 my-1 min-w-0', '');
      logToolbar.appendChild(elc('span', 'flex-none whitespace-nowrap text-slate-400 text-[13px]', '筛选'));
      var logFilterSel = document.createElement('select');
      logFilterSel.className = TW.sel + ' w-[110px] flex-none min-w-0';
      logFilterSel.setAttribute('aria-label', '日志筛选');
      ['ALL', 'DEBUG', 'INFO', 'WARN', 'ERROR'].forEach(function (ln2) {
        var o = document.createElement('option');
        o.value = ln2;
        o.textContent = ln2;
        logFilterSel.appendChild(o);
      });
      logFilterSel.value = 'ALL';
      logFilterSel.addEventListener('change', function () {
        runtime.logFilter = logFilterSel.value;
        try { Logger.renderLogEntries(); } catch (e) { }
      });
      logToolbar.appendChild(logFilterSel);
      var pauseChk = document.createElement('input');
      pauseChk.type = 'checkbox';
      pauseChk.checked = true;
      runtime.logPause = true;
      pauseChk.addEventListener('change', function () { runtime.logPause = pauseChk.checked; });
      var _pauseLab = elc('label', TW.chk + ' m-0', '');
      _pauseLab.appendChild(pauseChk);
      _pauseLab.appendChild(document.createTextNode('暂停自动滚底'));
      logToolbar.appendChild(_pauseLab);
      logSettingsWrap.appendChild(logToolbar);
      logPage.appendChild(logSettingsWrap);
      // 日志框给显式高度：内部滚动（工具栏不随日志滚走），自动滚底/暂停滚底才有实际滚动容器。
      // 日志页本身不改 display（switchTab 仍写 block）。
      var logBox = el('div',
        'height:calc(72vh - 210px);min-height:180px;overflow-y:auto;background:#020617;border:1px solid #1e293b;border-radius:8px;padding:6px;' +
        'font-family:Menlo,Consolas,monospace;font-size:12px;line-height:1.5;white-space:pre-wrap;word-break:break-all;',
        '');
      logBox.setAttribute('data-sgbh-logbox', '1');
      // 调试分区插在日志工具栏与日志框之间；日志框最后挂载，是日志页最后一个子节点。
      scrollWrap.appendChild(logPage);

      scrollWrap.appendChild(rallyPage);

      // 调试内容并入日志页（spec §2.4）：同一个页元素内追加「调试」分区，不复制 DOM。
      var debugPage = logPage;
      debugPage.setAttribute('data-sgbh-tab-page-legacy', 'debug');
      // R-21-7：分区标题「调试」用一级样式（14px + 分隔线），子标题同一样式（13px 弱化）
      // 且都不挂 data-sgbh-* 钩子。
      var DEBUG_SECTION_TITLE_CLS = 'font-semibold text-slate-100 text-[14px] mt-4 mb-1.5 pb-1 border-b border-slate-800/60';
      var DEBUG_SUB_TITLE_CLS = 'font-semibold text-slate-300 text-[13px] mt-3 mb-1';
      debugPage.appendChild(elc('div', DEBUG_SECTION_TITLE_CLS, '调试'));
      debugPage.appendChild(elc('div', DEBUG_SUB_TITLE_CLS, '定时任务'));
      var debugBody = elc('div', '', '');
      debugBody.setAttribute('data-sgbh-debug-body', '1');
      debugPage.appendChild(debugBody);
      // 「调度任务详情」：默认折叠，点标题展开；展开后逐条显示 Scheduler.list() 的详细字段。
      // 折叠态记在闭包 _schedExpanded 里，2s 周期的 refreshDebugView() 重刷不改它；
      // 折叠时连行都不建（不拼字符串、不碰 DOM），展开时每拍刷新、点开时立即渲染。
      var debugSchedTitle = elc('div', DEBUG_SUB_TITLE_CLS + ' cursor-pointer', '▸ 调度任务详情（0）');
      debugSchedTitle.setAttribute('data-sgbh-debug-sched-toggle', '1');
      debugSchedTitle.setAttribute('role', 'button');
      debugSchedTitle.setAttribute('tabindex', '0');
      debugSchedTitle.setAttribute('aria-expanded', 'false');
      debugPage.appendChild(debugSchedTitle);
      var debugSchedBody = el('div', 'display:none;max-height:220px;overflow-y:auto;', '');
      debugSchedBody.setAttribute('data-sgbh-debug-sched-body', '1');
      debugPage.appendChild(debugSchedBody);
      debugPage.appendChild(elc('div', DEBUG_SUB_TITLE_CLS, '当前状态'));
      var debugStateBody = elc('div', '', '');
      debugStateBody.setAttribute('data-sgbh-debug-state', '1');
      debugPage.appendChild(debugStateBody);
      // 「重算对比」小节（spec §9.1）：第三段静态子标题（不挂钩子）+ 唯一新钩子容器。
      // 固定 3 个汇总行 + ≤8 行 kind 明细 + 可选「其余」行（≤12 行），不折叠、不滚动、无按钮。
      debugPage.appendChild(elc('div', DEBUG_SUB_TITLE_CLS, '重算对比'));
      var debugCompareBody = elc('div', '', '');
      debugCompareBody.setAttribute('data-sgbh-debug-compare', '1');
      debugPage.appendChild(debugCompareBody);
      // 日志框最后挂载：文档序为 工具栏 → 调试分区 → 日志框。
      try { logPage.appendChild(logBox); } catch (eLogBoxAppend) { }
      function _dbgRow(label, val) {
        var r = elc('div', 'flex items-baseline gap-3 py-1 border-b border-slate-800/60', '');
        r.appendChild(elc('span', 'w-28 flex-none whitespace-nowrap text-[13px] text-slate-400', label));
        r.appendChild(elc('span', 'flex-1 min-w-0 text-[13px] text-slate-200 break-words', val));
        return r;
      }
      // 任务 id 比「框架发现」这类短标签长（discovery.frame-poll），标签列放宽到 w-36，
      // 其余样式与 _dbgRow 一致，两块调试区看起来是一套表格。
      function _schedRow(label, val) {
        var r = elc('div', 'flex items-baseline gap-3 py-1 border-b border-slate-800/60', '');
        r.appendChild(elc('span', 'w-36 flex-none whitespace-nowrap text-[13px] text-slate-400', label));
        r.appendChild(elc('span', 'flex-1 min-w-0 text-[13px] text-slate-200 break-words', val));
        return r;
      }
      // 「重算对比」行工厂：与 _dbgRow 同两列结构，标签列放宽到 w-44 以容 22 字符 kind 名。
      // 本容器所有行统一用它（不混用两种列宽）；行与子节点不挂 data-sgbh-* 属性。
      function _cmpRow(label, val) {
        var r = elc('div', 'flex items-baseline gap-3 py-1 border-b border-slate-800/60', '');
        r.appendChild(elc('span', 'w-44 flex-none whitespace-nowrap text-[13px] text-slate-400', label));
        r.appendChild(elc('span', 'flex-1 min-w-0 text-[13px] text-slate-200 break-words', val));
        return r;
      }
      // 数值格式：非有限值写「—」、整数原样、非整数量化到 3 位小数（spec §9.1）。
      function _cmpNum(v) {
        if (typeof v !== 'number' || !isFinite(v)) return '—';
        if (Math.floor(v) === v) return String(v);
        return String(Math.round(v * 1000) / 1000);
      }
      function _cmpStateText(s) {
        if (s === 'match') return '匹配';
        if (s === 'mismatch') return '失配';
        return '未知';
      }
      // kind 代号 → 业务中文描述（只影响调试页展示；ServerCompare 统计/导出的 kind 原名不变）。
      var _CMP_RALLY_GROUP_ZH = { alliance_camp: '山贼营寨', hero_rally: '英雄集结', zhujiu: '煮酒模式', lvbu: '吕布' };
      var _CMP_SETOUT_FIELD_ZH = {
        setoutType: '出征类型', nodeType: '节点类型', x: '坐标 X', y: '坐标 Y',
        timeMetaId: '行军时间配置', heroCount: '英雄数量', soldierTotal: '士兵总数',
        isTrusteeship: '托管状态', enableRallyRecommend: '集结推荐开关', serverType: '服务器类型'
      };
      var _CMP_KIND_ZH = {
        'caravan-grid-x': '马车坐标 X',
        'caravan-grid-y': '马车坐标 Y',
        'treasure-state-recompute': '宝藏状态提前改判',
        'rally-remain-sec': '集结剩余秒数',
        'queue-remain': '行军队列余位',
        'treasure-remain-sec': '宝藏倒计时秒数',
        'treasure-daily-remain': '宝藏每日剩余次数',
        'mobcamp-attack-limit-remain': '流寇营寨出征限制剩余秒数',
        'stamina-now': '当前体力',
        'day-zero': '跨天零点时刻'
      };
      function _cmpRallyGroupZh(g) {
        return _CMP_RALLY_GROUP_ZH[g] || String(g || '');
      }
      function _cmpKindLabelOf(kind) {
        var k = String(kind === null || kind === undefined ? '' : kind);
        if (hasOwnOf(_CMP_KIND_ZH, k)) return _CMP_KIND_ZH[k];
        if (k.indexOf('rally-daily-') === 0) return '集结每日次数（' + _cmpRallyGroupZh(k.slice(12)) + '）';
        if (k.indexOf('setout-') === 0) {
          var f = k.slice(7);
          return '出征参数·' + (_CMP_SETOUT_FIELD_ZH[f] || f);
        }
        return k;
      }
      function _cmpRecordLabelOf(label) {
        var t = String(label === null || label === undefined ? '' : label);
        if (t === 'queue remain') return '行军队列余位';
        if (t === 'stamina now') return '当前体力';
        if (t === 'day zero') return '跨天零点时刻';
        if (t.indexOf('rally daily ') === 0) return '集结每日次数（' + _cmpRallyGroupZh(t.slice(12)) + '）';
        if (t.indexOf('rally remain ') === 0) return '集结剩余秒数（' + t.slice(13) + '）';
        if (t.indexOf('treasure daily remain ') === 0) return '宝藏每日剩余次数（' + t.slice(22) + '）';
        if (t.indexOf('treasure remain ') === 0) return '宝藏倒计时秒数（' + t.slice(16) + '）';
        if (t.indexOf('treasure state recompute ') === 0) return '宝藏状态提前改判（' + t.slice(25) + '）';
        if (t.indexOf('mobcamp attack limit ') === 0) return '流寇营寨出征限制剩余秒数（' + t.slice(21) + '）';
        if (t.indexOf('caravan ') === 0) {
          var m = /^caravan\s+(\S+)\s+([xy])$/.exec(t);
          if (m) return '马车坐标 ' + m[2].toUpperCase() + '（' + m[1] + '）';
        }
        if (t.indexOf('setout ') === 0) {
          var f = t.slice(7);
          return '出征参数·' + (_CMP_SETOUT_FIELD_ZH[f] || f);
        }
        return t;
      }
      // 截断：超过 max 字符时取前 max 字符 + '…'。
      function _cmpTrim(s, max) {
        var text = String(s === null || s === undefined ? '' : s);
        return text.length > max ? (text.slice(0, max) + '…') : text;
      }
      // 按内容签名刷新：行文本（含读数时刻/计数）没变就不重建；变了只改节点文本（复用节点，
      // 选中的文字不会因为整块重建被清掉）。
      var _dbgSigs = { tasks: '', state: '', sched: '', compare: '' };
      var _dbgRows = { tasks: [], state: [], sched: [], compare: [] };
      function _dbgSigOf(rows) {
        return rows.map(function (rw) { return String(rw[0]) + '\u0003' + String(rw[1]); }).join('\u0001');
      }
      // makeRow：可选的行工厂（不给就用 _dbgRow），调度详情用它换成 _schedRow。
      function _dbgSync(container, cacheKey, rows, makeRow) {
        try {
          var mkRow = makeRow || _dbgRow;
          var arr = _dbgRows[cacheKey] || (_dbgRows[cacheKey] = []);
          for (var i = 0; i < rows.length; i++) {
            var row = arr[i];
            if (!row) {
              row = mkRow(rows[i][0], rows[i][1]);
              arr[i] = row;
              container.appendChild(row);
            } else {
              var kids = row.children || [];
              if (kids[0] && kids[0].textContent !== String(rows[i][0])) kids[0].textContent = String(rows[i][0]);
              if (kids[1] && kids[1].textContent !== String(rows[i][1])) kids[1].textContent = String(rows[i][1]);
            }
          }
          for (var j = rows.length; j < arr.length; j++) {
            if (arr[j]) { try { container.removeChild(arr[j]); } catch (eRm) { } }
            arr[j] = null;
          }
          arr.length = rows.length;
        } catch (eSync) { warnSwallowed('64-ui-log-debug/_dbgSync', eSync); }
      }
      function _dbgOn(off) { return off ? '运行中' : '已停止'; }
      var _DBG_MODE_ZH = { caravan: '马车查找', protect: '帮助查找', rob: '抢劫查找', all: '全部查找', treasure: '宝藏查找', rally: '集结监控' };
      function _dbgModeZh(m) { return _DBG_MODE_ZH[String(m || '')] || '未知模式'; }
      var _DBG_SCEN_ZH = { discovery: '发现', identity: '身份', maintenance: '维护', mobcamp: '流寇/营寨', quickgather: '一键采集', rally: '集结', session: '地图查找', treasure: '宝藏', ui: '界面' };
      function _dbgScenarioZh(s) { return _DBG_SCEN_ZH[String(s || '')] || String(s || '其他'); }
      // ---- 调度任务详情（默认折叠） ----
      // 展开态放闭包里：refreshDebugView() 每 2s 跑一次，不能把用户手动展开的面板又折回去。
      var _schedExpanded = false;
      // 数字格式求短：<1s 用 ms（整数），<60s 用一位小数的 s，再长用 m。
      function _schedMs(v) {
        var n = Math.round(Number(v));
        if (!isFinite(n) || n < 0) return '—';
        if (n < 1000) return n + 'ms';
        if (n < 60000) return (Math.round(n / 100) / 10) + 's';
        return Math.round(n / 60000) + 'm';
      }
      function _schedClockOf(ts) {
        var d = new Date(ts);
        var h = d.getHours(), m = d.getMinutes(), s = d.getSeconds();
        return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
      }
      // 一条任务的详情串：level/priority → 场景 → urgent/deadline → 周期/下次 → 启停 →
      // runs/errors → avg/max/slow → 顺延/超限（恒显，便于对照 stats）→ 其余非 0 才出现的计数。
      function _schedDetailOf(t, now) {
        var seg = [];
        seg.push(String(t.level || '—') + '/' + String(t.priority || '—'));
        seg.push('场景 ' + _dbgScenarioZh(t.scenario || 'other'));
        if (t.urgent) seg.push('urgent');
        if (t.deadlineAt) {
          var left = t.deadlineAt - now;
          seg.push('deadline ' + (left >= 0 ? ('剩余 ' + _schedMs(left)) : ('超期 ' + _schedMs(-left))));
        } else {
          seg.push('deadline —');
        }
        seg.push('周期 ' + _schedMs(t.intervalMs));
        seg.push('下次 ' + (t.nextDue ? (t.nextDue <= now ? ('已过期 ' + _schedMs(now - t.nextDue)) : ('+' + _schedMs(t.nextDue - now))) : '—'));
        seg.push(t.enabled ? '运行中' : '已停止');
        if (t.once) seg.push('once');
        seg.push('runs ' + (t.runs || 0));
        seg.push('errors ' + (t.errors || 0));
        seg.push('avg ' + _schedMs(t.avgMs) + ' / max ' + _schedMs(t.maxMs));
        seg.push('slow ' + (t.slow || 0));
        seg.push('顺延 ' + (t.deferred || 0));
        seg.push('超限 ' + (t.capped || 0));
        if (t.skipped) seg.push('跳过 ' + t.skipped);
        if (t.late) seg.push('late ' + t.late);
        if (t.urgentRuns) seg.push('urgent×' + t.urgentRuns);
        if (t.breakerUntil && t.breakerUntil > now) seg.push('熔断 ' + _schedMs(t.breakerUntil - now));
        if (t.lastRunAt) seg.push('上次 ' + _schedClockOf(t.lastRunAt));
        if (t.lastError) seg.push('错 ' + String(t.lastError).slice(0, 80));
        return seg.join(' · ');
      }
      // 标题恒刷新（计数变了要看得见），行只在展开时建；折叠时这一函数只写一次 textContent。
      function _schedRender() {
        try {
          var now = Date.now();
          var list = [];
          try { list = (typeof Scheduler !== 'undefined' && Scheduler && typeof Scheduler.list === 'function') ? Scheduler.list() : []; } catch (eList) { list = []; }
          var urgentN = 0;
          for (var i = 0; i < list.length; i++) { if (list[i] && list[i].urgent) urgentN++; }
          var titleTxt = (_schedExpanded ? '▾ ' : '▸ ') + '调度任务详情（' + list.length +
            (urgentN ? ' · urgent ' + urgentN : '') + '）';
          if (debugSchedTitle.textContent !== titleTxt) debugSchedTitle.textContent = titleTxt;
          var aria = _schedExpanded ? 'true' : 'false';
          if (debugSchedTitle.getAttribute('aria-expanded') !== aria) debugSchedTitle.setAttribute('aria-expanded', aria);
          if (!_schedExpanded) return;
          var srows = [];
          if (list.length === 0) srows.push(['—', '当前没有调度任务']);
          for (var j = 0; j < list.length; j++) srows.push([String(list[j].id), _schedDetailOf(list[j], now)]);
          var sig = _dbgSigOf(srows);
          if (sig !== _dbgSigs.sched) {
            _dbgSigs.sched = sig;
            _dbgSync(debugSchedBody, 'sched', srows, _schedRow);
          }
        } catch (eSched) { warnSwallowed('64-ui-log-debug/_schedRender', eSched); }
      }
      // 「重算对比」小节：只经 CaravanProto._serverCompare.view() 读内存（2s 刷新不读 storage）。
      // 行序固定：累计 → 最近 → 最近失配 → ≤8 行 kind 明细（失配降序 → 共降序 → kind 名升序）→ 可选「其余」。
      function _cmpRender() {
        try {
          var sc = (typeof CaravanProto !== 'undefined' && CaravanProto) ? CaravanProto._serverCompare : null;
          var v = (sc && typeof sc.view === 'function') ? sc.view() : null;
          var cnt = function (src, key) {
            var n = src ? src[key] : 0;
            return _cmpNum(typeof n === 'number' ? n : 0);
          };
          var rows = [];
          rows.push(['累计', '总 ' + cnt(v, 'total') + ' · 匹配 ' + cnt(v, 'match') +
            ' · 失配 ' + cnt(v, 'mismatch') + ' · 未知 ' + cnt(v, 'unknown')]);
          var last = (v && v.last) ? v.last : null;
          rows.push(['最近', last
            ? (_schedClockOf(last.at) + ' ' + _cmpKindLabelOf(last.kind) + ' · ' + _cmpStateText(last.state) + ' · 差 ' + _cmpNum(last.absDiff))
            : '—']);
          var lm = (v && v.lastMismatch) ? v.lastMismatch : null;
          var lmKindZh = lm ? _cmpKindLabelOf(lm.kind) : '';
          var lmLabelZh = lm ? _cmpRecordLabelOf(lm.label) : '';
          var lmTail = (lmLabelZh !== '' && lmLabelZh !== lmKindZh) ? (' · ' + _cmpTrim(lmLabelZh, 24)) : '';
          rows.push(['最近失配', lm
            ? (_schedClockOf(lm.at) + ' ' + lmKindZh + lmTail +
              ' · 差 ' + _cmpNum(Math.abs(lm.diff)) + ' · 本地 ' + _cmpNum(lm.local) + ' / 服务端 ' + _cmpNum(lm.server))
            : '—']);
          var bk = (v && v.byKind && typeof v.byKind === 'object') ? v.byKind : {};
          var names = Object.keys(bk).sort(function (a, b) {
            var sa = bk[a] || {}, sb = bk[b] || {};
            var ma = typeof sa.mismatch === 'number' ? sa.mismatch : 0;
            var mb = typeof sb.mismatch === 'number' ? sb.mismatch : 0;
            if (ma !== mb) return mb - ma;
            var ta = typeof sa.total === 'number' ? sa.total : 0;
            var tb = typeof sb.total === 'number' ? sb.total : 0;
            if (ta !== tb) return tb - ta;
            return a < b ? -1 : (a > b ? 1 : 0);
          });
          var shown = names.slice(0, COMPARE_VIEW_KIND_MAX);
          for (var i = 0; i < shown.length; i++) {
            var s = bk[shown[i]] || {};
            rows.push([_cmpTrim(_cmpKindLabelOf(shown[i]), COMPARE_VIEW_LABEL_MAX), '匹配 ' + cnt(s, 'match') +
              ' · 失配 ' + cnt(s, 'mismatch') + ' · 未知 ' + cnt(s, 'unknown') + ' · 共 ' + cnt(s, 'total')]);
          }
          var rest = names.slice(shown.length);
          if (rest.length > 0) {
            var m = 0, x = 0, u = 0, t = 0;
            for (var j = 0; j < rest.length; j++) {
              var rs = bk[rest[j]] || {};
              m += (typeof rs.match === 'number' ? rs.match : 0);
              x += (typeof rs.mismatch === 'number' ? rs.mismatch : 0);
              u += (typeof rs.unknown === 'number' ? rs.unknown : 0);
              t += (typeof rs.total === 'number' ? rs.total : 0);
            }
            rows.push(['其余', '其余 ' + rest.length + ' 类 · 匹配 ' + _cmpNum(m) + ' · 失配 ' +
              _cmpNum(x) + ' · 未知 ' + _cmpNum(u) + ' · 共 ' + _cmpNum(t)]);
          }
          var sig = _dbgSigOf(rows);
          if (sig !== _dbgSigs.compare) {
            _dbgSigs.compare = sig;
            _dbgSync(debugCompareBody, 'compare', rows, _cmpRow);
          }
        } catch (eCmp) { warnSwallowed('64-ui-log-debug/_cmpRender', eCmp); }
      }
      function _schedSetExpanded(on) {
        _schedExpanded = !!on;
        debugSchedBody.style.display = _schedExpanded ? 'block' : 'none';
        _schedRender();
      }
      debugSchedTitle.addEventListener('click', function () { _schedSetExpanded(!_schedExpanded); });
      // 键盘 Enter/Space 与 click 等效（标题挂 role=button + tabindex=0）。
      debugSchedTitle.addEventListener('keydown', function (ev) {
        var k = ev && ev.key;
        if (k === 'Enter' || k === ' ' || k === 'Spacebar') {
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          _schedSetExpanded(!_schedExpanded);
        }
      });
      function refreshDebugView() {
        try {
          var ss = runtime.searchSession || runtime.searchSessionRally || null;
          var rows = [
            ['框架发现', _dbgOn((typeof Scheduler !== 'undefined' && Scheduler) ? Scheduler.has('discovery.frame-poll') : runtime.framePollTimer !== null) + ' · 1500ms（L）'],
            ['场景监听', _dbgOn((typeof Scheduler !== 'undefined' && Scheduler) ? Scheduler.has('discovery.scene-watch') : runtime.framePollTimer !== null) + ' · 2000ms（L）'],
            ['身份复检', '未启用（按事件触发复检）'],
            ['身份重试', _dbgOn((typeof Scheduler !== 'undefined' && Scheduler) ? Scheduler.has('identity.initial-retry') : runtime.identityRetryTimer !== null) + ' · 第 ' + (runtime.initialRetryCount || 0) + '/' + 120 + ' 次'],
            ['地图采样', _dbgOn((typeof Scheduler !== 'undefined' && Scheduler) ? Scheduler.has('map.sampler') : runtime.samplerTimer !== null) + ' · 2500ms（L，会话内）'],
            ['查找会话', ss ? ('运行中：' + _dbgModeZh(ss.mode) + ' · 每 ' + (function () { try { return String(SearchSession._sessionIntervalMs()) + 'ms'; } catch (eIv) { return '—'; } })() + ' 检查') : '已停止'],
            ['集结按钮观察', (function () { try { return Scheduler.has('rally.button-confirm') ? '运行中 · 500ms（H）' : '空闲'; } catch (e) { return '空闲'; } })()],
            ['宝藏自动任务', (function () {
              // 窗口型：临期窗口内是 H/urgent 一次性任务，窗口外只留 L 级 watch 兜底（不再常驻 urgent）。
              try {
                if (Scheduler.has('treasure.auto-task')) return '窗口内 · H/urgent 待发（到点对齐）';
                if (Scheduler.has('treasure.auto-watch')) return '兜底观察 · 15000ms（L）';
                return '空闲';
              } catch (e2) { return '空闲'; }
            })()],
            ['界面状态刷新', '运行中 · 2000ms（L）'],
            ['调度队列', (function () {
              try {
                var st = Scheduler.stats();
                return '任务 ' + Object.keys(st.tasks).length + ' · urgent ' + (st.urgentCount || 0) +
                  ' · 运行 ' + st.totals.runs + ' · 错误 ' + st.totals.errors + ' · 延迟 ' + st.totals.late;
              } catch (eSt) { return '—'; }
            })()]
          ];
          var rowsSig = _dbgSigOf(rows);
          if (rowsSig !== _dbgSigs.tasks) {
            _dbgSigs.tasks = rowsSig;
            _dbgSync(debugBody, 'tasks', rows);
          }
          var srows = [
            ['锁定', runtime.locked ? ('已锁定' + (runtime.wheelOnlyLocked ? '（仅滚轮）' : '')) : '未锁定'],
            ['登录档案', runtime.currentProfileId ? IdentityGate.maskPlayerId(runtime.currentProfileId) : (runtime.lastConfirmedProfileId ? IdentityGate.maskPlayerId(runtime.lastConfirmedProfileId) : '未获取到')],
            ['查找会话', ss ? (_dbgModeZh(ss.mode) + ' · 已运行 ' + Math.floor(((Date.now() - (ss.startedAt || Date.now())) / 1000)) + 's') : '无'],
            ['已扫描格', ss && ss.visitedCells ? ss.visitedCells.size : 0],
            ['地图登记', runtime.mapRegistry ? runtime.mapRegistry.size : 0],
            ['运行环境', (((runtime.discovered && runtime.discovered.logicWin) ? '游戏数据已就绪' : '游戏数据未就绪') + ' / ' + ((runtime.discovered && runtime.discovered.canvasEl) ? '页面已就绪' : '页面未就绪'))]
          ];
          var srowsSig = _dbgSigOf(srows.map(function (rw) { return [rw[0], String(rw[1])]; }));
          if (srowsSig !== _dbgSigs.state) {
            _dbgSigs.state = srowsSig;
            _dbgSync(debugStateBody, 'state', srows.map(function (rw) { return [rw[0], String(rw[1])]; }));
          }
          // 调度任务详情：标题计数每拍都刷新；展开态下逐任务行也在这里刷新（折叠时内部直接返回）。
          _schedRender();
          _cmpRender();
        } catch (eDbg2) { warnSwallowed('64-ui-log-debug/refreshDebugView', eDbg2); }
      }
      // 建完 DOM 先把标题计数填对（此时仍折叠，_schedRender 只写一行 textContent）。
      // 「重算对比」不在这里首填：view() 会触发 ensureLoaded()，而 §9.3.1 要求脚本初始化阶段
      // 不读 storage（也让测试能在 bootHelper 之后注入 GM_getValue）。首填由首次
      // refreshDebugView() 完成（切到调试页时的 switchTab、或 2s 刷新任务的第一次触发）。
      _schedRender();
      try { runtime.refreshDebugViewFn = refreshDebugView; } catch (eDbgExp) { }
    }

    function togglePanel() {
      if (open) closePanel();
      else openPanel();
    }

    function openPanel() {
      if (!bodyEl) return;
      open = true;
      bodyEl.style.display = 'flex';
      // 面板按浮球所在角落重排一次（覆盖「关着时拖过浮球」与外部直接调 openPanel()）。
      try { reflowFabAndPanel(); } catch (eOpenReflow) { warnSwallowed('64-ui-log-debug/openPanel', eOpenReflow); }
      switchTab(currentTab);
      try { refreshSessionStatusOuter(); } catch (eOpenSt) { }
      try { Logger.renderLogEntries(); } catch (e) { }
    }

    function closePanel() {
      if (!bodyEl) return;
      open = false;
      bodyEl.style.display = 'none';
      if (runtime.pendingCapture) {
        KeyBindings.cancelCapture();
      }
    }

    function inject() {
      if (root) return root;
      if (window.top !== window) return null;
      createPanelDOM();
      try { KeyBindings.refreshBindingListUi(); } catch (e) { }
      try { IdentityGate.renderIdentityPanel(); } catch (e2) { }
      try { PanelQueries.renderCandidatesPanel(); } catch (e3) { }
      switchTab('candidates');
      Logger.debug('ui/inject', 'panel injected', { runId: runtime.runId });
      return root;
    }

    function refreshSessionStatusOuter() {
      try {
        if (window.__sgbhRefreshSessionStatus) window.__sgbhRefreshSessionStatus();
      } catch (e) { }
    }
    return {
      inject: inject,
      openPanel: openPanel,
      closePanel: closePanel,
      togglePanel: togglePanel,
      switchTab: switchTab,
      refreshNetLatencyCard: function () { try { if (typeof _overviewCards !== 'undefined' && _overviewCards && _overviewCards.refreshNetLatency) _overviewCards.refreshNetLatency(); } catch (eNlUi) { } },
      refreshSettingsControls: refreshSettingsControls,
      refreshSettingsEditTarget: refreshSettingsEditTarget,
      refreshSessionStatus: refreshSessionStatusOuter,
      isOpen: function () { return open; }
    };
  })();

