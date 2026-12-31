  // 设置页：配置导入 / 导出卡（UI 副作用壳，纯逻辑在 17-config-io.js 的 ConfigIO）。
  var _uk = runtime.uiKit || {};
  var elc = _uk.elc, el = _uk.el, TW = _uk.TW, swRowOf = _uk.swRowOf, fieldRow = _uk.fieldRow;
  function enableRowIn(pane, chk, labelText) { chk.type = 'checkbox'; if (!chk.className || chk.className.indexOf('sgbh-sw') === -1) chk.className = 'sgbh-sw'; var row = swRowOf(chk, labelText || '启用'); pane.appendChild(row); return row; }

  var _configIoActions = null;
  function buildConfigIoCard(settingsPage, deps) {
    var d = deps || {};
    var maskId = (typeof d.maskId === 'function') ? d.maskId : function (v) { return String(v || ''); };
    var selectedKeyOf = (typeof d.selectedKey === 'function') ? d.selectedKey : function () { return '__default__'; };
    var saveCfg = (typeof d.save === 'function') ? d.save : function () { };
    var refreshSettings = (typeof d.refresh === 'function') ? d.refresh : function () { };
    var card = elc('div', TW.card, '');
    card.setAttribute('data-sgbh-config-io-card', '1');
    settingsPage.appendChild(card);
    card.appendChild(elc('div', TW.cardT, '配置导入 / 导出'));
    card.appendChild(elc('div', TW.meta, '仅导入/导出所选档案的配置，不含全局设置。文件含角色 ID，分享前请确认。'));

    var actRow = elc('div', 'flex flex-wrap gap-2 my-1', '');
    var exportBtn = elc('button', TW.btn, '导出');
    exportBtn.type = 'button';
    exportBtn.setAttribute('data-sgbh-config-export', '1');
    actRow.appendChild(exportBtn);

    var fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.setAttribute('data-sgbh-config-import-file', '1');
    try { fileInput.style.display = 'none'; } catch (eFileStyle) { }
    var pickBtn = elc('button', TW.btn, '选择导入文件');
    pickBtn.type = 'button';
    pickBtn.setAttribute('data-sgbh-config-import-pick', '1');
    pickBtn.addEventListener('click', function () { try { fileInput.click(); } catch (ePick) { } });
    actRow.appendChild(pickBtn);
    actRow.appendChild(fileInput);
    card.appendChild(actRow);

    var previewEl = elc('div', TW.meta, '');
    previewEl.setAttribute('data-sgbh-config-import-preview', '1');
    card.appendChild(previewEl);

    var modeRow = elc('div', 'flex flex-wrap items-center gap-3 my-1', '');
    modeRow.appendChild(elc('span', 'flex-none whitespace-nowrap text-[13px] text-slate-400', '导入方式'));
    var mergeRad = document.createElement('input');
    mergeRad.type = 'radio'; mergeRad.name = 'sgbh-config-import-mode'; mergeRad.value = 'merge'; mergeRad.checked = true;
    mergeRad.setAttribute('data-sgbh-config-import-mode', 'merge');
    var mergeLab = elc('label', TW.chk + ' my-0', '');
    mergeLab.appendChild(mergeRad);
    mergeLab.appendChild(elc('span', '', '合并'));
    var replRad = document.createElement('input');
    replRad.type = 'radio'; replRad.name = 'sgbh-config-import-mode'; replRad.value = 'replace';
    replRad.setAttribute('data-sgbh-config-import-mode', 'replace');
    var replLab = elc('label', TW.chk + ' my-0', '');
    replLab.appendChild(replRad);
    replLab.appendChild(elc('span', '', '替换'));
    modeRow.appendChild(mergeLab);
    modeRow.appendChild(replLab);
    card.appendChild(modeRow);

    var applyBtn = elc('button', TW.btnP, '导入');
    applyBtn.type = 'button';
    applyBtn.setAttribute('data-sgbh-config-import-apply', '1');
    applyBtn.disabled = true;
    card.appendChild(applyBtn);

    var confirmEl = elc('div', TW.warnBox, '');
    confirmEl.style.display = 'none';
    confirmEl.setAttribute('data-sgbh-config-import-confirm', '1');
    confirmEl.appendChild(elc('div', 'text-xs leading-[1.55] text-amber-100 mb-1.5 break-words', '替换会覆盖当前所选档案的全部配置（不可撤销），确认？'));
    var confirmBtns = elc('div', 'flex flex-wrap gap-2', '');
    // 琥珀框里的确认按钮用 TW.btnA（覆盖动作可重新导出恢复）；红色 btnD 只留给不可逆的数据清空。
    var confirmOk = elc('button', TW.btnA, '确认替换');
    confirmOk.type = 'button';
    confirmOk.setAttribute('data-sgbh-config-import-confirm-ok', '1');
    var confirmCancel = elc('button', TW.btn, '取消');
    confirmCancel.type = 'button';
    confirmCancel.setAttribute('data-sgbh-config-import-confirm-cancel', '1');
    confirmBtns.appendChild(confirmOk);
    confirmBtns.appendChild(confirmCancel);
    confirmEl.appendChild(confirmBtns);
    card.appendChild(confirmEl);

    var resultEl = elc('div', TW.meta, '');
    resultEl.setAttribute('data-sgbh-config-import-result', '1');
    card.appendChild(resultEl);

    var pendingEnv = null;
    var pendingText = '';
    var pendingBytes = 0;
    var pendingName = '';
    var pendingStarIds = [];

    // 结果行不写自造红/绿：成功用弱化样式（TW.meta）、失败用提示色（TW.warn），由文案表意。
    function setResult(ok, text) {
      resultEl.textContent = String(text || '');
      resultEl.className = ok ? TW.meta : TW.warn;
    }
    function resetPreview() {
      pendingEnv = null; pendingText = ''; pendingBytes = 0; pendingName = '';
      pendingStarIds = [];
      previewEl.textContent = '';
      applyBtn.disabled = true;
    }
    function refreshLock() {
      var locked = !!runtime.locked;
      applyBtn.disabled = locked || !pendingEnv;
      applyBtn.title = locked ? '已锁定，无法导入' : '';
      // 确认替换同样属于「会写」的控件：锁定态一并禁用并给出原因（AC-58）。
      confirmOk.disabled = locked;
      confirmOk.title = locked ? '已锁定，无法导入' : '';
    }
    function onFileText(text, name) {
      pendingText = String(text || '');
      pendingName = String(name || '');
      pendingBytes = pendingText.length;
      pendingStarIds = [];
      var parsed = ConfigIO.parseEnvelope(pendingText);
      if (!parsed.ok) {
        pendingEnv = null;
        previewEl.textContent = (name ? name + ' · ' : '') + parsed.text + '（' + parsed.code + '）';
        applyBtn.disabled = true;
        setResult(false, parsed.text + '（' + parsed.code + '）');
        Logger.warn('config/io', 'config import rejected', { op: 'import', code: parsed.code, bytes: pendingBytes });
        return;
      }
      pendingEnv = parsed.envelope;
      pendingStarIds = parsed.starIds || [];
      var env = pendingEnv;
      var topKeys = 0;
      try { topKeys = Object.keys(env.config || {}).length; } catch (eK) { topKeys = 0; }
      var at = env.exportedAt ? (function () { try { var dt = new Date(Number(env.exportedAt)); return dt.toLocaleString(); } catch (e) { return String(env.exportedAt); } })() : '—';
      var mode = mergeRad.checked ? '合并' : '替换';
      previewEl.textContent = (name ? name + ' · ' : '')
        + '格式版本 v' + env.schema + ' · 导出于 ' + at
        + ' · 来源档案 ' + (env.profileKey ? maskId(env.profileKey) : (env.profileLabel || '默认模板'))
        + ' · 配置项 ' + topKeys + ' 个'
        + (pendingStarIds.length > 0 ? (' · 加星 ' + pendingStarIds.length + ' 人') : '')
        + ' · 操作：' + mode;
      applyBtn.disabled = false;
      refreshLock();
      setResult(true, '');
    }
    fileInput.addEventListener('change', function () {
      var f = (fileInput.files && fileInput.files[0]) ? fileInput.files[0] : null;
      if (!f) { resetPreview(); return; }
      try {
        if (typeof FileReader !== 'function') {
          setResult(false, ConfigIO.errTextOf('E_READ_FAILED') + '（E_READ_FAILED）');
          Logger.warn('config/io', 'config import read failed', { op: 'import', code: 'E_READ_FAILED', bytes: 0 });
          return;
        }
        var fr = new FileReader();
        fr.onload = function () { onFileText(fr.result, String(f.name || '')); };
        fr.onerror = function () {
          setResult(false, ConfigIO.errTextOf('E_READ_FAILED') + '（E_READ_FAILED）');
          Logger.warn('config/io', 'config import read failed', { op: 'import', code: 'E_READ_FAILED', bytes: 0 });
        };
        fr.readAsText(f);
      } catch (eRead) {
        setResult(false, ConfigIO.errTextOf('E_READ_FAILED') + '（E_READ_FAILED）');
      }
    });

    function applyImport() {
      if (!pendingEnv) return;
      if (runtime.locked) { refreshLock(); return; }
      var key = selectedKeyOf();
      var target = (key !== '__default__' && runtime.config.profiles && runtime.config.profiles[key])
        ? runtime.config.profiles[key]
        : runtime.config.defaultProfile;
      var mode = replRad.checked ? 'replace' : 'merge';
      var merged = ConfigIO.mergeInto(target, pendingEnv.config, mode);
      if (!merged.ok) {
        setResult(false, merged.text + '（' + merged.code + '）');
        Logger.warn('config/io', 'config import rejected', { op: 'import', code: merged.code, mode: mode, bytes: pendingBytes });
        return;
      }
      var before = '';
      try { before = JSON.stringify(normalizeProfile(target)); } catch (eB) { before = ''; }
      var after = '';
      try { after = JSON.stringify(merged.config); } catch (eA) { after = ''; }
      var cfgChanged = !(before !== '' && before === after);
      // 加星随 envelope 一起导入：并集合并，只调官方 setCollectTime（不直接写游戏 Storage），与合并/替换无关。
      var starRes = null;
      if (pendingStarIds.length > 0) {
        try { starRes = SearchSession._rallyStarApplyIds(pendingStarIds); } catch (eSt) { warnSwallowed('65-ui-config-io/applyImport#star', eSt); starRes = null; }
      }
      if (!cfgChanged && !(starRes && starRes.applied > 0)) {
        setResult(false, ConfigIO.errTextOf('E_NOOP') + '（E_NOOP）');
        Logger.warn('config/io', 'config import no change', { op: 'import', code: 'E_NOOP', mode: mode, bytes: pendingBytes });
        return;
      }
      if (cfgChanged) {
        if (key !== '__default__') runtime.config.profiles[key] = merged.config;
        else runtime.config.defaultProfile = merged.config;
        saveCfg();
      }
      var changedKeys = [];
      var skippedKeys = [];
      try {
        var o1 = JSON.parse(before || '{}');
        var o2 = merged.config || {};
        Object.keys(o2).forEach(function (k) { if (JSON.stringify(o1[k]) !== JSON.stringify(o2[k])) changedKeys.push(k); else skippedKeys.push(k); });
        // 被替换掉的旧 key 也算变更。
        Object.keys(o1).forEach(function (k) { if (!hasOwnOf(o2, k)) changedKeys.push(k); });
      } catch (eCk) { warnSwallowed('65-ui-config-io/applyImport', eCk); }
      var starTxt = starRes ? (' · 加星：新增' + starRes.applied + ' 已有' + starRes.existed + ' 未在列表' + starRes.missing
        + ' 离盟' + starRes.rosterSkipped + ' 无效' + starRes.invalid) : '';
      var baseTxt = cfgChanged
        ? ('已导入 ' + ((key === '__default__') ? '默认模板' : maskId(key)) + '（' + (mode === 'replace' ? '替换' : '合并') + '，变更 ' + changedKeys.length + ' 项）')
        : '配置无变化';
      setResult(true, baseTxt + starTxt);
      Logger.info('config/io', 'config import applied', {
        op: 'import', mode: mode, schema: pendingEnv.schema,
        profile: (key === '__default__') ? 'default' : maskId(key),
        fromProfile: pendingEnv.profileKey ? maskId(pendingEnv.profileKey) : '',
        changedKeys: changedKeys.slice(0, 20), skipped: skippedKeys.length, bytes: pendingBytes,
        cfgChanged: cfgChanged,
        star: starRes ? { applied: starRes.applied, existed: starRes.existed, missing: starRes.missing, rosterSkipped: starRes.rosterSkipped, invalid: starRes.invalid } : null
      });
      confirmEl.style.display = 'none';
      try { refreshSettings(); } catch (eRf) { }
      resetPreview();
    }

    applyBtn.addEventListener('click', function () {
      if (applyBtn.disabled) return;
      if (replRad.checked) { confirmEl.style.display = 'block'; return; }
      applyImport();
    });
    confirmOk.addEventListener('click', function () { applyImport(); });
    confirmCancel.addEventListener('click', function () { confirmEl.style.display = 'none'; });
    // 切换导入方式只改预览里的「操作：合并 / 替换」，已选文件名与其余预览不丢。
    mergeRad.addEventListener('change', function () { if (pendingEnv) onFileText(pendingText, pendingName); });
    replRad.addEventListener('change', function () { if (pendingEnv) onFileText(pendingText, pendingName); });

    function fileStampOf() {
      var d = new Date();
      return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
    }
    function downloadJsonFile(text, filename) {
      if (typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
      try { downloadTextTop(text, filename, 'application/json'); return true; }
      catch (eDl) { warnSwallowed('65-ui-config-io/downloadJsonFile', eDl); return false; }
    }

    exportBtn.addEventListener('click', function () {
      try {
        var key = selectedKeyOf();
        var isDefault = (key === '__default__');
        var src = isDefault ? runtime.config.defaultProfile : (runtime.config.profiles[key] || defaultProfile());
        var st = null;
        try { st = SearchSession.rallyFollowStarExport(null); } catch (eSt0) { warnSwallowed('65-ui-config-io/exp', eSt0); st = null; }
        var stars = (st && Array.isArray(st.list)) ? st.list : [];
        var text = ConfigIO.buildEnvelope(src, isDefault, {
          scriptVersion: SCRIPT_VERSION,
          profileKey: isDefault ? '' : key,
          profileLabel: isDefault ? 'default' : maskId(key),
          stars: stars
        });
        var bytes = text.length;
        var keys = 0;
        try { keys = Object.keys(src || {}).length; } catch (eK2) { keys = 0; }
        if (!downloadJsonFile(text, 'sgbh-helper-config-' + fileStampOf() + '.json')) {
          Logger.warn('config/io', 'config export: no blob/url', { op: 'export', schema: ConfigIO.SCHEMA, isDefault: isDefault, keys: keys, bytes: bytes });
          setResult(false, '当前浏览器不支持下载');
          return;
        }
        setResult(true, '已导出 ' + (isDefault ? '默认模板' : maskId(key)) + '（' + bytes + ' 字节）');
        Logger.info('config/io', 'config export', { op: 'export', schema: ConfigIO.SCHEMA, isDefault: isDefault, profile: isDefault ? 'default' : maskId(key), keys: keys, stars: stars.length, bytes: bytes });
      } catch (eExp) {
        setResult(false, '导出失败');
        Logger.warn('config/io', 'config export failed', { op: 'export', err: errMsgOf(eExp) });
      }
    });

    _configIoActions = { resetPreview: resetPreview, refreshLock: refreshLock, apply: applyImport };
    return card;
  }
