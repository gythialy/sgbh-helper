# sgbh-helper

三国冰河时代网页版的辅助 userscript 与 Electron 桌面封装。仅供学习交流，与游戏官方无关；使用自动化脚本可能违反游戏规则，风险自负。

## 特性

- **总览聚合**：当前数据（登录 / 集结预设 / 宝藏 / 地图登记 / 网络延时压缩行）、集结监控、地图查找、「自动执行」合并卡（流寇 / 山贼营寨 / 召唤集结 / 一键采集，明细折叠）。
- **马车与宝藏**：传奇马车按真实 ID 去重；被掠夺满上限与无坐标马车置灰排末尾；宝藏帮助 / 劫掠、盟友分享与本地缓存管理。
- **桌面客户端**：Electron 独立窗口（macOS arm64 / Windows x64 / Linux x64），内嵌注入脚本，机检保证脚本逐字节一致。

## License

[CC BY-NC 4.0（禁止商业使用）](https://github.com/gythialy/sgbh-helper/blob/main/LICENSE)。应用图标为本仓库原创绘制，未使用游戏官方美术资源。

## 文档

- [docs/development.md](https://github.com/gythialy/sgbh-helper/blob/main/docs/development.md)
- [docs/feature-spec.md](https://github.com/gythialy/sgbh-helper/blob/main/docs/feature-spec.md)
- [docs/faq.md](https://github.com/gythialy/sgbh-helper/blob/main/docs/faq.md)

## 开发

```bash
npm install
npm run gate          # 拼装压缩 + 检查 + lint + 全量测试
npm run gate:release  # 桌面打包与机检
```

仓库不包含游戏反编译产物；游戏行为规则的实现依据以代码注释中的官方模块/函数字段为准。
