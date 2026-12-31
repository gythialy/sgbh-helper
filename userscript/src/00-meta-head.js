// ==UserScript==
// @name         sgbh-helper
// @namespace    https://www.wanyiwan.top/
// @license      CC BY-NC 4.0
// @version      1.0.11
// @icon         data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAMAAABg3Am1AAAASFBMVEUPFyoAAADx9fkzQVUSGi0QGCsyQFQzQVUzQVUsOU0SGi7i5+s6QlLp7PEQGCoAAAAuO08xQ1UhLD8zQVUrOEwzQVYzQVU1Q1ffae9KAAAAGHRSTlP/AP///////PP///////8B/zn/9v+S9TVS2Hi4AAABsUlEQVR42p2Wi66DIAyGmRUvgBc6sO//pgcRHTjd1tNkyQL9+NuOtYjHhU1E1hJNV3vivEDWdwtEWzpv6QtAvoPCOk8fAPLBpXGIqpayVoiuCQve3gDkW4Aea5FZjT1Am6u8AArB9Eq8mQpIR++AfUKDUlzYiA087Rmw7eXxSWSG1pZA8He3/iEVdxAbQE9wUnww6eBJLyDk2yvx0UJUW+YR8NCc/eVZUDXgd4BawNO20dqclhBaSoCHfixPM7qqtClVxz5KBIAAyq06uK+m65MEUASCQHG8MlUyo4qTooRYS5RnYAZtdgWjB1NIhEKJh4XmkHZaD9Ex+VfVoLU7Qm3ABsDDsSK2oweFARtQDZvQse1CTOKRR5RiMesXLVIuOo/pIaYlA3BIPnr7RD3MgUkURT3qk9srbxUKuwKvcs9XwFwCFkDmV8IY1LurRmPyKyIBLB9gh8ROeuqYZWX/cPyrwb587OvN/gNx/qL2f01g7ZO8NsNuZGuhZlarZDfjL+Phot1HYuYMlDSyxruRtdiboYi/D0X+2L0f7PTh6WB5T4f9cZKg7ofHyU7F58/l1h9KqiDAq9jP5AAAAABJRU5ErkJggg==
// @description  SGBH helper: wheel routing, key bindings, identity gate, manual-session map search and read-only treasure probes for wanyiwan.top/game/sgbhsd.
// @match        https://www.wanyiwan.top/game/*
// @noframes
// @run-at       document-start
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @downloadURL  https://github.com/gythialy/sgbh-helper/releases/latest/download/sgbh-helper.user.js
// ==/UserScript==
//
// 说明（当前边界）:
// - 单文件 Tampermonkey 脚本，只在页面顶层窗口运行；同源子框架由 FrameDiscovery 递归发现。
// - 宝藏走 AntiqueData；自动只发 CgAntiquePitReward/Help/Rob，Dig/Upgrade/Summon 为 PROTO_PENDING。
// - 自动行为仅限人工启动的会话：协议加入、普通集结自动加入、流寇/营寨出击、藏宝图领取/帮助/抢劫、召唤集结；不 hook WebSocket/Socket.IO 发送。
// - 定位失败只记日志不点击；GM_* 缺失时降级 localStorage；cc 不存在时静默等待；可参与队伍数只读系统行军队列上限。
// - 源码是 userscript/src/ 下的同名闭包分片（按文件名顺序），由 node userscript/build.mjs 拼成本文件；不要手改本文件。

(function () {
  'use strict';

// @updateURL    https://github.com/gythialy/sgbh-helper/releases/latest/download/sgbh-helper.user.js
