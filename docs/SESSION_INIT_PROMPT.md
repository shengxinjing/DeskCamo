# 新 Session 初始化上下文与接力 Prompt

本文件专门用于你在 `/Users/hugsun/vibe/DeskCamo` 打开新会话（T3 Code / Claude Code / Codex）时，**零上下文丢失地直接开干**。

---

## 一、一键粘贴给新 Session 的开场 Prompt

直接复制下面这段发给新 Session 即可：

```text
请先阅读本项目里的 AGENTS.md、docs/PROJECT_SPEC.md 和 docs/MARKETING_AND_STORE_COPY.md，了解项目背景、零接口纯前端架构和 Chrome 商店合规红线。

当前项目已完成立项调研、两套原创去商标 Logo 资产（assets/logos/busykoi/ 和 assets/logos/deskcamo/）以及商店/社媒文案准备，还没有初始化前端代码脚手架。

请你先用 5 行以内确认：
1. 你已经掌握的核心约束（100% 免费开源、零 API、知乎走 CSS 覆盖、X 走 MutationObserver + Shadow DOM、商店禁止大厂商标）；
2. 向我确认本轮拍板的「最终插件名（例如 BusyKoi 忙里偷鱼 还是 DeskCamo 工位迷彩）」和「选用哪套 Logo（busykoi 小鱼版 还是 deskcamo 双面切屏版）」；
3. 我确认后，立刻用 WXT + TypeScript + React 19 + Tailwind 初始化 Chrome MV3 工程，并按 docs/PROJECT_SPEC.md 第五节的 M1-M4 顺序推进 Day-1 MVP（知乎 + X 双平台 × Dark IDE + Cloud Sheet 双皮肤 + Alt+V 老板键）。
```

---

## 二、当前交接状态快照（2026-11-29）

### 已完成（不要重复返工）
- [x] **竞品与策略拍板**：明确对标 `YGYOOO/WeChat-Shelter` 路线 —— **100% 免费开源涨粉向（零付费墙）** + **零接口纯前端换皮** + **内外双口径营销**。
- [x] **命名排雷**：已排除撞名扩展与现存商标（`MoyuDesk`、`FlipTab`、`TabVeil`、`TabShelter`、`VeilGrid`、`HushGrid`、`QuietCell`、`WorkSkin`、`DevShelter`），沉淀 5 组摸鱼放松双语名（`BusyKoi 忙里偷鱼`〔主推〕、`MoyuSkin 摸鱼皮肤`、`LoafGrid 带薪划水`、`KoiGrid 鱼游码表`、`ChillKoi 偷闲小鱼`）与硬核备选（`DeskCamo 工位迷彩` 等）。
- [x] **两套原创 Logo 资产已就绪**：
  - 摸鱼放松小鱼版：`assets/logos/busykoi/`（含 `logo.svg`、`logo-16.svg`、`logo-mark-flat.svg`、`logo-16/48/128/512.png`、`logo-showcase.png`）
  - 硬核双面切屏版：`assets/logos/deskcamo/`（全套同规格）
- [x] **全套文案已备齐**：Chrome 商店英文/中文过审文案、15 秒短视频分镜、小红书/B 站/V2EX/X/Reddit 首发稿与插件内克制关注栏文案均在 `docs/MARKETING_AND_STORE_COPY.md`。
- [x] **仓库基础初始化**：`git init -b main`、`.gitignore`、`AGENTS.md`、`CLAUDE.md`、`README.md` 已创建（未做任何 `git commit`，待首次脚手架就绪由用户决定提交时机）。
- [x] **跨仓库台账已同步**：主笔记库 `/Users/hugsun/github/woniuppp/writing` 中的 `想法总库.md`（`I-070`）、`产品想法总库.md` 与方案原稿已全部同步。

### 下一步待推进（进入新 Session 后执行）
1. **拍板两项偏好**：确认最终对外展示名（`BusyKoi · 忙里偷鱼` vs `DeskCamo · 工位迷彩` 或其他候选）与主用 Logo 包（`busykoi` vs `deskcamo`），以及作者个人主页链接（用于底部极简关注栏）。
2. **M1 工程脚手架**：`pnpm dlx wxt@latest init`（或手写干净最小 WXT + React 19 + Tailwind + Vitest 配置），接入选定 Logo PNG 作为扩展图标。
3. **M2 核心皮肤与护盾**：实现 Shadow DOM 容器、Dark IDE 皮肤、Cloud Sheet 皮肤、`Alt+V` / 双击 `Esc` 老板键、Tab Title/Favicon 伪装、图片默认折叠 + `Shift` 微窥。
4. **M3 首发双适配器**：先跑通 **知乎（Mode A 纯 CSS + 外壳）** 与 **X / Twitter（Mode B `MutationObserver` + Shadow DOM + 滚动同步 + 原生 `.click()` 透传）**。
5. **M4 真机核验与 15 秒实拍**：Chrome 加载解压扩展实测无重叠、0 额外接口请求，再按 `docs/MARKETING_AND_STORE_COPY.md` 录制 15 秒工位实拍首发测试涨粉效果。

---

## 三、关联上游资料（仅参考，无需修改）
- 主笔记库原始立项文档：`/Users/hugsun/github/woniuppp/writing/职场伪装阅读器Chrome插件-IDE与表格风刷社媒方案.md`
- 严禁访问主笔记库中的隐私目录（`medical/`、`medical copy/`、`鼻咽治疗上下文.md`）。
