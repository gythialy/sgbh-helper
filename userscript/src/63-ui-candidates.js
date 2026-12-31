      // 摘要与明细分行（折叠态不被刷新重置）
      // 摘要与明细分行（折叠态不被刷新重置）
      // map-car-goods 仍只有挂载点、无处理器。两个壳保留只为兼容旧存档/旧选择器。
      var candLegacyShell = el('div', 'display:none;', '');
      var carGoodsShell = document.createElement('span');
      carGoodsShell.setAttribute('data-sgbh-map-car-goods', '1');
      candLegacyShell.appendChild(carGoodsShell);
      var treasureShareShell = document.createElement('span');
      treasureShareShell.setAttribute('data-sgbh-treasure-share', '');
      candLegacyShell.appendChild(treasureShareShell);
      resultSessionWrap.appendChild(candLegacyShell);
      function ssKindsSize(ss) {
        try { return ss && ss.treasureKinds ? ss.treasureKinds.size : 0; } catch (e) { return 0; }
      }
      window.__sgbhRefreshSessionStatus = refreshSessionStatus;
      try {
        Scheduler.add({
          id: 'ui.panel-refresh', level: 'L', scenario: 'ui', intervalMs: 2000,
          run: function () {
            // 面板关闭时不做任何界面刷新（页签仍选中但不可见），避免无谓的 DOM 写入与盟友藏宝图空请求。
            try { if (typeof UiPanel !== 'undefined' && UiPanel && typeof UiPanel.isOpen === 'function' && !UiPanel.isOpen()) return; } catch (eClosed) { }
            var pagesNow = container.querySelectorAll('[data-sgbh-tab-page]');
            var candVisible = false;
            var dbgVisible = false;
            for (var pi = 0; pi < pagesNow.length; pi++) {
              var pn = pagesNow[pi].getAttribute('data-sgbh-tab-page');
              var onNow = pagesNow[pi].style.display !== 'none';
              // 调试内容已并入 logs 页：可见时同时刷新日志与调试。
              if (pn === 'candidates' && onNow) candVisible = true;
              if (pn === 'logs' && onNow) dbgVisible = true;
              if ((pn === 'caravan' || pn === 'treasure') && onNow) candVisible = true;
            }
            if (candVisible) {
              refreshSessionStatus();
              try { refreshLoginCacheView(); } catch (eL) { }
              try { refreshNpcRaidCandCards(); } catch (eNrc) { }
              try { if (_overviewCards && _overviewCards.refreshQuickGather) _overviewCards.refreshQuickGather(); } catch (eQgR) { }
              try { if (_overviewCards && _overviewCards.refreshNetLatency) _overviewCards.refreshNetLatency(); } catch (eNlR) { }
            }
            // FAB 运行态每秒跟一次（不依赖当前停在哪个页签）。
            try { refreshFabState(); } catch (eFabI) { }
            if (dbgVisible) {
              try { refreshDebugView(); } catch (eDbgI) { }
            }
          }
        });
      } catch (eTimer) { warnSwallowed('63-ui-candidates/ssKindsSize', eTimer); }
      // 宝藏候选倒计时每秒走秒：只改 [data-sgbh-treasure-remain] 节点的文本，不重渲染整表
      // （列表重渲染由候选事件驱动，约 10s 一次；光靠它倒计时最长落后一整个刷新间隔，截图里是 6s）。
      // 与 ui.panel-refresh 一起只在这里注册一次（inject 只跑一次），面板关闭/没有节点时直接返回。
      try {
        Scheduler.add({
          id: 'ui.treasure-remain-tick', level: 'L', scenario: 'ui', intervalMs: 1000,
          run: function () {
            try { if (typeof UiPanel !== 'undefined' && UiPanel && typeof UiPanel.isOpen === 'function' && !UiPanel.isOpen()) return; } catch (eOpenTr) { }
            try { PanelQueries.updateTreasureRemainTexts(); } catch (eRemainTick) { }
          }
        });
      } catch (eTimerRemain) { warnSwallowed('63-ui-candidates/buildPanelContent', eTimerRemain); }

      scrollWrap.appendChild(settingsPage);
      // 顶层页结构：总览(candidates) 之后依次是 马车 / 宝藏 两个独立页（父节点迁移，不复制）。
      var caravanPageEl = el('div', 'display:none;', '');
      caravanPageEl.setAttribute('data-sgbh-tab-page', 'caravan');
      scrollWrap.appendChild(caravanPageEl);
      var treasurePageEl = el('div', 'display:none;', '');
      treasurePageEl.setAttribute('data-sgbh-tab-page', 'treasure');
      scrollWrap.appendChild(treasurePageEl);
      // 清单 pane 直接建在各自页里（不在「地图查找」卡内）：总览只负责启动搜索。
      var mapCarPaneEl = el('div', '', '');
      mapCarPaneEl.setAttribute('data-sgbh-map-list-pane', 'caravan');
      var mapCarListEl = el('div', 'my-1', '');
      mapCarListEl.setAttribute('data-sgbh-map-car-list', '1');
      mapCarPaneEl.appendChild(mapCarListEl);
      caravanPageEl.appendChild(mapCarPaneEl);
      var mapTrePaneEl = el('div', '', '');
      mapTrePaneEl.setAttribute('data-sgbh-map-list-pane', 'treasure');
      var mapTreFilterRow = elc('div', 'flex items-center gap-2 my-1 min-w-0', '');
      mapTreFilterRow.appendChild(elc('span', 'w-11 flex-none whitespace-nowrap text-[13px] text-slate-400', '品级'));
      var _qLabelGold = '金色';
      var _qLabelPurple = '紫色';
      try { var _qg = antiqueQualityOf(5); if (_qg && _qg.label) _qLabelGold = _qg.label; } catch (eQl5) { }
      try { var _qp = antiqueQualityOf(4); if (_qp && _qp.label) _qLabelPurple = _qp.label; } catch (eQl4) { }
      runtime.treQualityFilter = runtime.treQualityFilter || { gold: true, purple: true };
      var treGoldChk = document.createElement('input');
      treGoldChk.type = 'checkbox';
      treGoldChk.setAttribute('data-sgbh-map-tre-quality', '5');
      treGoldChk.setAttribute('aria-label', _qLabelGold);
      treGoldChk.checked = runtime.treQualityFilter.gold !== false;
      var treGoldLab = elc('label', TW.chk + ' my-0', '');
      treGoldLab.appendChild(treGoldChk);
      treGoldLab.appendChild(document.createTextNode(_qLabelGold));
      mapTreFilterRow.appendChild(treGoldLab);
      var trePurpleChk = document.createElement('input');
      trePurpleChk.type = 'checkbox';
      trePurpleChk.setAttribute('data-sgbh-map-tre-quality', '4');
      trePurpleChk.setAttribute('aria-label', _qLabelPurple);
      trePurpleChk.checked = runtime.treQualityFilter.purple !== false;
      var trePurpleLab = elc('label', TW.chk + ' my-0', '');
      trePurpleLab.appendChild(trePurpleChk);
      trePurpleLab.appendChild(document.createTextNode(_qLabelPurple));
      mapTreFilterRow.appendChild(trePurpleLab);
      function onTreQualityFilterChange() {
        runtime.treQualityFilter = { gold: !!treGoldChk.checked, purple: !!trePurpleChk.checked };
        try { PanelQueries.renderCandidatesPanel(); } catch (eTqf) { }
      }
      treGoldChk.addEventListener('change', onTreQualityFilterChange);
      trePurpleChk.addEventListener('change', onTreQualityFilterChange);
      mapTrePaneEl.appendChild(mapTreFilterRow);
      var mapTreListEl = el('div', 'my-1', '');
      mapTreListEl.setAttribute('data-sgbh-map-tre-list', '1');
      mapTrePaneEl.appendChild(mapTreListEl);
      treasurePageEl.appendChild(mapTrePaneEl);
      runtime.mapListPanes = { caravan: mapCarPaneEl, treasure: mapTrePaneEl };
      var bindShellPage = el('div', 'display:none;', '');
      bindShellPage.setAttribute('data-sgbh-tab-page', 'bind');
      scrollWrap.appendChild(bindShellPage);

      var candPage = el('div', 'display:none;');
      candPage.setAttribute('data-sgbh-tab-page', 'candidates');
      var candHead = el('div', 'margin:4px 0;', '');
      candHead.setAttribute('data-sgbh-cand-head', '1');
      candPage.appendChild(candHead);
      var loginCacheWrap = elc('div', TW.card, '');
      loginCacheWrap.setAttribute('data-sgbh-login-cache', '1');
      var _lgHead = elc('div', 'flex flex-wrap items-center justify-between gap-2 mb-1.5', '');
      _lgHead.appendChild(elc('span', TW.cardT + ' mb-0', '当前数据'));
      loginCacheWrap.appendChild(_lgHead);
      // 常显：不再折叠（无折叠按钮 / 无摘要行），四项计数直接排成 2 列栅格 ——
      // 登录与集结预设队伍各占满一行，宝藏与地图登记并排（45% + 45% + 10px 间距）。
      var lgDetailWrap = el('div', 'display:flex;flex-wrap:wrap;gap:4px 10px;', '');
      lgDetailWrap.setAttribute('data-sgbh-login-cache-detail', '1');
      loginCacheWrap.appendChild(lgDetailWrap);
      var lgLoginEl = elc('div', TW.meta, '登录 未获取到');
      lgLoginEl.setAttribute('data-sgbh-login-cache-login', '1');
      lgLoginEl.style.flex = '1 1 100%';
      lgDetailWrap.appendChild(lgLoginEl);
      var lgRallyEl = elc('div', TW.meta, '集结预设队伍 暂无');
      lgRallyEl.setAttribute('data-sgbh-login-cache-rally', '1');
      lgRallyEl.style.flex = '1 1 100%';
      lgDetailWrap.appendChild(lgRallyEl);
      var lgTreasureEl = elc('div', TW.meta, '宝藏 暂无');
      lgTreasureEl.setAttribute('data-sgbh-login-cache-treasure', '1');
      lgTreasureEl.style.flex = '1 1 45%';
      lgDetailWrap.appendChild(lgTreasureEl);
      var lgMapEl = elc('div', TW.meta, '地图登记 暂无');
      lgMapEl.setAttribute('data-sgbh-login-cache-map', '1');
      lgMapEl.style.flex = '1 1 45%';
      lgDetailWrap.appendChild(lgMapEl);
      var lgBtnRow = el('div', 'display:flex;gap:8px;flex-wrap:wrap;');
      function lgBtn(text, hook, fn) {
        var b = elc('button', TW.btnSm, text);
        b.type = 'button';
        b.setAttribute(hook, '1');
        b.setAttribute('data-sgbh-btn-base-label', text);
        b.addEventListener('click', function () {
          if (b.disabled) return;
          try { fn(); } catch (e) { }
          refreshLoginCacheView();
        });
        lgBtnRow.appendChild(b);
        return b;
      }
      var btnCacheRefresh = lgBtn('刷新缓存', 'data-sgbh-login-cache-refresh', function () {
        try { SearchSession.rallyCacheRefresh('panel-login-cache-refresh'); } catch (e) { }
        try { refreshPresetListView(); } catch (e2) { }
        try { refreshFollowStarCard(); } catch (e3) { }
        try { refreshNormalPresetList(); } catch (e4) { }
      });
      var btnDayRefresh = lgBtn('', 'data-sgbh-login-cache-day-refresh', function () {
        try { treasureDeletedLoad(); } catch (e) { }
        try { treasureMarkedLoad(); } catch (e2) { }
        try { treasureDailyToday(); } catch (e3) { }
      });
      var btnResample = lgBtn('', 'data-sgbh-login-cache-resample', function () {
        if (runtime.searchSession && typeof SearchSession.tick === 'function') SearchSession.tick('panel-resample', 'map');
      });
      var btnReId = lgBtn('', 'data-sgbh-login-cache-reid', function () {
        IdentityGate.recheck('manual-scan');
      });
      var lgHeadActions = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0;', '');
      lgHeadActions.style.marginLeft = 'auto';
      try { if (typeof _mapDiagBtn !== 'undefined' && _mapDiagBtn) lgHeadActions.appendChild(_mapDiagBtn); } catch (eDg) { warnSwallowed('63-ui-candidates/diag-btn-move', eDg); }
      lgHeadActions.appendChild(btnCacheRefresh);
      _lgHead.appendChild(lgHeadActions);
      btnDayRefresh.style.display = 'none';
      btnDayRefresh.textContent = '';
      btnResample.style.display = 'none';
      btnResample.textContent = '';
      btnReId.style.display = 'none';
      btnReId.textContent = '';
      loginCacheWrap.appendChild(lgBtnRow);
      candPage.appendChild(loginCacheWrap);
      function refreshLoginCacheView() {
        try {
          var ap = (typeof activeProfile === 'function') ? activeProfile() : null;
          var loginId = runtime.currentProfileId ? String(runtime.currentProfileId) : ((lastQueriedPlayerId && lastQueriedPlayerId.value) ? String(lastQueriedPlayerId.value) : (runtime.lastConfirmedProfileId ? String(runtime.lastConfirmedProfileId) : ''));
          var hasRun = !!ap;
          // 不写「运行中：模式」——模式名只在页头与提示行出现（避免与 candHead 重复）。
          // 会话状态由 cand-head 承担，登录行只写登录身份（锁定提示见 candHead 的锁定行）。
          var maskedLogin = loginId ? IdentityGate.maskPlayerId(loginId) : '未获取到';
          lgLoginEl.textContent = '登录 ' + maskedLogin;
          var ssH = runtime.searchSession || runtime.searchSessionRally;
          var ssTxtH = ssH ? '会话进行中' : '无会话';
          var mainLine = '场景：' + (runtime.lastSceneName || '未知') + ' · ' + ssTxtH;
          candHead.innerHTML = '';
          if (runtime.locked) {
            var lockLine = document.createElement('div');
            lockLine.style.cssText = 'color:#fbbf24;margin:2px 0;font-size:12px;';
            lockLine.textContent = '已锁定，以下为上次查询结果，仅供查看。';
            candHead.appendChild(lockLine);
          }
          var mainDiv = document.createElement('div');
          mainDiv.className = TW.note;
          mainDiv.style.margin = '4px 0';
          mainDiv.textContent = mainLine;
          candHead.appendChild(mainDiv);
          if (!hasRun) {
            lgRallyEl.textContent = '集结预设队伍 暂无';
            lgTreasureEl.textContent = '宝藏 暂无';
            lgMapEl.textContent = '地图登记 暂无';
          } else {
            var cache = null;
            try { cache = SearchSession.rallyCacheLoadExport(); } catch (e) { cache = null; }
            if (cache && cache.at > 0) {
              lgRallyEl.textContent = '集结预设队伍 ' + ((cache.presets ? cache.presets.length : 0)) + ' 个 · 更新于 ' + fmtClock(cache.at);
            } else {
              lgRallyEl.textContent = '集结预设队伍 暂无';
            }
            try { treasureDeletedLoad(); } catch (e3) { }
            try { treasureMarkedLoad(); } catch (e4) { }
            lgTreasureEl.textContent = '宝藏 已删除 ' + Object.keys(runtime.treasureDeleted || {}).length + ' · 已标记 ' + Object.keys(runtime.treasureMarked || {}).length;
            lgMapEl.textContent = '地图登记 ' + runtime.mapRegistry.size + ' 条';
          }
          var canRefresh = hasRun && !runtime.wheelOnlyLocked && !runtime.locked;
          var _disReason = !hasRun ? '暂无运行档案（等待登录ID）' : (runtime.wheelOnlyLocked ? '仅滚轮模式（未绑定角色）' : (runtime.locked ? '已锁定' : ''));
          setBtnState(btnCacheRefresh, !canRefresh, _disReason);
          setBtnState(btnDayRefresh, !canRefresh, _disReason);
          setBtnState(btnResample, !(canRefresh && !!runtime.searchSession), canRefresh ? '会话进行中才可用' : _disReason);
          setBtnState(btnReId, false, '');
        } catch (e5) { warnSwallowed('63-ui-candidates/refreshLoginCacheView', e5); }
      }
      candPage.appendChild(resultSessionWrap);
      candPage.appendChild(rallyMonitorCard);
      // 「关注发起人（加星）」合并进「当前数据」卡内（子区），不再单独成卡。
      loginCacheWrap.appendChild(followStarCard);
      refreshFollowStarCard();
      function npcRaidLimitViaLabel(via) {
        var v = via ? String(via) : '';
        if (!v) return '';
        if (/GcMapSearchInfo/i.test(v)) return '游戏搜索信息';
        if (/^npcUnlocked/i.test(v)) return '地图解锁等级';
        if (/campMaxLevel/i.test(v)) return '探索等级';
        if (/fallback/i.test(v)) return '默认上限';
        return '游戏信息';
      }
      var NPC_RAID_REASON_ZH = {
        'march-queue-full': '行军队列已满',
        'march-queue-unknown': '队列状态未知',
        'team-unavailable': '队伍不可用',
        'hero-busy': '武将在出征中',
        'hero-state-unknown': '武将状态未知',
        'soldiers-empty': '没有可派士兵',
        'soldier-capacity-unknown': '带兵上限未知',
        'hero-empty': '未选武将',
        'no-preset-selected': '未勾选出征队伍',
        'preset-cache-empty': '没有可用的预设队伍',
        'no-preset-available': '没有可派出的队伍',
        'candidate-cooling': '候选目标冷却中',
        'candidate-no-coords': '候选目标没有坐标',
        'stamina-cost-unknown': '未获取到目标体力消耗',
        'stamina-unknown': '未获取到体力',
        'attack-limit-cd': '出征冷却中',
        'node-detail-pending': '正在读目标信息',
        'time-meta-missing': '目标信息缺失',
        'camp-peek-pending': '定位目标中…',
        'camp-peek': '定位目标中…',
        'attack-limit-unknown': '未获取到出征冷却',
        'no-candidate': '暂无候选目标',
        'no-state-change': '没有观察到出征变化',
        'send-failed': '发送失败',
        'send-not-accepted': '未确认出征成功',
        'ctor-failed': '出征准备失败',
        'fill-failed': '出征信息不完整',
        'msgkey-missing': '游戏通信未就绪',
        'no-msg-mgr': '游戏通信未就绪',
        'no-sg-class': '游戏功能未就绪',
        'army-type-missing': '出征信息缺失',
        'node-type-missing': '目标信息缺失'
      };
      function npcRaidReasonZh(code) {
        var c = (code === null || code === undefined) ? '' : String(code);
        if (!c) return '';
        if (hasOwnOf(NPC_RAID_REASON_ZH, c)) return NPC_RAID_REASON_ZH[c];
        return '未知原因';
      }
      var autoCard = elc('div', TW.card, '');
      autoCard.setAttribute('data-sgbh-auto-card', '1');
      autoCard.appendChild(elc('div', TW.cardT + ' mb-0', '自动执行'));
      function buildAutoRow(hookAttr, titleTxt, first, withDetail) {
        var row = el('div', first ? '' : 'margin-top:6px;padding-top:6px;border-top:1px solid #1e293b;', '');
        row.setAttribute(hookAttr, '1');
        var head = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:6px', '');
        var titleEl = elc('span', 'm-0 whitespace-nowrap text-[13px] font-bold text-slate-100', titleTxt);
        titleEl.style.marginRight = 'auto';
        head.appendChild(titleEl);
        var detailBtn = null, detailEl = null;
        if (withDetail !== false) {
          detailBtn = elc('button', TW.btnSm, '▸ 明细');
          detailBtn.type = 'button';
          detailBtn.title = '展开明细';
          detailBtn.setAttribute('data-sgbh-auto-detail-toggle', '1');
          detailEl = el('div', 'display:none;padding-left:8px;border-left:1px solid #1e293b', '');
          detailEl.setAttribute('data-sgbh-auto-detail', '1');
          detailBtn.addEventListener('click', function () {
            var onNow = detailEl.style.display === 'none';
            detailEl.style.display = onNow ? 'block' : 'none';
            detailBtn.textContent = onNow ? '▾ 收起' : '▸ 明细';
            detailBtn.title = onNow ? '收起明细' : '展开明细';
          });
          head.appendChild(detailBtn);
        }
        autoCard.appendChild(row);
        row.appendChild(head);
        return { row: row, head: head, titleEl: titleEl, detailBtn: detailBtn, detailEl: detailEl };
      }
      function buildNpcRaidCandCard(kind) {
        var label = kind === 'camp' ? '山贼营寨' : '流寇';
        // 静止态按钮文案统一为「开始」（运行中为「停止」）；点击仍切换启停，参数用集结页已保存的。
        var startWord = '开始';
        var shell = buildAutoRow('data-sgbh-' + kind + '-card', label + '候选（0）', kind === 'mob');
        var card = shell.row;
        var head = shell.head;
        var titleEl = shell.titleEl;
        titleEl.setAttribute('data-sgbh-' + kind + '-title', '1');
        var btn = elc('button', TW.btnP, startWord);
        btn.type = 'button';
        btn.setAttribute('data-sgbh-' + kind + '-toggle', '1');
        btn.setAttribute('data-sgbh-btn-base-label', startWord);
        function npcToggleNow() {
          try { MobCampProto.toggle(kind, 'panel-toggle'); } catch (eTg) {
            Logger.warn('mobcp/session-state', 'mobcp toggle failed', { kind: kind, error: String(eTg && eTg.message || eTg) });
          }
          refreshNpcRaidCandCard(kind);
        }
        btn.addEventListener('click', function () {
          if (btn.disabled) return;
          npcToggleNow();
        });
        head.appendChild(btn);
        var lvlRow = elc('div', 'flex flex-wrap items-center gap-2 my-1', '');
        var lvlLab = elc('span', TW.meta + ' flex-none whitespace-nowrap', label + '等级');
        lvlLab.style.width = '80px';
        lvlRow.appendChild(lvlLab);
        var lvlSlider = document.createElement('input');
        lvlSlider.type = 'range';
        lvlSlider.min = '1';
        lvlSlider.max = '35';
        lvlSlider.step = '1';
        lvlSlider.className = 'flex-1 min-w-0 accent-sky-400';
        lvlSlider.style.width = '100%';
        lvlSlider.setAttribute('aria-label', '自动打' + label + '目标等级');
        lvlSlider.setAttribute('data-sgbh-' + kind + '-level', '1');
        var lvlValEl = elc('span', TW.meta + ' flex-none whitespace-nowrap', '等级 1 / 最高 35');
        lvlValEl.style.width = '96px';
        lvlValEl.style.textAlign = 'right';
        lvlRow.appendChild(lvlSlider);
        lvlRow.appendChild(lvlValEl);
        card.appendChild(lvlRow);
        lvlSlider.addEventListener('input', function () {
          lvlValEl.textContent = '等级 ' + lvlSlider.value + ' / 最高 ' + lvlSlider.max;
        });
        lvlSlider.addEventListener('change', function () {
          var keyK = (kind === 'camp') ? 'campRaid' : 'mobHunt';
          var pK = activeProfile();
          if (runtime.locked || !pK) { refreshNpcRaidCandCard(kind); return; }
          pK[keyK] = npcRaidCfgOf(pK, keyK);
          var mxK = Number(lvlSlider.max) || 35;
          var vK = clampNpcRaidLevel(lvlSlider.value);
          if (vK > mxK) vK = mxK;
          pK[keyK].level = vK;
          saveConfig();
          var limK = npcRaidLevelLimit(kind);
          Logger.info('config/change', npcRaidLogMsg(kind), {
            field: 'level', value: String(vK), kind: kind,
            profile: IdentityGate.maskPlayerId(runtime.currentProfileId || runtime.lastConfirmedProfileId || ''),
            levelLimit: mxK, levelLimitVia: (limK && limK.via) || ''
          });
          refreshNpcRaidCandCard(kind);
        });
        var statusEl = elc('div', TW.meta, '');
        statusEl.setAttribute('data-sgbh-' + kind + '-status', '1');
        card.appendChild(statusEl);
        var hintEl = elc('div', TW.warn, '');
        hintEl.style.display = 'none';
        hintEl.setAttribute('data-sgbh-' + kind + '-hint', '1');
        card.appendChild(hintEl);
        card.appendChild(shell.detailEl);
        var detailTextEl = elc('div', TW.meta, '');
        shell.detailEl.appendChild(detailTextEl);
        var listEl = el('div', 'margin:2px 0;', '');
        listEl.setAttribute('data-sgbh-' + kind + '-list', '1');
        shell.detailEl.appendChild(listEl);
        return { kind: kind, label: label, startWord: startWord, card: card, titleEl: titleEl, btn: btn, statusEl: statusEl, hintEl: hintEl, listEl: listEl, lvlSlider: lvlSlider, lvlValEl: lvlValEl, detailEl: shell.detailEl, detailTextEl: detailTextEl, detailBtn: shell.detailBtn };
      }
      // 流寇 / 山贼营寨两行；网络延时压缩成一行挂在「当前数据」卡栅格下方。
      var npcRaidCandCards = { mob: buildNpcRaidCandCard('mob'), camp: buildNpcRaidCandCard('camp') };
      try { buildNetLatencyCard(lgDetailWrap); } catch (eNlCard) { Logger.warn('ui/overview-card', 'net latency failed', { err: String(eNlCard && eNlCard.message || eNlCard) }); }
      // 「召唤集结（孙策/华佗）」卡：与流寇 / 山贼营寨同款 —— 自己的「开始」按钮（运行中变「停止」）、
      // 状态行、提示行与只读明细（点击按钮直接开始/停止）。运行态在 SummonRally（52e），
      // 与集结 / 地图查找会话无关；设置（目标英雄 + 出征预设）在「集结」页那张卡上。
      function buildSummonCandCard() {
        var shell = buildAutoRow('data-sgbh-summon-cand-card', '召唤集结', false);
        var card = shell.row;
        var head = shell.head;
        var titleEl = shell.titleEl;
        titleEl.setAttribute('data-sgbh-summon-cand-title', '1');
        var btn = elc('button', TW.btnP, '开始');
        btn.type = 'button';
        btn.setAttribute('data-sgbh-summon-cand-toggle', '1');
        function summonToggleNow() {
          try { SearchSession.SummonRally.toggle('panel-toggle'); } catch (eTg) {
            Logger.warn('summon-rally/state', 'summon rally toggle failed', { error: String(eTg && eTg.message || eTg) });
          }
          refreshSummonCandCard();
        }
        btn.addEventListener('click', function () {
          if (btn.disabled) return;
          summonToggleNow();
        });
        head.appendChild(btn);
        var statusEl = elc('div', TW.meta, '');
        statusEl.setAttribute('data-sgbh-summon-cand-status', '1');
        card.appendChild(statusEl);
        var hintEl = elc('div', TW.warn, '');
        hintEl.style.display = 'none';
        hintEl.setAttribute('data-sgbh-summon-cand-hint', '1');
        card.appendChild(hintEl);
        card.appendChild(shell.detailEl);
        var listEl = el('div', 'margin:2px 0;', '');
        listEl.setAttribute('data-sgbh-summon-cand-list', '1');
        shell.detailEl.appendChild(listEl);
        return { card: card, btn: btn, statusEl: statusEl, hintEl: hintEl, listEl: listEl, lastRows: '' };
      }
      var summonCandCard = buildSummonCandCard();
      // 一键采集为「自动执行」卡第 4 行（无明细折叠）。
      var qgShell = buildAutoRow('data-sgbh-quick-gather-card', '一键采集', false, false);
      try { buildQuickGatherCard(qgShell.row, { save: saveConfig, head: qgShell.head }); } catch (eQgCard) { Logger.warn('ui/overview-card', 'quick gather card failed', { err: String(eQgCard && eQgCard.message || eQgCard), stack: String(eQgCard && eQgCard.stack || '').slice(0, 300) }); }
      candPage.appendChild(autoCard);
      function refreshSummonCandCard() {
        var ui = summonCandCard;
        if (!ui) return;
        try {
          var st = SearchSession.SummonRally.statusOf();
          var texts = SearchSession.SummonRally.statusTexts(st);
          var running = !!st.running;
          var blk = st.block || {};
          ui.btn.textContent = running ? '停止' : '开始';
          ui.btn.className = running ? TW.btn : TW.btnP;
          ui.btn.disabled = !running && !!blk.disabled;
          ui.btn.title = running ? '停止召唤与集结' : (blk.disabled ? String(blk.hint || '') : '开始召唤与自动集结');
          var sumStop = '';
          try { sumStop = String(st.stopReason || ''); } catch (eSr) { sumStop = ''; }
          var stopZh = '';
          if (!running && sumStop) {
            try { stopZh = String(SearchSession.SummonRally.statusTexts(st).phase || '').replace(/^.*（|）$/g, ''); } catch (eSz) { stopZh = ''; }
          }
          ui.statusEl.textContent = (running ? '运行中' : '未运行') + ' · 目标 ' + texts.target + ' · 体力 ' + texts.stamina
            + (running ? (' · ' + texts.phase) : (stopZh ? (' · 已停止：' + stopZh) : ''));
          var hintText = running ? String(st.hint || '') : (String(blk.hint || '') || String(st.hint || ''));
          ui.hintEl.textContent = hintText;
          ui.hintEl.style.display = hintText ? 'block' : 'none';
          var rowsText = texts.rows.join('\n');
          if (ui.lastRows === rowsText) { perfBump('domSkipWrites'); return; }
          ui.lastRows = rowsText;
          perfBump('domRebuilds');
          ui.listEl.innerHTML = '';
          texts.rows.forEach(function (line, i) {
            var rowEl = elc('div', TW.meta, line);
            rowEl.setAttribute('data-sgbh-summon-cand-row', ['target', 'item', 'stamina', 'boss'][i] || 'row');
            ui.listEl.appendChild(rowEl);
          });
        } catch (e2) { warnSwallowed('63-ui-candidates/refreshSummonCandCard', e2); }
      }
      window.__sgbhRefreshSummonRally = refreshSummonCandCard;
      refreshSummonCandCard();
      function refreshNpcLevelUi(kind, ui) {
        if (!ui || !ui.lvlSlider) return;
        var keyK = (kind === 'camp') ? 'campRaid' : 'mobHunt';
        var pK = activeProfile();
        var cfgK = npcRaidCfgOf(pK, keyK);
        var limK = { max: 35, via: 'fallback35', viaZh: '默认上限' };
        try { limK = npcRaidLevelLimit(kind); } catch (eLimK) { warnSwallowed('63-ui-candidates/refreshNpcLevelUi', eLimK); }
        var mxK = Number(limK.max) || 35;
        var lvK = clampNpcRaidLevel(cfgK.level);
        if (lvK > mxK) lvK = mxK;
        var lockK = runtime.locked ? '已锁定，无法修改' : (!pK ? '未获取到当前登录档案，无法修改' : '');
        ui.lvlSlider.max = String(mxK);
        ui.lvlSlider.value = String(lvK);
        ui.lvlSlider.disabled = !!lockK;
        // 可见文案「等级 x / 最高 y」已写明等级与上限，正常态不再重复 tooltip；只留锁定 / 无档案原因。
        ui.lvlSlider.title = lockK;
        ui.lvlValEl.textContent = '等级 ' + lvK + ' / 最高 ' + mxK;
      }
      function refreshNpcRaidCandCard(kind) {
        var ui = npcRaidCandCards[kind];
        if (!ui) return;
        try {
          refreshNpcLevelUi(kind, ui);
          var st = MobCampProto.statusOf(kind);
          var rows = [];
          try { rows = runtime.candidatesStore[MobCampProto.storeKey(kind)] || []; } catch (eStore) { rows = []; }
          var titleText = ui.label + '候选（' + rows.length + '）';
          var btnText = '';
          var btnDisabled = false;
          var btnTitle = '';
          if (st.running) {
            btnText = '停止';
            btnDisabled = false;
            btnTitle = '停止' + ui.label + '搜索与自动出征';
          } else {
            btnText = ui.startWord;
            btnDisabled = !!(st.block && st.block.disabled);
            btnTitle = (st.block && st.block.disabled) ? st.block.title : '';
          }
          var atk = st.attack || {};
          var teamNow = atk.team || null;
          var stamTxt = '体力 ' + ((atk.stamina === null || atk.stamina === undefined) ? '未获取到' : atk.stamina) +
            '/' + ((atk.staminaCost === null || atk.staminaCost === undefined) ? '未获取到' : atk.staminaCost);
          var teamTxt = '—';
          if (teamNow) {
            if (teamNow.ok) teamTxt = '可用' + (teamNow.presetKey ? '（' + teamNow.presetKey + '）' : '');
            else if (atk.lastResult === 'success' || atk.cooling) teamTxt = '已出征等待返回';
            else teamTxt = '等待：' + (npcRaidReasonZh(teamNow.reason) || '不可用');
          }
          var atkTxt = '未攻击';
          // 不再有「自动执行」开关（也不再写「仅搜索」文案）：会话内始终自动攻击。
          if (atk.attacking || atk.lastResult === 'sending') {
            atkTxt = atk.confirming
              ? ('已发送 · 等待游戏确认（第 ' + ((atk.pendingConfirm && atk.pendingConfirm.polls) || 0) + ' 次）')
              : '正在发送…';
          }
          else if (atk.lastResult === 'success') atkTxt = '已确认' + (atk.lastOkAt > 0 ? ' @' + fmtClock(atk.lastOkAt) : '');
          else if (atk.lastResult === 'unconfirmed') {
            atkTxt = '未确认（' + npcRaidReasonZh(atk.lastError || 'no-state-change') + ' · ' +
              (atk.noStateChangeStreak || 0) + '/' + MobCampProto.ATTACK_NO_CHANGE_MAX + '）';
          }
          else if (atk.lastResult === 'fail') atkTxt = '失败（' + (npcRaidReasonZh(atk.lastError) || '未知') + '）';
          else if (atk.lastWaitReason) atkTxt = '等待确认（' + npcRaidReasonZh(atk.lastWaitReason) + '）';
          if (!st.running && st.hint) atkTxt = '已停止：' + st.hint;
          // 状态行只留关键运行状态；时钟/相机/回包/节拍等调试项挪进 title，不再堆在卡上。
          var shortState = '';
          if (atk.attacking || atk.lastResult === 'sending') shortState = '出征中';
          else if (atk.lastResult === 'success') shortState = '已确认';
          else if (atk.lastResult === 'unconfirmed') shortState = '未确认';
          else if (atk.lastResult === 'fail') shortState = '出征失败';
          else if (atk.lastWaitReason) shortState = '等待：' + (npcRaidReasonZh(atk.lastWaitReason) || '未知原因');
          else if (teamNow && !teamNow.ok && !atk.cooling) shortState = '等待：' + (npcRaidReasonZh(teamNow.reason) || '不可用');
          var bitsS = [st.running ? '运行中' : '未运行', '已选队伍 ' + st.presetCount, stamTxt];
          if (shortState) bitsS.push(shortState);
          var statusText = bitsS.join(' · ');
          // 状态行/计数行的 title 不再塞调试文案（上限来源 limitVia、原始消耗 staminaRawCost、
          // 最近搜索、回包、相机保护、已搜次数等）—— 这些字段仍在日志与 probe 里保留，只是 UI 不显示。
          var statusTitle = '';
          // 提示行只放「必须知道的事」（被挡住 / 回包未绑定 / 会话给的停止原因），
          // 不再写「点「开始打…」开始搜索…」这种和空态重复的启动说明。
          // 没有「启用」开关（按钮即启停），所以也不再有「未启用」这类提示。
          var hintS = '';
          if (!st.running && st.block && st.block.hint) hintS = st.block.hint;
          else if (st.running && !st.replyBound) hintS = '正在等待游戏返回结果…';
          else if (st.running && st.hint) hintS = st.hint;
          else if (!st.running && st.hint) hintS = st.hint;
          var hintDisplay = hintS ? 'block' : 'none';
          var hintTitle = '';
          var cnt = st.counts || {};
          var cur = rows.length > 0 ? rows[0] : null;
          var cntText = '候选 ' + rows.length +
            ' · 搜索 ' + (cnt.searchCount || 0) + ' 次' +
            ' · 找到 ' + (cnt.foundCount || 0) + ' 次' +
            ' · 已出征 ' + (cnt.attackSentCount || 0) + ' 次';
          // 计数行 title 一并清空（候选明细/未找到次数/最后结果等调试文案不再出现在 UI 上）。
          var cntTitle = '';
          // 空态只在「运行中且真的没有候选」时出现，且不与提示行重复：
          // 未启用 / 被挡住 / 未运行由「提示行 + 按钮」说明，这里不再重复一遍。
          var emptyText2 = '';
          if (st.enabled && st.running && rows.length === 0) {
            if (st.lastReplyAt === 0) emptyText2 = st.replyBound ? ('搜索中：等待游戏返回结果（等级 ' + st.searchLevel + '）') : '';
            else emptyText2 = '最近一次搜索未找到' + ui.label + '（等级 ' + st.searchLevel + '）';
          }
          var detailText = '等级上限 ' + st.levelLimit + (st.limitVia ? ('（' + npcRaidLimitViaLabel(st.limitVia) + '）') : '')
            + ' · 队伍 ' + teamTxt + (atkTxt === '未攻击' ? '' : (' · 攻击 ' + atkTxt));
          var sig = [titleText, btnText, btnDisabled ? '1' : '0', btnTitle, statusText, statusTitle,
            hintS, hintTitle, cntText, cntTitle, emptyText2, detailText].join('\u0001');
          if (ui.lastSig === sig && ui.listEl) {
            perfBump('domSkipWrites');
            return;
          }
          ui.lastSig = sig;
          perfBump('domRebuilds');
          ui.titleEl.textContent = titleText;
          ui.btn.textContent = btnText;
          // 开始 = 主按钮权重；停止 = 中性色（危险色只留给不可逆操作）。
          ui.btn.className = (btnText === '停止') ? TW.btn : TW.btnP;
          ui.btn.disabled = btnDisabled;
          ui.btn.title = btnTitle;
          ui.statusEl.textContent = statusText;
          ui.statusEl.title = statusTitle;
          ui.hintEl.textContent = hintS;
          ui.hintEl.style.display = hintDisplay;
          ui.hintEl.title = hintTitle;
          ui.detailTextEl.textContent = detailText;
          if (emptyText2) {
            if (!ui.emptyEl) {
              ui.emptyEl = elc('div', TW.empty, '');
              ui.emptyEl.setAttribute('data-sgbh-' + kind + '-empty', '1');
              ui.card.appendChild(ui.emptyEl);
            }
            ui.emptyEl.textContent = emptyText2;
            ui.emptyEl.style.display = 'block';
          } else if (ui.emptyEl) ui.emptyEl.style.display = 'none';
          ui.listEl.innerHTML = '';
          var countEl = elc('div', TW.meta, cntText);
          countEl.setAttribute('data-sgbh-' + kind + '-count', '1');
          countEl.title = cntTitle;
          ui.listEl.appendChild(countEl);
          return;
        } catch (e2) { warnSwallowed('63-ui-candidates/refreshNpcRaidCandCard', e2); }
      }
      function refreshNpcRaidCandCards() {
        refreshNpcRaidCandCard('mob');
        refreshNpcRaidCandCard('camp');
        try { MobCampProto.enforceGuards('panel-tick'); } catch (eG) { }
        try { SearchSession.SummonRally.enforceGuards('panel-tick'); } catch (eSG) { }
        refreshSummonCandCard();
      }
      window.__sgbhRefreshMobCamp = refreshNpcRaidCandCards;
      window.__sgbhRefreshPresetLists = function () {
        try { refreshPresetListView(); } catch (e0) { }
      };
      refreshNpcRaidCandCards();
      // 候选页直接子节点固定顺序：
      //   cand-head → login-cache（当前数据，含关注发起人子区；置顶紧跟页头）→
      //   rally-monitor → result-session（地图查找，含马车/宝藏清单）→
      // 摘要与明细分行（折叠态不被刷新重置）
      // 只按顺序 removeChild + appendChild 重排（真机与 stub 都是同一个结果，不会产生重复节点）。
      function orderCandPageChildren() {
        try {
          var orderHooks = [
            'data-sgbh-cand-head',
            'data-sgbh-login-cache',
            'data-sgbh-rally-monitor',
            'data-sgbh-result-session',
            'data-sgbh-auto-card'
          ];
          orderHooks.forEach(function (hook) {
            var kids = candPage.children || [];
            var hit = null;
            for (var i = 0; i < kids.length; i++) {
              if (kids[i] && kids[i].getAttribute && kids[i].getAttribute(hook) !== null) { hit = kids[i]; break; }
            }
            if (!hit) return true;
            candPage.removeChild(hit);
            candPage.appendChild(hit);
          });
        } catch (eOrd) { warnSwallowed('63-ui-candidates/orderCandPageChildren', eOrd); }
      }
      orderCandPageChildren();
      scrollWrap.appendChild(candPage);

