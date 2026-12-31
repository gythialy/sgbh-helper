  function registerMenuCommands() {
    try {
      if (typeof GM_registerMenuCommand === 'function') {
        GM_registerMenuCommand('sgbh-helper: 打开/关闭面板', function () { UiPanel.togglePanel(); });
        GM_registerMenuCommand('sgbh-helper: 导出日志', function () { Logger.exportJsonl(); });
        GM_registerMenuCommand('sgbh-helper: 开始全部查找', function () { SearchSession.start('all', ['protect', 'rob']); });
        GM_registerMenuCommand('sgbh-helper: 开始集结查找', function () { SearchSession.start('rally', []); });
        GM_registerMenuCommand('sgbh-helper: 停止查找', function () { SearchSession.stop('menu'); });
        GM_registerMenuCommand('sgbh-helper: 数据诊断', function () { SearchSession.diagnose('menu-diag'); });
        GM_registerMenuCommand('sgbh-helper: 集结协议诊断', function () { SearchSession.protoDiag('menu-rally-proto'); });
        GM_registerMenuCommand('sgbh-helper: 集结全类型快照', function () { SearchSession.protoRallyFieldSnapshot('menu-rally-types'); });
      }
    } catch (e) { warnSwallowed('99-tail/registerMenuCommands', e); }
  }

  function handleVisibility() {
    if (document.hidden) {
      Logger.debug('lifecycle/visibility', 'page paused', {});
      try {
        if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._treasureSweepAbort === 'function') {
          SearchSession._treasureSweepAbort('hidden');
        } else if (runtime.treasureSweep && runtime.treasureSweep.active) {
          Logger.info('treasure/sweep-abort', 'sweep aborted (hidden)', { sweep: true, reason: 'hidden', restored: false, cameraRestored: false, cameraMoved: true });
          runtime.treasureSweep.active = false;
          runtime.treasureSweep.lastEndAt = Date.now();
        }
      } catch (eSwH) { warnSwallowed('99-tail/handleVisibility', eSwH); }
    } else {
      Logger.debug('lifecycle/visibility', 'page visible, resumed', {});
      try { IdentityGate.recheck('visibility-visible'); } catch (e) { }
      try { FrameDiscovery.discover(); } catch (e2) { }
    }
  }

  function bootstrap() {
    if (window.__sgbhHelperBooted__) return;
    window.__sgbhHelperBooted__ = true;

    var isTop = false;
    try { isTop = (window.top === window); } catch (e) { isTop = false; }
    if (!isTop) return;

    runtime.config = loadConfig();
    Logger.info('boot', 'sgbh-helper booting', {
      scriptVersion: SCRIPT_VERSION,
      runId: runtime.runId,
      masterEnabled: String(runtime.config.masterEnabled),
      logLevel: runtime.config.logLevel,
      profileCount: Object.keys(runtime.config.profiles || {}).length
    });

    try { UiPanel.inject(); } catch (e2) { Logger.error('boot/ui', 'panel inject failed', { error: String(e2 && e2.message || e2), stack: String(e2 && e2.stack || '').slice(0, 600) }); }

    try { FrameDiscovery.start(); } catch (e3) { Logger.warn('boot/frames', 'discovery failed', { error: String(e3 && e3.message || e3) }); }

    try { IdentityGate.latchFromConfig(); } catch (e4b) { }
    try { IdentityGate.startPeriodic('boot'); } catch (e4) { }

    registerMenuCommands();

    try { document.addEventListener('visibilitychange', handleVisibility); } catch (e5) { }

    Logger.info('boot', 'boot ready', { runId: runtime.runId });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      try { bootstrap(); } catch (e) { }
    }, { once: true });
  } else {
    try { bootstrap(); } catch (e2) { }
  }

  try {
    window.__sgbhHelper = {
      Logger: Logger,
      warnSwallowed: warnSwallowed,
      FrameDiscovery: FrameDiscovery,
      IdentityGate: IdentityGate,
      WheelAdapter: WheelAdapter,
      SceneWalker: SceneWalker,
      KeyBindings: KeyBindings,
      MapSampler: MapSampler,
      PanelQueries: PanelQueries,
      AntiqueProto: AntiqueProto,
      CaravanProto: CaravanProto,
      ChatProto: ChatProto,
      treasureSaved: {
        load: treasureSavedLoad,
        write: treasureSavedWrite,
        stale: treasureSavedStale,
        snapshotOf: treasureSavedSnapshotOf,
        stateOf: treasureStatePass,
        filter: treasureFilterCandidates,
        candidatePass: treasureCandidatePass,
        markRob: markTreasureRobCandidate,
        unmarkRob: unmarkTreasureRobCandidate,
        isMarkedRob: isTreasureMarkedRob,
        entryKey: treasureEntryKey,
        entryKeyFromLegacy: treasureEntryKeyFromLegacyKey,
        migrate: treasureMarkMigrate,
        markKey: TREASURE_MARK_KEY,
        legacyMarkKey: TREASURE_MARK_LEGACY_KEY,
        deleteKey: TREASURE_DELETE_KEY,
        legacyDeleteKey: TREASURE_DELETE_LEGACY_KEY,
        deletedLoad: treasureDeletedLoad,
        markedLoad: treasureMarkedLoad,
        pinnedTouchReset: treasurePinnedTouchReset,
        deleteKeyOf: treasureDeleteKey,
        suppress: suppressTreasureCandidate,
        isSuppressed: isTreasureSuppressed,
        migrateDelete: treasureDeleteMigrate,
        keyMask: treasureKeyMask,
        idText: idTextOf,
        goldPurpleOf: treasureQualityGoldPurpleOf,
        timeMsOf: treasureTimeMsOf,
        rewardText: antiqueRewardTextOf,
        rewardName: antiqueRewardItemNameOf,
        statusText: antiqueStatusTextOf,
        remainText: treasureRemainTextOf,
        expireGraceMs: TREASURE_MARK_EXPIRE_GRACE_MS,
        key: TREASURE_SAVED_KEY
      },
      mapJump: { toGrid: mapJumpToGridTop, intentActive: mapJumpIntentActive, lastResult: mapJumpLastResult },
      mapPan: { toGrid: mapPanToGridTop, cameraGrid: mapCameraGridTop },
      mapBounds: { read: mapBoundsTop, outOfBounds: mapGridOutOfBoundsTop, safeJump: mapSafeJumpTop },
      MobCampProto: MobCampProto,
      SearchSession: SearchSession,
      Scheduler: Scheduler,
      MsgBus: MsgBus,
      ChatAtProto: ChatAtProto,
      ConfigIO: ConfigIO,
      NetLatency: NetLatency,
      QuickGather: QuickGather,
      UiPanel: UiPanel,
      runtime: runtime,
      _perfStats: _perfStats,
      perfStats: function () { return _perfStats; },
      config: function () { return runtime.config; }
    };
  } catch (e3) { warnSwallowed('99-tail/bootstrap', e3); }
})();
