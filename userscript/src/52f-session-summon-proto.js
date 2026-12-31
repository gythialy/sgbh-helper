    // =====================================================================
    // 「自动召唤孙策/华佗 + 自动集结」协议面（七擒孟获 / SEVEN_CAPTURE）
    //   ① CgSummonSevenCapture(7211) { itemMetaId } → 回包 GcSummonSevenCapture(7212) { x, y }
    //   ② CgArmySetout(411) setoutType=RALLY_SEVEN_CAPTURE(90) / nodeType=SEVEN_CATCH_MH(32) /
    //      timeMetaId='-1'（官方 UI 的 massConfigId=-1）
    // 全链路只发这两个包，且都走游戏自身的消息发送接口（MsgMgr.sendMsg 或官方
    // SevenCaptureMenghuoProxy.Ins.requireSummonSevenCapture），不挂钩 WebSocket / Socket.IO。
    //
    // 合规口径（PD-15）：CgSummonSevenCapture 不在 AntiqueProto 的待放开清单里；
    // 它的发送前提是「用户手动点总览页那张『召唤集结（孙策/华佗）』卡上的『开始』按钮」→
    // 人工启动的独立运行态（SummonRally.session），因此 sendEnabled 由运行态判定，
    // 不设独立开关、也不加配置项。
    // =====================================================================
    var SUMMON_PROTO_LIST = ['CgSummonSevenCapture'];

    // 发送使能 = 「总览页那张卡上的『开始』点了、且还在跑」（独立运行态 SummonRally.session），
    // 再加未锁定 + 页面可见。没有独立开关、也不依赖 rally / 地图查找会话（PD-15）。
    function summonSendEnabledNow() {
      try {
        if (!summonRallyIsRunning()) return false;
        if (runtime.locked) return false;
        if (document.hidden) return false;
        return true;
      } catch (e) { return false; }
    }

    // 协议号：cc.MsgType → MsgType 模块导出 → sg.MsgType，读不到返回 null（不硬编码 7211 / 411）
    function summonProtoMsgTypeOf(name) {
      var n = String(name || '');
      if (n === '') return null;
      var win = logicWinOf();
      var v = null;
      try {
        var cc = win && win.cc ? win.cc : null;
        if (cc && cc.MsgType && cc.MsgType[n] !== undefined && cc.MsgType[n] !== null) v = protoNum(cc.MsgType[n]);
      } catch (e0) { v = null; }
      if (v === null) {
        try {
          var ex = protoExport(win, 'MsgType');
          if (ex && ex.found && ex.value && ex.value[n] !== undefined && ex.value[n] !== null) v = protoNum(ex.value[n]);
        } catch (e1) { v = null; }
      }
      if (v === null) {
        try {
          var sg = protoSg();
          if (sg && sg.MsgType && sg.MsgType[n] !== undefined && sg.MsgType[n] !== null) v = protoNum(sg.MsgType[n]);
        } catch (e2) { v = null; }
      }
      return v;
    }

    // 召唤道具：自建 CgSummonSevenCapture 包（与 protoLvbuLaunchMaybe 同构，发包字段可核对），
    // 结构体/协议号缺失时退回官方代理方法 requireSummonSevenCapture(itemMetaId)。
    // 两条路都不碰 WebSocket，返回 { sent, via, msgType, error }。
    function summonSendSummonPkt(itemMetaId) {
      var out = { sent: false, via: '', msgType: null, error: '' };
      // 官方 CgSummonSevenCapture.itemMetaId 是 string（thrift writeString；传数字会抛
      // "writeString called without a string/Buffer argument"），必须保留字符串原样。
      var arg = String(itemMetaId === null || itemMetaId === undefined ? '' : itemMetaId).trim();
      if (arg === '') { out.error = 'no-item-meta-id'; return out; }
      var msgType = summonProtoMsgTypeOf('CgSummonSevenCapture');
      if (msgType !== null) out.msgType = msgType;
      var mm = null;
      try { mm = protoMsgMgr(); } catch (e0) { mm = null; }
      var sg = null;
      try { sg = protoSg(); } catch (e1) { sg = null; }
      var pkt = null;
      try { pkt = (sg && sg.CgSummonSevenCapture) ? new sg.CgSummonSevenCapture() : null; } catch (e2) { pkt = null; }
      if (pkt && msgType !== null && mm && typeof mm.sendMsg === 'function') {
        try {
          pkt.itemMetaId = arg;
          mm.sendMsg(pkt, msgType);
          out.sent = true;
          out.via = 'MsgMgr.sendMsg(CgSummonSevenCapture)';
          return out;
        } catch (e3) { out.error = truncText(errMsgOf(e3), 80); }
      }
      var win = logicWinOf();
      var px = sevenCaptureProxyTop(win);
      if (px && px.proxy) {
        try {
          px.proxy.requireSummonSevenCapture(arg);
          out.sent = true;
          out.via = px.via + '.requireSummonSevenCapture';
          out.error = '';
          return out;
        } catch (e4) { out.error = truncText(errMsgOf(e4), 80); }
      }
      if (out.error === '') {
        out.error = pkt ? (msgType === null ? 'no-msg-type' : 'no-msg-mgr') : 'no-sg-class';
      }
      return out;
    }

    var SummonProto = {
      PROTO_PENDING: {
        // 登记在清单里，但放开条件不是「用户勾选开关」而是「总览页那张卡上人工点『开始』」（PD-15）。
        list: SUMMON_PROTO_LIST.slice(),
        note: 'CgSummonSevenCapture 由总览页召唤集结卡触发；sendEnabled 运行态判定',
        get sendEnabled() { return summonSendEnabledNow(); }
      },
      sendEnabledNow: summonSendEnabledNow,
      msgTypeOf: summonProtoMsgTypeOf,
      sendSummon: summonSendSummonPkt
    };
