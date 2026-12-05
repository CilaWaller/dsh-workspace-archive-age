# dsh-workspace-archive-age

DeepSeek Harness 工作区对话的一键归档 / 恢复插件，**闲置归档阈值按工作区分别设定**：一个共享默认值，加上每个工作区各自的覆盖值。

DSH 内置的归档是逐条操作，并且会拒绝归档仍有运行中工作的会话（轮次、子代理、后台任务、活动日程）。本插件补上缺失的批量能力，并以工作区为范围：

- **选一个工作区**，逐条看出哪些对话可归档（闲置超过该工作区的生效阈值且未在运行）、哪些已归档、哪些不碰——每条附闲置时长；
- **一键归档**全部符合条件的对话，或**一键恢复**该工作区名下的全部已归档对话；
- **阈值按工作区分别设定**：未单独设定的工作区用默认值，每个工作区也可有自己的阈值，最小 1 小时、最大 1 年。

归档始终可逆，且不删除任何数据：调用内置的 `workspaceController.archiveSession` / `unarchiveSession`，会话日志、工作区归属与手动排序都不变，恢复后对话回到原位置。

## 安装

需要带 Web GUI 的 DeepSeek Harness。

```bash
dsh plugin add github:CilaWaller/dsh-workspace-archive-age
```

本地克隆安装：把本目录放到任意位置，用 **Plugins > Add plugin** 指向该文件夹。

## 使用

1. 安装后**重启 DSH**（Host 半边要在新进程加载）。
2. 打开 **设置 → 工作区归档**，位于设置导航后部。
3. **默认阈值**——未被单独设定的工作区都用它。预置 1 / 7 / 30 天，或自定义（按小时或天数，1 小时 ~ 1 年）。保存。
4. **「该工作区」的阈值**——下方下拉框选中的工作区可以有自己的阈值；该行会说明它当前是跟随默认还是已单独设定。**恢复使用默认**清除覆盖值。
5. 选好工作区，看完两个清单，点 **一键归档** / **一键恢复**。结果——成功多少条、逐条失败原因——显示在按钮下方。

两个阈值都存在你自己的 profile 配置里，重启、换浏览器、换设备都在。

## 什么会被归档

只有同时满足以下全部条件的对话才会入选：

- 属于所选工作区，且尚未归档；
- 最后活跃时间早于该工作区的生效阈值；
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

## Remote 接口

一个命名空间 `workspaceArchive`，一次挂载完成：

| 方法 | 参数 | 返回 |
|---|---|---|
| `getPolicy` | — | `{ defaultHours, byWorkspace }` |
| `setDefault` | `hours` | 新策略 |
| `setWorkspace` | `workspaceId`, `hours`（≤ 0 表示清除） | 新策略 |

每次写入都做范围校验（1–8760 小时），并走 DSH 的 configEditor；被拒绝时会报告，而不会声称已保存。

## 说明

- **刻意不声明 schemastery `Config`**：本地目录安装的 bundle 无法解析 `@deepseek-ai/schemastery`，激活期 import 会直接失败。默认值改由 `cordis.patch.yml` 声明、由 `index.js` 校验。
- 因为没有字段声明 `.volatile()`，保存阈值会重启本插件，让 `apply` 重建状态。浏览器只会看到被拒绝的请求或全新的策略。

## 许可

MIT。