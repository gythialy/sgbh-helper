# sgbh-helper 开发指南

- 本仓库是三国冰河时代网页版的辅助 userscript 与 Electron 桌面封装；只读查询与手动会话内自动化，不 hook WebSocket / Socket.IO 发送。
- 游戏行为规则类改动必须在代码注释或 PR 描述中写明官方依据（模块 · 类/函数 · 字段名）；日志只作验证不作规则来源。未确认项保留未知/null。
- Int64 字符串读入统一走 idTextOf，传协议参数走 int64ArgOfTop；不得把十进制字符串直接传给 Int64 构造器。
- 日常验证：`npm run gate`（验证以 tests/run-all.mjs 汇总为准，不单跑单套件避免刷屏）；发布前 `npm run gate:release`。
- 不手改生成文件：只改 `userscript/src/*.js` 后重建；分发件 gzip ≤ 307200 B，超限先精简非断言日志文案而不是调大上限。
- 提交/PR 用英文 diff 风格（标题 ≤72 字符、正文条目化）；不擅自改仓库设置、不发 tag。
- 严禁提交反编译代码原文、密钥、token、账号凭据。
