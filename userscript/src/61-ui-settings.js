      var rallyPage = el('div', 'display:none;', '');
      rallyPage.setAttribute('data-sgbh-tab-page', 'rally');

      var wheelCard = elc('div', TW.card, '');
      wheelCard.setAttribute('data-sgbh-wheel-card', '1');
      settingsPage.appendChild(wheelCard);

      function boundProfileIds() {
        if (!runtime.config || !runtime.config.profiles || typeof runtime.config.profiles !== 'object') return [];
        return Object.keys(runtime.config.profiles);
      }
      function selectedProfileKey() {
        var v = '';
        try { v = profileSelect && profileSelect.value ? String(profileSelect.value) : ''; } catch (e) { v = ''; }
        if (v && v !== '__default__' && runtime.config && runtime.config.profiles && hasOwnOf(runtime.config.profiles, v)) return v;
        return '__default__';
      }
      function defaultSelectedKey() {
        if (!runtime.config || !runtime.config.profiles) return '__default__';
        var profiles = runtime.config.profiles;
        var cands = [
          runtime.currentProfileId ? String(runtime.currentProfileId) : '',
          runtime.lastConfirmedProfileId ? String(runtime.lastConfirmedProfileId) : '',
          (typeof lastQueriedPlayerId !== 'undefined' && lastQueriedPlayerId && lastQueriedPlayerId.value) ? String(lastQueriedPlayerId.value) : ''
        ];
        for (var i = 0; i < cands.length; i++) {
          if (cands[i] && hasOwnOf(profiles, cands[i])) return cands[i];
        }
        return '__default__';
      }
      function writeTarget() {
        var key = selectedProfileKey();
        if (key !== '__default__' && runtime.config && runtime.config.profiles && runtime.config.profiles[key]) {
          return { prof: runtime.config.profiles[key], label: IdentityGate.maskPlayerId(key) };
        }
        if (!runtime.config.defaultProfile) runtime.config.defaultProfile = defaultProfile();
        return { prof: runtime.config.defaultProfile, label: 'default' };
      }
      // 集结侧写回统一入口：保证 rally 结构与归一化后再改字段
      function writeRallyTarget() {
        var w = writeTarget();
        if (!w.prof.rally) w.prof.rally = defaultProfile().rally;
        w.prof.rally = normalizeRally(w.prof.rally, w.prof.rally);
        return w;
      }
      function protoCfgOf(prof) {
        var r0 = normalizeRallyCached(prof && prof.rally ? prof.rally : null);
        return r0.protocolJoin || normalizeProtocolJoin(null, null);
      }

      profileResetBtn.addEventListener('click', function () { profileResetConfirm.style.display = 'block'; });
      resetCancelBtn.addEventListener('click', function () { profileResetConfirm.style.display = 'none'; });
      resetConfirmBtn.addEventListener('click', function () {
        var keyNow = selectedProfileKey();
        var labelNow = '';
        if (keyNow !== '__default__') {
          runtime.config.profiles[keyNow] = defaultProfile();
          labelNow = IdentityGate.maskPlayerId(keyNow);
        } else {
          runtime.config.defaultProfile = defaultProfile();
          labelNow = 'default';
        }
        profileResetConfirm.style.display = 'none';
        saveConfig();
        Logger.info('config/change', 'profile reset to default', { profile: labelNow, scope: 'profile-reset' });
        refreshSettingsControls();
      });
      var savedAtTimer = null;
      // 数值非法提示：写到独立的琥珀色提示行（3 秒后自己消失），不动「已保存」时刻行。
      function showInvalidRestore(savedValue) {
        try {
          var hintEl = invalidHint;
          if (!hintEl) return;
          if (savedAtTimer !== null) {
            try { Scheduler.remove('ui.saved-hint'); } catch (eSh0) { }
            savedAtTimer = null;
          }
          hintEl.textContent = '输入无效，已还原为 ' + savedValue;
          hintEl.style.display = 'block';
          savedAtTimer = Scheduler.after({
            id: 'ui.saved-hint', level: 'L', scenario: 'ui', delayMs: 3000,
            run: function () {
              savedAtTimer = null;
              hintEl.textContent = '';
              hintEl.style.display = 'none';
            }
          });
        } catch (eInv) { warnSwallowed('61-ui-settings/showInvalidRestore', eInv); }
      }
      window.__sgbhShowInvalidRestore = showInvalidRestore;

      function numInput() {
        var inp = document.createElement('input');
        inp.type = 'number';
        inp.className = TW.inp + ' w-24';
        return inp;
      }
      function enableRowIn(pane, chk, labelText) {
        chk.type = 'checkbox';
        if (!chk.className || chk.className.indexOf('sgbh-sw') === -1) chk.className = 'sgbh-sw';
        var row = swRowOf(chk, labelText || '启用');
        pane.appendChild(row);
        return row;
      }

      // 配置导入 / 导出卡（spec §3）：排在「配置与总开关」之后、「滚轮」之前。
      try {
        buildConfigIoCard(settingsPage, {
          maskId: function (v) { return IdentityGate.maskPlayerId(v); },
          selectedKey: selectedProfileKey,
          save: saveConfig,
          refresh: refreshSettingsControls
        });
        if (settingsPage.children && settingsPage.children.length > 1) {
          var ioCard = settingsPage.children[settingsPage.children.length - 1];
          settingsPage.removeChild(ioCard);
          settingsPage.insertBefore(ioCard, wheelCard);
        }
      } catch (eIoCard) { warnSwallowed('61-ui-settings/buildPanelContent', eIoCard); }

      wheelCard.appendChild(elc('div', TW.cardT, '滚轮'));
      var wheelEnabledChk = document.createElement('input');
      enableRowIn(wheelCard, wheelEnabledChk, '启用滚轮');
      wheelEnabledChk.addEventListener('change', function () {
        var w = writeTarget();
        if (!w.prof.wheel) w.prof.wheel = defaultProfile().wheel;
        w.prof.wheel.enabled = wheelEnabledChk.checked;
        saveConfig();
        Logger.info('config/change', 'wheel enabled changed', { enabled: String(wheelEnabledChk.checked), profile: w.label });
        applyWheelDisabled();
      });
      // 网络延时卡（全局设置）：开关只影响总览页只读卡的显示与日志。
      var netLatCard = elc('div', TW.card, '');
      netLatCard.setAttribute('data-sgbh-net-latency-settings', '1');
      settingsPage.appendChild(netLatCard);
      netLatCard.appendChild(elc('div', TW.cardT, '网络延时'));
      var netLatShowChk = document.createElement('input');
      enableRowIn(netLatCard, netLatShowChk, '总览页显示网络延时');
      netLatShowChk.setAttribute('data-sgbh-net-latency-show', '1');
      netLatShowChk.addEventListener('change', function () {
        if (!runtime.config.netLatency) runtime.config.netLatency = { showInDebug: true, logChanges: false };
        runtime.config.netLatency.showInDebug = netLatShowChk.checked;
        saveConfig();
        Logger.info('config/change', 'net latency show changed', { showInDebug: String(netLatShowChk.checked) });
        try { if (_overviewCards && _overviewCards.refreshNetLatency) _overviewCards.refreshNetLatency(); } catch (eNl) { }
      });
      var netLatLogChk = document.createElement('input');
      enableRowIn(netLatCard, netLatLogChk, '延时变化写日志');
      netLatLogChk.setAttribute('data-sgbh-net-latency-log', '1');
      netLatLogChk.addEventListener('change', function () {
        if (!runtime.config.netLatency) runtime.config.netLatency = { showInDebug: true, logChanges: false };
        runtime.config.netLatency.logChanges = netLatLogChk.checked;
        saveConfig();
        Logger.info('config/change', 'net latency log changed', { logChanges: String(netLatLogChk.checked) });
      });

      var chatAtCard = elc('div', TW.card, '');
      chatAtCard.setAttribute('data-sgbh-chat-at-card', '1');
      settingsPage.appendChild(chatAtCard);
      chatAtCard.appendChild(elc('div', TW.cardT, '聊天'));
      var chatAtChk = document.createElement('input');
      enableRowIn(chatAtCard, chatAtChk, '聊天 @ 盟友');
      chatAtChk.setAttribute('data-sgbh-chat-at-enabled', '1');
      chatAtChk.addEventListener('change', function () {
        var w = writeTarget();
        if (!w.prof.chatAt) w.prof.chatAt = { enabled: false };
        w.prof.chatAt.enabled = chatAtChk.checked;
        saveConfig();
        Logger.info('config/change', 'chat at enabled changed', { enabled: String(chatAtChk.checked), profile: w.label });
        try { if (typeof ChatAtProto !== 'undefined' && ChatAtProto && typeof ChatAtProto.syncWithConfig === 'function') ChatAtProto.syncWithConfig('config-change'); } catch (eCa) { }
      });
      chatAtCard.appendChild(elc('div', TW.meta, '在聊天输入框输入 @ 时打开盟友成员列表。'));
      var stepRow = fieldRow('滚动步长');
      var stepInput = numInput();
      stepInput.addEventListener('change', function () {
        var v = parseInt(stepInput.value, 10);
        var w = writeTarget();
        if (isFinite(v) && v >= 1 && v <= 500) {
          if (!w.prof.wheel) w.prof.wheel = defaultProfile().wheel;
          w.prof.wheel.step = v;
          saveConfig();
          Logger.info('config/change', 'wheel step changed', { wheelStep: v, profile: w.label });
        } else {
          var savedStep = (w.prof.wheel && typeof w.prof.wheel.step === 'number') ? w.prof.wheel.step : ((defaultProfile().wheel && defaultProfile().wheel.step) || 30);
          stepInput.value = String(savedStep);
          showInvalidRestore(String(savedStep));
        }
      });
      stepRow.appendChild(stepInput);
      var stepSuffixEl = el('span', 'color:#94a3b8;', 'px（1–500）');
      stepRow.appendChild(stepSuffixEl);
      wheelCard.appendChild(stepRow);
      function applyWheelDisabled() {
        var locked = !!runtime.locked;
        stepInput.disabled = locked || !wheelEnabledChk.checked;
        // 可见后缀「px（1–500）」已说明范围与含义，正常态不再重复一遍 tooltip。
        stepInput.title = locked ? '已锁定，无法修改' : (wheelEnabledChk.checked ? '' : '请先开启「启用滚轮」');
        wheelEnabledChk.disabled = locked;
        wheelEnabledChk.title = locked ? '已锁定，无法修改' : '';
      }

      var rallyPane = rallyPage;
      // 集结页不再有「自动加入（会话内）」开关（集结监控始终自动加入，只需勾候选页的参与类型）；
      // 「关注发起人」卡也整张移到候选页「集结监控」下方（见 62-ui-session-map.js）。

      var filterBox = elc('div', TW.card, '');
      filterBox.appendChild(elc('div', TW.cardT, '筛选与轮询'));
      function autoRowEl(labelText, valText) {
        var r = elc('div', 'flex items-baseline gap-3 py-1', '');
        r.appendChild(elc('span', 'w-20 flex-none whitespace-nowrap text-[13px] text-slate-400', labelText));
        r.appendChild(elc('span', 'flex-1 min-w-0 text-[13px] text-slate-200 break-words', valText));
        filterBox.appendChild(r);
        return r;
      }
      autoRowEl('最低剩余', '自动：行军时间 + 5s');
      var autoMinRow = filterBox.lastChild;
      var autoMinVal = autoMinRow.lastChild;
      autoRowEl('最高剩余', '自动：不限');
      autoRowEl('最低加成', '自动：不限');
      autoRowEl('轮询', '自适应 400–3000ms（当前 —）');
      var autoPollRow = filterBox.lastChild;
      var autoPollVal = autoPollRow.lastChild;
      var rallyFilterToggle = elc('button', TW.foldBtn + ' mt-1.5', '高级覆盖');
      rallyFilterToggle.type = 'button';
      rallyFilterToggle.setAttribute('data-sgbh-rally-filter-toggle', '1');
      filterBox.appendChild(rallyFilterToggle);
      var rallyAdvBox = el('div', 'display:none;border-top:1px solid #1e293b;padding-top:8px;margin-top:8px;', '');
      rallyAdvBox.setAttribute('data-sgbh-rally-filter-advanced', '1');
      filterBox.appendChild(rallyAdvBox);
      rallyFilterToggle.addEventListener('click', function () {
        var open = rallyAdvBox.style.display === 'none';
        rallyAdvBox.style.display = open ? 'block' : 'none';
        rallyFilterToggle.textContent = open ? '收起高级' : '高级覆盖';
      });
      function setRallyManual(field, value) {
        var w = writeRallyTarget();
        w.prof.rally[field] = value;
        if (!w.prof.rally.manualOverride) w.prof.rally.manualOverride = {};
        w.prof.rally.manualOverride[field] = true;
        w.prof.rally = normalizeRally(w.prof.rally, w.prof.rally);
        saveConfig();
        Logger.info('config/change', 'filter override', { field: field, value: String(value), profile: w.label });
      }
      function restoreRallyAuto(field) {
        var w = writeRallyTarget();
        if (!w.prof.rally.manualOverride) w.prof.rally.manualOverride = {};
        w.prof.rally.manualOverride[field] = false;
        w.prof.rally = normalizeRally(w.prof.rally, w.prof.rally);
        saveConfig();
        Logger.info('config/change', 'rally filter restore auto', { field: field, profile: w.label });
        syncFilterInputs();
        if (field === 'pollMs') {
          try { if (SearchSession.restartTimerIfRally()) Logger.info('rally/session-state', 'rally timer restarted', { pollMs: rallyEffectivePollNow() }); } catch (e) { }
        }
      }
      function rallyEffectivePollNow() {
        try {
          var w = writeTarget();
          var rcfg = normalizeRally(w.prof.rally, normalizeRally(null, null));
          return SearchSession.rallyEffectivePollExport(rcfg);
        } catch (e) { return 2000; }
      }
      function mkFilterRow(labelText, field, suffixText) {
        var row = fieldRow(labelText);
        var inp = numInput();
        row.appendChild(inp);
        if (suffixText) row.appendChild(el('span', 'color:#94a3b8;font-size:12px;', suffixText));
        var manualSpan = elc('span', TW.chipA, '手动');
        manualSpan.style.display = 'none';
        row.appendChild(manualSpan);
        var restoreBtn = elc('button', TW.btnSm, '恢复自动');
        restoreBtn.style.display = 'none';
        restoreBtn.type = 'button';
        restoreBtn.setAttribute('data-sgbh-rally-filter-restore', field);
        restoreBtn.addEventListener('click', function () { restoreRallyAuto(field); });
        row.appendChild(restoreBtn);
        rallyAdvBox.appendChild(row);
        return { input: inp, manualSpan: manualSpan, restoreBtn: restoreBtn };
      }
      var minRemainF = mkFilterRow('最低剩余秒', 'minRemainSec', '');
      var maxRemainF = mkFilterRow('最高剩余秒', 'maxRemainSec', '');
      var minBonusF = mkFilterRow('最低加成%', 'minBonusPercent', '');
      var pollF = mkFilterRow('轮询毫秒', 'pollMs', '');
      var minRemainInput = minRemainF.input;
      var maxRemainInput = maxRemainF.input;
      var minBonusInput = minBonusF.input;
      var pollInput = pollF.input;
      minRemainInput.addEventListener('change', function () {
        var v2 = parseInt(minRemainInput.value, 10);
        if (isFinite(v2) && v2 >= 0 && v2 <= 86400) {
          setRallyManual('minRemainSec', v2);
          syncFilterInputs();
        } else {
          var w = writeTarget();
          var svMin = (w.prof.rally && typeof w.prof.rally.minRemainSec === 'number') ? w.prof.rally.minRemainSec : 0;
          minRemainInput.value = String(svMin);
          showInvalidRestore(String(svMin));
        }
      });
      maxRemainInput.addEventListener('change', function () {
        var w = writeTarget();
        var curMin = (w.prof.rally && typeof w.prof.rally.minRemainSec === 'number') ? w.prof.rally.minRemainSec : 0;
        var curSavedMax = (w.prof.rally && typeof w.prof.rally.maxRemainSec === 'number') ? w.prof.rally.maxRemainSec : null;
        var rawMax = String(maxRemainInput.value || '').trim();
        if (rawMax === '') {
          setRallyManual('maxRemainSec', null);
          syncFilterInputs();
          return;
        }
        var v3 = parseInt(rawMax, 10);
        if (isFinite(v3) && v3 >= 0 && v3 <= 86400 && v3 >= curMin) {
          setRallyManual('maxRemainSec', v3);
          syncFilterInputs();
        } else {
          maxRemainInput.value = (curSavedMax === null || curSavedMax === undefined) ? '' : String(curSavedMax);
          showInvalidRestore((curSavedMax === null || curSavedMax === undefined) ? '空' : String(curSavedMax));
        }
      });
      minBonusInput.addEventListener('change', function () {
        var w = writeTarget();
        var curSavedBonus = (w.prof.rally && typeof w.prof.rally.minBonusPercent === 'number') ? w.prof.rally.minBonusPercent : null;
        var rawB = String(minBonusInput.value || '').trim();
        if (rawB === '') {
          setRallyManual('minBonusPercent', null);
          syncFilterInputs();
          return;
        }
        var vb = parseFloat(rawB);
        if (isFinite(vb) && vb >= 0 && vb <= 500) {
          setRallyManual('minBonusPercent', vb);
          syncFilterInputs();
        } else {
          minBonusInput.value = (curSavedBonus === null || curSavedBonus === undefined) ? '' : String(curSavedBonus);
          showInvalidRestore((curSavedBonus === null || curSavedBonus === undefined) ? '空' : String(curSavedBonus));
        }
      });
      pollInput.addEventListener('change', function () {
        var vp = parseInt(pollInput.value, 10);
        if (isFinite(vp) && vp >= 1000 && vp <= 60000) {
          setRallyManual('pollMs', vp);
          syncFilterInputs();
          try { if (SearchSession.restartTimerIfRally()) Logger.info('rally/session-state', 'rally timer restarted', { pollMs: vp }); } catch (ePoll) { }
        } else {
          var w = writeTarget();
          var svPoll = (w.prof.rally && typeof w.prof.rally.pollMs === 'number') ? w.prof.rally.pollMs : 5000;
          pollInput.value = String(svPoll);
          showInvalidRestore(String(svPoll));
        }
      });
      rallyPane.appendChild(filterBox);
      function syncFilterInputs() {
        try {
          var w = writeTarget();
          var rcfg = normalizeRally(w.prof.rally, normalizeRally(null, null));
          var ov = rcfg.manualOverride || {};
          var auto = null;
          try { auto = SearchSession.rallyAutoFilterExport(rcfg); } catch (e) { auto = null; }
          if (auto && typeof auto.autoMinRemainSec === 'number') {
            autoMinVal.textContent = (auto.marchSec !== null && auto.marchSec !== undefined)
              ? ('行军时间 ' + auto.marchSec + 's + 5s = ' + auto.autoMinRemainSec + 's')
              : ('自动值 ' + auto.autoMinRemainSec + 's（未获取到行军时间）');
          }
          autoPollVal.textContent = '自适应 400–3000ms（当前 ' + rallyEffectivePollNow() + 'ms）';
          minRemainInput.value = String(typeof rcfg.minRemainSec === 'number' ? rcfg.minRemainSec : 0);
          maxRemainInput.value = (typeof rcfg.maxRemainSec === 'number' && isFinite(rcfg.maxRemainSec)) ? String(rcfg.maxRemainSec) : '';
          minBonusInput.value = (typeof rcfg.minBonusPercent === 'number' && isFinite(rcfg.minBonusPercent)) ? String(rcfg.minBonusPercent) : '';
          pollInput.value = String(typeof rcfg.pollMs === 'number' && isFinite(rcfg.pollMs) ? rcfg.pollMs : 5000);
          minRemainF.manualSpan.style.display = ov.minRemainSec ? 'inline' : 'none';
          minRemainF.restoreBtn.style.display = ov.minRemainSec ? 'inline-block' : 'none';
          maxRemainF.manualSpan.style.display = ov.maxRemainSec ? 'inline' : 'none';
          maxRemainF.restoreBtn.style.display = ov.maxRemainSec ? 'inline-block' : 'none';
          minBonusF.manualSpan.style.display = ov.minBonusPercent ? 'inline' : 'none';
          minBonusF.restoreBtn.style.display = ov.minBonusPercent ? 'inline-block' : 'none';
          pollF.manualSpan.style.display = ov.pollMs ? 'inline' : 'none';
          pollF.restoreBtn.style.display = ov.pollMs ? 'inline-block' : 'none';
        } catch (e2) { warnSwallowed('61-ui-settings/syncFilterInputs', e2); }
      }

      var protoBox = elc('div', TW.card, '');
      protoBox.setAttribute('data-sgbh-proto-box', '1');
      // 吕布集结的启停开关只在候选页「集结监控」卡（protocolJoin.enabled 的唯一写入点）；
      // 设置页只选出征队伍，不再有启用开关与长段说明（提示收进 title）。
      protoBox.appendChild(elc('div', TW.cardT, '吕布集结'));
      var presetCard = elc('div', TW.subBox, '');
      presetCard.setAttribute('data-sgbh-proto-preset-card', '1');
      var presetHeadRow = elc('div', 'flex items-center justify-between gap-2 mb-1.5', '');
      presetHeadRow.appendChild(elc('span', TW.cardT + ' mb-0', '预设队伍'));
      var presetChanChip = elc('span', TW.chip, '预设队伍未获取到');
      presetChanChip.setAttribute('data-sgbh-preset-channel', '1');
      presetHeadRow.appendChild(presetChanChip);
      presetCard.appendChild(presetHeadRow);
      var presetLab = elc('div', TW.lab, '出征预设队列（多选，按勾选顺序）');
      presetLab.title = '勾选顺序即使用顺序：每轮取第一支可用队伍（3 武将+有兵），用过的顺位后移；「最强·保留」跳过。';
      presetCard.appendChild(presetLab);
      var presetListBox = el('div', 'margin:4px 0;', '');
      presetListBox.setAttribute('data-sgbh-proto-preset-list', '1');
      presetCard.appendChild(presetListBox);
      var protoRefreshBtn = elc('button', TW.btn, '刷新预设队伍');
      protoRefreshBtn.type = 'button';
      protoRefreshBtn.setAttribute('data-sgbh-rally-cache-refresh', '1');
      protoRefreshBtn.setAttribute('data-sgbh-proto-preset-refresh', '1');
      protoRefreshBtn.addEventListener('click', function () {
        try { SearchSession.rallyCacheRefresh('panel-preset-refresh'); } catch (e) { }
        refreshPresetListView();
        try { refreshFollowStarCard(); } catch (eF) { }
        try { refreshNormalHeroList(); } catch (eNhlBtn) { }
        try { refreshNormalPresetList(); } catch (eNplBtn) { }
        try { refreshNpcRaidCards(); } catch (eNrc) { }
        try { refreshSummonRallyCard(); } catch (eSrb) { }
        syncFilterInputs();
      });
      var _presetTailRow = elc('div', TW.actRow, '');
      _presetTailRow.appendChild(protoRefreshBtn);
      presetCard.appendChild(_presetTailRow);
      protoBox.appendChild(presetCard);
      rallyPane.appendChild(protoBox);

      var normalBox = elc('div', TW.card, '');
      normalBox.setAttribute('data-sgbh-normal-box', '1');
      // 普通集结卡只保留「参与集结队列」（加入盟友的 山贼营寨 / 英雄集结 / 煮酒 等普通集结用）；
      // 「发起集结队列」已不再是普通集结的一部分 —— 自动打流寇 / 山贼营寨共用一份出征队列
      // （在「自动打流寇 / 山贼营寨」卡里）。参与哪些类型由候选页「集结监控」的开关决定。
      normalBox.appendChild(elc('div', TW.cardT, '普通集结'));
      normalBox.appendChild(elc('div', TW.meta, '加入盟友集结时使用的预设队伍；参与类型由总览页「集结监控」选择。'));
      // 参与集结队列（下拉选择）→ 绑定 normalJoin.presetKey（加入盟友集结时用它出征）。
      var normalPresetBox = elc('div', TW.subBox, '');
      normalPresetBox.setAttribute('data-sgbh-normal-preset-box', '1');
      var normalPresetLab = elc('div', TW.lab, '参与集结队列（下拉选择）');
      normalPresetLab.title = '按预设原样派出（超出本次带兵上限按比例减）；选「不选择」清空，派不出兵时等待。';
      normalPresetBox.appendChild(normalPresetLab);
      var normalPresetListBox = el('div', 'margin:2px 0;', '');
      normalPresetListBox.setAttribute('data-sgbh-normal-preset-list', '1');
      normalPresetBox.appendChild(normalPresetListBox);
      normalBox.appendChild(normalPresetBox);
      var normalHeroBox = el('div', 'margin:4px 0;', '');
      normalHeroBox.setAttribute('data-sgbh-normal-hero-box', '1');
      var normalHeroLab = elc('div', TW.lab, '要参与的特殊英雄集结（按目标首领）');
      normalHeroLab.title = '按活动目标首领筛选；选项来自游戏活动配置。';
      normalHeroBox.appendChild(normalHeroLab);
      var normalHeroListBox = el('div', 'margin:2px 0;', '');
      normalHeroListBox.setAttribute('data-sgbh-normal-hero-list', '1');
      normalHeroBox.appendChild(normalHeroListBox);
      normalHeroBox.appendChild(elc('div', TW.meta, '全部不勾选时不按目标筛选。'));
      normalBox.appendChild(normalHeroBox);
      rallyPane.appendChild(normalBox);

      function npcRaidLevelViaZh(via) {
        var v = String(via || '');
        if (/^GcMapSearchInfo/.test(v)) return '游戏搜索信息';
        if (/^npcUnlocked/.test(v)) return '地图解锁等级';
        if (/^campMaxLevelInfo/.test(v)) return '探索事件等级';
        if (/^fallback35/.test(v)) return '默认上限';
        return v ? '游戏信息' : '';
      }
      function npcRaidLevelLimit(kind) {
        var k = (kind === 'camp') ? 'camp' : 'mob';
        var out = {
          max: 35, via: 'fallback35', viaZh: '默认上限', kind: k,
          npcLevelLimit: null, npcCanAttackLevel: null,
          unlockedLevels: [], unlockedChecked: false, campLevelMax: null, campLevelMaxVia: ''
        };
        try {
          if (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto.searchLevelLimit === 'function') {
            var lim = MobCampProto.searchLevelLimit(k);
            if (lim && typeof lim.max === 'number' && isFinite(lim.max) && lim.max > 0) {
              out.max = lim.max;
              out.via = lim.via || '';
              out.viaZh = npcRaidLevelViaZh(out.via);
              out.npcLevelLimit = (lim.npcLevelLimit === undefined) ? null : lim.npcLevelLimit;
              out.npcCanAttackLevel = (lim.npcCanAttackLevel === undefined) ? null : lim.npcCanAttackLevel;
              out.unlockedLevels = (lim.unlockedLevels || []).slice(0, 40);
              out.unlockedChecked = !!lim.unlockedChecked;
              out.campLevelMax = (lim.campLevelMax === undefined) ? null : lim.campLevelMax;
              out.campLevelMaxVia = lim.campLevelMaxVia || '';
              return out;
            }
          }
        } catch (eLim) { warnSwallowed('61-ui-settings/npcRaidLevelLimit', eLim); }
        try {
          if (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto.campMaxLevelInfo === 'function') {
            var cm = MobCampProto.campMaxLevelInfo();
            if (cm && typeof cm.max === 'number' && isFinite(cm.max) && cm.max > 0) {
              out.max = cm.max;
              out.via = 'campMaxLevelInfo(' + (cm.via || '') + ')';
              out.viaZh = '探索事件等级';
            }
          }
        } catch (eCm) { warnSwallowed('61-ui-settings/npcRaidLevelLimit', eCm); }
        return out;
      }
      function npcRaidCfgOf(prof, key) {
        var def = defaultProfile()[key];
        var src = (prof && prof[key]) ? prof[key] : null;
        return normalizeNpcRaid(src, def);
      }
      function npcRaidLogMsg(kind) {
        return kind === 'camp' ? 'camp raid setting changed' : 'mob hunt setting changed';
      }
      // 流寇 / 山贼营寨合成一张卡：共用一份出征队列（多选，选几队发几路）+ 两个等级滑块。
      // 两张卡都不再有「启用」「自动执行」开关 —— 候选页「开始」按钮即会话启停，
      // 会话内始终自动搜索 + 自动攻击。
      function buildNpcRaidCard() {
        var card = elc('div', TW.card, '');
        card.setAttribute('data-sgbh-npc-settings', '1');
        // 兼容旧钩子：同一张卡既是「流寇卡」也是「山贼营寨卡」（两队共用一份队列）。
        card.setAttribute('data-sgbh-mob-settings', '1');
        card.setAttribute('data-sgbh-camp-settings', '1');
        card.appendChild(elc('div', TW.cardT, '自动打流寇 / 山贼营寨'));
        card.appendChild(elc('div', TW.meta, '流寇与山贼营寨共用出征队列；等级在「总览」页各卡片设置；「开始」即会话启停，会话内自动搜索+出征。'));
        var presetSub = elc('div', TW.subBox, '');
        presetSub.appendChild(elc('div', 'text-[13px] font-semibold text-slate-100 mb-1 whitespace-nowrap', '出征队列（多选，选几队发几路）'));
        var presetListEl = el('div', 'margin:2px 0;', '');
        // 旧钩子 data-sgbh-mob-preset-list / data-sgbh-camp-preset-list 都指向这一份共享列表。
        presetListEl.setAttribute('data-sgbh-npc-preset-list', '1');
        presetListEl.setAttribute('data-sgbh-mob-preset-list', '1');
        presetListEl.setAttribute('data-sgbh-camp-preset-list', '1');
        presetSub.appendChild(presetListEl);
        var presetBatchNote = elc('div', TW.meta,
          '勾选的预设队伍按顺序各发起一次攻击（最多系统行军队列余位）；只勾 1 队发 1 次。');
        presetBatchNote.setAttribute('data-sgbh-npc-preset-batch-note', '1');
        presetBatchNote.setAttribute('data-sgbh-mob-preset-batch-note', '1');
        presetBatchNote.setAttribute('data-sgbh-camp-preset-batch-note', '1');
        presetSub.appendChild(presetBatchNote);
        card.appendChild(presetSub);
        rallyPane.appendChild(card);
        return { card: card, presetListEl: presetListEl };
      }
      var npcRaidCard = buildNpcRaidCard();

      // ---- 「自动召唤 + 集结（孙策 / 华佗）」卡：紧接「自动打流寇 / 山贼营寨」卡之后，同一 rallyPane ----
      // 没有启用开关（与流寇/山贼营寨同口径）：候选页「集结监控」卡的「开始」按钮即运行前提。
      // 卡里只有三个只读控件：目标英雄单选、出征预设队伍下拉选择（单值 presetKey）、一行只读状态。
      // 不加任何发送类按钮。
      function buildSummonRallyCard() {
        var card = elc('div', TW.card, '');
        card.setAttribute('data-sgbh-summon-card', '1');
        card.appendChild(elc('div', TW.cardT, '自动召唤 + 集结（孙策 / 华佗）'));
        card.appendChild(elc('div', TW.meta,
          '在总览页召唤集结卡上开始/停止；召唤令用完或体力不足自动停止。'));

        var bossBox = elc('div', TW.subBox, '');
        bossBox.setAttribute('data-sgbh-summon-boss-box', '1');
        var bossLab = elc('div', TW.lab, '目标英雄（单选）');
        bossLab.title = '选项来自游戏活动配置；未选择时不召唤首领。';
        bossBox.appendChild(bossLab);
        var bossListEl = el('div', 'margin:2px 0;', '');
        bossListEl.setAttribute('data-sgbh-summon-boss-list', '1');
        bossBox.appendChild(bossListEl);
        card.appendChild(bossBox);

        var presetBox = elc('div', TW.subBox, '');
        presetBox.setAttribute('data-sgbh-summon-preset-box', '1');
        var presetLab = elc('div', TW.lab, '出征预设队伍（下拉选择）');
        presetLab.title = '只带这支预设发起集结（3 武将 + 预设兵量）；选「不选择」清空。';
        presetBox.appendChild(presetLab);
        var presetListEl = el('div', 'margin:2px 0;', '');
        presetListEl.setAttribute('data-sgbh-summon-preset-list', '1');
        presetBox.appendChild(presetListEl);
        card.appendChild(presetBox);

        var statusEl = elc('div', TW.meta, '');
        statusEl.setAttribute('data-sgbh-summon-status', '1');
        card.appendChild(statusEl);

        rallyPane.appendChild(card);
        return { card: card, bossListEl: bossListEl, presetListEl: presetListEl, statusEl: statusEl };
      }
      var summonCard = buildSummonRallyCard();
      var summonCardEnabledOf = function () {
        var w = writeTarget();
        if (runtime.locked) return { on: false, why: '已锁定，无法修改' };
        if (!w.prof) return { on: false, why: '未获取到当前登录档案，无法修改' };
        return { on: true, why: '' };
      };
      // 目标英雄选项：CfgPveEventGroup 全量行 → rewardHero 英雄名（读不到回退目标首领名）
      function summonBossOptionsOf() {
        var out = [];
        try {
          normalHeroOptionsOf().forEach(function (o) {
            var heroName = '';
            try { if (o.rewardHero) heroName = heroNameTop(normalLogicWinOf(), o.rewardHero) || ''; } catch (eH) { heroName = ''; }
            if (/^(武将|编号)#/.test(heroName)) heroName = '';
            out.push({
              bossId: String(o.metaId),
              bossName: String(o.name || ''),
              heroName: heroName,
              label: heroName || String(o.name || '未命名目标')
            });
          });
        } catch (e) { warnSwallowed('61-ui-settings/summonBossOptionsOf', e); }
        return out;
      }
      function summonCfgOfUi(prof) {
        try { return normalizeSummonRally(prof && prof.rally ? prof.rally.summonRally : null, defaultSummonRally()); } catch (e) { return defaultSummonRally(); }
      }
      function refreshSummonBossList() {
        try {
          var w = writeTarget();
          var cfgS = summonCfgOfUi(w.prof);
          var en = summonCardEnabledOf();
          var opts = summonBossOptionsOf();
          summonCard.bossListEl.innerHTML = '';
          summonCard.bossListEl.setAttribute('data-sgbh-summon-boss-count', String(opts.length));
          if (opts.length === 0) {
            summonCard.bossListEl.appendChild(elc('div', TW.note, '暂未获取到活动配置；进入游戏后再点「刷新预设队伍」重试。'));
            return;
          }
          var wrap = elc('div', 'flex flex-wrap items-center gap-2 my-1', '');
          opts.forEach(function (o) {
            var radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = 'sgbh-summon-boss';
            radio.checked = (String(cfgS.targetBossId) === o.bossId);
            radio.disabled = !en.on;
            radio.title = en.on ? '' : en.why;
            radio.setAttribute('data-sgbh-summon-boss-option', o.bossId);
            radio.setAttribute('aria-label', '自动召唤的目标英雄（单选）：' + o.label);
            (function (bossId, el2) {
              el2.addEventListener('change', function () {
                if (!el2.checked) return;
                var w2 = writeRallyTarget();
                w2.prof.rally.summonRally = normalizeSummonRally({ targetBossId: String(bossId) }, w2.prof.rally.summonRally);
                w2.prof.rally = normalizeRally(w2.prof.rally, w2.prof.rally);
                saveConfig();
                Logger.info('config/change', 'summon target', {
                  field: 'targetBossId', targetBossId: String(bossId), profile: w2.label
                });
                try { refreshSummonRallyCard(); } catch (eR) { }
              });
            })(o.bossId, radio);
            var lab = elc('label', TW.chk + ' m-0' + (en.on ? '' : ' opacity-60'), '');
            lab.appendChild(radio);
            lab.appendChild(document.createTextNode(o.label));
            wrap.appendChild(lab);
          });
          summonCard.bossListEl.appendChild(wrap);
        } catch (e2) { warnSwallowed('61-ui-settings/refreshSummonBossList', e2); }
      }
      function refreshSummonPresetList() {
        try {
          var w = writeTarget();
          var cfgS = summonCfgOfUi(w.prof);
          var en = summonCardEnabledOf();
          var cache = null;
          try { cache = SearchSession.rallyCacheLoadExport(); } catch (eC) { cache = null; }
          var presets = (cache && Array.isArray(cache.presets)) ? cache.presets : [];
          summonCard.presetListEl.innerHTML = '';
          summonCard.presetListEl.setAttribute('data-sgbh-summon-preset-count', String(presets.length));
          var rows = [];
          presets.forEach(function (p) {
            if (!p || typeof p !== 'object') return;
            var hids = ((p && p.heroIds) || []).filter(function (x) { return String(x === null || x === undefined ? '' : x).trim() !== '' && String(x).trim() !== '0'; });
            if (hids.length === 0) return;
            var pkey = '';
            try { pkey = SearchSession.rallyPresetKeyExport(p); } catch (eK) { pkey = String(p.presetId || ''); }
            if (pkey === '') return;
            rows.push({ p: p, pkey: pkey, hids: hids });
          });
          // 出征预设队伍改成下拉框（「不选择」+ 每支预设一个 option），不再为每支预设渲染 radio 行。
          var selectedKey = String(cfgS.presetKey || '');
          var sel = document.createElement('select');
          sel.setAttribute('data-sgbh-summon-preset', '1');
          sel.className = TW.inp + ' w-full';
          sel.disabled = !en.on;
          sel.title = en.on ? '出征预设队伍：选「不选择」清空已选预设；选项来自系统预设队伍' : en.why;
          sel.addEventListener('change', function () {
            var w2 = writeRallyTarget();
            var wasKey = String(w2.prof.rally.summonRally ? w2.prof.rally.summonRally.presetKey || '' : '');
            var nextKey = String(sel.value || '');
            w2.prof.rally.summonRally = normalizeSummonRally({ presetKey: nextKey }, w2.prof.rally.summonRally);
            w2.prof.rally = normalizeRally(w2.prof.rally, w2.prof.rally);
            saveConfig();
            Logger.info('config/change', 'summon preset', {
              field: 'presetKey',
              presetKey: String(w2.prof.rally.summonRally.presetKey || ''),
              prevPresetKey: wasKey,
              cleared: String(w2.prof.rally.summonRally.presetKey || '') === '',
              profile: w2.label
            });
            try { refreshSummonRallyCard(); } catch (eR) { }
          });
          var optNone = document.createElement('option');
          optNone.value = '';
          optNone.textContent = '不选择（不发起集结）';
          sel.appendChild(optNone);
          var selPreset = null;
          rows.forEach(function (r) {
            var heroText = (r.p.heroNames && r.p.heroNames.length > 0) ? r.p.heroNames.join('、') : r.hids.join('、');
            var grpText = (r.p.groupName && String(r.p.groupName).trim() !== '') ? String(r.p.groupName) : String(r.p.groupId === undefined ? '?' : r.p.groupId);
            var pidText = String(r.p.presetId === undefined ? '?' : r.p.presetId);
            var opt = document.createElement('option');
            opt.value = String(r.pkey);
            opt.textContent = '组 ' + grpText + ' · 第 ' + pidText + ' 队 · 武将：' + (heroText || '—');
            sel.appendChild(opt);
            if (selectedKey !== '' && String(selectedKey) === String(r.pkey)) selPreset = r.p;
          });
          // 已选 key 不在当前缓存里：补一个占位 option，保证配置值能回填/原样保留（不静默清空配置）。
          if (selectedKey !== '' && selPreset === null) {
            var optMiss = document.createElement('option');
            optMiss.value = String(selectedKey);
            optMiss.textContent = '已选预设不可用（请先点「刷新预设队伍」）';
            sel.appendChild(optMiss);
          }
          summonCard.presetListEl.appendChild(sel);
          sel.value = (selectedKey === '') ? '' : String(selectedKey);
          if (sel.value !== String(selectedKey)) sel.value = '';
          if (rows.length === 0) {
            summonCard.presetListEl.appendChild(elc('div', TW.empty, '暂无预设队伍，先点上方「刷新预设队伍」'));
          }
        } catch (e2) { warnSwallowed('61-ui-settings/refreshSummonPresetList', e2); }
      }
      // 一行只读状态（只读探针，不发包）：目标 / 道具库存 / 体力 / Boss 是否在位 / 状态
      function refreshSummonStatusRow() {
        try {
          var SR = (typeof SearchSession !== 'undefined' && SearchSession) ? SearchSession.SummonRally : null;
          if (!SR) { summonCard.statusEl.textContent = ''; return; }
          var st = SR.statusOf();
          var t = SR.statusTexts(st);
          summonCard.statusEl.textContent = '目标：' + t.target + ' · 道具：' + t.item + ' · 体力：' + t.stamina
            + ' · 首领：' + t.boss + ' · 状态：' + t.phase;
        } catch (e) { warnSwallowed('61-ui-settings/refreshSummonStatusRow', e); }
      }
      function refreshSummonRallyCard() {
        refreshSummonBossList();
        refreshSummonPresetList();
        refreshSummonStatusRow();
      }

      // 流寇 / 山贼营寨共用一份出征队列：UI 只渲染一份，写入时两份 presetIds 写同一份数组。
      function refreshNpcRaidPresetList(kind) {
        var listEl = npcRaidCard.presetListEl;
        if (!listEl) return;
        try {
          var w = writeTarget();
          var cache = null;
          try { cache = SearchSession.rallyCacheLoadExport(); } catch (eCache) { cache = null; }
          var presets = (cache && Array.isArray(cache.presets)) ? cache.presets : [];
          var sharedIds = npcSharedPresetIdsOf(w.prof);
          // 锁定 / 无档案 / 诊断中禁用；其余可编辑（候选页按钮即会话启停，设置页没有启用开关）。
          var on = !runtime.locked && !!w.prof;
          var lockWhy = runtime.locked ? '已锁定，无法修改' : (!w.prof ? '未获取到当前登录档案，无法修改' : '');
          var sigNpc = presetTableSigOf(presets, { on: on, selected: sharedIds, lock: lockWhy });
          var viewNpc = _presetViews.npc || (_presetViews.npc = { sig: '' });
          if (viewNpc.sig === sigNpc && listEl) {
            perfBump('domSkipWrites');
            return;
          }
          viewNpc.sig = sigNpc;
          perfBump('domRebuilds');
          listEl.innerHTML = '';
          listEl.setAttribute('data-sgbh-npc-preset-count', String(presets.length));
          listEl.setAttribute('data-sgbh-npc-preset-selected-count', String(sharedIds.length));
          listEl.setAttribute('data-sgbh-npc-preset-selected', sharedIds.join('>'));
          if (presets.length === 0) {
            listEl.appendChild(elc('div', TW.empty, '暂无预设队伍，先点「刷新预设队伍」'));
            var phRow = elc('div', TW.subBox, '');
            var phLab = elc('label', TW.chk + ' m-0 opacity-60', '');
            var phChk = document.createElement('input');
            phChk.type = 'checkbox';
            phChk.disabled = true;
            phChk.title = '暂无预设队伍，先点「刷新预设队伍」';
            phLab.appendChild(phChk);
            phLab.appendChild(document.createTextNode('派此队'));
            phRow.appendChild(phLab);
            listEl.appendChild(phRow);
            return;
          }
          var selected = {};
          sharedIds.forEach(function (k) { selected[String(k)] = true; });
          var rowsP = [];
          var hiddenEmpty = 0;
          presets.forEach(function (p) {
            var hids = ((p && p.heroIds) || []).filter(function (x) { return String(x === null || x === undefined ? '' : x).trim() !== '' && String(x).trim() !== '0'; });
            if (hids.length === 0) { hiddenEmpty++; return; }
            rowsP.push({ p: p, hids: hids });
          });
          rowsP.sort(function (a, b) {
            var pa = parseInt(String((a.p && a.p.presetId) === undefined ? '' : a.p.presetId), 10);
            var pb = parseInt(String((b.p && b.p.presetId) === undefined ? '' : b.p.presetId), 10);
            if (isFinite(pa) && isFinite(pb) && pa !== pb) return pa - pb;
            if (isFinite(pa) !== isFinite(pb)) return isFinite(pa) ? -1 : 1;
            var ga = String((a.p && a.p.groupId) === undefined ? '' : a.p.groupId);
            var gb = String((b.p && b.p.groupId) === undefined ? '' : b.p.groupId);
            if (ga !== gb) return ga < gb ? -1 : 1;
            var ka = (a.p && a.p.presetKey) ? String(a.p.presetKey) : '';
            var kb = (b.p && b.p.presetKey) ? String(b.p.presetKey) : '';
            return ka < kb ? -1 : (ka > kb ? 1 : 0);
          });
          listEl.setAttribute('data-sgbh-hidden-empty', String(hiddenEmpty));
          if (rowsP.length === 0) {
            listEl.appendChild(elc('div', TW.note, '预设里没有带英雄的队伍（空队已隐藏）；先在游戏编队再「刷新预设队伍」'));
            return;
          }
          rowsP.forEach(function (rowP) {
            var p = rowP.p;
            var pkey = '';
            try { pkey = SearchSession.rallyPresetKeyExport(p); } catch (eK) { pkey = String(p.presetId || ''); }
            var row = elc('div', TW.subBox, '');
            var lab = elc('label', TW.chk + ' m-0' + (on ? '' : ' opacity-60'), '');
            var chk = document.createElement('input');
            chk.type = 'checkbox';
            chk.checked = !!selected[pkey];
            chk.disabled = !on;
            chk.title = on ? '' : lockWhy;
            chk.setAttribute('data-sgbh-npc-preset', pkey);
            // 兼容旧钩子：同一 checkbox 同时挂流寇 / 山贼营寨两份钩子（同一份共享队列）。
            chk.setAttribute('data-sgbh-mob-preset', pkey);
            chk.setAttribute('data-sgbh-camp-preset', pkey);
            (function (presetKey, chkEl) {
              chkEl.addEventListener('change', function () {
                var w2 = writeTarget();
                var list = npcSharedPresetIdsOf(w2.prof).slice();
                var idx = list.indexOf(presetKey);
                if (chkEl.checked && idx === -1) list.push(presetKey);
                if (!chkEl.checked && idx !== -1) list.splice(idx, 1);
                w2.prof.mobHunt = npcRaidCfgOf(w2.prof, 'mobHunt');
                w2.prof.campRaid = npcRaidCfgOf(w2.prof, 'campRaid');
                w2.prof.mobHunt.presetIds = list.slice();
                w2.prof.campRaid.presetIds = list.slice();
                w2.prof.mobHunt = normalizeNpcRaid(w2.prof.mobHunt, defaultProfile().mobHunt);
                w2.prof.campRaid = normalizeNpcRaid(w2.prof.campRaid, defaultProfile().campRaid);
                // normalizeNpcRaid 会新建数组 → 再同步成同一份数组（两份永远相同）。
                var merged = npcSharedPresetIdsOf(w2.prof);
                w2.prof.campRaid.presetIds = merged;
                w2.prof.mobHunt.presetIds = merged;
                saveConfig();
                Logger.info('config/change', 'npc preset', {
                  field: 'presetIds', presetKey: presetKey, checked: String(chkEl.checked),
                  count: merged.length, presetIds: merged.slice(0, 50),
                  mobCount: (w2.prof.mobHunt.presetIds || []).length,
                  campCount: (w2.prof.campRaid.presetIds || []).length,
                  shared: true, profile: w2.label
                });
                try { refreshNpcRaidPresetList('mob'); } catch (eRn) { }
              });
            })(pkey, chk);
            lab.appendChild(chk);
            var heroText = (p.heroNames && p.heroNames.length > 0) ? p.heroNames.join('、') : rowP.hids.join('、');
            var grpText = (p.groupName && String(p.groupName).trim() !== '') ? String(p.groupName) : String(p.groupId === undefined ? '?' : p.groupId);
            var pidText = String(p.presetId === undefined ? '?' : p.presetId);
            lab.appendChild(document.createTextNode('组 ' + grpText + ' · 第 ' + pidText + ' 队 · 武将：' + (heroText || '—')));
            row.appendChild(lab);
            var planN = null;
            try { planN = SearchSession.rallySoldierPlanExport(p, null); } catch (ePlan) { planN = null; }
            var capText = (planN && typeof planN.capacity === 'number') ? String(planN.capacity) : '未知';
            var sendText = planN ? String(planN.sendTotal) : '—';
            if (planN && planN.capacityUnknown && planN.sendTotal <= 0) sendText = '不能派（上限未知）';
            row.appendChild(elc('div', TW.meta, '预设士兵 ' + (typeof p.presetSoldierCount === 'number' ? p.presetSoldierCount : '—')
              + ' · 编队上限 ' + capText + ' · 预计派遣 ' + sendText));
            listEl.appendChild(row);
          });
        } catch (e2) { warnSwallowed('61-ui-settings/refreshNpcRaidPresetList', e2); }
      }
      function refreshNpcRaidPresetLists() {
        refreshNpcRaidPresetList('mob');
      }
      function applyNpcRaidDisabled(kind) {
        try { refreshNpcRaidPresetList(kind === 'camp' ? 'camp' : 'mob'); } catch (e3) { warnSwallowed('61-ui-settings/applyNpcRaidDisabled', e3); }
      }
      var PRESET_ROW_STYLE = 'border-top:1px solid #1e293b;padding:6px 0;';
      var PRESET_ACT_STYLE = 'display:flex;flex-wrap:wrap;gap:8px;margin-top:4px;align-items:center;';

      function refreshNpcRaidCards() {
        applyNpcRaidDisabled('mob');
        applyNpcRaidDisabled('camp');
      }

      // UiPanel 作用域没有 MobCampProto 的 logicWinOf，这里直接取 runtime 上的逻辑窗口。
      function normalLogicWinOf() {
        return logicWinOf();
      }
      // 选项 = 「要参与的特殊英雄集结（按目标首领）」。
      // 目标 id 用 PveEventGroup 全量行（不过滤 startSeason，含后续赛季）的 bossId ——
      // 游戏里 seven_capture 集结的目标就是 rallyInfo.defender.metaId，也就是 WorldBoss 配置 id（首领 metaId），
      // 不是 heroSystem 的 heroId。名称取 WorldBoss(bossId).name（GetLangContent），读不到再回退
      // rewardHero 的英雄名 / HeroN，最后「目标#id」。去重后按 id 升序。
      function normalHeroOptionsOf() {
        var out = [];
        var byId = {};
        var win = normalLogicWinOf();
        function normIdOf(id) {
          var s = '';
          try { s = String(id === null || id === undefined ? '' : (id.valueOf ? id.valueOf() : id)).trim(); } catch (e0) { s = ''; }
          return s;
        }
        try {
          var peg = cfgRawListTop(win, 'PveEventGroup');
          (peg && Array.isArray(peg.rows) ? peg.rows : []).forEach(function (r) {
            if (!r || typeof r !== 'object') return;
            var id = normIdOf(sysFieldOf(r, 'bossId'));
            if (id === '' || id === '0' || id === '-1') return;
            if (!byId[id]) { byId[id] = { metaId: id, name: '', owned: false, rewardHero: '', season: '' }; out.push(byId[id]); }
            try {
              if (byId[id].rewardHero === '') byId[id].rewardHero = normIdOf(sysFieldOf(r, 'rewardHero'));
              if (byId[id].season === '') byId[id].season = normIdOf(sysFieldOf(r, 'startSeason'));
            } catch (eRh) { warnSwallowed('61-ui-settings/normIdOf', eRh); }
          });
        } catch (ePeg) { warnSwallowed('61-ui-settings/normalHeroOptionsOf', ePeg); }
        out.forEach(function (o) {
          var nm = '';
          try { nm = worldBossNameTop(win, o.metaId) || ''; } catch (eWbn) { nm = ''; }
          if (!nm && o.rewardHero !== '') {
            var rhName = '';
            try { rhName = heroNameTop(win, o.rewardHero) || ''; } catch (eHn) { rhName = ''; }
            if (rhName !== '' && rhName !== ('武将#' + o.rewardHero)) nm = rhName;
          }
          o.name = nm || '未命名目标';
        });
        out.sort(function (a, b) {
          var na = parseInt(a.metaId, 10); var nb = parseInt(b.metaId, 10);
          if (isFinite(na) && isFinite(nb) && na !== nb) return na - nb;
          return a.metaId < b.metaId ? -1 : (a.metaId > b.metaId ? 1 : 0);
        });
        return out;
      }
      function refreshNormalHeroList() {
        try {
          var w = writeTarget();
          var rcfg = normalizeRally(w.prof.rally, normalizeRally(null, null));
          var nj = normalizeNormalJoin(rcfg.normalJoin, null);
          var selected = {};
          (nj.heroRallyHeroIds || []).forEach(function (x) { selected[String(x)] = true; });
          var opts = normalHeroOptionsOf();
          normalHeroListBox.innerHTML = '';
          normalHeroListBox.setAttribute('data-sgbh-normal-hero-count', String(opts.length));
          if (opts.length === 0) {
            normalHeroListBox.appendChild(elc('div', TW.note, '未获取到活动配置（目标首领列表）；进游戏后点「刷新预设队伍」重试。'));
            return;
          }
          var rowWrap = elc('div', 'flex flex-wrap items-center gap-2 my-1', '');
          opts.forEach(function (o) {
            var chk = document.createElement('input');
            chk.type = 'checkbox';
            chk.checked = !!selected[String(o.metaId)];
            chk.setAttribute('data-sgbh-normal-hero-option', String(o.metaId));
            chk.setAttribute('aria-label', '要参与的特殊英雄集结（按目标首领）：' + o.name);
            (function (metaId, chkEl) {
              chkEl.addEventListener('change', function () {
                var w2 = writeTarget();
                if (!w2.prof.rally) w2.prof.rally = defaultProfile().rally;
                w2.prof.rally = normalizeRally(w2.prof.rally, w2.prof.rally);
                w2.prof.rally.normalJoin = normalizeNormalJoin(w2.prof.rally.normalJoin, null);
                var list = (w2.prof.rally.normalJoin.heroRallyHeroIds || []).slice();
                var idx = list.indexOf(String(metaId));
                if (chkEl.checked && idx === -1) list.push(String(metaId));
                if (!chkEl.checked && idx !== -1) list.splice(idx, 1);
                w2.prof.rally.normalJoin.heroRallyHeroIds = list;
                w2.prof.rally = normalizeRally(w2.prof.rally, w2.prof.rally);
                saveConfig();
                Logger.info('config/change', 'normal heroIds changed', {
                  heroMetaId: String(metaId), checked: String(chkEl.checked),
                  heroRallyHeroIds: (w2.prof.rally.normalJoin.heroRallyHeroIds || []).slice(),
                  count: (w2.prof.rally.normalJoin.heroRallyHeroIds || []).length,
                  profile: w2.label
                });
              });
            })(o.metaId, chk);
            var lab = elc('label', TW.chk + ' m-0', '');
            lab.appendChild(chk);
            lab.appendChild(document.createTextNode(o.name));
            rowWrap.appendChild(lab);
          });
          normalHeroListBox.appendChild(rowWrap);
        } catch (eNhl) { warnSwallowed('61-ui-settings/refreshNormalHeroList', eNhl); }
      }

      function refreshNormalPresetList() {
        try {
          var w = writeTarget();
          var rcfgP = normalizeRallyCached(w.prof ? w.prof.rally : null);
          var njP = (rcfgP && rcfgP.normalJoin && typeof rcfgP.normalJoin === 'object') ? rcfgP.normalJoin : normalizeNormalJoin(null, null);
          var selectedKey = String(njP.presetKey || '');
          var cache = null;
          try { cache = SearchSession.rallyCacheLoadExport(); } catch (eC) { cache = null; }
          var presets = (cache && Array.isArray(cache.presets)) ? cache.presets : [];
          // 参与集结队列恒可编辑：参与哪些类型由候选页「集结监控」卡的开关决定（设置页不再有「启用普通集结」）。
          var on = true;
          var sigNormal = presetTableSigOf(presets, { on: on, selected: selectedKey === '' ? [] : [selectedKey] });
          if (_presetViews.normal.sig === sigNormal && normalPresetListBox) {
            perfBump('domSkipWrites');
            return;
          }
          _presetViews.normal.sig = sigNormal;
          perfBump('domRebuilds');
          normalPresetListBox.innerHTML = '';
          normalPresetListBox.setAttribute('data-sgbh-normal-preset-count', String(presets.length));
          normalPresetListBox.setAttribute('data-sgbh-normal-preset-selected', selectedKey === '' ? '0' : '1');
          normalPresetListBox.setAttribute('data-sgbh-normal-preset-key', selectedKey);
          // 参与集结队列改成下拉框（「不选择」+ 每支预设一个 option），不再为每支预设渲染 radio 行。
          var sel = document.createElement('select');
          sel.setAttribute('data-sgbh-normal-preset-select', '1');
          sel.className = TW.inp + ' w-full';
          sel.title = '参与集结队列：选「不选择」清空已选预设；选项来自系统预设队伍';
          sel.addEventListener('change', function () {
            var w2 = writeTarget();
            if (!w2.prof.rally) w2.prof.rally = defaultProfile().rally;
            w2.prof.rally = normalizeRally(w2.prof.rally, w2.prof.rally);
            w2.prof.rally.normalJoin = normalizeNormalJoin(w2.prof.rally.normalJoin, null);
            var wasKey = String(w2.prof.rally.normalJoin.presetKey || '');
            var nextKey = normalizePresetKeyOf(String(sel.value || ''));
            w2.prof.rally.normalJoin.presetKey = nextKey;
            w2.prof.rally = normalizeRally(w2.prof.rally, w2.prof.rally);
            saveConfig();
            Logger.info('config/change', 'join presetKey changed', {
              field: 'presetKey',
              presetKey: String(w2.prof.rally.normalJoin.presetKey || ''),
              prevPresetKey: wasKey,
              checked: String(nextKey !== ''),
              cleared: String(w2.prof.rally.normalJoin.presetKey || '') === '',
              profile: w2.label
            });
            try { refreshNormalPresetList(); } catch (eRn) { }
          });
          var normalPresetDetailEl = elc('div', TW.meta, '未选择');
          normalPresetDetailEl.setAttribute('data-sgbh-normal-preset-detail', '1');
          var rowsP = presets.filter(function (p) { return p && typeof p === 'object'; }).slice();
          rowsP.sort(function (a, b) {
            var pa = parseInt(String(a.presetId === undefined || a.presetId === null ? '' : a.presetId), 10);
            var pb = parseInt(String(b.presetId === undefined || b.presetId === null ? '' : b.presetId), 10);
            if (isFinite(pa) && isFinite(pb) && pa !== pb) return pa - pb;
            if (isFinite(pa) !== isFinite(pb)) return isFinite(pa) ? -1 : 1;
            var ga = String(a.groupId === undefined || a.groupId === null ? '' : a.groupId);
            var gb = String(b.groupId === undefined || b.groupId === null ? '' : b.groupId);
            if (ga !== gb) return ga < gb ? -1 : 1;
            var ka = '';
            var kb = '';
            try { ka = SearchSession.rallyPresetKeyExport(a) || ''; } catch (eKa) { ka = ''; }
            try { kb = SearchSession.rallyPresetKeyExport(b) || ''; } catch (eKb) { kb = ''; }
            return ka < kb ? -1 : (ka > kb ? 1 : 0);
          });
          var optNone = document.createElement('option');
          optNone.value = '';
          optNone.textContent = '不选择（清空已选预设）';
          optNone.setAttribute('data-sgbh-normal-preset-none', '1');
          sel.appendChild(optNone);
          normalPresetListBox.appendChild(sel);
          normalPresetListBox.appendChild(normalPresetDetailEl);
          var selPreset = null;
          rowsP.forEach(function (p) {
            var pkey = '';
            try { pkey = SearchSession.rallyPresetKeyExport(p); } catch (eK) { pkey = String(p.presetId === undefined || p.presetId === null ? '' : p.presetId); }
            var smN = null;
            try { smN = SearchSession._normalPresetSoldierMapOf(p); } catch (eSm) { smN = null; }
            var presetCnt = (typeof p.presetSoldierCount === 'number' && isFinite(p.presetSoldierCount))
              ? p.presetSoldierCount
              : (smN ? smN.total : '—');
            var sendCnt = (smN && smN.total > 0) ? smN.total : '—';
            var heroText = (p.heroNames && p.heroNames.length > 0)
              ? p.heroNames.join('、')
              : (((p.heroIds || []).length > 0) ? (p.heroIds || []).join('、') : '无武将');
            var grpText = (p.groupName && String(p.groupName).trim() !== '')
              ? String(p.groupName)
              : String(p.groupId === undefined || p.groupId === null ? '?' : p.groupId);
            var pidText = String(p.presetId === undefined || p.presetId === null ? '?' : p.presetId);
            var opt = document.createElement('option');
            opt.value = String(pkey);
            opt.textContent = '组 ' + grpText + ' · 第 ' + pidText + ' 队 · 武将：' + (heroText || '无武将')
              + ' · 预设士兵 ' + presetCnt + ' · 预计派遣 ' + sendCnt;
            opt.setAttribute('data-sgbh-normal-preset', String(pkey));
            sel.appendChild(opt);
            if (selectedKey !== '' && String(selectedKey) === String(pkey)) selPreset = p;
          });
          // 已选 key 不在当前缓存里：补一个占位 option，保证配置值能回填/原样保留（不静默清空配置）。
          if (selectedKey !== '' && selPreset === null) {
            var optMiss = document.createElement('option');
            optMiss.value = String(selectedKey);
            optMiss.textContent = '已选预设不可用（请先点「刷新预设队伍」）';
            optMiss.setAttribute('data-sgbh-normal-preset-missing', String(selectedKey));
            sel.appendChild(optMiss);
          }
          if (presets.length === 0) {
            normalPresetListBox.appendChild(elc('div', TW.empty, '暂无预设队伍，先点「刷新预设队伍」'));
          }
          sel.value = (selectedKey === '') ? '' : String(selectedKey);
          if (sel.value !== String(selectedKey)) sel.value = '';
          // 只读详情短行：预设士兵 / 编队上限 / 预计派遣 / 兵种（未选则「未选择」）。
          var detailTxt = '未选择';
          if (selectedKey !== '' && selPreset) {
            var smD = null;
            try { smD = SearchSession._normalPresetSoldierMapOf(selPreset); } catch (eSmD) { smD = null; }
            var presetCntD = (typeof selPreset.presetSoldierCount === 'number' && isFinite(selPreset.presetSoldierCount))
              ? selPreset.presetSoldierCount
              : (smD ? smD.total : '—');
            var planD = null;
            try { planD = SearchSession.rallySoldierPlanExport(selPreset, null); } catch (ePlD) { planD = null; }
            var capD = (planD && typeof planD.capacity === 'number')
              ? String(planD.capacity)
              : '未知';
            var sendD = (smD && smD.total > 0) ? smD.total
              : ((planD && typeof planD.sendTotal === 'number' && planD.sendTotal > 0) ? planD.sendTotal : '—');
            if (planD && planD.capacityUnknown && sendD === '—') sendD = '不能派（上限未知）';
            var kindTxt = '';
            if (selPreset.soldierDetails && selPreset.soldierDetails.length > 0) {
              kindTxt = ' · 兵种：' + selPreset.soldierDetails.map(function (d) {
                return (d && d.name ? d.name : ('兵种' + String(d && d.id))) + ' ' + (d && d.count !== undefined ? d.count : '—');
              }).join(' · ');
            }
            detailTxt = '已选：预设士兵 ' + presetCntD + ' · 编队上限 ' + capD + ' · 预计派遣 ' + sendD + kindTxt;
          } else if (selectedKey !== '') {
            detailTxt = '已选预设 ' + String(selectedKey) + ' 未取到（先点「刷新预设队伍」）';
          }
          normalPresetDetailEl.textContent = detailTxt;
          normalPresetDetailEl.title = '已选参与集结队列的只读详情';
        } catch (eNpl) { warnSwallowed('61-ui-settings/refreshNormalPresetList', eNpl); }
      }

      var _presetViews = { lvbu: { sig: '' }, npc: { sig: '' }, normal: { sig: '' } };
      function presetTableSigOf(presets, opt) {
        var o = opt || {};
        var parts = [
          'on:' + (o.on === false ? '0' : '1'),
          'strongest:' + String(o.strongest || ''),
          'allowed:' + ((o.allowed || []).join('>')),
          'selected:' + ((o.selected || []).join('>')),
          'count:' + (presets ? presets.length : 0)
        ];
        (presets || []).forEach(function (p) {
          if (!p || typeof p !== 'object') { parts.push('nil'); return; }
          var key = '';
          try { key = SearchSession.rallyPresetKeyExport(p) || ''; } catch (eK) { key = String(p.presetId || ''); }
          var plan = null;
          try { plan = SearchSession.rallySoldierPlanExport(p, null); } catch (eP) { plan = null; }
          parts.push([
            key, p.groupId, p.presetId,
            (p.heroNames || []).join(','), (p.heroIds || []).join(','),
            (typeof p.presetSoldierCount === 'number' ? p.presetSoldierCount : '-'),
            (plan ? (String(plan.availTotal) + '/' + String(plan.sendTotal) + '/' + String(plan.capacity) + '/' + String(plan.capacityUnknown ? 1 : 0)) : '-')
          ].join('|'));
        });
        return parts.join('\u0002');
      }
      function refreshPresetListView() {
        try {
          var w = writeTarget();
          var pj = protoCfgOf(w.prof);
          var cache = null;
          try { cache = SearchSession.rallyCacheLoadExport(); } catch (e) { cache = null; }
          var presets = (cache && Array.isArray(cache.presets)) ? cache.presets : [];
          try {
            var _chan = document.querySelector('[data-sgbh-preset-channel]');
            if (_chan) _chan.textContent = presets.length > 0 ? ('已读取 ' + presets.length + ' 队') : '预设队伍未获取到';
          } catch (eChan) { warnSwallowed('61-ui-settings/refreshPresetListView', eChan); }
          var sigLvbu = presetTableSigOf(presets, {
            on: true,
            allowed: (pj && pj.allowedPresetKeys) || [],
            strongest: (pj && pj.strongestPresetKey) || ''
          });
          if (_presetViews.lvbu.sig === sigLvbu) {
            perfBump('domSkipWrites');
            try { refreshNpcRaidPresetLists(); } catch (eNpSkip) { }
            return;
          }
          _presetViews.lvbu.sig = sigLvbu;
          perfBump('domRebuilds');
          presetListBox.innerHTML = '';
          if (presets.length === 0) {
            presetListBox.appendChild(elc('div', TW.empty, '暂无预设队伍，先点「刷新预设队伍」'));
            var _emptyPresetRow = el('div', PRESET_ROW_STYLE, '');
            _emptyPresetRow.setAttribute('data-sgbh-proto-preset-row', 'empty');
            _emptyPresetRow.appendChild(elc('div', TW.meta, '组 — · 武将：—（未获取到）'));
            _emptyPresetRow.appendChild(elc('div', TW.meta, '预设士兵 — · 可用 —（未获取到） · 预计 —（未获取到）'));
            _emptyPresetRow.appendChild(elc('div', TW.meta, '兵种：—（未获取到）'));
            var _emptyAct = el('div', PRESET_ACT_STYLE, '');
            var _emptyAllowLab = elc('label', TW.chk + ' m-0', '');
            var _emptyAllowChk = document.createElement('input');
            _emptyAllowChk.type = 'checkbox';
            _emptyAllowChk.disabled = true;
            _emptyAllowChk.title = '暂无预设队伍，先点「刷新预设队伍」';
            _emptyAllowLab.appendChild(_emptyAllowChk);
            _emptyAllowLab.appendChild(document.createTextNode('允许参加'));
            _emptyAct.appendChild(_emptyAllowLab);
            var _emptyStrongBtn = elc('button', TW.btnSm, '设为最强·保留');
            _emptyStrongBtn.type = 'button';
            _emptyStrongBtn.disabled = true;
            _emptyStrongBtn.title = '暂无预设队伍，先点「刷新预设队伍」';
            _emptyAct.appendChild(_emptyStrongBtn);
            _emptyPresetRow.appendChild(_emptyAct);
            presetListBox.appendChild(_emptyPresetRow);
            return;
          }
          var allowed = {};
          var allowedOrder = {};
          ((pj && pj.allowedPresetKeys) || []).forEach(function (k, ki) {
            allowed[String(k)] = true;
            if (!hasOwnOf(allowedOrder, String(k))) allowedOrder[String(k)] = ki + 1;
          });
          var strongest = (pj && pj.strongestPresetKey) ? String(pj.strongestPresetKey) : '';
          var rallyOn = true;
          presets.forEach(function (p) {
            var key = '';
            try { key = SearchSession.rallyPresetKeyExport(p); } catch (eK) { key = String(p.presetId || ''); }
            var row = el('div', PRESET_ROW_STYLE, '');
            row.setAttribute('data-sgbh-proto-preset-row', key || '1');
            var orderN = allowedOrder[key] || 0;
            if (orderN > 0) row.setAttribute('data-sgbh-proto-preset-order', String(orderN));
            var heroText0 = (p.heroNames && p.heroNames.length > 0) ? p.heroNames.join('、') : ((p.heroIds || []).join('、'));
            var headLine = elc('div', 'text-[13px] font-semibold text-slate-100 break-words', '预设 · 武将：' + (heroText0 || '—')
              + (orderN > 0 ? (' · 第 ' + orderN + ' 顺位' + (key === strongest ? '（最强·保留，不参与自动加入）' : '')) : ''));
            row.appendChild(headLine);
            var plan0 = null;
            try { plan0 = SearchSession.rallySoldierPlanExport(p, null); } catch (eP0) { plan0 = null; }
            row.appendChild(elc('div', TW.meta, '预设士兵 ' + (typeof p.presetSoldierCount === 'number' ? p.presetSoldierCount : '—') + ' · 可用士兵 ' + (plan0 ? plan0.availTotal : '—') + ' · 预计派遣 ' + (plan0 ? plan0.sendTotal : '—')));
            if (p.soldierDetails && p.soldierDetails.length > 0) {
              var _avByKey = (plan0 && plan0.availByKey) ? plan0.availByKey : {};
              row.appendChild(elc('div', TW.meta, '兵种：' + p.soldierDetails.map(function (d) {
                var av = hasOwnOf(_avByKey, d.id) ? _avByKey[d.id] : '—';
                return d.name + ' ' + d.count + '/' + av;
              }).join(' · ')));
            }
            var topLine = el('div', PRESET_ACT_STYLE, '');
            var allowLab = elc('label', TW.chk + ' m-0', '');
            var allowChk = document.createElement('input');
            allowChk.type = 'checkbox';
            allowChk.checked = !!allowed[key];
            allowChk.disabled = !rallyOn;
            allowChk.title = '';
            allowChk.setAttribute('data-sgbh-proto-preset-allow', key);
            if (orderN > 0) allowChk.setAttribute('data-sgbh-proto-preset-order', String(orderN));
            (function (presetKey, chkEl) {
              chkEl.addEventListener('change', function () {
                var w2 = writeTarget();
                if (!w2.prof.rally) w2.prof.rally = defaultProfile().rally;
                w2.prof.rally = normalizeRally(w2.prof.rally, w2.prof.rally);
                if (!w2.prof.rally.protocolJoin) w2.prof.rally.protocolJoin = normalizeProtocolJoin(null, null);
                var list = (w2.prof.rally.protocolJoin.allowedPresetKeys || []).slice();
                var idx = list.indexOf(presetKey);
                if (chkEl.checked && idx === -1) list.push(presetKey);
                if (!chkEl.checked && idx !== -1) list.splice(idx, 1);
                w2.prof.rally.protocolJoin.allowedPresetKeys = list;
                w2.prof.rally = normalizeRally(w2.prof.rally, w2.prof.rally);
                saveConfig();
                Logger.info('config/change', 'rally preset changed', {
                  presetKey: presetKey, allowed: String(chkEl.checked),
                  allowedPresetKeys: (w2.prof.rally.protocolJoin.allowedPresetKeys || []).slice(),
                  order: (w2.prof.rally.protocolJoin.allowedPresetKeys || []).indexOf(presetKey) + 1,
                  profile: w2.label
                });
                try { refreshPresetListView(); } catch (eRp) { }
              });
            })(key, allowChk);
            allowLab.appendChild(allowChk);
            allowLab.appendChild(document.createTextNode(orderN > 0 ? ('允许参加 · 第 ' + orderN + ' 顺位') : '允许参加'));
            topLine.appendChild(allowLab);
            var strongBtn = elc('button', TW.btnSm, key === strongest ? '最强·保留✓' : '设为最强·保留');
            strongBtn.type = 'button';
            strongBtn.disabled = !rallyOn;
            strongBtn.title = '设为最强·保留（该预设即使勾选也跳过，不参与自动加入）';
            strongBtn.setAttribute('data-sgbh-proto-preset-strongest', key);
            if (key === strongest) {
              var launchLab = elc('label', TW.chk + ' m-0', '');
              var launchChk = document.createElement('input');
              launchChk.type = 'checkbox';
              launchChk.checked = (pj && pj.autoLaunchStrongest === true);
              launchChk.setAttribute('data-sgbh-proto-preset-autolaunch', '1');
              launchChk.addEventListener('change', function () {
                var w4 = writeTarget();
                if (!w4.prof.rally) w4.prof.rally = defaultProfile().rally;
                w4.prof.rally = normalizeRally(w4.prof.rally, w4.prof.rally);
                if (!w4.prof.rally.protocolJoin) w4.prof.rally.protocolJoin = normalizeProtocolJoin(null, null);
                w4.prof.rally.protocolJoin.autoLaunchStrongest = !!launchChk.checked;
                w4.prof.rally = normalizeRally(w4.prof.rally, w4.prof.rally);
                saveConfig();
                Logger.info('config/change', 'strongest launch changed', { enabled: String(!!launchChk.checked), profile: w4.label });
                try { if (typeof refreshSessionStatus === 'function') refreshSessionStatus(); } catch (eLs) { }
              });
              launchLab.appendChild(launchChk);
              launchLab.appendChild(document.createTextNode('最强队自动发起'));
              topLine.appendChild(launchLab);
              var weakLab = elc('label', TW.chk + ' m-0', '');
              var weakChk = document.createElement('input');
              weakChk.type = 'checkbox';
              weakChk.checked = (pj && pj.weakPeriodEnabled === true);
              weakChk.setAttribute('data-sgbh-proto-preset-weak', '1');
              weakChk.addEventListener('change', function () {
                var w5 = writeTarget();
                if (!w5.prof.rally) w5.prof.rally = defaultProfile().rally;
                w5.prof.rally = normalizeRally(w5.prof.rally, w5.prof.rally);
                if (!w5.prof.rally.protocolJoin) w5.prof.rally.protocolJoin = normalizeProtocolJoin(null, null);
                w5.prof.rally.protocolJoin.weakPeriodEnabled = !!weakChk.checked;
                w5.prof.rally = normalizeRally(w5.prof.rally, w5.prof.rally);
                saveConfig();
                Logger.info('config/change', 'rally weak period changed', { enabled: String(!!weakChk.checked), profile: w5.label });
              });
              weakLab.appendChild(weakChk);
              weakLab.appendChild(document.createTextNode('按虚弱期发起'));
              weakLab.title = '仅在开启「最强队自动发起」时生效；按活动阶段判断，状态不明不发起。';
              topLine.appendChild(weakLab);
            }
            if (key === strongest) {
              strongBtn.style.borderColor = '#d97706';
              strongBtn.style.color = '#fbbf24';
            }
            (function (presetKey, btnEl) {
              btnEl.addEventListener('click', function () {
                var w3 = writeTarget();
                if (!w3.prof.rally) w3.prof.rally = defaultProfile().rally;
                w3.prof.rally = normalizeRally(w3.prof.rally, w3.prof.rally);
                if (!w3.prof.rally.protocolJoin) w3.prof.rally.protocolJoin = normalizeProtocolJoin(null, null);
                w3.prof.rally.protocolJoin.strongestPresetKey = presetKey;
                w3.prof.rally = normalizeRally(w3.prof.rally, w3.prof.rally);
                saveConfig();
                Logger.info('config/change', 'strongest preset changed', { presetKey: presetKey, profile: w3.label });
                refreshPresetListView();
              });
            })(key, strongBtn);
            topLine.appendChild(strongBtn);
            row.appendChild(topLine);
            presetListBox.appendChild(row);
          });
        } catch (e2) { warnSwallowed('61-ui-settings/refreshPresetListView', e2); }
        try { refreshNpcRaidPresetLists(); } catch (eNp) { }
        try { refreshSummonRallyCard(); } catch (eSum) { }
      }
      function applyRallyDisabled() {
        minRemainInput.disabled = false;
        maxRemainInput.disabled = false;
        minBonusInput.disabled = false;
        pollInput.disabled = false;
        rallyFilterToggle.disabled = false;
        [minRemainInput, maxRemainInput, minBonusInput, pollInput, rallyFilterToggle].forEach(function (c) { c.title = ''; });
        try { refreshPresetListView(); } catch (e) { }
        try { refreshFollowStarCard(); } catch (e2) { }
        try { refreshNormalHeroList(); } catch (e4) { }
        try { refreshNormalPresetList(); } catch (e5) { }
        try { refreshNpcRaidCards(); } catch (e3) { }
        try { refreshSummonRallyCard(); } catch (e6) { }
      }

      profileMasterChk.addEventListener('change', function () {
        var w = writeTarget();
        w.prof.masterEnabled = profileMasterChk.checked;
        saveConfig();
        Logger.info('config/change', 'master switch changed', { masterEnabled: String(profileMasterChk.checked), profile: w.label });
        var _selKeyNow = selectedProfileKey();
        var _isCurrentSel = (_selKeyNow !== '__default__' && runtime.currentProfileId && _selKeyNow === String(runtime.currentProfileId));
        if (!_isCurrentSel) return;
        if (!profileMasterChk.checked) {
          try { WheelAdapter.uninstall(); } catch (e) { }
          try { KeyBindings.uninstall(); } catch (e2) { }
          try { SearchSession.stop('master-disabled', false); } catch (e3) { }
        } else {
          IdentityGate.recheck('master-on');
        }
      });
      profileSelect.addEventListener('change', function () {
        profileResetConfirm.style.display = 'none';
        refreshSettingsControls();
        Logger.debug('config/profile-select', 'profile selection changed', { profile: writeTarget().label });
      });

      function refreshSettingsControls() {
        var prevKey = '';
        try { prevKey = profileSelect.value ? String(profileSelect.value) : ''; } catch (e) { prevKey = ''; }
        var ids = boundProfileIds();
        var curLoginId = runtime.currentProfileId ? String(runtime.currentProfileId) : '';
        profileSelect.innerHTML = '';
        ids.forEach(function (pid) {
          var o = document.createElement('option');
          o.value = pid;
          o.textContent = IdentityGate.maskPlayerId(pid) + (pid === curLoginId ? '（当前登录）' : '');
          profileSelect.appendChild(o);
        });
        var defOpt = document.createElement('option');
        defOpt.value = '__default__';
        defOpt.textContent = '默认配置（新档案模板）';
        profileSelect.appendChild(defOpt);
        var _curBound = (curLoginId && ids.indexOf(curLoginId) !== -1) ? curLoginId : '';
        if (!_curBound) {
          var _lc = runtime.lastConfirmedProfileId ? String(runtime.lastConfirmedProfileId) : '';
          if (_lc && ids.indexOf(_lc) !== -1) _curBound = _lc;
        }
        if (!_curBound) { var _dk = defaultSelectedKey(); if (_dk && _dk !== '__default__') _curBound = _dk; }
        var nextKey = '__default__';
        if (prevKey && prevKey !== '__default__' && ids.indexOf(prevKey) !== -1) nextKey = prevKey;
        else if (prevKey === '__default__') nextKey = '__default__';
        else if (_curBound) nextKey = _curBound;
        else nextKey = defaultSelectedKey();
        profileSelect.value = nextKey;
        var editLabel = (nextKey !== '__default__') ? IdentityGate.maskPlayerId(nextKey) : '';
        var prof = writeTarget().prof;
        profileMasterChk.checked = !!prof.masterEnabled;
        try {
          if (profileCurrentEl) {
            var _isLoginSel = (nextKey !== '__default__' && curLoginId && nextKey === curLoginId);
            if (nextKey === '__default__') profileCurrentEl.textContent = '当前编辑：默认配置';
            else if (_isLoginSel) profileCurrentEl.textContent = '当前编辑：' + editLabel + '（当前登录档案）';
            else if (curLoginId) profileCurrentEl.textContent = '当前编辑：' + editLabel + '（非登录档案，仅改配置，不影响运行）';
            else profileCurrentEl.textContent = '当前编辑：未获取到';
          }
        } catch (ePc) { warnSwallowed('61-ui-settings/refreshSettingsControls', ePc); }
        try {
          if (profileRunTargetEl) {
            var _showRunTarget = !!curLoginId && nextKey !== curLoginId;
            profileRunTargetEl.style.display = _showRunTarget ? 'block' : 'none';
            profileRunTargetEl.textContent = _showRunTarget ? '下方按钮作用于当前登录档案，与上方所选档案无关。' : '';
          }
        } catch (eRt) { warnSwallowed('61-ui-settings/refreshSettingsControls', eRt); }
        var wh = prof.wheel || {};
        wheelEnabledChk.checked = wh.enabled !== false;
        try { chatAtChk.checked = !!(prof.chatAt && prof.chatAt.enabled === true); } catch (eCaR) { }
        try {
          var nlCfg = runtime.config.netLatency || {};
          netLatShowChk.checked = nlCfg.showInDebug !== false;
          netLatLogChk.checked = nlCfg.logChanges === true;
        } catch (eNlR) { warnSwallowed('61-ui-settings/refreshSettingsControls', eNlR); }
        stepInput.value = String(wh && typeof wh.step === 'number' && isFinite(wh.step) && wh.step > 0 ? wh.step : ((defaultProfile().wheel && defaultProfile().wheel.step) || 30));
        applyWheelDisabled();
        syncFilterInputs();
        // 普通集结：类型开关只在候选页「集结监控」卡上，设置页不再有总开关与类型复选。
        applyRallyDisabled();
        try { if (_configIoActions && _configIoActions.refreshLock) _configIoActions.refreshLock(); } catch (eIoLock) { }
        // 锁定态一变，总览页一键采集卡的门禁与状态行要跟着变（R-21-4 / QG-16）。
        try { if (_overviewCards && _overviewCards.refreshQuickGather) _overviewCards.refreshQuickGather(); } catch (eQg) { }
        refreshSessionStatus();
      }
      settingsRefreshFn = refreshSettingsControls;
      settingsProfileSelectEl = profileSelect;
      refreshSettingsControls();

