<p align="center">
  <img src="https://cdn.jsdelivr.net/gh/shengxinjing/static/deskcamo/logo-512.png" width="120" height="120" alt="DeskCamo Logo" />
</p>

<h1 align="center">DeskCamo · 工位迷彩服</h1>

<p align="center">
  <strong>刷屏像写代码，摸鱼像做报表。</strong>
  <br />
  <sub>100% 免费开源（MIT）、零后端、零接口调用的 Chrome MV3 插件，把信息流原地切换为深色 IDE 代码编辑风或云端电子表格风。</sub>
</p>

<p align="center">
  <a href="./README.md">English</a> | <strong>简体中文</strong>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/deskcamo-code-sheet-readi/jickejldeicnbaipmgmcdagbdcindpgn"><img src="https://img.shields.io/badge/Chrome%20Web%20Store-一键安装-10b981.svg" alt="Chrome 应用商店安装" /></a>
  <img src="https://img.shields.io/badge/License-MIT-22c55e.svg" alt="License: MIT" />
  <img src="https://img.shields.io/badge/Manifest-V3-38bdf8.svg" alt="Chrome Manifest V3" />
  <img src="https://img.shields.io/badge/Backend-Zero%20API-0f172a.svg" alt="Zero API" />
  <img src="https://img.shields.io/badge/Stack-WXT%20%2B%20React%2019%20%2B%20TS-6366f1.svg" alt="WXT React TypeScript" />
</p>

---

## 为什么做 DeskCamo？

开放办公区里，满屏大图的信息流太显眼，随手切屏又打断阅读节奏。DeskCamo（工位迷彩服）在浏览器本地把信息流原地重排成你本来就很熟悉的代码编辑器或电子表格工作台：**零后端服务器、零私有接口调用、零埋点统计、永久免费开源**。

## 核心特性

- **Dark IDE 代码风皮肤**
  - 将帖子正文重排为带行号与缩进的代码注释和结构化块，支持一键切换 `TypeScript` / `Python` / `Go` / `JSON` 4 套代码模板。
  - 将站点分类与列表映射为左侧 Explorer 文件树和顶部 Editor Tabs（支持 `Alt + 1..9` 切换）。
  - 将回复与帖子详情整理进底部可折叠的 `TERMINAL` 日志面板。
- **Cloud Sheet 云表格风皮肤**
  - 将信息流重排为高密度电子表格行，配有顶部 `fx` 公式栏、右侧详情抽屉、紧凑/宽松行高切换及底部 Sheet 标签栏。
  - 支持 `j / k`、`↑ / ↓`、`Space`、`1-9` 纯键盘高速浏览，以及本地关键词筛选与收藏标记。
- **三重屏幕隐私护盾**
  - **媒体默认折叠 + `Shift` 微窥**：图片默认折叠为单行注释提示，视频默认静音暂停；按住 `Shift` 悬停弹出 `160px` 灰阶迷你预览图，松手即消。
  - **真工作态老板键（`Alt+V` 或双击 `Esc`）**：瞬间切回全屏拟真工作台（内置 TypeScript 工具源码或季度指标表格，支持粘贴本地脱敏模板）。
  - **标签页动态伪装**：自动替换网页 `Title` 与 `Favicon` 为中性工作台标题和极简 SVG 图标，持续防御 SPA 路由改写，停用时干净还原。
- **零接口双模式架构**
  - **Mode B（`dom-observer-overlay`，覆盖知乎 `zhihu.com`、`x.com`、Reddit `reddit.com`、V2EX `v2ex.com`、雪球 `xueqiu.com`、币安广场 `binance.com/square` 与微博热搜 `weibo.com / s.weibo.com`）**：通过节流 `MutationObserver` 提取已渲染 DOM 到隔离 Shadow DOM 引擎渲染 Dark IDE 与 Cloud Sheet（兼顾虚拟滚动定位稳定性与复杂站点的样式零冲突），同步底层滚动加载分页，并将 Tab、点赞、收藏、展开/收起与评论点击直接转发给原生节点。
  - **Mode A（`css-skin`，规划中的轻量静态站点：Hacker News / LINUX DO）**：作用域 CSS 换皮 + Shadow DOM 工作台外框，保留轻量静态页面原生交互。
- **100% 免费开源**
  - 无账号、无付费墙、无弹窗打扰，仅在底部状态栏保留极克制的开源关注入口。

## 安装方式

### 方式一：Chrome 应用商店一键安装（推荐）

