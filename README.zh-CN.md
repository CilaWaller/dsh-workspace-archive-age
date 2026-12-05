# dsh-workspace-archive-age

DeepSeek Harness 工作区对话的一键归档 / 恢复插件，**闲置归档阈值全局可配**。

DSH 内置的归档是逐条操作，并且会拒绝归档仍有运行中工作的会话（轮次、子代理、后台任务、活动日程）。本插件补上缺失的批量能力，并以工作区为范围：

- **一次设定阈值**：会话闲置多久之后可被一键归档——预置 1 / 7 / 30 天，或自定义（按小时或天数，1 小时 ~ 1 年）；
- **选一个工作区**，逐条看出哪些对话可归档（闲置超过阈值且未在运行）、哪些已归档——每条附闲置时长；
- **一键归档**全部符合条件的对话，或**一键恢复**该工作区名下的全部已归档对话。

归档始终可逆，且不删除任何数据：调用内置的工作区归档/恢复接口，会话日志、工作区归属与手动排序都不变，恢复后对话回到原位置。

归档走的是 UI 层的归档入口，因此若被归档的会话正是你当前正在查看的那一个，主视图会随之切走——不会出现「停留在一个已归档、无法打开的会话」的状态。

## 安装

需要带 Web GUI 的 DeepSeek Harness。

```bash
dsh plugin add github:CilaWaller/dsh-workspace-archive-age
```

离线安装：仓库自带 `INSTALL-Windows.ps1`，无需网络即可装入任意本地 profile。它会**先彻底清除历史版本的全部残留**——profile 依赖与 bundle 条目（含曾用名 `@local/workspace-archive`）、`.profile-src` 拷贝、`node_modules` 链接与 `.pnpm` 虚拟目录——然后再复制、注册、安装，升级绝不会解析到旧代码。详见 `INSTALL.md`。

## 使用

1. 安装后**重启 DSH**（Host 半边要在新进程加载）。
2. 打开 **设置 → 工作区归档**，位于设置导航后部。
3. **归档时间外推**——预置 1 / 7 / 30 天，或自定义（按小时或天数，1 小时 ~ 1 年）。保存。阈值存在你自己的 profile 配置里，重启、换浏览器、换设备都在。
4. 选好工作区，看完两个清单，点 **一键归档** / **一键恢复**。批量进行时按钮显示 `已完成 / 总数`；结果——成功多少条、逐条失败原因——显示在按钮下方。

阈值以小时为单位，面板打开期间每分钟重算一次：跨过阈值的会话会自己进入「可归档」清单，不需要关闭再打开设置。

## 什么会被归档

只有同时满足以下全部条件的对话才会入选：

- 属于所选工作区，且尚未归档；
- 最后活跃时间早于阈值；
- 没有运行中的工作——Host 会独立校验并以 `workspace/session-active` 拒绝，所以在列表生成到你点击之间开始运行的对话会被跳过并报告，而不会被归档；
- 既不是「新会话」占位行，也不是子代理对话。

忙碌中、阈值内活跃、已归档的对话都不在清单里。

## 文件

| 文件 | 作用 |
|---|---|
| `index.js` | Host 半边：`workspaceArchiveSettings` 服务与 configEditor 写入路径 |
| `methods.js` | Host 与 Client 共享的 Remote 方法表，保证声明必有实现 |
| `typert.host.js` | 由 `methods.js` 生成的 Typert 清单 |
| `client.js` | 浏览器半边：设置分区、阈值编辑器与两个一键操作 |
| `cordis.patch.yml` | bundle 补丁：插件行与配置默认值 |
| `locale/*.json` | 英文与简体中文文案，以及插件展示元数据 |
| `docs/DETAIL.md` | Plugin Manager 渲染的详情文档 |
| `icon.svg` / `assets/icon-180.png` | Plugin Manager 图标与商店位图 |
| `INSTALL-Windows.ps1` / `INSTALL.md` | 离线安装器，带彻底清除旧版本残留 |
| `RELEASE.ps1` | 维护者工具：打包、投放到目录、校验副本 |
| `test/audit.cjs` | 源码契约检查（`npm test`） |

## 测试

```bash
npm test
```

`test/audit.cjs` 是源码契约检查，不是单元测试：它断言源码仍然说了行为所依赖的内容——每个 `ctx.<属性>` 读取都在 `inject` 里声明、每个 Remote 方法都在方法表中且被客户端挂载、由宿主实现、两份词典键集合一致、没有臆造主题 token、包身份在模块 id / 描述符 package / Typert package / patch 行之间保持一致。

`ctx` 检查源于一个真实缺陷：客户端读了 `ctx.remote` 却没在 inject 里声明 `remote`，bundle 在 `apply()` 就抛 `cannot get property "remote" without inject`——而其它所有检查都是绿的。不遍历源码抓不住它。

## Remote 接口

一个命名空间 `workspaceArchive`，一次挂载完成：

| 方法 | 参数 | 返回 |
|---|---|---|
| `getThreshold` | — | `{ hours }` |
| `setThreshold` | `hours` | 新阈值 |

每次写入都做范围校验（1–8760 小时），并走 DSH 的 configEditor；被拒绝时会报告，而不会声称已保存。

## 说明

- **刻意不声明 schemastery `Config`**：本地目录安装的 bundle 无法解析 `@deepseek-ai/schemastery`，激活期 import 会直接失败。默认值改由 `cordis.patch.yml` 声明、由 `index.js` 校验。
- 因为没有字段声明 `.volatile()`，保存阈值会重启本插件，让 `apply` 重建状态。浏览器只会看到被拒绝的请求或全新的阈值。

## 许可

MIT。