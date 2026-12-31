    function campPeekCfgRowOf(metaId) {
      if (!metaId) return null;
      try {
        var win = logicWinOf();
        var cu = cfgUtilsTop(win);
        if (!cu || typeof cu.GetRawConfigById !== 'function') return null;
        var keys = [];
        try { keys.push(cfgEnumKeyTop(win, 'WorldBoss')); } catch (e0) { }
        keys.push('WorldBoss', 'CfgWorldBoss');
        var idStr = String(metaId);
        var idNum = Number(idStr);
        var idArg = (isFinite(idNum) && idStr.trim() !== '') ? idNum : idStr;
        for (var i = 0; i < keys.length; i++) {
          var r = null;
          try { r = cu.GetRawConfigById(keys[i], idArg); } catch (e1) { r = null; }
          if (!r) { try { r = cu.GetRawConfigById(keys[i], idStr); } catch (e2) { r = null; } }
          if (r) return r;
        }
      } catch (e3) { warnSwallowed('42-mobcamp-peek-session/campPeekCfgRowOf', e3); }
      return null;
    }

    function campPeekNodeDataAt(x, y) {
      var g = gridNodeOf(x, y);
      var gridVia = (g && g.via) || '';
      var data = g ? g.data : null;
      if (!data || typeof data !== 'object') {
        return { ok: false, available: false, gridVia: gridVia, reason: 'no-node-data' };
      }
      var sd = safeFieldOf(data, 'serverData');
      var ld = safeFieldOf(data, 'localData');
      var nm = safeFieldOf(data, 'npcMeta');
      var hasSd = !!(sd && typeof sd === 'object');
      var hasLd = !!(ld && typeof ld === 'object');
      var hasNm = !!(nm && typeof nm === 'object');
      var probes = [
        { o: hasSd ? sd : null, keys: ['linkMetaId'], via: 'serverData.linkMetaId' },
        { o: hasNm ? nm : null, keys: ['metaId', 'linkMetaId', 'id', 'configId'], via: 'npcMeta' },
        { o: data, keys: ['metaId'], via: 'nodeData.metaId' },
        { o: data, keys: ['npcMetaId', 'linkMetaId', 'configId'], via: 'nodeData' },
        { o: hasSd ? sd : null, keys: ['metaId', 'npcMetaId', 'configId'], via: 'serverData' },
        { o: hasLd ? ld : null, keys: ['linkMetaId', 'metaId', 'npcMetaId'], via: 'localData' }
      ];
      var metaId = '';
      var metaIdVia = '';
      for (var pi = 0; pi < probes.length && metaId === ''; pi++) {
        var pr = probes[pi];
        if (!pr.o || typeof pr.o !== 'object') continue;
        var got = textFrom([pr.o], pr.keys);
        if (got && got.value) { metaId = got.value; metaIdVia = pr.via + ':' + got.key; }
      }
      if (metaId === '' && !hasNm) {
        return { ok: false, available: false, gridVia: gridVia, reason: 'no-meta-id' };
      }
      var cfgRow = hasNm ? nm : campPeekCfgRowOf(metaId);
      var npcMetaVia = hasNm ? (gridVia + '.npcMeta') : (cfgRow ? 'cfg:CfgWorldBoss' : '');
      function fieldOf(keys) {
        if (cfgRow && typeof cfgRow === 'object') {
          var v = safeFieldOf(cfgRow, keys[0]);
          if (v !== null && v !== undefined && v !== '') return v;
        }
        for (var qi = 1; qi < keys.length; qi++) {
          var v2 = safeFieldOf(data, keys[qi]);
          if (v2 !== null && v2 !== undefined && v2 !== '') return v2;
        }
        return null;
      }
      var rallyTimeRaw = fieldOf(['rallyTime', 'rallyTime']);
      var rallyTime = (rallyTimeRaw === null || rallyTimeRaw === undefined) ? '' : String(rallyTimeRaw);
      var rallyCost = topNumOf(fieldOf(['rallyCost', 'physicalExertion']));
      var energyCost = topNumOf(fieldOf(['energyCost', 'energyCost']));
      var power = topNumOf(fieldOf(['power', 'power']));
      var level = topNumOf(fieldOf(['level', 'level']));
      var name = '';
      var nameRaw = fieldOf(['name', 'name']);
      if (nameRaw !== null && nameRaw !== undefined) name = truncText(String(nameRaw), 40);
      var phys = topNumOf(safeFieldOf(data, 'physicalExertion'));
      if (phys === null && hasSd) phys = topNumOf(safeFieldOf(sd, 'physicalExertion'));
      if (phys === null && hasLd) phys = topNumOf(safeFieldOf(ld, 'physicalExertion'));
      var snapshot = {
        at: Date.now(),
        metaId: String(metaId || ''),
        metaIdMask: maskIdOf(metaId || ''),
        metaIdVia: metaIdVia,
        npcMetaVia: npcMetaVia,
        hasNpcMeta: !!cfgRow,
        rallyTime: truncText(rallyTime, 40),
        timeMetaId: String(String(rallyTime).split('|')[0] || '').trim(),
        rallyCost: rallyCost,
        energyCost: energyCost,
        power: power,
        level: level,
        name: name,
        physicalExertion: phys,
        nodeKeys: safeKeysOf(data),
        serverKeys: hasSd ? safeKeysOf(sd) : [],
        localKeys: hasLd ? safeKeysOf(ld) : [],
        gridVia: gridVia
      };
      return { ok: true, available: true, gridVia: gridVia, reason: 'node-data', snapshot: snapshot, nodeData: data };
    }

    function campPeekApplyToRow(row, snap) {
      if (!row || !snap) return false;
      try {
        if (snap.metaId) { row.metaId = snap.metaId; row.metaVia = 'campPeek:' + (snap.metaIdVia || 'metaId'); }
        if (snap.rallyTime) row.rallyTime = snap.rallyTime;
        if (snap.rallyCost !== null && snap.rallyCost !== undefined) row.rallyCost = snap.rallyCost;
        if (snap.energyCost !== null && snap.energyCost !== undefined) row.energyCost = snap.energyCost;
        if (snap.physicalExertion !== null && snap.physicalExertion !== undefined) row.physicalExertion = snap.physicalExertion;
        row.campPeekMeta = { power: snap.power, level: snap.level, name: snap.name };
        row.campPeekMetaId = snap.metaId || '';
        row.campPeekAt = Date.now();
        row.campPeekTimeMetaId = snap.timeMetaId || '';
        return true;
      } catch (e0) { warnSwallowed('42-mobcamp-peek-session/campPeekApplyToRow', e0); }
      return false;
    }

    function campPeekCacheGet(key) {
      if (!key) return null;
      var c = campPeekRt.cache[key];
      if (!c) return null;
      if ((Date.now() - (c.at || 0)) >= CAMP_PEEK_CACHE_MS) { delete campPeekRt.cache[key]; return null; }
      return c;
    }

    function campPeekReset() {
      campPeekClearTimer();
      campPeekRt.active = false;
      campPeekRt.key = '';
      campPeekRt.row = null;
      campPeekRt.origin = null;
      campPeekRt.startedAt = 0;
      campPeekRt.attempts = {};
      campPeekRt.cache = {};
      campPeekRt.last = null;
    }
    function campPeekClearTimer() {
      if (campPeekRt.timer !== null) {
        try { Scheduler.remove('mobcamp.camp-peek'); } catch (e0) { }
        campPeekRt.timer = null;
      }
    }

    function campPeekFinish(ok, res, candidateKey, row) {
      var rt = campPeekRt;
      var now = Date.now();
      var elapsedMs = rt.startedAt ? Math.max(0, now - rt.startedAt) : 0;
      var key = candidateKey || rt.key || '';
      var targetRow = row || rt.row || null;
      var origin = rt.origin || null;
      var restore = { restored: false, via: 'none', err: '', current: null };
      try { restore = campPeekRestoreCamera(origin, key); } catch (eR) { restore = { restored: false, via: 'error', err: truncText(errMsgOf(eR), 80), current: null }; }
      campPeekClearTimer();
      rt.active = false;
      rt.row = null;
      rt.key = '';
      rt.origin = null;
      rt.startedAt = 0;
      var snap = (res && res.snapshot) ? res.snapshot : null;
      var snapOk = (snap && snap.metaId) ? snap : ((snap && snap.hasNpcMeta) ? snap : null);
      var okFinal = !!(ok && snapOk);
      var stateStr = okFinal ? 'ready' : 'failed-timeout';
      var prevCache = null;
      try { prevCache = campPeekCacheGet(key); } catch (ePrev) { prevCache = null; }
      if (okFinal) {
        rt.cache[key] = { state: 'ready', at: now, snapshot: snapOk, reason: (res && res.reason) ? res.reason : 'node-data' };
        if (targetRow) campPeekApplyToRow(targetRow, snapOk);
      } else {
        rt.cache[key] = { state: 'failed', at: now, snapshot: null, reason: (res && res.reason) ? res.reason : 'timeout' };
      }
      // peek 收尾时若网格已经读空 / uid 或 nodeType 不一致，直接判目标消失，
      // 不等下一轮发送前校验（也不能拿「以前 peek 成功过」当证据继续发兵）。
      var peekGone = null;
      if (!okFinal && key) {
        try {
          var tvP = mobTargetVerifyOf('camp', { row: targetRow, key: key });
          var hadReady = !!(prevCache && prevCache.state === 'ready' && prevCache.snapshot);
          if (tvP.available && tvP.exists === false) {
            peekGone = {
              reason: 'camp-peek:' + tvP.via, gridVia: tvP.gridVia || '',
              uidMatch: tvP.uidMatch, nodeTypeMatch: tvP.nodeTypeMatch, seenBefore: !!tvP.seenBefore,
              verifyVia: tvP.via
            };
          } else if (hadReady && tvP.gridExists === false) {
            peekGone = {
              reason: 'camp-peek:grid-empty(had-peek-snapshot)', gridVia: tvP.gridVia || '',
              uidMatch: tvP.uidMatch, nodeTypeMatch: tvP.nodeTypeMatch, seenBefore: true,
              verifyVia: tvP.via
            };
          }
        } catch (eTvP) { peekGone = null; }
      }
      if (peekGone) {
        try { mobMarkCandidateGone('camp', key, peekGone.reason, peekGone); } catch (eGoneP) { }
      }
      var info = {
        candidateKey: key, state: stateStr, ok: okFinal,
        jumped: true, restored: !!restore.restored,
        restoreErr: restore.err || '',
        elapsedMs: elapsedMs,
        metaIdMask: snapOk ? snapOk.metaIdMask : '',
        metaId: snapOk ? snapOk.metaId : '',
        npcMetaVia: snapOk ? snapOk.npcMetaVia : '',
        rallyTime: snapOk ? snapOk.rallyTime : '',
        timeMetaId: snapOk ? (snapOk.timeMetaId || '') : '',
        rallyCost: snapOk ? snapOk.rallyCost : null,
        power: snapOk ? snapOk.power : null,
        level: snapOk ? snapOk.level : null,
        name: snapOk ? snapOk.name : '',
        nodeKeys: snapOk ? snapOk.nodeKeys : [],
        originCamera: origin ? {
          x: origin.x, y: origin.y, z: origin.z, ortho: origin.ortho, via: origin.via,
          gridX: origin.gridX, gridY: origin.gridY, gridVia: origin.gridVia || '',
          ground: origin.ground || null, screen: origin.screen || null
        } : null,
        current: restore.current || null,
        currentGround: restore.currentGround || null,
        ground: restore.ground || null,
        delta: restore.delta || null,
        restoreVia: restore.restoreVia || restore.via || '',
        restoreOffTarget: !!restore.restoreOffTarget,
        jumpVia: rt.last && rt.last.jumpVia ? rt.last.jumpVia : '',
        attempts: rt.attempts[key] || 0,
        targetGone: !!peekGone,
        targetGoneReason: peekGone ? peekGone.reason : ''
      };
      rt.last = info;
      if (okFinal) {
        Logger.info(TAGS.campPeekReady, 'camp peek ready (real node data)', {
          candidateKey: key, metaIdMask: info.metaIdMask, metaId: info.metaId,
          npcMetaVia: info.npcMetaVia, rallyTime: info.rallyTime, timeMetaId: info.timeMetaId,
          rallyCost: info.rallyCost, cost: info.rallyCost, power: info.power, level: info.level,
          nodeKeys: info.nodeKeys, elapsedMs: elapsedMs, cameraMoved: true
        });
      } else {
        Logger.info(TAGS.campPeekTimeout, 'camp peek timeout/failed', {
          candidateKey: key, elapsedMs: elapsedMs, reason: (res && res.reason) ? res.reason : 'timeout',
          gridVia: (res && res.gridVia) ? res.gridVia : '',
          attempts: info.attempts, maxAttempts: CAMP_PEEK_MAX_ATTEMPTS,
          targetGone: !!peekGone,
          targetGoneReason: peekGone ? peekGone.reason : '',
          uidMatch: peekGone ? peekGone.uidMatch : undefined,
          nodeTypeMatch: peekGone ? peekGone.nodeTypeMatch : undefined,
          cameraMoved: true
        });
      }
      Logger.info(TAGS.campPeekRestore, 'camp peek camera restored', {
        candidateKey: key, ok: okFinal, restored: !!restore.restored, via: restore.via || '',
        restoreVia: restore.restoreVia || restore.via || '',
        err: restore.err || '', elapsedMs: elapsedMs,
        cameraMoved: true, cameraRestored: !!restore.restored,
        origin: info.originCamera, current: info.current, focusCleared: !!restore.focusCleared,
        delta: restore.delta || null,
        restoreOffTarget: !!restore.restoreOffTarget,
        backupRestore: !!restore.backupRestore
      });
      if (!restore.restored && restore.err) {
        Logger.warn(TAGS.campPeekRestore, 'camp peek camera restore failed', {
          candidateKey: key, err: restore.err, origin: info.originCamera, current: info.current,
          restoreVia: restore.restoreVia || restore.via || '',
          ground: restore.ground || null, currentGround: restore.currentGround || null,
          delta: restore.delta || null, restoreOffTarget: !!restore.restoreOffTarget,
          cameraMoved: true, cameraRestored: false
        });
      }
      try {
        var ssC = sessions.camp;
        var rtA = attackRt.camp;
        if (ssC && ssC.running) {
          if (okFinal) rtA.nextAttemptAt = 0;
          else rtA.nextAttemptAt = Date.now() + CAMP_PEEK_WAIT_MS;
          if (okFinal) {
            Scheduler.after({
              id: 'mobcamp.peek-ready-attack', level: 'H', scenario: 'mobcamp', delayMs: 0,
              run: function () {
                try { if (sessions.camp && sessions.camp.running) tryAttack('camp', 'camp-peek-ready'); } catch (eRe) { }
              }
            });
          }
        }
      } catch (eKick) { warnSwallowed('42-mobcamp-peek-session/campPeekFinish', eKick); }
      notifyPanel();
      return { ok: okFinal, state: stateStr, snapshot: snapOk, restore: restore, elapsedMs: elapsedMs };
    }

    function campPeekPoll() {
      var rt = campPeekRt;
      if (!rt.active) { campPeekClearTimer(); return; }
      var now = Date.now();
      var elapsed = rt.startedAt ? Math.max(0, now - rt.startedAt) : 0;
      var row = rt.row;
      var key = rt.key;
      if (!sessions.camp || !sessions.camp.running) { campPeekAbort('session-stopped'); return; }
      var read = { ok: false, available: false, gridVia: '', reason: '' };
      try { read = campPeekNodeDataAt(row ? row.x : null, row ? row.y : null); } catch (eRd) { read = { ok: false, available: false, gridVia: '', reason: 'error' }; }
      if (read && read.ok && read.snapshot) {
        campPeekFinish(true, { snapshot: read.snapshot, reason: 'node-data', gridVia: read.gridVia }, key, row);
        return;
      }
      if (elapsed >= CAMP_PEEK_TIMEOUT_MS) {
        campPeekFinish(false, { reason: 'timeout', gridVia: (read && read.gridVia) || '' }, key, row);
        return;
      }
      if (sessions.camp && sessions.camp.running) sessions.camp.lastHint = '定位目标中…';
    }

    function campPeekStart(row, key) {
      var rt = campPeekRt;
      var origin = campPeekOriginOf();
      rt.origin = origin;
      rt.key = key;
      rt.row = row;
      rt.startedAt = Date.now();
      rt.active = true;
      rt.attempts[key] = (rt.attempts[key] || 0) + 1;
      try { mapJumpIntentMark(); } catch (eMk) { }
      var jumped = false;
      try { jumped = mapJumpToGridTop(row.x, row.y); } catch (eJp) { jumped = false; }
      var jr = mapJumpLastResult();
      var jumpVia = (jr && jr.via) ? jr.via : '';
      rt.last = {
        candidateKey: key, state: 'pending', jumped: !!jumped, restoreVia: '', restoreErr: '',
        elapsedMs: 0, jumpVia: jumpVia, originCamera: origin,
        metaIdMask: '', metaId: '', npcMetaVia: '', rallyTime: '', timeMetaId: '',
        rallyCost: null, power: null, level: null, name: '', nodeKeys: [],
        attempts: rt.attempts[key]
      };
      Logger.info(TAGS.campPeekStart, 'camp peek short jump', {
        candidateKey: key, targetX: row ? row.x : null, targetY: row ? row.y : null,
        originCamera: {
          x: origin.x, y: origin.y, z: origin.z, ortho: origin.ortho, via: origin.via, vias: origin.via,
          gridX: origin.gridX, gridY: origin.gridY, gridVia: origin.gridVia || '',
          ground: origin.ground || null, screen: origin.screen || null, touchVia: origin.touchVia || ''
        },
        jumpVia: jumpVia, jumpErr: (jr && jr.err) ? jr.err : '', intent: true,
        attempt: rt.attempts[key], maxAttempts: CAMP_PEEK_MAX_ATTEMPTS,
        timeoutMs: CAMP_PEEK_TIMEOUT_MS, pollMs: CAMP_PEEK_POLL_MS,
        cameraMoved: !!jumped
      });
      campPeekClearTimer();
      rt.timer = Scheduler.add({
        id: 'mobcamp.camp-peek', level: 'H', scenario: 'mobcamp', intervalMs: CAMP_PEEK_POLL_MS,
        run: function () { try { campPeekPoll(); } catch (ePoll) { } }
      });
      try { campPeekPoll(); } catch (ePoll0) { }
      return { ok: !!jumped, jumped: !!jumped, jumpVia: jumpVia };
    }

    function campPeekAbort(reason) {
      var rt = campPeekRt;
      if (!rt.active) return { ok: true, aborted: false };
      var now = Date.now();
      var elapsedMs = rt.startedAt ? Math.max(0, now - rt.startedAt) : 0;
      var key = rt.key;
      var origin = rt.origin;
      var restore = { restored: false, via: 'none', err: '', current: null };
      try { restore = campPeekRestoreCamera(origin, key); } catch (eR) { restore = { restored: false, via: 'error', err: truncText(errMsgOf(eR), 80), current: null }; }
      campPeekClearTimer();
      rt.active = false;
      rt.row = null;
      rt.key = '';
      rt.origin = null;
      rt.startedAt = 0;
      rt.abortAt = now;
      rt.abortCount++;
      if (key) rt.cache[key] = { state: 'failed', at: now, snapshot: null, reason: 'aborted:' + String(reason || '') };
      rt.last = {
        candidateKey: key, state: 'failed-aborted', jumped: true, restored: !!restore.restored,
        restoreVia: restore.restoreVia || restore.via || '', restoreErr: restore.err || '', elapsedMs: elapsedMs,
        jumpVia: rt.last && rt.last.jumpVia ? rt.last.jumpVia : '',
        originCamera: origin ? {
          x: origin.x, y: origin.y, z: origin.z, ortho: origin.ortho, via: origin.via,
          gridX: origin.gridX, gridY: origin.gridY, ground: origin.ground || null
        } : null,
        current: restore.current || null,
        currentGround: restore.currentGround || null,
        ground: restore.ground || null,
        delta: restore.delta || null,
        restoreOffTarget: !!restore.restoreOffTarget
      };
      Logger.info(TAGS.campPeekAbort, 'camp peek aborted', {
        candidateKey: key, reason: String(reason || ''), elapsedMs: elapsedMs,
        restored: !!restore.restored, via: restore.via || '',
        restoreVia: restore.restoreVia || restore.via || '', err: restore.err || '',
        origin: rt.last.originCamera, current: rt.last.current,
        ground: restore.ground || null, currentGround: restore.currentGround || null,
        delta: restore.delta || null, restoreOffTarget: !!restore.restoreOffTarget,
        backupRestore: !!restore.backupRestore,
        cameraMoved: true, cameraRestored: !!restore.restored,
        timerCleared: true, abortCount: rt.abortCount
      });
      notifyPanel();
      return { ok: true, aborted: true, restored: !!restore.restored, via: restore.via || '' };
    }

    function campPeekEnsure(kind, row) {
      if (kind !== 'camp' || !row) return { state: 'skip', snapshot: null, info: null };
      var key = attackKeyOf(row);
      if (!key) return { state: 'skip', snapshot: null, info: null };
      var now = Date.now();
      var cached = campPeekCacheGet(key);
      if (cached) {
        if (cached.state === 'ready' && cached.snapshot) {
          campPeekApplyToRow(row, cached.snapshot);
          return { state: 'ready', snapshot: cached.snapshot, info: campPeekRt.last };
        }
        return { state: 'failed', snapshot: null, info: campPeekRt.last };
      }
      var direct = campPeekNodeDataAt(row.x, row.y);
      if (direct && direct.ok && direct.snapshot) {
        direct.snapshot.via = 'grid-direct';
        campPeekRt.cache[key] = { state: 'ready', at: now, snapshot: direct.snapshot, reason: 'grid-visible' };
        campPeekApplyToRow(row, direct.snapshot);
        campPeekRt.last = {
          candidateKey: key, state: 'ready', jumped: false, restored: false, restoreVia: 'none', restoreErr: '',
          elapsedMs: 0, jumpVia: 'none(grid-visible)', originCamera: null,
          metaIdMask: direct.snapshot.metaIdMask, metaId: direct.snapshot.metaId, npcMetaVia: direct.snapshot.npcMetaVia,
          rallyTime: direct.snapshot.rallyTime, timeMetaId: direct.snapshot.timeMetaId,
          rallyCost: direct.snapshot.rallyCost, power: direct.snapshot.power, level: direct.snapshot.level,
          name: direct.snapshot.name, nodeKeys: direct.snapshot.nodeKeys, attempts: 0
        };
        Logger.info(TAGS.campPeekReady, 'camp peek ready from visible grid', {
          candidateKey: key, metaIdMask: direct.snapshot.metaIdMask, metaId: direct.snapshot.metaId,
          npcMetaVia: direct.snapshot.npcMetaVia, rallyTime: direct.snapshot.rallyTime,
          timeMetaId: direct.snapshot.timeMetaId, rallyCost: direct.snapshot.rallyCost,
          cost: direct.snapshot.rallyCost, power: direct.snapshot.power, level: direct.snapshot.level,
          nodeKeys: direct.snapshot.nodeKeys, elapsedMs: 0, cameraMoved: false, gridVia: direct.gridVia || ''
        });
        return { state: 'ready', snapshot: direct.snapshot, info: campPeekRt.last };
      }
      if (campPeekRt.active) return { state: 'pending', snapshot: null, info: campPeekRt.last };
      if ((campPeekRt.attempts[key] || 0) >= CAMP_PEEK_MAX_ATTEMPTS) {
        campPeekRt.cache[key] = { state: 'failed', at: now, snapshot: null, reason: 'attempts-exceeded' };
        campPeekRt.last = {
          candidateKey: key, state: 'failed-timeout', jumped: false, restored: false,
          restoreVia: 'none', restoreErr: '', elapsedMs: 0, jumpVia: 'none(attempts-exceeded)',
          originCamera: null, metaIdMask: '', metaId: '', npcMetaVia: '', rallyTime: '', timeMetaId: '',
          rallyCost: null, power: null, level: null, name: '', nodeKeys: [],
          attempts: campPeekRt.attempts[key] || 0
        };
        Logger.info(TAGS.campPeekTimeout, 'camp peek skipped: attempts out', {
          candidateKey: key, attempts: campPeekRt.attempts[key] || 0, maxAttempts: CAMP_PEEK_MAX_ATTEMPTS,
          gridVia: (direct && direct.gridVia) || '', reason: 'attempts-exceeded', cameraMoved: false
        });
        return { state: 'failed', snapshot: null, info: campPeekRt.last };
      }
      if (runtime.treasureSweep && runtime.treasureSweep.active) {
        if (logThrottleOk('camp/peek-wait:sweep', 5000)) {
          Logger.debug('camp/peek-wait', 'camp peek waits sweep', {
            candidateKey: key, sweepActive: true, attempts: campPeekRt.attempts[key] || 0, cameraMoved: false
          });
        }
        return { state: 'pending', snapshot: null, info: campPeekRt.last };
      }
      if (!sessions.camp || !sessions.camp.running) return { state: 'skip', snapshot: null, info: null };
      campPeekStart(row, key);
      if (!campPeekRt.active) {
        var c2 = campPeekCacheGet(key);
        if (c2 && c2.state === 'ready' && c2.snapshot) return { state: 'ready', snapshot: c2.snapshot, info: campPeekRt.last };
        if (c2 && c2.state === 'failed') return { state: 'failed', snapshot: null, info: campPeekRt.last };
      }
      return { state: 'pending', snapshot: null, info: campPeekRt.last };
    }

    function campPeekInfoOf(kind, row, tm) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      if (k !== 'camp') {
        return {
          jumped: false, restored: false, metaIdMask: '', timeMetaId: '', timeMetaSource: 'none',
          rallyTime: '', rallyCost: null, power: null, originCamera: null,
          jumpVia: 'none(mob)', restoreVia: 'none', elapsedMs: 0, state: 'skip'
        };
      }
      var last = campPeekRt.last || {};
      var snapshot = null;
      try {
        var c = row ? campPeekCacheGet(attackKeyOf(row)) : null;
        if (c && c.state === 'ready') snapshot = c.snapshot;
      } catch (e0) { warnSwallowed('42-mobcamp-peek-session/campPeekInfoOf', e0); }
      var src = '';
      if (tm && tm.timeMetaSource) src = tm.timeMetaSource;
      if (src === 'row' || src === '') src = snapshot ? 'camp-peek' : (src || 'none');
      return {
        jumped: !!last.jumped,
        restored: !!last.restored,
        state: last.state || (snapshot ? 'ready' : ''),
        metaIdMask: (snapshot && snapshot.metaIdMask) ? snapshot.metaIdMask : (last.metaIdMask || ''),
        timeMetaId: (tm && tm.timeMetaId) ? tm.timeMetaId : ((snapshot && snapshot.timeMetaId) || ''),
        timeMetaSource: src,
        rallyTime: (snapshot && snapshot.rallyTime) ? snapshot.rallyTime : ((tm && tm.rallyTime) || ''),
        rallyCost: (snapshot && snapshot.rallyCost !== null && snapshot.rallyCost !== undefined) ? snapshot.rallyCost
          : ((tm && tm.rallyCost !== null && tm.rallyCost !== undefined) ? tm.rallyCost : null),
        power: (snapshot && snapshot.power !== null && snapshot.power !== undefined) ? snapshot.power : null,
        originCamera: last.originCamera || null,
        jumpVia: last.jumpVia || 'none',
        restoreVia: last.restoreVia || 'none',
        elapsedMs: (typeof last.elapsedMs === 'number') ? last.elapsedMs : 0,
        attempts: last.attempts || 0
      };
    }

    function campPeekSupportedOf() {
      var cam = campPeekCameraOf();
      var rt = campPeekRt;
      return {
        hasCameraManager: !!cam.hasCameraManager,
        hasCurrentPos: !!cam.hasCurrentPos,
        hasMoveApi: !!cam.hasMoveApi,
        hasImmediateApi: !!cam.hasImmediateApi,
        hasMapUtils: !!cam.hasMapUtils,
        cameraVia: cam.via || '',
        mapUtilsVia: cam.mapUtilsVia || '',
        active: !!rt.active,
        activeKey: rt.key || '',
        attempts: rt.attempts || {},
        cacheSize: rt.cache ? Object.keys(rt.cache).length : 0,
        timeoutMs: CAMP_PEEK_TIMEOUT_MS,
        pollMs: CAMP_PEEK_POLL_MS,
        cacheMs: CAMP_PEEK_CACHE_MS,
        maxAttempts: CAMP_PEEK_MAX_ATTEMPTS,
        last: rt.last || null
      };
    }

    function searchSampleOf(row) {
      if (!row) return null;
      return {
        kind: row.kind || '', source: row.source || 'GcMapSearch',
        level: row.level, x: row.x, y: row.y,
        nodeId: maskIdOf(row.nodeId || ''), nodeType: row.nodeType,
        metaId: row.metaId || '', metaVia: row.metaVia || '', name: row.name || '',
        foundAt: row.foundAt || 0, requestSeq: row.requestSeq || 0,
        msgKey: row.msgKey, rawKeys: (row.rawKeys || []).slice(0, RAW_KEY_MAX)
      };
    }

    // 一键采集复用营寨的搜索/回包通道，但它的资源类型与节点不进入营寨候选。
    function quickSearchOf(kind) {
      var k = (kind === 'res') ? 'res' : ((kind === 'camp') ? 'camp' : 'mob');
      if (k !== 'res') return sendSearchRequest(kind, arguments[1], arguments[2]);
      return sendSearchRequest('mob', arguments[1], arguments[2], { quickRes: true, resId: arguments[3], unMinedOnly: arguments[4] });
    }

    function cfgOf(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var key = CFG_KEY[k];
      var prof = null;
      try { prof = activeProfile(); } catch (e0) { prof = null; }
      var def = defaultProfile()[key];
      var cfg = normalizeNpcRaid(prof && prof[key] ? prof[key] : null, def);
      // 两张卡都没有「启用」「自动执行」开关 —— 候选页按钮就是会话启停。
      // 读取时把 enabled / autoExecute 一律视为 true（只改本次读取的规范化副本，不回写配置），
      // 旧存档里的 autoExecute=false 不再阻止自动出征。
      cfg.enabled = true;
      cfg.autoExecute = true;
      // 流寇与山贼营寨共用一份出征队列（两份 presetIds 永远相同）。
      cfg.presetIds = npcSharedPresetIdsOf(prof);
      return { kind: k, key: key, profile: prof, cfg: cfg };
    }

    var sessions = {
      mob: { running: false, timer: null, startedAt: 0, tickCount: 0, lastScanAt: 0, lastPendingAt: 0, lastCandidateCount: 0, lastHint: '', lastSearchAt: 0, lastRequestOk: false, lastRequestSkip: '' },
      camp: { running: false, timer: null, startedAt: 0, tickCount: 0, lastScanAt: 0, lastPendingAt: 0, lastCandidateCount: 0, lastHint: '', lastSearchAt: 0, lastRequestOk: false, lastRequestSkip: '' }
    };

    function startBlockOf(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var word = START_WORD[k] || ('开始打' + KIND_LABEL[k]);
      var label = KIND_LABEL[k];
      if (runtime.locked) return { disabled: true, title: '已锁定，无法' + word, hint: '已锁定，无法' + word };
      var pack = cfgOf(k);
      if (!pack.profile) return { disabled: true, title: '未读取到当前登录档案，无法' + word, hint: '未读取到当前登录档案，无法' + word };
      if (pack.profile.masterEnabled === false) return { disabled: true, title: '本配置已停用，无法' + word, hint: '本配置已停用，无法' + word };
      if (!pack.cfg.presetIds || pack.cfg.presetIds.length === 0) {
        var t2 = '未选择出征队伍：请到「集结」页的「自动打流寇 / 山贼营寨 · 出征队列」勾选后再' + word;
        return { disabled: true, title: t2, hint: t2 };
      }
      return { disabled: false, title: '', hint: '' };
    }

    function notifyPanel() {
      try { if (typeof window.__sgbhRefreshMobCamp === 'function') window.__sgbhRefreshMobCamp(); } catch (e) { }
    }

    function sessionStateLog(kind, msg, extra) {
      var f = { kind: kind, label: KIND_LABEL[kind] || '', tickMs: SESSION_TICK_MS, sendEnabled: true, cameraMoved: false };
      if (extra && typeof extra === 'object') Object.keys(extra).forEach(function (k) { f[k] = extra[k]; });
      Logger.info(TAGS.sessionState, msg, f);
    }

    function start(kind, reason) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var ss = sessions[k];
      if (ss.running) return { ok: true, already: true };
      var blk = startBlockOf(k);
      if (blk.disabled) {
        sessionStateLog(k, KIND_LABEL[k] + ' session start blocked', { reason: String(reason || ''), blocked: blk.title });
        notifyPanel();
        return { ok: false, blocked: blk.title };
      }
      var pack = cfgOf(k);
      ss.running = true;
      ss.startedAt = Date.now();
      ss.tickCount = 0;
      ss.lastScanAt = 0;
      ss.lastCandidateCount = 0;
      ss.lastPendingAt = 0;
      ss.lastHint = '';
      ss.lastSearchAt = 0;
      ss.lastRequestOk = false;
      ss.lastRequestSkip = '';
      try { mobCampCountsReset(k); } catch (eCntS) { }
      try { if (ss.timer !== null) Scheduler.remove('mobcamp.session:' + k); } catch (eClear) { }
      try {
        var rtS = attackRt[k];
        attackClear(k, 'session-start');
        rtS.failStreak = 0;
        rtS.costUnknownStreak = 0;
        rtS.staminaUnknownStreak = 0;
        rtS.lastResult = '';
        rtS.lastError = '';
        rtS.lastWaitReason = '';
        rtS.lastWaitReasonLogged = '';
        rtS.lastCheckLogAt = 0;
        rtS.lastWaitLogAt = 0;
        rtS.lastCheckKey = '';
        rtS.lastTeam = null;
        rtS.lastTeamAt = 0;
        rtS.confirm = null;
        rtS.confirming = false;
        rtS.noStateChangeStreak = 0;
        rtS.lastConfirm = null;
        rtS.lastAttackLimit = null;
        rtS.lastServerReject = null;
        rtS.gone = {};
        rtS.disappearedCount = 0;
        rtS.searchUrgentUntil = 0;
        rtS.batch = null;
        rtS.lastBatch = null;
        try { mobGridSeenReset(); } catch (eSeenR) { }
      } catch (eRt) { warnSwallowed('42-mobcamp-peek-session/start', eRt); }
      try { campPeekReset(); } catch (ePeekR) { warnSwallowed('42-mobcamp-peek-session/start', ePeekR); }
      try { ensureReplyBound(); } catch (eBind) { }
      try { ensureAttackReplyBound(); } catch (eBindA) { }
      try { ensureNodeDetailBound(); } catch (eBindN) { }
      try { ensureCameraGuard('session-start'); } catch (eGuardS) { }
      try { ensureSendMsgGuard('session-start'); } catch (eSendS) { }
      try { ensureNoticeBound(); } catch (eNoticeS) { }
      try { mobDiagRt.searchSkipReason = ''; } catch (eSkipS) { }
      try { sendSearchInfo('session-start:' + k); } catch (eInfo) { }
      ss.timer = Scheduler.add({
        id: 'mobcamp.session:' + k, level: 'M', scenario: 'mobcamp', intervalMs: SESSION_TICK_MS,
        run: function () { try { tick(k); } catch (eT) { } }
      });
      var limS = null;
      try { limS = searchLevelLimit(k); } catch (eLimS) { limS = null; }
      sessionStateLog(k, KIND_LABEL[k] + ' session started', {
        reason: String(reason || ''), level: pack.cfg.level, searchLevel: effectiveLevelOf(k),
        levelLimit: limS ? limS.max : null, limitVia: limS ? limS.via : '',
        npcUnlocked: null,
        unlockedVia: (limS && limS.unlockedVia) ? limS.unlockedVia : '',
        unlockedChecked: (limS && limS.unlockedChecked !== undefined) ? !!limS.unlockedChecked : null,
        unlockedErr: (limS && limS.unlockedErr) ? limS.unlockedErr : '',
        searchType: SEARCH_TYPE_NAME[k], searchId: SEARCH_ID[k],
        presetCount: (pack.cfg.presetIds || []).length,
        presetIds: (pack.cfg.presetIds || []).slice(0, 8),
        batchEnabled: true,
        noticeBound: !!mobDiagRt.noticeBound.bound,
        noticeBoundVia: mobDiagRt.noticeBound.via || '',
        noticeBoundErr: mobDiagRt.noticeBound.err || '',
        noticeBoundKeys: mobDiagRt.noticeBound.keys || {},
        autoExecute: !!pack.cfg.autoExecute, profile: pack.profile ? 'active' : 'none',
        sendEnabled: true, cameraMoved: false
      });
      tick(k);
      notifyPanel();
      return { ok: true };
    }

    function stop(kind, reason, why) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var ss = sessions[k];
      var wasRunning = !!ss.running;
      try { if (ss.timer !== null) Scheduler.remove('mobcamp.session:' + k); } catch (eClear) { }
      ss.timer = null;
      ss.running = false;
      if (k === 'camp') {
        try { campPeekAbort('session-stop:' + k + (why ? ':' + String(why) : '')); } catch (ePeekA) { }
      }
      try { attackClear(k, 'session-stop'); } catch (eAtk) { }
      // 两个会话都停了才摘回包处理器：mob 与 camp 共用同一条 GcMapSearch 入口（B5）。
      if (!sessions.mob.running && !sessions.camp.running) {
        try { unbindSearchReply('session-stop'); } catch (eUbS) { }
        try { unbindAttackReply('session-stop'); } catch (eUbA) { }
      }
      try { cameraGuardRelease('session-stop:' + k); } catch (eGuardR) { }
      try { mobDiagRt.searchSkipReason = ''; } catch (eSkipR) { }
      try { nodeDetailClearCache('session-stop:' + k); } catch (eNdC) { }
      if (wasRunning) {
        sessionStateLog(k, KIND_LABEL[k] + ' session stopped', {
          reason: String(reason || ''), why: String(why || ''), tickCount: ss.tickCount,
          candidateCount: ss.lastCandidateCount
        });
      }
      notifyPanel();
      return { ok: true, wasRunning: wasRunning };
    }

    function toggle(kind, reason) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      if (sessions[k].running) return stop(k, reason, 'manual');
      return start(k, reason);
    }

    function stopAll(reason) {
      stop('mob', reason, 'stop-all');
      stop('camp', reason, 'stop-all');
    }

    function enforceGuards(reason) {
      var stopped = [];
      ['mob', 'camp'].forEach(function (k) {
        var ss = sessions[k];
        if (!ss.running) return;
        var why = '';
        if (runtime.locked) why = 'locked';
        else {
          var pack = cfgOf(k);
          if (!pack.profile) why = 'no-profile';
          else if (pack.profile.masterEnabled === false) why = 'master-disabled';
        }
        if (why) {
          var whyZh = (why === 'locked') ? '已锁定'
            : (why === 'no-profile') ? '没有当前登录档案'
            : (why === 'master-disabled') ? '总开关已停用'
            : String(why);
          ss.lastHint = '已停止（' + whyZh + '）';
          stop(k, reason || 'guard', why);
          stopped.push(k + ':' + why);
        }
      });
      return stopped;
    }

    function isRunning(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      return !!sessions[k].running;
    }

    function tick(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var ss = sessions[k];
      if (!ss.running) return;
      if (enforceGuards('session-tick').length > 0) return;
      var pack = cfgOf(k);
      var cfg = pack.cfg;
      var now = Date.now();
      ss.tickCount++;
      ss.lastScanAt = now;
      var lim = searchLevelLimit(k);
      var lv = effectiveLevelOf(k);
      var rtT = attackRt[k];
      var skipWhy = '';
      try {
        if (k === 'camp' && campPeekRt.active) skipWhy = 'camp-peek';
        else if (rtT && rtT.attacking) skipWhy = 'attack-pending-confirm';
        // 目标消失 / 候选过期时，attack-backoff 不得再卡住搜索（否则永远是同一个旧候选）
        else if (rtT && rtT.nextAttemptAt && now < rtT.nextAttemptAt &&
          !(rtT.searchUrgentUntil && now < rtT.searchUrgentUntil)) skipWhy = 'attack-backoff';
        else {
          var qNow = null;
          try { qNow = mobArmyQueueOf(); } catch (eQ) { qNow = null; }
          if (qNow && qNow.ok === false) skipWhy = 'march-queue-full';
          else if (k === 'mob' && (searchRt.levelLimit === null || searchRt.levelLimit === undefined)) {
            var infoAt = searchRt.infoSentAt || 0;
            if (infoAt && (now - infoAt) < SEARCH_INFO_WAIT_MS) skipWhy = 'waiting-search-info';
          }
        }
      } catch (eSkip) { skipWhy = ''; }
      var req = null;
      if (skipWhy) {
        req = { ok: false, skipped: 'search-skip:' + skipWhy };
        if (mobDiagRt.searchSkipReason !== skipWhy || (now - mobDiagRt.searchSkipLogAt) >= 15000) {
          mobDiagRt.searchSkipReason = skipWhy;
          mobDiagRt.searchSkipLogAt = now;
          Logger.info(TAGS.sessionState, KIND_LABEL[k] + ' search skipped this tick', {
            kind: k, searchSkipReason: skipWhy, tickCount: ss.tickCount,
            attacking: !!(rtT && rtT.attacking), nextAttemptAt: rtT ? rtT.nextAttemptAt : 0,
            candidateCount: candidatesOf(k).length,
            infoSentAt: searchRt.infoSentAt || 0, infoWaitMs: SEARCH_INFO_WAIT_MS,
            infoElapsedMs: searchRt.infoSentAt ? Math.max(0, now - searchRt.infoSentAt) : 0,
            levelLimitKnown: searchRt.levelLimit !== null && searchRt.levelLimit !== undefined,
            cameraMoved: false, sendEnabled: true
          });
        }
      } else {
        try { req = sendSearchRequest(k, lv, 'session-tick'); } catch (eReq) { req = { ok: false, skipped: 'error' }; }
      }
      ss.lastRequestOk = !!(req && req.ok);
      ss.lastRequestSkip = (req && req.skipped) ? String(req.skipped) : '';
      if (ss.lastRequestOk) ss.lastSearchAt = now;
      var rows = candidatesOf(k);
      ss.lastCandidateCount = rows.length;
      var reply = searchRt.replies[k] || null;
      Logger.debug((k === 'camp') ? TAGS.campScan : TAGS.mobScan, KIND_LABEL[k] + ' search tick (read-only)', {
        kind: k,
        scene: runtime.lastSceneName || '',
        searched: ss.lastRequestOk,
        requestSkip: ss.lastRequestSkip,
        searchSkipReason: skipWhy,
        searchType: SEARCH_TYPE_NAME[k],
        searchId: SEARCH_ID[k],
        searchLevel: lv,
        levelLimit: lim.max,
        limitVia: lim.via,
        npcUnlocked: (req && req.npcUnlocked !== undefined) ? req.npcUnlocked : null,
        unlockedVia: (req && req.unlockedVia) ? req.unlockedVia : ((lim && lim.unlockedVia) ? lim.unlockedVia : ''),
        unlockedChecked: (lim && lim.unlockedChecked !== undefined) ? !!lim.unlockedChecked : null,
        unlockedErr: (req && req.unlockedErr) ? req.unlockedErr : ((lim && lim.unlockedErr) ? lim.unlockedErr : ''),
        msgKey: req && req.msgKey ? req.msgKey : searchRt.msgs.searchKey,
        seq: (req && req.seq) ? req.seq : 0,
        candidateCount: rows.length,
        lastReplyFound: reply ? !!reply.found : null,
        lastReplyAt: reply ? reply.at : 0,
        tickCount: ss.tickCount,
        sendEnabled: true,
        autoExecute: true,
        cameraMoved: false
      });
      // 没有「自动执行」开关了：会话内始终自动攻击（不再有「仅搜索」分支）。
      if (rows.length > 0) {
        try { tryAttack(k, 'session-tick'); } catch (eAtk) { }
      }
      notifyPanel();
    }

    var ATTACK_MIN_GAP_MS = 5000;
    var ATTACK_COOLDOWN_MS = 30000;
    var ATTACK_SUCCESS_GUARD_MS = 3000;
    var ATTACK_FAIL_STREAK_MAX = 3;
    var ATTACK_COST_UNKNOWN_MAX = 10;
    var ATTACK_STAMINA_UNKNOWN_MAX = 10;
    var ATTACK_WAIT_LOG_MIN_MS = 10000;
    var ATTACK_TEAM_MEMO_MS = 2000;
    var HERO_STATE_HAS = 1;

    function newAttackRt() {
      return {
        attacking: false,
        confirming: false,
        attempts: 0,
        seq: 0,
        nextAttemptAt: 0,
        lastAttemptAt: 0,
        lastCheckLogAt: 0,
        lastCheckKey: '',
        lastWaitAt: 0,
        lastWaitLogAt: 0,
        lastWaitReason: '',
        lastWaitReasonLogged: '',
        lastResult: '',
        lastError: '',
        lastAt: 0,
        lastOkAt: 0,
        failStreak: 0,
        costUnknownStreak: 0,
        staminaUnknownStreak: 0,
        noStateChangeStreak: 0,
        cooldown: {},
        // 目标已消失的候选（key → {at,until,reason,count}）+ 批次状态
        gone: {},
        disappearedCount: 0,
        searchUrgentUntil: 0,
        batch: null,
        lastBatch: null,
        replyTimer: null,
        confirmTimer: null,
        pending: null,
        confirm: null,
        lastConfirm: null,
        lastAttackLimit: null,
        lastTeam: null,
        lastTeamAt: 0,
        lastStamina: null,
        lastCost: null,
        lastCostVia: '',
        lastRawCost: null,
        lastDiscountFactor: 1,
        lastDiscountSum: null,
        lastDiscountHeroCount: 0,
        lastBonusVia: '',
        lastBonusErr: '',
        lastNodeDetailVia: '',
        lastPresetKey: '',
        lastCandidateKey: '',
        lastServerReject: null
      };
    }
    var attackRt = { mob: newAttackRt(), camp: newAttackRt() };

    function attackKeyOf(row) {
      if (!row) return '';
      return String(row.nodeId || '') + '|' + String(row.x) + ',' + String(row.y);
    }

    function mobIntPropOf(name) {
      try {
        var sg = mobSg();
        if (sg && sg.PsIntProperty && sg.PsIntProperty[name] !== undefined && sg.PsIntProperty[name] !== null) {
          var n = topNumOf(sg.PsIntProperty[name]);
          if (n !== null) return n;
        }
      } catch (e0) { warnSwallowed('42-mobcamp-peek-session/mobIntPropOf', e0); }
      return null;
    }

    // 体力当前值对照（SC-01 / SC-03）：按官方公式 holder._stamina + floor((nowSrv - _staminaLastUpdateTime)
    // / (1000 * staminaRecoverInterval)) 封顶 staminaMaxValue 复算，对照官方 getter 的 holder.stamina。
    // 只读；缺任一输入不记录；按 kind 10s 节流。
    function mobStaminaCompare(holder, serverVal, holderTag) {
      var propEnum = mobIntPropOf('STAMINA');
      if (propEnum === null || typeof holder.getPropValue !== 'function') return;
      var base = topNumOf(holder.getPropValue(propEnum));
      var cap = topNumOf(safeFieldOf(holder, 'staminaMaxValue'));
      var interval = topNumOf(safeFieldOf(holder, 'staminaRecoverInterval'));
      var lastUpd = mobTimeMsOf(safeFieldOf(holder, '_staminaLastUpdateTime')).ms;
      var nowSrv = mobTimeMsOf(safeFieldOf(holder, 'serverCurrTime')).ms;
      if (base === null || cap === null || interval === null || interval <= 0) return;
      if (lastUpd === null || nowSrv === null) return;
      var recovered = Math.floor((nowSrv - lastUpd) / (1000 * interval));
      if (!isFinite(recovered)) return;
      var local = Math.min(cap, base + recovered);
      ServerCompare.record('stamina-now', 'stamina now', local, serverVal, {
        tol: 1, throttleMs: 10000,
        localVia: 'stamina.recompute(_stamina+floor((nowSrv-lastUpdate)/(1000*interval)))',
        serverVia: holderTag + '.stamina',
        extra: { base: base, lastUpdate: lastUpd, interval: interval, cap: cap, nowSrv: nowSrv }
      });
    }

    function mobStaminaOf() {
      var out = { value: null, via: '', errors: [] };
      var holders = [];
      try {
        var cc0 = antiqueCc();
        if (cc0 && cc0.CommonData) {
          var cd0 = null;
          try { cd0 = cc0.CommonData.instance || cc0.CommonData.Instance || null; } catch (e0) { cd0 = null; }
          if (cd0) holders.push({ o: cd0, tag: 'cc.CommonData', prop: true });
        }
      } catch (e1) { warnSwallowed('42-mobcamp-peek-session/mobStaminaOf', e1); }
      try {
        var expC = antiqueExportOf('CommonData', protoPathHintsOf('CommonData'));
        if (expC && expC.found && expC.value) {
          var vC = expC.value;
          var iC = null;
          try { iC = vC.instance || vC.Instance || vC._instance || vC; } catch (e2) { iC = vC; }
          if (iC) holders.push({ o: iC, tag: 'export.CommonData', prop: true });
        }
      } catch (e3) { warnSwallowed('42-mobcamp-peek-session/mobStaminaOf', e3); }
      try {
        var win0 = logicWinOf();
        var names0 = ['UserTroopsData', 'user_troops_data', 'SoldiersDataInterface'];
        for (var i0 = 0; i0 < names0.length; i0++) {
          var ex0 = null;
          try { ex0 = antiqueExportOf(names0[i0], protoPathHintsOf(names0[i0])); } catch (e4) { ex0 = null; }
          if (!ex0 || !ex0.found || !ex0.value) continue;
          var vv0 = ex0.value;
          var ii0 = null;
          try { ii0 = vv0.Instance || vv0.instance || vv0._instance || null; } catch (e5) { ii0 = null; }
          if (ii0) holders.push({ o: ii0, tag: 'export.' + names0[i0], prop: false });
        }
        var sdc0 = sysExportOfTop(win0, 'default', ['chunks:///_virtual/soldiers_data.ts', 'soldiers_data.ts', 'soldiers_data']);
        if (sdc0) {
          var si0 = null;
          try { si0 = sdc0.Instance || sdc0.instance || null; } catch (e6) { si0 = null; }
          if (si0) holders.push({ o: si0, tag: 'soldiers_data.Instance', prop: false });
        }
      } catch (e7) { warnSwallowed('42-mobcamp-peek-session/mobStaminaOf', e7); }
      var propEnum = mobIntPropOf('STAMINA');
      for (var hi = 0; hi < holders.length; hi++) {
        var h = holders[hi];
        if (!h || !h.o) continue;
        try {
          var sv = topNumOf(h.o.stamina);
          if (sv !== null && sv >= 0) {
            out.value = sv; out.via = h.tag + '.stamina';
            try { mobStaminaCompare(h.o, sv, h.tag); } catch (eCmpS) { warnSwallowed('42-mobcamp-peek-session/mobStaminaOf', eCmpS); }
            return out;
          }
        } catch (e8) { out.errors.push('stamina:' + h.tag); }
        if (h.prop && propEnum !== null) {
          try {
            if (typeof h.o.getPropValue === 'function') {
              var pv = topNumOf(h.o.getPropValue(propEnum));
              if (pv !== null && pv >= 0) { out.value = pv; out.via = h.tag + '.getPropValue(STAMINA=' + propEnum + ')'; return out; }
            }
          } catch (e9) { out.errors.push('getPropValue:' + h.tag); }
        }
      }
      out.via = out.via || ('none' + (propEnum === null ? '(no-STAMINA-enum)' : ''));
      return out;
    }

    function mobArmyQueueOf() {
      var used = null, usedVia = '', limit = null, limitVia = '';
      var unlockNum = null, maxNum = null, holderHit = '', ownerCtor = '';
      var propEnum = mobIntPropOf('MAX_ARMY_NUM');
      var holders = [];
      try {
        var winQ = logicWinOf();
        var names = ['UserTroopsData', 'user_troops_data', 'MapArmyManager', 'map_army_manager', 'MapArmyManager.ts', 'SLGUIUtils', 'CommonData', 'common_data'];
        for (var i = 0; i < names.length; i++) {
          var ex = null;
          try { ex = antiqueExportOf(names[i], protoPathHintsOf(names[i])); } catch (e0) { ex = null; }
          if (ex && ex.found && ex.value) {
            var v = ex.value;
            var insts = [];
            try { if (v.Instance) insts.push(v.Instance); } catch (e1) { }
            try { if (v.instance) insts.push(v.instance); } catch (e2) { }
            try { if (v.Ins) insts.push(v.Ins); } catch (e3) { }
            try { if (v._instance) insts.push(v._instance); } catch (e4) { }
            insts.push(v);
            for (var j = 0; j < insts.length; j++) holders.push(insts[j]);
          }
        }
        try { var ccQ = antiqueCc(); if (ccQ && ccQ.MapArmyManager) holders.push(ccQ.MapArmyManager); } catch (e5) { }
        void winQ;
      } catch (e6) { warnSwallowed('42-mobcamp-peek-session/mobArmyQueueOf', e6); }
      for (var hi = 0; hi < holders.length && (used === null || limit === null); hi++) {
        var h = holders[hi];
        if (!h || typeof h !== 'object') continue;
        var ctor = ctorNameOf(h);
        if (limit === null) {
          try {
            var qd = null;
            if (typeof h.getMarchQueueNumData === 'function') qd = h.getMarchQueueNumData();
            else if (h.marchQueueNumData && typeof h.marchQueueNumData === 'object') qd = h.marchQueueNumData;
            if (qd && typeof qd === 'object') {
              var un = topNumOf(safeFieldOf(qd, 'unlockNum'));
              var mx = topNumOf(safeFieldOf(qd, 'maxNum'));
              if (un !== null && un > 0) { unlockNum = un; limit = un; limitVia = 'SLGUIUtils.unlockNum'; holderHit = holderHit || 'getMarchQueueNumData'; ownerCtor = ownerCtor || ctor; }
              if (mx !== null && mx > 0) { maxNum = mx; }
              if (limit === null && mx !== null && mx > 0) { limit = mx; limitVia = 'SLGUIUtils.maxNum'; holderHit = holderHit || 'getMarchQueueNumData'; ownerCtor = ownerCtor || ctor; }
            }
          } catch (e7) { warnSwallowed('42-mobcamp-peek-session/mobArmyQueueOf', e7); }
        }
        if (limit === null) {
          try {
            var mmn = topNumOf(safeFieldOf(h, 'maxMarchNum'));
            if (mmn !== null && mmn > 0) { limit = mmn; limitVia = 'field.maxMarchNum'; holderHit = holderHit || 'maxMarchNum'; ownerCtor = ownerCtor || ctor; }
          } catch (e8) { warnSwallowed('42-mobcamp-peek-session/mobArmyQueueOf', e8); }
        }
        if (limit === null && propEnum !== null) {
          try {
            if (typeof h.getPropValue === 'function') {
              var ln = topNumOf(h.getPropValue(propEnum));
              if (ln !== null && ln > 0) { limit = ln; limitVia = 'getPropValue(MAX_ARMY_NUM=' + propEnum + ')'; holderHit = holderHit || 'getPropValue'; ownerCtor = ownerCtor || ctor; }
            }
          } catch (e9) { warnSwallowed('42-mobcamp-peek-session/mobArmyQueueOf', e9); }
        }
        if (used === null) {
          try {
            var cmn = topNumOf(safeFieldOf(h, 'curMarchNum'));
            if (cmn !== null && cmn >= 0) { used = cmn; usedVia = 'field.curMarchNum'; holderHit = holderHit || 'curMarchNum'; ownerCtor = ownerCtor || ctor; }
          } catch (e10) { warnSwallowed('42-mobcamp-peek-session/mobArmyQueueOf', e10); }
        }
        if (used === null) {
          try {
            var hasAd = safeFieldOf(h, 'armyDatas');
            var adKey = hasAd !== undefined ? 'armyDatas' : '_armyDatas';
            var ad = (hasAd !== undefined) ? hasAd : safeFieldOf(h, '_armyDatas');
            if (isMapLike(ad)) { used = mapSizeOf(ad); usedVia = adKey + ':map-count'; }
            else if (Array.isArray(ad)) { used = ad.length; usedVia = adKey + ':array-len'; }
            else if (ad && typeof ad === 'object') { used = Object.keys(ad).length; usedVia = adKey + ':object-count'; }
            if (used !== null) { holderHit = holderHit || adKey; ownerCtor = ownerCtor || ctor; }
          } catch (e11) { warnSwallowed('42-mobcamp-peek-session/mobArmyQueueOf', e11); }
        }
        if (used === null) {
          try {
            var cntK = safeFieldOf(h, 'armyCount');
            var cntKey = 'armyCount';
            if (cntK === undefined || cntK === null) { cntK = safeFieldOf(h, 'curArmyNum'); cntKey = 'curArmyNum'; }
            if (cntK === undefined || cntK === null) { cntK = safeFieldOf(h, 'currentArmyNum'); cntKey = 'currentArmyNum'; }
            var cn = topNumOf(cntK);
            if (cn !== null && cn >= 0) { used = cn; usedVia = cntKey + ':field'; holderHit = holderHit || cntKey; ownerCtor = ownerCtor || ctor; }
          } catch (e12) { warnSwallowed('42-mobcamp-peek-session/mobArmyQueueOf', e12); }
        }
      }
      var ok = (used !== null && limit !== null) ? (used < limit) : null;
      return {
        used: used, limit: limit, ok: ok,
        remain: (used !== null && limit !== null) ? Math.max(0, limit - used) : null,
        unlockNum: unlockNum, maxNum: maxNum,
        via: limitVia || 'none', usedVia: usedVia || 'none',
        holderHit: holderHit, ownerCtor: ownerCtor, propEnum: propEnum, at: Date.now()
      };
    }

    function mobHeroIndexOf() {
      var out = { system: null, via: '', map: {}, mapVia: '' };
      var sys = null, via = '';
      try {
        var me = null;
        try { if (typeof globalThis !== 'undefined' && globalThis && globalThis.ME) me = globalThis.ME; } catch (e0) { }
        if (!me) {
          try {
            var winM = logicWinOf();
            if (winM && winM.ME) me = winM.ME;
          } catch (e1) { warnSwallowed('42-mobcamp-peek-session/mobHeroIndexOf', e1); }
        }
        if (!me) {
          try {
            var expM = antiqueExportOf('ME', ['chunks:///_virtual/player_mgr.ts', 'player_mgr.ts', 'player_mgr', 'chunks:///_virtual/entry.ts', 'entry.ts']);
            if (expM && expM.found && expM.value) me = expM.value;
          } catch (e2) { warnSwallowed('42-mobcamp-peek-session/mobHeroIndexOf', e2); }
        }
        if (me && me.heroSystem) { sys = me.heroSystem; via = 'ME.heroSystem'; }
      } catch (e3) { warnSwallowed('42-mobcamp-peek-session/mobHeroIndexOf', e3); }
      if (!sys) {
        try {
          var expU = antiqueExportOf('UserTroopsData', protoPathHintsOf('UserTroopsData'));
          if (expU && expU.found && expU.value) {
            var vU = expU.value;
            var iU = null;
            try { iU = vU.Instance || vU.instance || vU._instance || null; } catch (e4) { iU = null; }
            if (iU && iU.heroSystem) { sys = iU.heroSystem; via = 'UserTroopsData.heroSystem'; }
          }
        } catch (e5) { warnSwallowed('42-mobcamp-peek-session/mobHeroIndexOf', e5); }
      }
      out.system = sys;
      out.via = via || 'none';
      if (!sys) return out;
      try {
        if (typeof sys.getAllHasHero === 'function') {
          var arr = sys.getAllHasHero();
          if (Array.isArray(arr)) {
            arr.forEach(function (h) {
              try {
                if (!h) return;
                var hid = topNumOf(safeFieldOf(h, 'id'));
                var key = (hid !== null) ? String(hid) : String(safeFieldOf(h, 'id'));
                if (key !== '' && key !== 'null' && key !== 'undefined') out.map[key] = h;
              } catch (e6) { warnSwallowed('42-mobcamp-peek-session/mobHeroIndexOf', e6); }
            });
            if (Object.keys(out.map).length > 0) { out.mapVia = via + '.getAllHasHero'; return out; }
          }
        }
      } catch (e7) { warnSwallowed('42-mobcamp-peek-session/mobHeroIndexOf', e7); }
      return out;
    }

    function mobHeroOf(idx, heroId) {
      var s = String(heroId === null || heroId === undefined ? '' : heroId).trim();
      if (s === '' || s === '0') return { hero: null, via: 'empty-id' };
      if (idx && idx.map && hasOwnOf(idx.map, s)) return { hero: idx.map[s], via: idx.mapVia || '' };
      var sys = idx ? idx.system : null;
      if (!sys) return { hero: null, via: 'no-hero-system' };
      var n = topNumOf(s);
      if (n === null) return { hero: null, via: 'bad-id' };
      if (typeof sys.getHero === 'function') {
        try { var h1 = sys.getHero(n); if (h1) return { hero: h1, via: (idx.via || '') + '.getHero' }; } catch (e0) { }
        try { var h2 = sys.getHero(n, true); if (h2) return { hero: h2, via: (idx.via || '') + '.getHero(id,true)' }; } catch (e1) { }
      }
      if (typeof sys.getAllHeros === 'function') {
        try {
          var enumKey = null;
          try { enumKey = cfgEnumKeyTop(logicWinOf(), 'Hero'); } catch (e2) { enumKey = null; }
          var m = sys.getAllHeros(enumKey);
          var hit = null;
          if (isMapLike(m)) {
            m.forEach(function (arr) {
              if (hit) return;
              if (!Array.isArray(arr)) return;
              arr.forEach(function (h) { if (!hit && h && String(topNumOf(safeFieldOf(h, 'id'))) === s) hit = h; });
            });
          }
          if (hit) return { hero: hit, via: (idx.via || '') + '.getAllHeros' };
        } catch (e3) { warnSwallowed('42-mobcamp-peek-session/mobHeroOf', e3); }
      }
      return { hero: null, via: 'not-found' };
    }

    function mobArmyHeroHitsOf(heroIds) {
      var out = { checked: false, hits: 0, via: '', armies: null };
      var want = {};
      (heroIds || []).forEach(function (x) { var s = String(x).trim(); if (s !== '') want[s] = true; });
      if (Object.keys(want).length === 0) { out.via = 'no-hero-ids'; return out; }
      var ad = null, via = '';
      try {
        var expA = antiqueExportOf('MapArmyManager', protoPathHintsOf('MapArmyManager'));
        var iA = null;
        if (expA && expA.found && expA.value) {
          try { iA = expA.value.instance || expA.value.Instance || expA.value._instance || null; } catch (e0) { iA = null; }
        }
        if (iA) {
          var d0 = safeFieldOf(iA, 'armyDatas');
          if (d0 === undefined || d0 === null) d0 = safeFieldOf(iA, '_armyDatas');
          if (d0) { ad = d0; via = 'MapArmyManager.armyDatas'; }
        }
      } catch (e1) { warnSwallowed('42-mobcamp-peek-session/mobArmyHeroHitsOf', e1); }
      if (!ad) { out.via = 'no-army-datas'; return out; }
      var armies = 0, hits = 0;
      var scanOne = function (v) {
        armies++;
        var ids = null;
        var keys = ['heroes', 'heroIds', 'heroList', 'heroInfo'];
        for (var i = 0; i < keys.length && !ids; i++) {
          var cand = safeFieldOf(v, keys[i]);
          if (cand && (Array.isArray(cand) || isMapLike(cand) || typeof cand === 'object')) ids = cand;
        }
        if (!ids) return;
        var seen = {};
        var mark = function (raw) {
          var s = String(raw === null || raw === undefined ? '' : raw).trim();
          if (s === '' || s === '0' || seen[s]) return;
          seen[s] = true;
          if (want[s]) hits++;
        };
        try {
          if (Array.isArray(ids)) {
            ids.forEach(function (it) {
              if (it && typeof it === 'object') {
                var h = safeFieldOf(it, 'heroId');
                if (h === undefined || h === null) h = safeFieldOf(it, 'id');
                if (h === undefined || h === null) h = safeFieldOf(it, 'metaId');
                mark(h !== null && h !== undefined && typeof h === 'object' ? topNumOf(h) : h);
              } else mark(it);
            });
          } else if (isMapLike(ids)) {
            ids.forEach(function (v2, k2) { mark(topNumOf(k2) !== null ? topNumOf(k2) : k2); void v2; });
          } else {
            Object.keys(ids).forEach(function (k3) { mark(topNumOf(k3) !== null ? topNumOf(k3) : k3); });
          }
        } catch (e2) { warnSwallowed('42-mobcamp-peek-session/mobArmyHeroHitsOf', e2); }
      };
      try {
        if (isMapLike(ad)) ad.forEach(function (v) { scanOne(v); });
        else if (ad && typeof ad === 'object') Object.keys(ad).forEach(function (k) { scanOne(ad[k]); });
        out.checked = true;
        out.armies = armies;
        out.hits = hits;
        out.via = via + ':map-count';
      } catch (e3) { out.checked = false; out.via = 'scan-error'; }
      return out;
    }

    function mobPresetByKey(presets, key) {
      var k = String(key || '');
      for (var i = 0; i < presets.length; i++) {
        var p = presets[i];
        if (!p) continue;
        var pk = '';
        try { pk = (typeof SearchSession !== 'undefined' && SearchSession && SearchSession.rallyPresetKeyExport) ? String(SearchSession.rallyPresetKeyExport(p)) : String(p.presetKey || ''); } catch (e0) { pk = String(p.presetKey || ''); }
        if (pk === k) return p;
      }
      return null;
    }

    // 按 cfg.presetIds 勾选顺序构建「可用队伍批次」。
    // 勾选 2 队且两队英雄不冲突 → list 有 2 项，同批各发起一次攻击；只勾 1 队 → 1 项。
    // 返回对象同时保留旧 mobTeamCheckOf 的单队字段（picked / presetKey / ok / reason …）供状态行与日志沿用。
    function mobTeamBatchOf(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var rt = attackRt[k];
      var now = Date.now();
      if (rt.lastTeam && (now - rt.lastTeamAt) < ATTACK_TEAM_MEMO_MS) return rt.lastTeam;
      var pack = cfgOf(k);
      var cfg = pack.cfg;
      var out = {
        at: now, ok: false, reason: '',
        queueUsed: null, queueLimit: null, queueRemain: null, queueOk: null, queueVia: '', queueUsedVia: '',
        presetSelected: (cfg.presetIds || []).length, presetScanned: 0, presetAvailable: false,
        presetKey: '', presetIdx: '', presetHeroCount: 0,
        heroCount: 0, heroBusyCount: 0, heroMissingCount: 0, heroUnknownCount: 0, heroChecked: false, heroVia: '',
        armyHeroHits: null, armyHeroVia: '',
        soldierAvailable: 0, soldierSendTotal: 0, soldierSendTypes: 0, soldierVia: '', soldierPlanVia: '', soldierChannel: '',
        soldierCapacity: null, soldierCapacityVia: '', soldierCapacityParts: null, soldierCapacityErrors: [],
        picked: null,
        // 批次字段
        list: [], batch: [], batchReadyCount: 0, batchMax: 0, batchQueueRemain: null,
        batchKeys: [], batchSkipped: []
      };
      var q = mobArmyQueueOf();
      out.queueUsed = q.used; out.queueLimit = q.limit; out.queueOk = q.ok;
      out.queueVia = q.via; out.queueUsedVia = q.usedVia;
      out.queueRemain = q.remain;
      var presets = [];
      try {
        if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession.rallyCacheLoadExport === 'function') {
          var cache = SearchSession.rallyCacheLoadExport();
          presets = (cache && Array.isArray(cache.presets)) ? cache.presets : [];
        }
      } catch (e0) { presets = []; }
      var allowed = (cfg.presetIds || []).slice();
      var heroIdx = null;
      var anyBusy = 0, anyUnknown = 0, anySoldierEmpty = 0, anyNoHero = 0, anyArmyHit = 0, anyCapUnknown = 0;
      var usedPresetKeys = {}, usedHeroes = {};
      for (var i = 0; i < allowed.length; i++) {
        var key = String(allowed[i]);
        var preset = mobPresetByKey(presets, key);
        if (!preset) { anyNoHero++; out.batchSkipped.push({ presetKey: key, reason: 'preset-missing' }); continue; }
        out.presetScanned++;
        if (usedPresetKeys[key]) { out.batchSkipped.push({ presetKey: key, reason: 'preset-duplicate' }); continue; }
        var hids = [];
        (preset.heroIds || []).forEach(function (x) {
          var s = String(x === null || x === undefined ? '' : x).trim();
          if (s !== '' && s !== '0') hids.push(s);
        });
        if (hids.length === 0) { anyNoHero++; out.batchSkipped.push({ presetKey: key, reason: 'no-hero' }); continue; }
        // 同批内同一英雄不能被两支预设重复使用（否则第 2 队必然 hero-busy）
        var sharedHero = [];
        for (var sh = 0; sh < hids.length; sh++) {
          if (usedHeroes[hids[sh]]) sharedHero.push(hids[sh]);
        }
        if (sharedHero.length > 0) {
          out.batchSkipped.push({
            presetKey: key, reason: 'hero-shared',
            heroIdsMasked: sharedHero.slice(0, 4).map(function (x) { return maskIdOf(String(x)); })
          });
          continue;
        }
        // 最强队保留：其武将不参与流寇/营寨出征（无论自动还是人工）。
        // rallyStrongestHeroSetOf / protoCfgOf 定义在 SearchSession 闭包（51b / 50），只能走导出。
        try {
          var _strongSet = SearchSession._rallyStrongestHeroSetOf(SearchSession._protoCfgOf(null));
          var _hitStrong = hids.filter(function (x) { return _strongSet.ids[String(x)] === true; });
          if (_hitStrong.length > 0) {
            out.batchSkipped.push({
              presetKey: key, reason: 'strongest-hero-reserved', strongestPresetKey: _strongSet.key,
              heroIdsMasked: _hitStrong.slice(0, 4).map(function (x) { return maskIdOf(String(x)); })
            });
            continue;
          }
        } catch (eStrong) { warnSwallowed('42-mobcamp-peek-session/mobTeamBatchOf', eStrong); }
        if (!heroIdx) heroIdx = mobHeroIndexOf();
        var busy = 0, unknown = 0, missing = 0;
        var ah = null;
        for (var hh = 0; hh < hids.length; hh++) {
          var hv = mobHeroOf(heroIdx, hids[hh]);
          out.heroVia = out.heroVia || (hv.via || '');
          if (!hv.hero) { missing++; unknown++; continue; }
          var hs = topNumOf(safeFieldOf(hv.hero, 'heroStates'));
          var st = topNumOf(safeFieldOf(hv.hero, 'state'));
          if (hs === null) { unknown++; continue; }
          if (st !== null && st !== HERO_STATE_HAS) { busy++; continue; }
          if (hs !== 0) busy++;
        }
        out.heroChecked = out.heroChecked || (missing + busy + (hids.length - busy - missing - unknown) > 0) || unknown === 0;
        if (unknown > 0) {
          ah = mobArmyHeroHitsOf(hids);
          out.armyHeroVia = out.armyHeroVia || (ah.via || '');
          if (ah.checked) {
            out.armyHeroHits = ah.hits;
            if (ah.hits > 0) { busy += ah.hits; anyArmyHit++; }
          }
        }
        var plan = null;
        try {
          if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession.rallySoldierPlanExport === 'function') {
            plan = SearchSession.rallySoldierPlanExport(preset, null);
          }
        } catch (e1) { plan = null; }
        var sendTotal = plan ? (topNumOf(plan.sendTotal) || 0) : 0;
        out.soldierAvailable = (plan ? (topNumOf(plan.availTotal) || 0) : 0);
        out.soldierSendTotal = Math.max(out.soldierSendTotal, sendTotal);
        out.soldierSendTypes = plan && plan.sendMap ? Object.keys(plan.sendMap).length : 0;
        out.soldierVia = (plan && plan.availSource) ? String(plan.availSource) : (out.soldierVia || 'none');
        out.soldierPlanVia = (plan && plan.planVia) ? String(plan.planVia) : (out.soldierPlanVia || 'none');
        out.soldierChannel = (plan && plan.availMissing) ? ('availMissing:' + plan.availMissing) : (out.soldierChannel || '');
        if (plan) {
          if (out.soldierCapacity === null) {
            out.soldierCapacity = (plan.capacity === undefined) ? null : plan.capacity;
            out.soldierCapacityVia = String(plan.capacityVia || '');
            out.soldierCapacityParts = plan.capacityParts || null;
            out.soldierCapacityErrors = (plan.capacityErrors || []).slice(0, 8);
          }
          if (plan.capacityUnknown && hids.length > 0) anyCapUnknown++;
        }
        out.heroCount += hids.length;
        out.heroBusyCount += busy;
        out.heroMissingCount += missing;
        out.heroUnknownCount += unknown;
        out.presetHeroCount = out.presetHeroCount || hids.length;
        if (busy > 0) { anyBusy++; out.batchSkipped.push({ presetKey: key, reason: 'hero-busy', heroBusyCount: busy }); }
        else if (unknown > 0) { anyUnknown++; out.batchSkipped.push({ presetKey: key, reason: 'hero-state-unknown', heroUnknownCount: unknown }); }
        else if (sendTotal <= 0) { anySoldierEmpty++; out.batchSkipped.push({ presetKey: key, reason: 'soldiers-empty' }); }
        if (busy === 0 && unknown === 0 && sendTotal > 0) {
          var presetIdxStr = String(preset.groupId === undefined || preset.groupId === null ? '' : preset.groupId) + '|' +
            String(preset.presetId === undefined || preset.presetId === null ? '' : preset.presetId);
          usedPresetKeys[key] = true;
          for (var uh = 0; uh < hids.length; uh++) usedHeroes[hids[uh]] = key;
          var entry = {
            order: out.list.length,
            preset: preset, presetKey: key, presetIdx: presetIdxStr,
            heroIds: hids.slice(), plan: plan, sendTotal: sendTotal,
            heroCount: hids.length, heroBusyCount: busy, heroMissingCount: missing, heroUnknownCount: unknown,
            armyHeroHits: (ah && ah.checked) ? ah.hits : null,
            soldierAvailable: plan ? (topNumOf(plan.availTotal) || 0) : 0
          };
          out.list.push(entry);
          if (!out.picked) {
            out.picked = entry;
            out.presetKey = key;
            out.presetIdx = presetIdxStr;
            out.presetAvailable = true;
          }
        }
      }
      out.batch = out.list;
      out.batchReadyCount = out.list.length;
      out.batchKeys = out.list.map(function (e) { return e.presetKey; });
      out.batchQueueRemain = (out.queueUsed !== null && out.queueLimit !== null)
        ? Math.max(0, out.queueLimit - out.queueUsed) : null;
      out.batchMax = (out.batchQueueRemain === null) ? 0 : Math.min(out.batchReadyCount, out.batchQueueRemain);
      if (out.batchSkipped.length > 12) out.batchSkipped = out.batchSkipped.slice(0, 12);
      if (out.picked && out.queueOk === true) { out.ok = true; out.reason = ''; }
      else if (allowed.length === 0) out.reason = 'no-preset-selected';
      else if (presets.length === 0) out.reason = 'preset-cache-empty';
      else if (out.queueOk === false) out.reason = 'march-queue-full';
      else if (out.queueOk === null) out.reason = 'march-queue-unknown';
      else if (out.picked) out.reason = 'team-unavailable';
      else if (anyBusy > 0) out.reason = 'hero-busy';
      else if (anyUnknown > 0) out.reason = 'hero-state-unknown';
      else if (anyCapUnknown > 0) out.reason = 'soldier-capacity-unknown';
      else if (anySoldierEmpty > 0) out.reason = 'soldiers-empty';
      else if (anyNoHero > 0) out.reason = 'no-preset-available';
      else out.reason = 'no-preset-available';
      rt.lastTeam = out;
      rt.lastTeamAt = now;
      return out;
    }

    // 兼容旧调用点：单队口径字段都在 mobTeamBatchOf 的返回对象里（picked=list[0]）。
    function mobTeamCheckOf(kind) {
      return mobTeamBatchOf(kind);
    }

    // 发送前目标存活校验（网格优先；网格读不到时退回 campPeek 快照）。
    // 也把候选新鲜度算出来：stale=true 表示这次搜索结果已经太久，不能直接发兵。
    function mobPreSendVerifyOf(kind, cand) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var now = Date.now();
      var out = mobTargetVerifyOf(k, cand);
      out.kind = k;
      out.fresh = null;
      out.stale = false;
      out.foundAgeMs = null;
      out.freshMs = CANDIDATE_FRESH_MS;
      out.evidence = '';
      var row = cand && cand.row ? cand.row : null;
      if (!out.key && row) out.key = String(attackKeyOf(row) || '');
      if (!out.available && k === 'camp' && out.key) {
        var snap = null;
        try {
          var c = campPeekCacheGet(out.key);
          if (c && c.state === 'ready' && c.snapshot && c.snapshot.metaId) snap = c.snapshot;
        } catch (e0) { snap = null; }
        if (snap) {
          out.available = true;
          out.exists = true;
          out.via = 'camp-peek-snapshot';
          out.evidence = 'camp-peek';
          out.metaIdMask = snap.metaIdMask || '';
        }
      }
      if (row) {
        var fa = topNumOf(row.foundAt);
        if (fa === null) fa = topNumOf(row.at);
        if (fa !== null && fa > 0) {
          out.foundAgeMs = Math.max(0, now - fa);
          out.fresh = out.foundAgeMs <= CANDIDATE_FRESH_MS;
          out.stale = !out.fresh;
        }
      }
      if (out.available && out.via === 'grid-node') out.evidence = 'grid';
      if (!out.via) out.via = 'none';
      return out;
    }

