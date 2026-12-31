      var resultSessionWrap = elc('div', TW.card, '');
      resultSessionWrap.setAttribute('data-sgbh-result-session', '1');
      var sessionBtnsByMode = {};
      var stopBtnEl = null;
      function sessionBtn(text, fn, modeKey, cls) {
        var b = elc('button', cls || TW.btn, text);
        b.type = 'button';
        b.setAttribute('data-sgbh-session-btn', modeKey || '');
        b.addEventListener('click', function () { try { fn(); } catch (e) { Logger.warn('session/error', 'session action failed', { error: String(e && e.message || e) }); } refreshSessionStatus(); });
        if (modeKey) sessionBtnsByMode[modeKey] = b;
        return b;
      }
      // 「地图查找」标题行：标题在左；右侧动作区依次「开始查找 / 停止」与「数据诊断」。
      // 开始查找按钮从 sessionRow 移到这里（和诊断按钮并排，窄宽自动换行）。
      var mapTitleRow = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;min-width:0;', '');
      mapTitleRow.setAttribute('data-sgbh-map-title-row', '1');
      mapTitleRow.appendChild(elc('div', TW.cardT, '地图查找'));
      var mapTitleActions = el('div', 'display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;min-width:0;', '');
      mapTitleActions.setAttribute('data-sgbh-map-title-actions', '1');
      var _findAllBtn = sessionBtn('开始', function () {
        var ssCur = runtime.searchSession;
        if (ssCur && String(ssCur.mode || '') !== 'rally') { SearchSession.stop('manual', true, 'map'); return; }
        startSearchFromPanel();
      }, 'all', TW.btnP);
      _findAllBtn.style.flex = '0 0 auto';
      mapTitleActions.appendChild(_findAllBtn);
      var _mapDiagBtn = elc('button', TW.btnSm, '数据诊断');
      _mapDiagBtn.type = 'button';
      _mapDiagBtn.style.minWidth = '84px';
      _mapDiagBtn.style.flex = '0 0 auto';
      _mapDiagBtn.setAttribute('data-sgbh-session-btn', 'diagnose');
      _mapDiagBtn.title = '数据诊断：检查游戏数据是否可读取';
      _mapDiagBtn.addEventListener('click', function () {
        if (_mapDiagBtn.disabled) return;
        try { SearchSession.diagnose('panel-diag'); } catch (e) { Logger.warn('session/error', 'diagnose failed', { error: String(e && e.message || e) }); }
      });
      // 「数据诊断」移到「当前数据」标题行（用户 1.0.11 要求）；这里保留容器供移动复用。
      sessionBtnsByMode['diagnose'] = _mapDiagBtn;
      mapTitleRow.appendChild(mapTitleActions);
      resultSessionWrap.appendChild(mapTitleRow);
      var sessionHintEl = elc('div', 'text-xs leading-[1.55] text-amber-400 break-words', '');
      sessionHintEl.setAttribute('data-sgbh-session-hint', '1');
      resultSessionWrap.appendChild(sessionHintEl);
      var sessionTargetsRow = elc('div', 'flex flex-wrap items-center gap-2 my-1 min-w-0', '');
      sessionTargetsRow.setAttribute('data-sgbh-session-targets', '1');
      sessionTargetsRow.appendChild(elc('span', 'flex-none whitespace-nowrap text-[13px] text-slate-400', '本次目标'));
      var sessionTargetCarChk = document.createElement('input');
      sessionTargetCarChk.type = 'checkbox';
      sessionTargetCarChk.setAttribute('data-sgbh-session-target', 'caravan');
      sessionTargetCarChk.setAttribute('aria-label', '本次目标：马车');
      var sessionTargetCarLab = elc('label', TW.chk + ' my-0', '');
      sessionTargetCarLab.appendChild(sessionTargetCarChk);
      sessionTargetCarLab.appendChild(document.createTextNode('马车'));
      sessionTargetsRow.appendChild(sessionTargetCarLab);
      var _stInit = sessionTargetsOf();
      sessionTargetCarChk.checked = _stInit.caravan;
      var sessionTargetTreChk = document.createElement('input');
      sessionTargetTreChk.type = 'checkbox';
      sessionTargetTreChk.setAttribute('data-sgbh-session-target', 'treasure');
      sessionTargetTreChk.setAttribute('aria-label', '本次目标：宝藏');
      var sessionTargetTreLab = elc('label', TW.chk + ' my-0', '');
      sessionTargetTreLab.appendChild(sessionTargetTreChk);
      sessionTargetTreLab.appendChild(document.createTextNode('宝藏'));
      sessionTargetsRow.appendChild(sessionTargetTreLab);
      sessionTargetTreChk.checked = _stInit.treasure;
      var sessionRobSweepChk = document.createElement('input');
      sessionRobSweepChk.type = 'checkbox';
      sessionRobSweepChk.setAttribute('data-sgbh-session-rob-sweep', '1');
      sessionRobSweepChk.setAttribute('aria-label', '扫描盟外宝藏');
      sessionRobSweepChk.checked = _stInit.robSweep;
      var sessionRobSweepLab = elc('label', TW.chk + ' my-0', '');
      sessionRobSweepLab.appendChild(sessionRobSweepChk);
      sessionRobSweepLab.appendChild(document.createTextNode('扫描盟外宝藏'));
      sessionTargetsRow.appendChild(sessionRobSweepLab);
      resultSessionWrap.appendChild(sessionTargetsRow);
      // 清单 pane 不在这里建：总览的「地图查找」卡只留会话控制，清单在 63 直接建进马车/宝藏页。
      var mapListTab = 'caravan';
      // 兼容壳：旧调用点（隐藏的帮助/抢劫按钮）仍可切页，内部改为顶层 switchTab。
      function setMapListTab(k) {
        mapListTab = (k === 'treasure') ? 'treasure' : 'caravan';
        try { UiPanel.switchTab(mapListTab); } catch (eTab) { }
      }
      // sessionRow 只保留历史/隐藏按钮（帮助 / 抢劫 / 停会话）：开始查找与数据诊断已在标题行。
      var sessionRow = elc('div', TW.actRow, '');
      sessionRow.setAttribute('data-sgbh-session-row', '1');
      var _protectBtn = sessionBtn('帮助', function () { setMapListTab('treasure'); SearchSession.start('protect', ['protect']); }, 'protect', TW.btn);
      _protectBtn.style.display = 'none';
      sessionRow.appendChild(_protectBtn);
      var _robBtn = sessionBtn('抢劫', function () { setMapListTab('treasure'); SearchSession.start('rob', ['rob']); }, 'rob', TW.btn);
      _robBtn.style.display = 'none';
      sessionRow.appendChild(_robBtn);
      stopBtnEl = sessionBtn('停会话', function () { SearchSession.stop('manual', true, 'all'); }, 'stop', TW.btn);
      stopBtnEl.style.display = 'none';
      sessionRow.appendChild(stopBtnEl);
      resultSessionWrap.appendChild(sessionRow);
      var _diagProgWrap = el('div', 'margin-top:8px;display:none;', '');
      _diagProgWrap.setAttribute('data-sgbh-diag-progress', '1');
      var _diagProgHead = el('div', 'display:flex;justify-content:space-between;font-size:12px;color:#94a3b8;margin-bottom:4px;white-space:nowrap;', '');
      var _diagProgStepEl = elc('span', '', '检查中 1 / 3');
      var _diagProgPctEl = elc('span', '', '33%');
      _diagProgHead.appendChild(_diagProgStepEl);
      _diagProgHead.appendChild(_diagProgPctEl);
      _diagProgWrap.appendChild(_diagProgHead);
      var _diagProgTrack = el('div', 'height:6px;border-radius:9999px;background:#1e293b;overflow:hidden;', '');
      var _diagProgBar = el('div', 'height:100%;border-radius:9999px;background:#38bdf8;width:33%;', '');
      _diagProgTrack.appendChild(_diagProgBar);
      _diagProgWrap.appendChild(_diagProgTrack);
      var _diagProgTextEl = elc('div', TW.note + ' mt-1', '框架与身份');
      _diagProgWrap.appendChild(_diagProgTextEl);
      resultSessionWrap.appendChild(_diagProgWrap);
      var _diagStepNames = ['框架与身份', '主城与场景', '集结/马车/宝藏'];
      try {
        if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._setDiagProgressUi === 'function') {
          SearchSession._setDiagProgressUi(function (st) {
            try {
              if (st && st.running) {
                _diagProgWrap.style.display = 'block';
                _diagProgStepEl.textContent = '检查中 ' + st.step + ' / ' + st.total;
                _diagProgPctEl.textContent = st.pct + '%';
                _diagProgBar.style.width = st.pct + '%';
                _diagProgTextEl.textContent = _diagStepNames[st.step - 1] || '';
                _mapDiagBtn.disabled = true;
                _mapDiagBtn.title = '正在诊断，请稍候';
                _mapDiagBtn.textContent = '数据诊断';
              } else {
                _diagProgWrap.style.display = 'none';
                _mapDiagBtn.disabled = false;
                _mapDiagBtn.title = '数据诊断：检查游戏数据是否可读取';
                _mapDiagBtn.textContent = '数据诊断';
              }
            } catch (eDp) { warnSwallowed('62-ui-session-map/setMapListTab', eDp); }
          });
        }
      } catch (eDg) { warnSwallowed('62-ui-session-map/setMapListTab', eDg); }
      var rallyMonitorCard = elc('div', TW.card, '');
      rallyMonitorCard.setAttribute('data-sgbh-rally-monitor', '1');
      // 标题 / 开始·停止按钮 / 队列读数放同一行（原先竖排三行）：flex + 可换行，
      // 320px 窄屏放不下时队列读数自己折到下一行，不溢出容器。
      var rallyHeaderRow = elc('div', 'flex flex-wrap items-center gap-2 my-1', '');
      rallyHeaderRow.setAttribute('data-sgbh-rally-monitor-head', '1');
      rallyHeaderRow.style.display = 'flex';
      rallyHeaderRow.style.flexWrap = 'wrap';
      rallyHeaderRow.style.alignItems = 'center';
      rallyHeaderRow.style.gap = '8px';
      var rallyTitleEl = elc('div', TW.cardT, '集结监控');
      // TW.cardT 自带 mb-1.5 的块级间距：同排里把 margin 抵消掉，标题不再把行高撑开。
      rallyTitleEl.style.margin = '0';
      rallyTitleEl.style.flex = '0 0 auto';
      rallyHeaderRow.appendChild(rallyTitleEl);
      // 候选页三个启停按钮静止态文案统一为「开始」（运行中为「停止」）。
      var _rallyMonitorBtn = sessionBtn('开始', function () {
        var _ssRallyNow = runtime.searchSessionRally || null;
        if (_ssRallyNow && _ssRallyNow.mode === 'rally') SearchSession.stop('manual', true, 'rally');
        else SearchSession.start('rally', []);
      }, 'rally', TW.btnP);
      _rallyMonitorBtn.style.flex = '0 0 auto';
      _rallyMonitorBtn.style.marginLeft = 'auto';
      var rallyQueueRow = elc('div', 'min-w-0', '');
      rallyQueueRow.style.flex = '0 1 auto';
      rallyQueueRow.style.minWidth = '0';
      var rallyQueueEl = elc('span', TW.meta, '行军队列未获取到，已暂停出征');
      rallyQueueEl.setAttribute('data-sgbh-rally-queue', '1');
      rallyQueueRow.appendChild(rallyQueueEl);
      rallyHeaderRow.appendChild(rallyQueueRow);
      rallyHeaderRow.appendChild(_rallyMonitorBtn);
      rallyMonitorCard.appendChild(rallyHeaderRow);
      // 除了自己的队列，这里还要显示「盟友发起的集结」：按类型计数（吕布 / 山贼营寨 / 英雄集结 / 煮酒模式）。
      var rallyAllyRow = elc('div', 'my-1 min-w-0', '');
      var rallyAllyEl = elc('span', TW.meta, '盟友发起 0 个');
      rallyAllyEl.setAttribute('data-sgbh-rally-ally-info', '1');
      rallyAllyRow.appendChild(rallyAllyEl);
      rallyMonitorCard.appendChild(rallyAllyRow);
      // 分类型独立启用开关 + 每类今日参与次数（非吕布三类各 50 次上限；吕布只显示标签、不显示次数）。
      // 吕布 → protocolJoin.enabled；其余三组 → normalJoin.targetTypes 的组 keys + normalJoin.enabled。
      // 标签一律用通用名（吕布 / 山贼营寨 / 英雄集结 / 煮酒模式）：不在监控卡里写「当前首领名」或「（当前未开启）」。
      var _rallySwitchDefs = [
        { key: 'lvbu', label: '吕布' },
        { key: 'alliance_camp', label: '山贼营寨', groupKey: 'alliance_camp' },
        { key: 'hero_rally', label: '英雄集结', groupKey: 'hero_rally' },
        { key: 'zhujiu', label: '煮酒模式', groupKey: 'zhujiu' }
      ];
      var _rallySwitchChks = {};
      var _rallySwitchLabels = {};
      var _rallySwitchCounts = {};
      // 四类开关排成 2×2 网格（创建顺序不变：吕布 → 山贼营寨 → 英雄集结 → 煮酒模式）。
      var rallySwitchWrap = el('div', 'display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:4px 10px;margin:4px 0 0;', '');
      rallySwitchWrap.setAttribute('data-sgbh-rally-monitor-switches', '1');
      _rallySwitchDefs.forEach(function (def) {
        var item = el('div', 'display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap;', '');
        item.setAttribute('data-sgbh-rally-monitor-item', def.key);
        var chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = false;
        chk.setAttribute('data-sgbh-rally-monitor-switch', def.key);
        chk.setAttribute('aria-label', '集结监控参与：' + def.label);
        chk.addEventListener('change', function () {
          try { onRallyGroupSwitchChange(def, chk); }
          catch (eSw) { Logger.warn('rally/switch', 'rally switch change failed', { group: def.key, error: String(eSw && eSw.message || eSw) }); }
        });
        var lab = elc('label', TW.chk + ' my-0', '');
        lab.appendChild(chk);
        var labTxt = el('span', '', def.label);
        labTxt.setAttribute('data-sgbh-rally-monitor-switch-label', def.key);
        lab.appendChild(labTxt);
        item.appendChild(lab);
        // 吕布不限次 → 不显示次数（只显示「吕布」标签）。
        var cnt = null;
        if (def.key !== 'lvbu') {
          cnt = el('span', 'text-[11px] text-slate-400 whitespace-nowrap', '');
          cnt.setAttribute('data-sgbh-rally-daily-count', def.key);
          item.appendChild(cnt);
        }
        _rallySwitchChks[def.key] = chk;
        _rallySwitchLabels[def.key] = labTxt;
        _rallySwitchCounts[def.key] = cnt;
        rallySwitchWrap.appendChild(item);
      });
      rallyMonitorCard.appendChild(rallySwitchWrap);

      // 「关注发起人（加星）」区 —— 合并进总览「当前数据」卡内的子区（不再单独占一张卡）。
      // 只读游戏内加星/关注：① localStorage alliance_war_collect<roleId>（值非 0）；
      // ② 实时 massDatas[].collectTime>0 的 attacker.roleId。没有白名单，只按 roleId 去重，
      // 显示 用户名（来自 massDatas.attacker 缓存）+ 脱敏ID；读不到用户名显示「未知用户名」。
      // 该加星/关注只用于 吕布集结 的匹配与优先级（普通集结不使用）。
      var followStarCard = el('div', 'margin-top:6px;', '');
      followStarCard.setAttribute('data-sgbh-follow-card', '1');
      followStarCard.setAttribute('data-sgbh-rally-follow-card', '1');
      // 一行式：标题 + 加星 N 人 + 展开（children[0] 仍是标题元素）；名单与说明放折叠区。
      var fsTitle = elc('div', TW.cardT + ' mb-0', '关注发起人（加星）');
      followStarCard.appendChild(fsTitle);
      var followStarSummaryRow = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0;', '');
      var followStarEcho = elc('div', TW.meta, '加星 0 人');
      followStarEcho.setAttribute('data-sgbh-rally-follow-echo', '1');
      followStarSummaryRow.appendChild(followStarEcho);
      var followStarToggle = elc('button', TW.btnSm, '展开');
      followStarToggle.type = 'button';
      followStarToggle.style.marginLeft = 'auto';
      followStarToggle.setAttribute('data-sgbh-follow-toggle', '1');
      followStarSummaryRow.appendChild(followStarToggle);
      fsTitle.appendChild(followStarSummaryRow);
      var followStarCollapse = el('div', 'display:none;', '');
      followStarCollapse.setAttribute('data-sgbh-follow-collapsed', '1');
      followStarCollapse.appendChild(elc('div', TW.meta, '只读游戏内加星；仅用于吕布集结的匹配与优先级。'));
      var followStarListEl = el('div', 'margin:4px 0;', '');
      followStarListEl.setAttribute('data-sgbh-rally-follow-list', '1');
      followStarCollapse.appendChild(followStarListEl);
      followStarCard.appendChild(followStarCollapse);
      followStarToggle.addEventListener('click', function () {
        var onNow = followStarCollapse.style.display === 'none';
        followStarCollapse.style.display = onNow ? 'block' : 'none';
        followStarToggle.textContent = onNow ? '收起' : '展开';
      });
      function refreshFollowStarCard() {
        // 卡片构建前的早期调用（函数声明已提升但元素还没建）直接跳过，构建后下一次刷新补上。
        if (!followStarListEl || !followStarEcho) return;
        try {
          var st = null;
          try { st = SearchSession.rallyFollowStarExport(null); } catch (e0) { st = null; }
          var list = (st && Array.isArray(st.list)) ? st.list : [];
          var src = (st && st.bySource) ? st.bySource : {};
          followStarListEl.innerHTML = '';
          followStarEcho.setAttribute('data-sgbh-rally-follow-count', String(list.length));
          followStarEcho.setAttribute('data-sgbh-rally-follow-live', String(src.live || 0));
          followStarEcho.setAttribute('data-sgbh-rally-follow-storage', String(src.storage || 0));
          // 摘要行只写人数：来源分项只作数据钩子（data-sgbh-rally-follow-live/-storage）与行内来源标签，
          // 用户读到的是一句「加星 N 人」。
          followStarEcho.textContent = '加星 ' + list.length + ' 人';
          if (list.length === 0) {
            followStarListEl.appendChild(elc('div', TW.empty, '暂无加星/关注'));
            return;
          }
          list.forEach(function (en) {
            var rid = String((en && en.roleId) || '');
            var nm = String((en && en.name) || '').trim();
            var row = el('div', 'display:flex;gap:8px;align-items:center;margin:3px 0;', '');
            row.setAttribute('data-sgbh-rally-follow-row', rid);
            var nameTxt = nm !== '' ? nm : '未知用户名';
            row.appendChild(el('span', 'flex:1;color:#f1f5f9;word-break:break-all;', nameTxt + '（' + IdentityGate.maskPlayerId(rid) + '）'));
            var srcList = [];
            if (en && en.sources) {
              if (en.sources.starLive) srcList.push('实时');
              if (en.sources.starStorage) srcList.push('本地');
            }
            if (srcList.length > 0) row.appendChild(el('span', TW.meta, srcList.join('/')));
            followStarListEl.appendChild(row);
          });
        } catch (e1) { warnSwallowed('62-ui-session-map/refreshFollowStarCard', e1); }
      }
      function rallySwitchGroupOf(key) {
        var k = String(key || '');
        var hit = null;
        NORMAL_JOIN_TARGET_GROUPS.forEach(function (g) { if (g.key === k) hit = g; });
        return hit;
      }
      // 开关文案：监控卡一律用通用标签（吕布 / 山贼营寨 / 英雄集结 / 煮酒模式）。
      // 不再把当前赛季首领名或「（当前未开启）」后缀写进监控卡 ——
      // 首领名会随赛季变、也容易让人误以为只有某个英雄；真实目标首领筛选仍在设置页。
      function rallySwitchLabelNowOf(def) {
        if (!def) return '';
        return String(def.label || '');
      }
      // 勾选语义（与设置页两处口径一致）：
      //   吕布 → protocolJoin.enabled；
      //   其他三类 → 该组 keys 全部在 normalJoin.targetTypes 里，且 normalJoin.enabled=true。
      // 勾选即启用该组并确保对应总开关打开；取消即删除该组 keys；三个普通组全不勾时关掉普通集结总开关。
      function onRallyGroupSwitchChange(def, chk) {
        if (!def || !chk) return;
        if (runtime.locked) {
          try { refreshRallyMonitorSwitches(); } catch (eLock) { }
          return;
        }
        var checked = !!chk.checked;
        var w = writeRallyTarget();
        if (def.key === 'lvbu') {
          w.prof.rally.protocolJoin = normalizeProtocolJoin(w.prof.rally.protocolJoin, w.prof.rally.protocolJoin);
          w.prof.rally.protocolJoin.enabled = checked;
          w.prof.rally = normalizeRally(w.prof.rally, w.prof.rally);
          saveConfig();
          Logger.info('config/change', 'monitor switch changed', {
            group: 'lvbu', keys: ['lvbu'], checked: String(checked),
            protocolJoinEnabled: String(!!w.prof.rally.protocolJoin.enabled),
            profile: w.label
          });
        } else {
          var grp = rallySwitchGroupOf(def.key);
          if (!grp) return;
          w.prof.rally.normalJoin = normalizeNormalJoin(w.prof.rally.normalJoin, null);
          // 勾选时：普通集结原本没启用 → 以该类 keys 覆盖 targetTypes（只启用这一类，
          // 不被旧默认值/仅作预设的勾选带着一起发）；原本已启用 → 在现有列表上追加（保留已启用的其他类）。
          var wasEnabled = (w.prof.rally.normalJoin.enabled === true);
          var list = wasEnabled ? normalizeNormalTargetTypes(w.prof.rally.normalJoin.targetTypes, []).slice() : [];
          grp.keys.forEach(function (k) {
            var idx = list.indexOf(k);
            if (checked && idx === -1) list.push(k);
            if (!checked && idx !== -1) list.splice(idx, 1);
          });
          w.prof.rally.normalJoin.targetTypes = normalizeNormalTargetTypes(list, []);
          if (checked) {
            w.prof.rally.normalJoin.enabled = true;
          } else if ((w.prof.rally.normalJoin.targetTypes || []).length === 0) {
            w.prof.rally.normalJoin.enabled = false;
          }
          w.prof.rally = normalizeRally(w.prof.rally, w.prof.rally);
          saveConfig();
          Logger.info('config/change', 'monitor switch changed', {
            group: grp.key, keys: grp.keys.slice(), checked: String(checked),
            targetTypes: (w.prof.rally.normalJoin.targetTypes || []).slice(),
            normalJoinEnabled: String(!!w.prof.rally.normalJoin.enabled),
            empty: (w.prof.rally.normalJoin.targetTypes || []).length === 0,
            replacedTargets: String(checked && !wasEnabled),
            profile: w.label
          });
        }
        // 设置页对应开关同步 + 运行中的集结会话即时按新配置发送（改类型不需要重启）
        try { refreshSettingsControls(); } catch (eRsc) { }
        try {
          if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession.restartTimerIfRally === 'function') {
            SearchSession.restartTimerIfRally();
          }
        } catch (eSwT) { warnSwallowed('62-ui-session-map/onRallyGroupSwitchChange', eSwT); }
        try { refreshSessionStatus(); } catch (eSwS) { }
        try { PanelQueries.renderCandidatesPanel(); } catch (eSwP) { }
      }
      function refreshRallyMonitorSwitches() {
        try {
          if (!_rallySwitchChks || !_rallySwitchDefs) return;
          var rw = writeTarget();
          var rcfgNow = normalizeRallyCached(rw.prof ? rw.prof.rally : null);
          var pjNow = rcfgNow.protocolJoin || normalizeProtocolJoin(null, null);
          var njNow = normalizeNormalJoinCached(rcfgNow.normalJoin);
          var lockedNow = !!runtime.locked;
          var statusNow = null;
          try {
            statusNow = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._rallyDailyStatus === 'function')
              ? SearchSession._rallyDailyStatus() : null;
          } catch (eSt) { statusNow = null; }
          _rallySwitchDefs.forEach(function (def) {
            var chk = _rallySwitchChks[def.key];
            if (!chk) return;
            var onNow = false;
            if (def.key === 'lvbu') {
              onNow = (pjNow.enabled === true);
            } else {
              var grp = rallySwitchGroupOf(def.key);
              onNow = !!(njNow.enabled === true && grp && grp.keys.every(function (k) { return (njNow.targetTypes || []).indexOf(k) !== -1; }));
            }
            chk.checked = onNow;
            chk.disabled = lockedNow;
            chk.title = lockedNow ? '已锁定，无法修改' : '';
            var labEl = _rallySwitchLabels[def.key];
            if (labEl) {
              var labTxt = rallySwitchLabelNowOf(def);
              if (labEl.textContent !== labTxt) labEl.textContent = labTxt;
            }
            var cntEl = _rallySwitchCounts[def.key];
            // 吕布不显示次数（只显示「吕布」标签）。
            if (!cntEl || !statusNow || !statusNow[def.key]) return;
            var dNow = statusNow[def.key];
            // 次数文案只写「x/50」（满 50 也就是 50/50，不加「已满」「今日不再参与」），
            // 开关勾选状态不受次数影响。
            var cntTxt = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._rallyDailyCountTextOf === 'function')
              ? SearchSession._rallyDailyCountTextOf(def.key, statusNow)
              : (dNow.effective + '/' + dNow.limit);
            if (cntEl.textContent !== cntTxt) cntEl.textContent = cntTxt;
            cntEl.setAttribute('data-sgbh-rally-daily-full', dNow.full ? '1' : '0');
            cntEl.setAttribute('data-sgbh-rally-daily-local', String(dNow.local));
            cntEl.setAttribute('data-sgbh-rally-daily-official', (dNow.official === null || dNow.official === undefined) ? '' : String(dNow.official));
            cntEl.setAttribute('data-sgbh-rally-daily-effective', String(dNow.effective));
            // 双账本分项（本地 / 官方）只走 data-sgbh-rally-daily-local/-official 数据钩子，
            // tooltip 只给用户一句「今日计数（日期）+ 上限/不限次」。
            cntEl.title = '今日计数（' + dNow.date + '）' + (dNow.unlimited ? '：不限次' : ('：上限 ' + dNow.limit));
          });
        } catch (eRsw) { warnSwallowed('62-ui-session-map/refreshRallyMonitorSwitches', eRsw); }
      }
      function fmtClock(ts) {
        var d = new Date(typeof ts === 'number' ? ts : 0);
        var p2c = function (n) { return (n < 10 ? '0' : '') + n; };
        return p2c(d.getHours()) + ':' + p2c(d.getMinutes()) + ':' + p2c(d.getSeconds());
      }
      function sessionTargetsOf() {
        var st = runtime.sessionTargets;
        var carSel = (st && typeof st.caravan === 'boolean') ? !!st.caravan : true;
        var treSel = (st && typeof st.treasure === 'boolean') ? !!st.treasure : true;
        if (!st && runtime.config && runtime.config.sessionTargets) st = runtime.config.sessionTargets;
        var sweepSel = !!(st && st.robSweep === true);
        return { caravan: carSel, treasure: treSel, robSweep: sweepSel, carOn: true, treOn: true };
      }
      var _startBlockHints = {
        '已锁定，无法开始查找': true,
        '未获取到当前登录档案，无法开始查找': true,
        '本配置已停用，无法开始查找': true
      };
      function startBlockOf() {
        if (runtime.locked) return { disabled: true, title: '', hint: '已锁定，无法开始查找' };
        var p = (typeof activeProfile === 'function') ? activeProfile() : null;
        if (!p) return { disabled: true, title: '', hint: '未获取到当前登录档案，无法开始查找' };
        if (p.masterEnabled === false) return { disabled: true, title: '', hint: '本配置已停用，无法开始查找' };
        var tg = sessionTargetsOf();
        if (!tg.caravan && !tg.treasure) return { disabled: true, title: '', hint: '未选择查找目标' };
        return { disabled: false, title: '', hint: '' };
      }
      function startSearchFromPanel() {
        var tg = sessionTargetsOf();
        if (tg.caravan && tg.treasure) SearchSession.start('all', ['protect', 'rob']);
        else if (tg.caravan) SearchSession.start('caravan', []);
        else if (tg.treasure) SearchSession.start('treasure', ['protect', 'rob']);
      }
      function onSessionTargetChange() {
        runtime.sessionTargets = { caravan: !!sessionTargetCarChk.checked, treasure: !!sessionTargetTreChk.checked, robSweep: !!sessionRobSweepChk.checked };
        runtime.config.sessionTargets = {
          caravan: runtime.sessionTargets.caravan,
          treasure: runtime.sessionTargets.treasure,
          robSweep: runtime.sessionTargets.robSweep
        };
        saveConfig();
        try { refreshSessionStatus(); } catch (eOst) { }
      }
      sessionTargetCarChk.addEventListener('change', onSessionTargetChange);
      sessionTargetTreChk.addEventListener('change', onSessionTargetChange);
      sessionRobSweepChk.addEventListener('change', onSessionTargetChange);
      function refreshSessionTargetsUi(ssNow, blk) {
        try {
          var tg = sessionTargetsOf();
          // 只有地图查找会话进行中才禁改本次目标；开局锁定/集结监控等其他会话不影响这三个勾选。
          var mapRunning = !!ssNow && String(ssNow.mode || '') !== 'rally';
          sessionTargetCarChk.checked = tg.caravan;
          sessionTargetTreChk.checked = tg.treasure;
          sessionTargetCarChk.disabled = mapRunning;
          sessionTargetTreChk.disabled = mapRunning;
          var tip = mapRunning ? '查找进行中，停止后可修改' : '';
          sessionTargetCarChk.title = tip;
          sessionTargetTreChk.title = tip;
          sessionTargetCarLab.className = TW.chk + ' my-0';
          sessionTargetTreLab.className = TW.chk + ' my-0';
          sessionTargetCarLab.style.cssText = '';
          sessionTargetTreLab.style.cssText = '';
          sessionRobSweepChk.checked = !!tg.robSweep;
          sessionRobSweepChk.disabled = mapRunning;
          sessionRobSweepChk.title = tip;
          sessionRobSweepLab.className = TW.chk + ' my-0';
          sessionRobSweepLab.style.cssText = '';
          void blk;
        } catch (eRt) { warnSwallowed('62-ui-session-map/refreshSessionTargetsUi', eRt); }
      }
      function refreshSessionStatus() {
        try {
          if (!sessionHintEl) return;
          var ssNow = runtime.searchSession;
          var ssRallyNow = runtime.searchSessionRally || null;
          var ssAnyNow = ssNow || ssRallyNow;
          var blkNow = startBlockOf();
          var hintNow = runtime.sessionHint || '';
          if (!ssNow) {
            if (!hintNow && blkNow.hint) {
              hintNow = blkNow.hint;
              runtime.sessionHint = hintNow;
            } else if (hintNow && blkNow.hint && hintNow !== blkNow.hint && _startBlockHints[hintNow]) {
              hintNow = blkNow.hint;
              runtime.sessionHint = hintNow;
            } else if (hintNow && !blkNow.hint && _startBlockHints[hintNow]) {
              hintNow = '';
              runtime.sessionHint = '';
            }
          }
          sessionHintEl.textContent = hintNow;
          sessionHintEl.style.display = hintNow ? 'block' : 'none';
          try { refreshSessionTargetsUi(ssNow, blkNow); } catch (eRtUi) { }
          var baseLabels = { caravan: '找马车', protect: '帮助', rob: '抢劫', all: '开始', rally: '开始' };
          var _mapRunningNow = !!ssNow && String(ssNow.mode || '') !== 'rally';
          var _rallyRunningNow = !!(ssRallyNow && String(ssRallyNow.mode || '') === 'rally');
          Object.keys(sessionBtnsByMode).forEach(function (k) {
            var btn = sessionBtnsByMode[k];
            if (k === 'stop') {
              btn.disabled = !ssAnyNow;
              btn.textContent = '停会话';
              btn.title = ssAnyNow ? '' : '无会话';
              return;
            }
            if (k === 'diagnose') {
              var _dg = !!runtime._diagnosing;
              btn.disabled = _dg;
              btn.textContent = '数据诊断';
              btn.title = _dg ? '正在诊断，请稍候' : '数据诊断：检查游戏数据是否可读取';
              return;
            }
            if (k === 'rally') {
              var _rallyOn = _rallyRunningNow;
              btn.textContent = _rallyOn ? '停止' : '开始';
              btn.disabled = false;
              return;
            }
            if (k === 'all') {
              if (_mapRunningNow) {
                btn.textContent = '停止';
                btn.disabled = false;
                btn.title = '停止查找会话';
              } else {
                btn.textContent = '开始';
                btn.disabled = blkNow.disabled;
                btn.title = blkNow.disabled ? blkNow.title : '';
              }
              return;
            }
            var isCurrent = !!(ssNow && ssNow.mode === k);
            btn.textContent = isCurrent ? (baseLabels[k] + '✓ 进行中') : baseLabels[k];
            btn.disabled = isCurrent || !!runtime.locked;
            var _otherMapBtnNoCheck = (_rallyRunningNow && _mapRunningNow && String(ssNow.mode || '') !== 'rally');
            if (_otherMapBtnNoCheck) {
              btn.disabled = false;
              btn.title = '';
            }
          });
          try { refreshMapListViews(); } catch (eMl) { }
          try { refreshFabState(); } catch (eFabR) { }
        } catch (eStat) { warnSwallowed('62-ui-session-map/refreshSessionStatus', eStat); }
      }
      // 盟友发起的集结统计：按 joinTargetKey（吕布 / 山贼营寨 / 当前首领 / 煮酒）分组计数，
      // 数据来自 runtime.candidatesStore.rally（会话每拍写入的候选，自己发起的已由游戏侧 selfJoin 区分）。
      function rallyAllyCountsOf() {
        var out = { total: 0, byKey: { lvbu: 0, alliance_camp: 0, hero_rally: 0, zhujiu: 0 }, other: 0 };
        var list = [];
        try { list = (runtime.candidatesStore && Array.isArray(runtime.candidatesStore.rally)) ? runtime.candidatesStore.rally : []; } catch (e0) { list = []; }
        list.forEach(function (c) {
          if (!c) return;
          out.total++;
          var k = String(c.joinTargetKey || '');
          var grpKey = '';
          if (c.isLvBu === true || c.joinCard === 'lvbu' || k === 'lvbu') grpKey = 'lvbu';
          else if (k !== '') {
            NORMAL_JOIN_TARGET_GROUPS.forEach(function (g) {
              if (grpKey === '' && g.keys.indexOf(k) !== -1) grpKey = g.key;
            });
          }
          if (grpKey !== '' && hasOwnOf(out.byKey, grpKey)) out.byKey[grpKey]++;
          else out.other++;
        });
        return out;
      }
      function rallyAllyInfoTextOf(counts) {
        var info = counts || rallyAllyCountsOf();
        var bits = [];
        (_rallySwitchDefs || []).forEach(function (def) {
          bits.push(rallySwitchLabelNowOf(def) + ' ' + (info.byKey[def.key] || 0));
        });
        if (info.other > 0) bits.push('未分类 ' + info.other);
        return '盟友发起 ' + info.total + ' 个（' + bits.join(' · ') + '）';
      }
      function refreshRallyAllyInfo() {
        if (!rallyAllyEl) return;
        try {
          var info = rallyAllyCountsOf();
          var txt = rallyAllyInfoTextOf(info);
          if (rallyAllyEl.textContent !== txt) rallyAllyEl.textContent = txt;
          var lr = runtime.searchSessionLastRally;
          var tip = (lr && typeof lr.at === 'number' && lr.at > 0) ? ('最近刷新 ' + fmtClock(lr.at)) : '暂无刷新记录（先开始集结监控）';
          if (rallyAllyEl.title !== tip) rallyAllyEl.title = tip;
          rallyAllyEl.setAttribute('data-sgbh-rally-ally-total', String(info.total));
          _rallySwitchDefs.forEach(function (def) {
            rallyAllyEl.setAttribute('data-sgbh-rally-ally-' + def.key, String(info.byKey[def.key] || 0));
          });
        } catch (eAlly) { warnSwallowed('62-ui-session-map/refreshRallyAllyInfo', eAlly); }
      }
      var _treAllyReqAt = 0;
      function refreshMapListViews() {
        try {
          try { refreshRallyMonitorSwitches(); } catch (eRswCall) { }
          try { refreshRallyAllyInfo(); } catch (eAllyCall) { }
          try { refreshFollowStarCard(); } catch (eFscCall) { }
          // 面板可见期间每 10s 只读刷新一次盟友藏宝图（CgAllianceAntiquePit），保证盟友状态与归属是最新的。
          try {
            var nowTreReq = Date.now();
            var apTreReq = (typeof activeProfile === 'function') ? activeProfile() : null;
            var trePitsDue = true;
            try {
              // 只在本次地图会话运行中才按计数节流；会话停止/换档案后不拿上次留下的计数压 10s 刷新。
              var trePitsCounts = runtime.searchSession ? (runtime.searchSessionLastCounts || null) : null;
              if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._idlePitsRequestDueOf === 'function') trePitsDue = SearchSession._idlePitsRequestDueOf(trePitsCounts);
            } catch (eTreIdle) { trePitsDue = true; }
            if (!runtime.locked && !document.hidden && apTreReq && apTreReq.masterEnabled !== false && (nowTreReq - _treAllyReqAt) >= 10000 && trePitsDue) {
              _treAllyReqAt = nowTreReq;
              if (typeof AntiqueProto !== 'undefined' && AntiqueProto && typeof AntiqueProto.requestAlliancePits === 'function') {
                AntiqueProto.requestAlliancePits('map-treasure-refresh');
              }
            }
          } catch (eTreReq) { warnSwallowed('62-ui-session-map/refreshMapListViews', eTreReq); }
          var _mq2 = runtime.rallyMarchQueue || null;
          if (rallyQueueEl) {
            rallyQueueEl.textContent = (_mq2 && _mq2.used !== null && _mq2.limit !== null) ? ('队列 ' + _mq2.used + '/' + _mq2.limit) : '行军队列未获取到，已暂停出征';
          }
        } catch (eMl2) { warnSwallowed('62-ui-session-map/refreshMapListViews', eMl2); }
      }
