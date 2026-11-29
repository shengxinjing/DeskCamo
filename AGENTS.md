# AGENTS.md

本文件为在 `DeskCamo` 项目仓库工作的 AI Agent（Claude Code / Codex / Antigravity 等）提供唯一权威的工程规范与产品约束。

## 1. 项目定位（先看清再写代码）

- **一句话定义**：一款 **100% 免费开源、零后端、零接口调用** 的 Chrome Manifest V3 浏览器插件，把 X（Twitter）、知乎、V2EX 等社媒网页原地换皮为 **Dark IDE 代码编辑器风** 或 **Cloud Sheet 云表格风（类飞书/Excel）**，支持站内原生分类/热榜 Tab 切换与 `Alt+V` 一键老板键。
- **灵感先例**：对标经典开源项目 [`YGYOOO/WeChat-Shelter`](https://github.com/YGYOOO/WeChat-Shelter)（2 小时写出，收获 852 Stars / 121 Forks）。
- **定位与变现**：**完全免费、零付费墙、不做账号与支付系统**，定位为个人 IP 涨粉磁铁与开源作品集；仅在插件底部状态栏放极克制的 `★ 免费开源 · 关注作者 / 请喝咖啡` 入口。
- **品牌名与视觉待锁定状态**：仓库目录暂名 `DeskCamo`，已备齐 5 组「摸鱼放松梗」双语品牌名（主推 **忙里偷鱼 · BusyKoi**，以及 `MoyuSkin` / `LoafGrid` / `KoiGrid` / `ChillKoi`，保留备选 `DeskCamo`）与两套原创去商标 Logo 资产（主推摸鱼锦鲤版 `assets/logos/busykoi/`、硬核双面切屏版 `assets/logos/deskcamo/`）。首次开工先向用户确认最终展示名与选用哪套 Logo，确认后再写进 `manifest.json`。

## 2. 技术栈与核心红线

- **推荐技术栈**：`WXT`（Manifest V3）+ TypeScript + React 19 + Tailwind CSS（注入 **Shadow DOM** 彻底隔离宿主样式）+ Vitest。
- **零接口硬约束**：
  - **禁止**反向调用 X / 知乎 / 小红书等平台的私有 GraphQL / REST API，**禁止**搭建后端代理，**禁止**读取或上传用户 Cookie 与浏览记录。
  - **常规流式 DOM 站点（知乎、V2EX、LINUX DO、微博热搜等）**：优先采用 **纯 CSS 覆盖 + 注入轻量 IDE/表格外框**，100% 保留原生点赞、评论、展开与 Tab 切换。
  - **虚拟列表站点（X / Twitter 等）**：**切勿**直接用纯 CSS 压扁推文卡片高度（会破坏 React 虚拟滚动的 `transform: translateY(...)` 绝对定位导致重叠/大片空白）。必须采用 **「`MutationObserver` 读已渲染 DOM（`article[data-testid="tweet"]` 等）+ 全屏 Shadow DOM 渲染 IDE/表格层 + 底层滚动同步 + `.click()` 透传原生按钮与 Tabs」** 的零接口方案。
- **权限最小化**：`manifest.json` 优先使用 `activeTab`、`storage` 与按需申请的 `optional_host_permissions`（用户启用哪个站点再申请对应域名），严禁请求 `<all_urls>` 宽泛权限。

## 3. Chrome Web Store 审核与合规红线

1. **严禁商标侵权与冒充**：插件名、商店截图、图标及 UI 内部**严禁**出现微软 `VS Code` / `Excel`、字节 `飞书 / Lark`、Google `Sheets`、`Slack`、X / 知乎官方商标或原版 Logo。所有皮肤统一使用通用原创名（`Dark IDE`、`Cloud Sheet`、`Grid View`、`Terminal Log`）。
2. **内外双口径分离**：
   - **对外社媒传播（小红书 / B 站 / V2EX / X / Reddit）**：主推「摸鱼放松 / 装忙反差 / 防社死」趣味钩子（见 `docs/MARKETING_AND_STORE_COPY.md`）。
   - **对内 Chrome Web Store 上架描述**：统一写为「无干扰极简代码/表格阅读皮肤、去广告降噪与开放办公区屏幕隐私保护（Minimalist Distraction-Free Feed Reader & Workspace Theme）」，不教唆违反公司纪律。
3. **禁止代码混淆**：允许常规打包压缩，禁止混淆加密。
4. **个人合规提醒**：免费开源引流无商业门槛；若未来在英国 Skilled Worker 签证期间挂持续性赞赏码 / Buy Me a Coffee，须提醒用户先向持牌移民顾问与会计师确认边界。

## 4. 目录地图与开工顺序

| 路径 | 用途 |
|---|---|
| `docs/SESSION_INIT_PROMPT.md` | 新会话一键接力上下文与当前待办（新开 Session 优先阅读） |
| `docs/PROJECT_SPEC.md` | 完整 PRD、双皮肤设计规范、零接口技术架构与 Day-1 MVP 验收清单 |
| `docs/MARKETING_AND_STORE_COPY.md` | Chrome 商店过审文案、短视频脚本、多平台首发贴与插件内关注栏文案 |
| `assets/logos/busykoi/` | 主推原创 Logo 资产（摸鱼放松小鱼版：SVG + 16/48/128/512 PNG + 展示板） |
| `assets/logos/deskcamo/` | 备选原创 Logo 资产（硬核双面切屏版：SVG + 16/48/128/512 PNG + 展示板） |

## 5. 工作流纪律

- **先做最小切片验证**：Day-1 MVP 只做 **知乎 + X（Twitter）** 两个平台 × **Dark IDE + Cloud Sheet** 两套皮肤 + 原生 Tab 切换 + **`Alt+V` 老板键** + 默认隐藏图片（`Shift` 微窥）+ 底部极简关注栏，跑通真机 Chrome 验证后再扩展 V2EX / Reddit / HN 等平台。
- **不擅自提交**：除非用户明确要求，不要执行 `git commit` 或 `git push`。
- **文案与排版**：中文文档严格遵循《中文文案排版指北》（中英文/数字之间加空格、中文直角引号「」）；英文文案与代码注释不使用 em dash（`U+2014`），改用普通连字符 `-`。
