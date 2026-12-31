    function campPeekOfficialJumpRestore(gx, gy, onReject) {
      var ok = false;
      try { ok = mapJumpToGridTop(gx, gy); } catch (e0) { ok = false; }
      if (!ok) return false;
      try {
        var pr = (typeof mapJumpLastPromiseTop === 'function') ? mapJumpLastPromiseTop() : null;
        if (pr && typeof pr.then === 'function') {
          pr.then(null, function (eRej) {
            try {
              Logger.warn(TAGS.campPeekRestore, 'official jump restore rejected', {
                gridX: gx, gridY: gy,
                err: truncText(errMsgOf(eRej), 80),
                cameraMoved: true, cameraRestored: false
              });
            } catch (eL) { warnSwallowed('41b-mobcamp-camp-peek-camera/campPeekOfficialJumpRestore', eL); }
            if (typeof onReject === 'function') { try { onReject(eRej); } catch (eCb) { } }
          });
        }
      } catch (e1) { warnSwallowed('41b-mobcamp-camp-peek-camera/campPeekOfficialJumpRestore', e1); }
      return true;
    }

    function campPeekRestoreCamera(origin, candidateKey, smooth) {
      var out = {
        restored: false, via: 'none', restoreVia: 'none', err: '', current: null,
        focusCleared: false, fallbackGridJump: false, ground: null, currentGround: null,
        delta: null, restoreOffTarget: false, backupRestore: false, ortho: null
      };
      var o = origin || {};
      if (o.x === null || o.x === undefined) { out.err = 'no-origin'; out.current = campPeekCurrentPosOf(); return out; }
      var cam = campPeekCameraOf();
      var inst = cam.inst;
      if (!inst) { out.err = 'no-camera-manager'; out.current = campPeekCurrentPosOf(); return out; }
      var ground = null;
      if (o.ground && typeof o.ground.x === 'number' && isFinite(o.ground.x)) {
        ground = {
          x: o.ground.x,
          y: (typeof o.ground.y === 'number' && isFinite(o.ground.y)) ? o.ground.y : 0,
          z: (typeof o.ground.z === 'number' && isFinite(o.ground.z)) ? o.ground.z : 0
        };
      }
      out.ground = ground ? { x: ground.x, y: ground.y, z: ground.z } : null;
      var ortho = (typeof o.ortho === 'number' && isFinite(o.ortho) && o.ortho > 0) ? o.ortho : CAMP_PEEK_ORTHO_FALLBACK;
      try { mapJumpIntentMark(); } catch (eMk) { }
      var hasGrid = (typeof o.gridX === 'number' && isFinite(o.gridX));
      function groundRestore() {
        if (out.restored) return false;
        var wpos = ground
          ? { x: ground.x, y: ground.y, z: ground.z }
          : { x: o.x, y: (typeof o.y === 'number' ? o.y : 0), z: (typeof o.z === 'number' ? o.z : 0) };
        if (typeof inst.cameraMoveToPos === 'function') {
          try {
            inst.cameraMoveToPos(wpos, !smooth, ortho, smooth ? 1.2 : CAMP_PEEK_RESTORE_DURATION_GROUND, null, CAMP_PEEK_RESTORE_CURVE);
            out.restored = true;
            out.via = ground ? 'cameraMoveToPos-ground' : 'cameraMoveToPos-origin-fallback';
            out.restoreVia = out.via;
            return true;
          } catch (e1) {
            out.err = (out.err ? out.err + ';' : '') + truncText(errMsgOf(e1), 80);
          }
        }
        // 不做 onlyMoveCameraToPosImmediately 瞬时兜底（瞬时移动=瞬移）；cameraMoveToPos 失败就留 err。
        return false;
      }
      var sweepRestore = /^sweep:/.test(String(candidateKey || ''));
      if (hasGrid && !sweepRestore) {
        try {
          var jok = campPeekOfficialJumpRestore(o.gridX, o.gridY, function () {
            out.restored = false;
            out.via = 'none';
            out.restoreVia = 'none';
            out.fallbackGridJump = false;
            groundRestore();
            out.current = campPeekCurrentPosOf();
            out.currentGround = (out.current && out.current.ground) ? out.current.ground : null;
            var dR = campPeekGroundDeltaOf(out.ground, out.currentGround);
            if (dR) out.delta = dR;
            out.restoreOffTarget = !!(dR && dR.distance > CAMP_PEEK_RESTORE_OFF_TARGET);
            try {
              Logger.info(TAGS.campPeekRestore, 'camp peek ground fallback', {
                candidateKey: String(candidateKey || ''), restored: !!out.restored,
                restoreVia: out.restoreVia || out.via || '', err: out.err || '',
                ground: out.ground || null, currentGround: out.currentGround || null, delta: out.delta || null,
                restoreOffTarget: !!out.restoreOffTarget, cameraMoved: true, cameraRestored: !!out.restored
              });
            } catch (eL2) { warnSwallowed('41b-mobcamp-camp-peek-camera/groundRestore', eL2); }
            try { notifyPanel(); } catch (eNp) { }
          });
          if (jok) { out.restored = true; out.fallbackGridJump = true; out.via = 'official-jump'; out.restoreVia = 'official-jump'; }
        } catch (e3) {
          out.err = (out.err ? out.err + ';' : '') + truncText(errMsgOf(e3), 80);
        }
      }
      if (!out.restored) groundRestore();
      try {
        if (typeof inst.setFocusGrid === 'function') { inst.setFocusGrid(null); out.focusCleared = true; }
      } catch (e4) { }
      out.current = campPeekCurrentPosOf();
      out.currentGround = (out.current && out.current.ground) ? out.current.ground : null;
      var d0 = campPeekGroundDeltaOf(out.ground, out.currentGround);
      out.delta = d0;
      out.restoreOffTarget = !!(d0 && d0.distance > CAMP_PEEK_RESTORE_OFF_TARGET);
      function backupOnceNow() {
        try {
          Logger.warn(TAGS.campPeekRestore, 'camera restore off target (backup restore once)', {
            candidateKey: String(candidateKey || ''), restoreVia: out.restoreVia || out.via || '', delta: out.delta, cameraMoved: true
          });
        } catch (eWarn) { warnSwallowed('41b-mobcamp-camp-peek-camera/campPeekRestoreCamera', eWarn); }
        out.backupRestore = true;
        var usedOfficial = (out.restoreVia === 'official-jump');
        out.restored = false;
        out.via = 'none';
        var backupOk = false;
        if (usedOfficial) {
          backupOk = groundRestore();
        } else if (hasGrid) {
          try {
            backupOk = campPeekOfficialJumpRestore(o.gridX, o.gridY, null);
            if (backupOk) { out.restored = true; out.via = 'official-jump'; out.restoreVia = 'official-jump'; }
          } catch (e5) { backupOk = false; }
        }
        if (!backupOk && !out.restored) {
          out.err = (out.err ? out.err + ';' : '') + 'backup-restore-failed';
        }
        out.current = campPeekCurrentPosOf();
        out.currentGround = (out.current && out.current.ground) ? out.current.ground : null;
        var d1 = campPeekGroundDeltaOf(out.ground, out.currentGround);
        if (d1) out.delta = d1;
        out.restoreOffTarget = !!(d1 && d1.distance > CAMP_PEEK_RESTORE_OFF_TARGET);
      }
      // 官方跳转是 0.2s 动画：刚返回时采样必然还在途中，判 off-target 会每次都立刻补跳（双跳）。
      // 官方跳转本身失败（promise reject）已有 onReject → groundRestore 兜底，官方恢复路径不再补跳。
      if (out.restoreOffTarget && !sweepRestore && out.restoreVia !== 'official-jump') backupOnceNow();
      out.candidateKey = candidateKey || '';
      return out;
    }