1. 打开 **[Chrome 应用商店 - DeskCamo](https://chromewebstore.google.com/detail/deskcamo-code-sheet-readi/jickejldeicnbaipmgmcdagbdcindpgn)**，点击「**添加至 Chrome**」（支持 Chrome、Edge、Arc、Brave 等 Chromium 内核浏览器）。
2. 点击浏览器右上角拼图图标，将 DeskCamo 图标**固定（Pin）**到工具栏方便一键开关。

### 方式二：前往 GitHub 下载源码或离线包（开发者 / 手动安装）

完整 MIT 开源代码托管在 **[GitHub 仓库](https://github.com/shengxinjing/DeskCamo)**（也支持在 [GitHub Releases](https://github.com/shengxinjing/DeskCamo/releases) 下载离线压缩包手动加载）。

从源码构建环境要求：Node.js `>= 20` 与 `pnpm`（项目已锁定 `pnpm@11.8.0`）。

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

构建完成后，在 `chrome://extensions` 开启「开发者模式」 -> 「加载已解压的扩展程序」，选择项目目录下的 `release/chrome-mv3` 即可；同一次 `pnpm build` 也会同步生成发布压缩包 `release/deskcamo-*-chrome.zip`。

## 使用指南

1. **按需授权启用站点**：打开任意受支持站点（`https://www.zhihu.com/`、`https://x.com/home`、`https://www.reddit.com/` 或 `https://old.reddit.com/`、`https://www.v2ex.com/`、`https://xueqiu.com/`、`https://www.binance.com/zh-CN/square` 或 `https://weibo.com/hot/search` / `https://s.weibo.com/top/summary`；其中 `v2ex.com` 与 `s.weibo.com/top/summary` 无需登录即可直接体验），点击工具栏的 DeskCamo 图标，打开对应站点开关或点击当前站点卡片里的「**开启皮肤**」按钮。Chrome 仅会请求当前这一个站点的访问权限，确认允许即可生效。
2. **切换皮肤与代码模板**：在弹窗或页面内切换 **Dark IDE** 与 **Cloud Sheet** 后，DeskCamo 会记住当前站点的选择。首次打开的站点沿用原来的默认视图。Dark IDE 支持 `TS`、`Python`、`Go`、`JSON` 4 种代码模板。
3. **原生 Tab 切换与高速浏览**：在 Dark IDE 顶部标签 / 左侧文件树，或 Cloud Sheet 底部 Sheet 栏直接切换站点原生分类（知乎的推荐 / 关注 / 热榜，`x.com` 的 For You / Following / Lists，以及 Reddit、V2EX、雪球、币安广场与微博热搜的站内原生动态、7x24、话题或榜单 Tab），点赞、书签、展开与评论均直接走原生交互。
4. **图片与视频防窥控制**：默认折叠所有大图并静音暂停视频；按住 `Shift` 同时把鼠标悬停在媒体占位条上，右下角即弹出 `160px` 灰阶迷你预览图，松开 `Shift` 立刻隐藏。需要正常浏览图片时，点击工具栏里的 `Media: Collapsed` 切到 `Visible` 即可。
5. **老板键与随时暂停 / 撤销**：按下 `Alt + V` 或连续双击 `Esc` 瞬间切到内置工作屏（可在弹窗「自定义老板键工作屏」中粘贴自己的脱敏代码或 CSV 表格行）。点击「**暂停本站**」后，站内跳转、新标签页和刷新都会保留原网页，直到点「**恢复本站**」。只想暂停一个网址时，可选「**仅暂停当前页**」。

## 支持站点与路线图

DeskCamo 只在支持的信息流和榜单页自动换肤。个人主页、设置和直接打开的帖子使用网站原样。

在 X 上，点 Dark IDE 帖子下方的「Comments」，或点 Cloud Sheet 行内带下划线的回复数「R」。评论会显示在 IDE 底部或表格右侧。点「Return to reading」即可返回时间线继续阅读。

| 站点 | 适配模式 | 原生分类 Tab | 当前状态 |
|---|---|---|---|
| 知乎（`zhihu.com`） | Mode B（`dom-observer-overlay`） | 推荐 / 关注 / 热榜 | 已支持 |
| `x.com` | Mode B（`dom-observer-overlay`） | For You / Following / Lists | 已支持 |
| Reddit（`www.reddit.com` / `old.reddit.com` / `reddit.com`） | Mode B（`dom-observer-overlay`） | 站内原生信息流与排序 Tab | 已支持 |
| V2EX（`v2ex.com` / `www.v2ex.com`） | Mode B（`dom-observer-overlay`） | 站内原生节点与热议 Tab（免登录可用） | 已支持 |
| 雪球（`xueqiu.com`） | Mode B（`dom-observer-overlay`） | 首页动态、7x24 与热门列表 | 已支持 |
| 币安广场（`binance.com/square`） | Mode B（`dom-observer-overlay`） | 广场信息流与话题列表 | 已支持 |
| 微博热搜（`weibo.com` / `s.weibo.com`） | Mode B（`dom-observer-overlay`） | 榜单排名、热度与话题原文链接（`s.weibo.com/top/summary` 免登录可用） | 已支持 |
| Hacker News / LINUX DO | Mode A（`css-skin`） | 站内分类 / 热榜 | 规划中（Phase 2） |

## 快捷键一览

| 快捷键 | 功能说明 |
|---|---|
| `Alt + V` 或双击 `Esc` | 切换老板键工作屏（输入框内自动忽略，不误触） |
| 按住 `Shift` + 悬停媒体占位条 | 弹出 `160px` 灰阶微窥预览图 |
| `Alt + 1..9` | 在 Dark IDE 皮肤中切换顶部标签页 |
| `1..9` | 在 Cloud Sheet 皮肤或 Mode A 下切换站点分类 Tab |
| `j / k` 或 `↓ / ↑` | 上下移动当前选中的行 / 卡片 |
| `Space` | 展开/收起右侧详情抽屉（Mode B 表格）或展开/收起帖子原文（IDE / Mode A） |

## 权限与隐私说明

DeskCamo 遵循 Chrome Manifest V3 权限最小化原则，绝不申请 `<all_urls>`：

| 权限项 | 用途说明 |
|---|---|
| `storage` | 在本地 `chrome.storage.local` 保存皮肤、模板、护盾开关、本地收藏与已读标记 |
| `activeTab` | 点击工具栏图标时对当前标签页启用或暂停阅读皮肤 |
| `scripting` | 仅针对你明确授权的站点动态注册和注入内容脚本 |
| `optional_host_permissions` | 按需逐站申请（`https://www.zhihu.com/*`、`https://x.com/*`、`https://twitter.com/*`、`https://www.reddit.com/*`、`https://old.reddit.com/*`、`https://reddit.com/*`、`https://www.v2ex.com/*`、`https://v2ex.com/*`、`https://xueqiu.com/*`、`https://www.xueqiu.com/*`、`https://www.binance.com/*`（仅广场阅读页）、`https://weibo.com/*`、`https://www.weibo.com/*`、`https://s.weibo.com/*`（仅微博热搜榜）），随时可在弹窗或扩展管理页撤销 |

插件自身不发起任何外部后端、埋点统计或平台私有接口请求（运行时源码不包含 `fetch`、`XMLHttpRequest`、`WebSocket` 或 `sendBeacon`）；仅当你主动微窥或展开帖子内嵌图片/视频时，浏览器才会像原生网页一样直接从目标网站自己的媒体 CDN 加载页面原链接。绝不读取也不上传 Cookie 或浏览历史。

## 常用开发命令

```bash
pnpm dev        # 启动 WXT 开发模式（支持热更新）
pnpm typecheck  # 运行 TypeScript 类型检查
pnpm test       # 运行 Vitest 单元测试与合规测试
pnpm build      # 版本号末位自动 +1，构建 release/chrome-mv3 并同步打包 release/deskcamo-*-chrome.zip（加 -- --no-bump 可不递增版本号）
```

## 目录结构

```text
DeskCamo/
├── entrypoints/
│   ├── background.ts          # 动态脚本注册与按需权限同步
│   ├── deskcamo.content.ts    # Shadow DOM 挂载、标签页伪装、老板键、SPA 与 bfcache 监听
│   └── popup/                 # 工具栏弹出设置面板
├── src/
│   ├── adapters/              # 平台适配器（zhihu.ts、x.ts、reddit.ts、v2ex.ts、xueqiu.ts、binance.ts、weibo.ts、utils.ts）
│   ├── config/                # 品牌配置与统一站点注册表
│   ├── core/                  # 本地存储、代码模板引擎、标签页伪装、老板键检测
│   ├── styles/                # Shadow DOM 样式与知乎宿主 CSS 换皮
│   ├── types/                 # UnifiedPost、SiteTab、PlatformAdapter 与消息契约
│   └── ui/                    # DarkIdeView、CloudSheetView、BossScreenOverlay、MediaPeekPreview
├── public/
│   ├── _locales/              # 中英文扩展清单文案
│   └── icon/                  # 16 / 48 / 128 px 扩展图标
└── tests/                     # Vitest + jsdom 单元测试与合规红线测试
```

## 参与贡献

欢迎提交 PR 或新增站点适配器！所有站点均基于 `src/types/index.ts` 中的 `PlatformAdapter` 接口接入。提交前请确认以下命令全部通过：

```bash
pnpm typecheck && pnpm test && pnpm build
```

## 关于作者 · 关注主页

作者：**花果山大圣（Dasheng / `@shengxinjing`）**

- B 站：[花果山大圣](https://space.bilibili.com/26995758)
- 小红书：[花果山大圣](https://www.xiaohongshu.com/user/profile/5c7f6b130000000016008ed7)
- GitHub：[@shengxinjing](https://github.com/shengxinjing)
- X：[@shengxj1](https://x.com/shengxj1)
- YouTube：[@shengxj](https://www.youtube.com/@shengxj)
- 抖音：搜索抖音号 `itdasheng`（花果山大圣）

## 免责声明与开源协议

本插件是纯本地运行的客户端 CSS/DOM 阅读主题工具，旨在提供低干扰阅读体验与开放办公区屏幕视觉隐私保护；不抓取私有接口、不执行自动化操作、不绕过任何付费墙。请遵守所在工作场所及目标网站的相关规定。

基于 [MIT License](./LICENSE) 开源发布。
