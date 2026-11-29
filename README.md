<p align="center">
  <img src="assets/logos/busykoi/logo-512.png" width="128" height="128" alt="Project Logo" />
</p>

<h1 align="center">BusyKoi / DeskCamo</h1>

<p align="center">
  <strong>Turn X (Twitter), Zhihu, and V2EX into a minimalist Dark IDE or Cloud Spreadsheet workspace - 100% free, local-first, zero API calls.</strong>
  <br />
  <sub>一款 100% 免费开源、零接口调用的 Chrome 插件：把推特、知乎、V2EX 一键换皮成深色 IDE 代码编辑器或云端电子表格，开放工位轻松放松阅读。</sub>
</p>

---

## Visual Preview / 品牌与图标资产

已内置两套 100% 原创、无第三方商标风险的矢量与透明 PNG 图标包（含 Chrome `16 / 48 / 128 / 512 px` 全套规格）：

- **主推 · 摸鱼放松小鱼版**：[`assets/logos/busykoi/`](assets/logos/busykoi/)（预览：[`logo-showcase.png`](assets/logos/busykoi/logo-showcase.png)）
- **备选 · 硬核双面切屏版**：[`assets/logos/deskcamo/`](assets/logos/deskcamo/)（预览：[`logo-showcase.png`](assets/logos/deskcamo/logo-showcase.png)）

## Core Features (MVP Scope)

- **Dark IDE Skin**：将社媒帖子渲染为带缩进的代码注释与结构化对象（支持 TS / Python / Go / JSON 模板），评论区折叠进底部 `TERMINAL` 面板，分类与 Lists 化作左侧文件树与顶部 Editor Tabs。
- **Cloud Sheet Skin**：将信息流渲染为极简云端数据表，顶部 `fx` 栏或右侧抽屉展开完整长文，底部 Sheet Tabs 切换不同分类与热榜，支持 `j / k`、`↑ / ↓` 纯键盘高速浏览。
- **Zero-API & Local-First**：绝不调用平台私有 API，绝不上传 Cookie 或浏览历史。知乎 / V2EX 走纯 CSS 覆盖 + 外壳注入；X（Twitter）走 `MutationObserver` DOM 提取 + Shadow DOM 渲染层，彻底规避 React 虚拟列表重叠问题。
- **Screen Privacy Shields**：图片/视频默认静音折叠（按住 `Shift` 悬停弹出低饱和微窥图），动态伪装标签页 Title 与 Favicon，`Alt+V` / 双击 `Esc` 一键切回拟真工作台。
- **100% Free & Open Source**：无付费墙、无账号系统、无弹窗打扰，仅在状态栏右下角保留极简关注与开源入口。

## Project Documentation

- 新会话快速接力上下文：[`docs/SESSION_INIT_PROMPT.md`](docs/SESSION_INIT_PROMPT.md)
- 完整产品方案与零接口技术架构：[`docs/PROJECT_SPEC.md`](docs/PROJECT_SPEC.md)
- 商店上架文案与多平台短视频传播稿：[`docs/MARKETING_AND_STORE_COPY.md`](docs/MARKETING_AND_STORE_COPY.md)
- Agent 协作规则与合规红线：[`AGENTS.md`](AGENTS.md)

## Disclaimer

This extension is a client-side CSS/DOM reading theme designed for distraction-free browsing and visual privacy in open workspaces. It does not scrape private endpoints, automate interactions, or bypass paywalls. Please comply with your local workplace and website policies.
