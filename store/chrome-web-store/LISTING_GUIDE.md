# DeskCamo - Chrome Web Store Launch & Submission Kit

Complete copy-paste submission guide for publishing **DeskCamo (`v0.1.0`)** to the Chrome Web Store Developer Dashboard.  
All copy, permissions justifications, privacy declarations, and graphic specifications below are aligned with the real `wxt.config.ts` manifest, `public/_locales/` bundles, and 2026 Chrome Web Store policies.

---

## Pre-Submission Checklist (Do These First)

1. **Confirm your store icon choice**:
   - Inspect `store/chrome-web-store/assets/icon-comparison.png` to compare:
     - **Option A (Recommended for CWS)**: `icon-store-128.png` - New DeskCamo Dual-Skin emblem (`96x96` centered art + `16px` transparent safe margin per Google's icon guideline).
     - **Option B (Mascot Variant)**: `icon-store-koi-128.png` - Properly padded `96x96 + 16px` version of the existing Koi icon.
   - Note: `public/icon/128.png` inside the current `release/deskcamo-0.1.0-chrome.zip` has only ~3px padding. Before final upload, either replace `public/icon/` with your chosen icon set and rerun `pnpm zip`, or upload the padded `icon-store-128.png` in the Store Listing icon slot (Chrome Web Store recommends keeping the listing icon visually consistent with the manifest `128.png`).
2. **Publish Privacy Policy URL**:
   - **Fastest zero-setup URL** (recommended immediately): push `PRIVACY.md` to `main` and use `https://github.com/shengxinjing/DeskCamo/blob/main/PRIVACY.md` (not ignored by `.gitignore`, live immediately on GitHub).
   - **GitHub Pages webpage URL** (optional prettier page): `.gitignore` currently ignores `docs/` (line 4), so `docs/privacy.html` and `docs/index.html` must be added explicitly (`git add -f docs/privacy.html` or adding `!docs/privacy.html` to `.gitignore`) and GitHub Pages enabled on `/docs` before using `https://shengxinjing.github.io/DeskCamo/privacy.html`. Verify the URL returns HTTP 200 before submitting.
3. **Verify clean production bundle**:
   - Run `pnpm typecheck && pnpm test && pnpm zip`.
   - Upload `release/deskcamo-0.1.0-chrome.zip` in the **Package** tab.

---

## Tab 1: Package

- **Upload file**: `release/deskcamo-0.1.0-chrome.zip`
- **Manifest Version**: `3`
- **Default Locale**: `en` (with `zh_CN` localization bundled)
- **Permissions declared in manifest**:
  - `storage`
  - `activeTab`
  - `scripting`
  - `optional_host_permissions` (10 explicit origins across 5 supported sites; zero `<all_urls>`)

---

## Tab 2: Store Listing

> **Locale setup tip**: Because `manifest.json` sets `"default_locale": "en"`, the Chrome Web Store automatically uses `en` as your primary listing language and lets you add `Chinese (Simplified)` (`zh_CN`) under **Manage languages**. Name and Summary are pulled directly from `public/_locales/*/messages.json`.

### 2.1 Primary Language: English (`en`)

- **Extension Name** *(from `public/_locales/en/messages.json`, 37 / 75 chars)*:
  ```text
  DeskCamo - Code & Sheet Reading Theme
  ```

- **Summary / Short Description** *(from `public/_locales/en/messages.json`, 118 / 132 chars)*:
  ```text
  Restyle noisy web feeds into a calm dark code editor or clean spreadsheet layout for distraction-free private reading.
  ```

- **Detailed Description** *(copy-paste directly into the English Store Listing Description box)*:
  ```text
  DeskCamo transforms visually noisy social and community feeds into a calm, structured reading workspace directly inside your browser. Choose between a minimalist Dark IDE code layout and a crisp Cloud Sheet table layout so you can focus on text content without visual clutter, loud media cards, or open-office screen distractions.

  100% free, open-source, and local-first: zero accounts, zero backend servers, zero analytics, and zero outbound API calls.

  KEY FEATURES

  1. Two Distraction-Free Reading Workspaces
  - Dark IDE Mode: Formats posts and discussions into clean, syntax-highlighted code blocks with an optional Explorer sidebar, file-style tabs (Alt+1..9), and a resizable bottom TERMINAL pane for replies. Switch seamlessly between 4 syntax templates: TypeScript, Python, Go, and JSON.
  - Cloud Sheet Mode: Organizes feeds into crisp, scannable spreadsheet rows with an fx formula bar, Compact/Comfy row density, optional line wrapping, local keyword/like filtering, local bookmarks, read markers, bottom sheet tabs, and a slide-out Detail Inspector drawer.

  2. Built-in Screen Privacy Shields
  - Media Collapse & Shift Peek: Automatically collapses feed images and videos into low-contrast text placeholders to reduce visual noise. Hold Shift while hovering to reveal a compact 160px grayscale thumbnail preview, or click to toggle full media inline.
  - Instant Focus Screen (Alt+V or double-tap Esc): Covers the active tab with a clean workspace code or quarterly metrics template and automatically pauses inline videos. Customize your own focus screen text locally at any time.
  - Tab Title & Favicon Masking: Optionally masks the browser tab title and icon with a calm neutral workspace label while the reading theme is active.

  3. Supported Websites (On-Demand Activation)
  DeskCamo works on 5 popular reading and discussion platforms and stays completely inactive until you toggle a site ON:
  - Zhihu (zhihu.com)
  - X (x.com)
  - Reddit (reddit.com & old.reddit.com)
  - V2EX (v2ex.com)
  - Xueqiu (xueqiu.com)

  4. Keyboard-First Navigation & Native Controls
  - Navigate posts effortlessly with j/k, open or inspect details with Enter/Space, switch tabs with Alt+1..9 (or 1..9 in Sheet mode), and pause the theme on any single page without disabling the whole site.
  - Preserves native likes, bookmarks, tab switching, and infinite scroll directly through the page DOM.

  PRIVACY & SECURITY BY DESIGN
  - Zero private API calls and zero remote code.
  - Zero cookies, login tokens, or browsing history read or uploaded.
  - Least-privilege permissions: no broad <all_urls> access; host permissions are requested strictly on demand per site you enable.
  - All preferences stay strictly inside your local browser storage.

  Open-source under the MIT license:
  https://github.com/shengxinjing/DeskCamo
  ```

### 2.2 Localized Language: Chinese (Simplified) (`zh_CN`)

- **Extension Name** *(from `public/_locales/zh_CN/messages.json`, 25 / 75 chars)*:
  ```text
  DeskCamo 工位迷彩服 - 极简代码与表格阅读皮肤
  ```

- **Summary / Short Description** *(from `public/_locales/zh_CN/messages.json`, 49 / 132 chars)*:
  ```text
  将嘈杂信息流原地切换为极简代码编辑器或电子表格阅读界面，默认折叠媒体降噪，适合开放办公区隐私阅读。
  ```

- **Detailed Description** *(copy-paste into the `zh_CN` localized Description box)*:
  ```text
  DeskCamo 工位迷彩服是一款 100% 免费开源、纯本地运行的极简网页阅读皮肤扩展。它能将视觉嘈杂的社区与资讯信息流，原地重排为清爽克制的深色代码编辑器（Dark IDE）或电子表格（Cloud Sheet）阅读视图，有效降低页面视觉干扰，兼顾开放办公区的屏幕隐私阅读体验。

  零账号、零后端服务器、零统计埋点、零私有接口调用，全部处理仅在您的本地浏览器内完成。

  核心功能

  1. 双重极简阅读皮肤，一键切换
  - Dark IDE 深色代码阅读模式：将信息流渲染为语法高亮的代码注释块，支持左侧 Explorer 目录树、顶部文件标签页（Alt+1..9 快捷切换）以及可拖拽调节高度的底部 TERMINAL 评论面板；内置 TypeScript、Python、Go、JSON 四套代码语法模板。
  - Cloud Sheet 电子表格阅读模式：将信息流整理为清晰的数据行视图，配备顶部 fx 公式栏、紧凑/舒适双行距、自动换行切换、本地关键词与点赞过滤、本地书签与已读标记、底部工作表标签栏以及右侧详情抽屉。

  2. 三重视觉降噪与屏幕隐私保护
  - 默认折叠图片与视频（Shift 微窥）：默认将大图与视频折叠为低存在感文本占位条，大幅降低信息流视觉噪音；按住 Shift 悬停即可查看 160px 低饱和灰度缩略图，点击可按需展开原图或播放内嵌媒体。
  - 一键专注覆盖屏（Alt+V 或连按两次 Esc）：瞬间覆盖当前标签页为清爽代码或指标表视图，并自动暂停页面内的播放视频；支持在本地自定义覆盖屏文本模板。
  - 标签页标题与图标柔和伪装：开启皮肤时可选自动替换浏览器标签页标题与图标为中性工作区样式。

  3. 首批支持 5 大阅读社区（按需开启）
  安装后默认静默，仅在您手动打开对应站点开关并授权后生效：
  - 知乎（zhihu.com）
  - X（x.com）
  - Reddit（reddit.com / old.reddit.com）
  - V2EX（v2ex.com）
  - 雪球（xueqiu.com）

  4. 键盘高效浏览与单页暂停
  - 支持 j/k 上下浏览、Enter/Space 查看详情、快捷键切栏，并完整透传原站点赞、收藏、分类切换与下拉加载。
  - 支持「暂停当前页」，随时查看原网页而不影响整站配置。

  隐私与安全承诺
  - 纯本地 DOM 视图重排，零网络请求，零远程代码。
  - 绝不读取或上传 Cookie、登录态及任何浏览记录。
  - 遵循最小权限原则：绝不申请 <all_urls> 宽泛权限，仅按您开启的站点按需申请对应域名权限。
  - 全部个人配置仅保存在本地浏览器存储中。

  MIT 开源仓库：
  https://github.com/shengxinjing/DeskCamo
  ```

### 2.3 Category & Metadata Fields

| Dashboard Field | Recommended Value |
|---|---|
| **Category** | `Tools` -> `Productivity` (or top-level `Productivity` / `Workflow & Planning`, depending on current CWS taxonomy) |
| **Language** | Primary: `English`; Additional: `Chinese (Simplified)` |
| **Official URL** *(optional, verify via Search Console if used)* | `https://shengxinjing.github.io/DeskCamo/` |
| **Homepage URL** | `https://github.com/shengxinjing/DeskCamo` |
| **Support URL** | `https://github.com/shengxinjing/DeskCamo/issues` |
| **Mature content** | `No` (unchecked) |

### 2.4 Graphic Assets Upload Map

All ready-to-upload PNG assets are generated in `store/chrome-web-store/assets/`:

| CWS Slot | Requirement | File to Upload | Exact Size |
|---|---|---|---|
| **Store Icon** *(Required)* | `128x128` PNG (`96x96` art + `16px` transparent margin) | `assets/icon-store-128.png` *(or `assets/icon-store-koi-128.png`)* | `128 x 128 px` |
| **Screenshot 1** *(Required)* | `1280x800` PNG, full bleed, square corners | `assets/screenshot-1-dark-ide.png` | `1280 x 800 px` |
| **Screenshot 2** | `1280x800` PNG, full bleed, square corners | `assets/screenshot-2-cloud-sheet.png` | `1280 x 800 px` |
| **Screenshot 3** | `1280x800` PNG, full bleed, square corners | `assets/screenshot-3-privacy-shields.png` | `1280 x 800 px` |
| **Screenshot 4** | `1280x800` PNG, full bleed, square corners | `assets/screenshot-4-popup-controls.png` | `1280 x 800 px` |
| **Screenshot 5** | `1280x800` PNG, full bleed, square corners | `assets/screenshot-5-supported-sites-privacy.png` | `1280 x 800 px` |
| **Small Promo Tile** *(Recommended)* | `440x280` PNG, full bleed, square corners | `assets/promo-small-440x280.png` | `440 x 280 px` |
| **Marquee Promo Tile** *(Optional, for featuring)* | `1400x560` PNG, full bleed, square corners | `assets/promo-marquee-1400x560.png` | `1400 x 560 px` |

---

## Tab 3: Privacy Practices

### 3.1 Single Purpose Description

*(Copy-paste into "Single purpose description")*:
```text
DeskCamo provides a single purpose: restyling supported web feed pages (Zhihu, X, Reddit, V2EX, and Xueqiu) locally inside the browser into a minimalist Dark IDE or Cloud Sheet reading layout with optional media collapse, tab title/icon masking, and an instant focus screen for distraction-free private reading.
```

### 3.2 Permission Justifications

Copy-paste each justification into its matching box in the Chrome Web Store Privacy Practices tab:

- **`storage`**:
  ```text
  Used strictly with chrome.storage.local to persist user reading preferences on the local device, including chosen theme (Dark IDE or Cloud Sheet), code syntax template, media collapse mode, tab masking toggle, focus screen settings, per-site enable switches, paused page URLs, local bookmarks, and read markers. No data is synced to external servers.
  ```

- **`activeTab`**:
  ```text
  Used when the user opens the extension popup or clicks a quick-action button to identify whether the currently active browser tab belongs to one of the five supported sites, inspect whether the reading layout is currently active on that tab, and toggle the theme, per-page pause state, or focus screen on demand.
  ```

- **`scripting`**:
  ```text
  Used by the MV3 background service worker (chrome.scripting.registerContentScripts, unregisterContentScripts, and executeScript) to dynamically register and inject the local reading-theme content script (content-scripts/deskcamo.js) exclusively onto supported domains that the user has explicitly enabled via optional host permissions, and to immediately apply the skin to open tabs when toggled on.
  ```

- **Host permissions (`optional_host_permissions`)**:
  ```text
  DeskCamo requests zero host permissions at install time and never requests <all_urls>. All 10 origins are declared strictly under optional_host_permissions for the 5 supported reading sites (https://www.zhihu.com/*, https://x.com/*, https://twitter.com/*, https://www.reddit.com/*, https://old.reddit.com/*, https://reddit.com/*, https://www.v2ex.com/*, https://v2ex.com/*, https://xueqiu.com/*, https://www.xueqiu.com/*; legacy twitter.com and old.reddit.com domains are included so redirects and classic interfaces work consistently). Each site's origins are requested only when the user manually toggles that site ON in the popup so the local content script can read already-rendered feed DOM nodes and render the Shadow DOM reading layout without calling any external API.
  ```

### 3.3 Remote Code

- Select: **`No, I am not using Remote code`**
- Rationale *(if prompted)*: All JavaScript, CSS, and UI assets are bundled statically inside the extension ZIP during the WXT build. Zero remote scripts, eval calls, or external CDNs are loaded at runtime.

### 3.4 Data Usage

- **What user data do you plan to collect from users now or in the future?**
  - Leave **ALL 9 checkboxes UNCHECKED** (Personally identifiable information, Health information, Financial and payment information, Authentication information, Personal communications, Location, Web history, User activity, Website content).
- **Certifications** *(check ALL 3 boxes)*:
  - `[x]` I do not sell or transfer user data to third parties, outside of the approved use cases
  - `[x]` I do not use or transfer user data for purposes that are unrelated to my item's single purpose
  - `[x]` I do not use or transfer user data to determine creditworthiness or for lending purposes

### 3.5 Privacy Policy URL

- **Immediate GitHub URL** *(works immediately after pushing `PRIVACY.md` to `main`)*:
  ```text
  https://github.com/shengxinjing/DeskCamo/blob/main/PRIVACY.md
  ```
- **Hosted Web Page URL** *(after force-adding `docs/privacy.html` past `.gitignore` and enabling GitHub Pages on `/docs`)*:
  ```text
  https://shengxinjing.github.io/DeskCamo/privacy.html
  ```

---

## Tab 4: Distribution

| Setting | Recommended Choice |
|---|---|
| **Visibility** | `Public` |
| **Pricing** | `Free` (no payments, no subscriptions, no in-app purchases) |
| **Geographic distribution** | `All regions` |
| **Google Analytics** | Leave blank (no tracking ID) |

---

## Tab 5: Test Instructions (Notes for Chrome Web Store Reviewers)

> Paste this into the **Test instructions** / reviewer notes box (under Account or Review submission dialog) to make review fast and frictionless. Note that `v2ex.com` and `old.reddit.com` load full public feeds **without requiring any user login**, making them ideal for reviewers.

```text
DeskCamo requires no account, no login, and no backend configuration. All host permissions are optional and disabled until toggled on by the user.

Quick Verification Steps (No Login Required):
1. Install DeskCamo and open a public supported site such as https://www.v2ex.com/ or https://old.reddit.com/ (works without signing in; also supports zhihu.com, x.com, reddit.com, and xueqiu.com).
2. Click the DeskCamo toolbar icon to open the popup.
3. Under "Supported Sites", toggle the current site switch ON (or click the quick-action enable button). Chrome will show a standard optional host permission prompt limited strictly to that site's domain. Accept the prompt.
4. The feed immediately restyles locally into the Dark IDE reading layout inside an isolated Shadow DOM overlay.
5. In the popup (or top bar), switch between:
   - "Dark IDE" (4 syntax templates: TS, Python, Go, JSON; bottom TERMINAL reply pane)
   - "Cloud Sheet" (spreadsheet rows, fx formula bar, right-hand Detail Inspector drawer)
6. Test Screen Privacy Shields:
   - Verify feed media is collapsed by default; hold Shift while hovering over a media placeholder to view the compact grayscale preview, or click to reveal inline.
   - Press Alt+V (or double-tap Esc, or click the Focus Screen button in the popup) to toggle the instant Focus Screen overlay. Press Alt+V again to return.
   - Confirm the tab title/favicon masking toggle works cleanly and restores the original title/icon when disabled or paused.
7. Click "Pause current page" in the popup (or toggle the site switch OFF) to confirm the original webpage restores immediately.
8. Optional Privacy Check: Open Chrome DevTools -> Network tab while using DeskCamo to verify zero outbound network requests are made by the extension.

Source code is open-source (MIT) at: https://github.com/shengxinjing/DeskCamo
```
