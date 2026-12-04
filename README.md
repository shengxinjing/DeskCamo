<p align="center">
  <img src="https://cdn.jsdelivr.net/gh/shengxinjing/static/deskcamo/logo-512.png" width="120" height="120" alt="DeskCamo Logo" />
</p>

<h1 align="center">DeskCamo</h1>

<p align="center">
  <strong>Camouflage your feeds as code and spreadsheets.</strong>
  <br />
  <sub>A 100% free, open-source (MIT), zero-API Chrome MV3 extension that restyles web feeds into a calm Dark IDE or Cloud Sheet workspace.</sub>
</p>

<p align="center">
  <strong>English</strong> | <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/deskcamo-code-sheet-readi/jickejldeicnbaipmgmcdagbdcindpgn"><img src="https://img.shields.io/badge/Chrome%20Web%20Store-Install-10b981.svg" alt="Install on Chrome Web Store" /></a>
  <img src="https://img.shields.io/badge/License-MIT-22c55e.svg" alt="License: MIT" />
  <img src="https://img.shields.io/badge/Manifest-V3-38bdf8.svg" alt="Chrome Manifest V3" />
  <img src="https://img.shields.io/badge/Backend-Zero%20API-0f172a.svg" alt="Zero API" />
  <img src="https://img.shields.io/badge/Stack-WXT%20%2B%20React%2019%20%2B%20TS-6366f1.svg" alt="WXT React TypeScript" />
</p>

---

## Why DeskCamo?

Open offices, shared monitors, and noisy social feeds do not mix well. DeskCamo restyles supported feeds locally inside your browser into two structured, high-density work views - with **zero backend servers, zero private API calls, zero tracking, and zero paywalls**.

## Core Features

- **Dark IDE Skin**
  - Reflows posts into clean monospace code blocks and comments with 4 one-click templates: `TypeScript`, `Python`, `Go`, and `JSON`.
  - Maps site feeds and lists to an Explorer tree and top Editor Tabs (`Alt + 1..9`).
  - Organizes replies into a collapsible bottom `TERMINAL` log panel.
- **Cloud Sheet Skin**
  - Renders feeds as structured spreadsheet rows with an `fx` formula bar, expandable detail inspector, density toggle (`Compact` / `Comfy`), and bottom sheet tabs.
  - Supports fast keyboard browsing (`j / k`, `Up / Down`, `Space`, `1-9`) and local filtering/bookmarks.
- **Three Screen Privacy Shields**
  - **Media Collapse + Shift Peek**: Images are collapsed and videos are muted/paused by default. Hold `Shift` and hover to reveal a `160px` grayscale mini-preview; release to hide instantly.
  - **Boss Key (`Alt+V` or double-tap `Esc`)**: Instantly switches to a full-screen work view (built-in TypeScript utility code or Q4 metrics sheet, plus local custom templates).
  - **Dynamic Tab Masking**: Replaces `document.title` and favicon with a neutral workspace title and SVG icon, automatically re-guarding against SPA title/icon mutations and restoring originals on pause.
- **Strict Zero-API Dual-Mode Architecture**
  - **Mode B (`dom-observer-overlay`) for `zhihu.com`, `x.com`, `reddit.com` (`www.reddit.com` / `old.reddit.com`), `v2ex.com`, `xueqiu.com`, `binance.com/square`, & `weibo.com / s.weibo.com`**: Uses a throttled `MutationObserver` to extract rendered DOM posts into an isolated Shadow DOM Dark IDE / Cloud Sheet workspace (avoiding layout breaks on virtualized timelines and CSS-conflict drift on complex feeds), syncs scrolling for pagination, and forwards native `.click()` actions for tabs, likes, bookmarks, expand/collapse, and comments.
  - **Mode A (`css-skin`) for planned lightweight static sites (Hacker News / LINUX DO)**: Scoped CSS skin + Shadow DOM workspace frame preserving native feed layout and interactions.
- **100% Free & Open Source**
  - No accounts, no subscriptions, no popups - only a minimal status-bar entry for open-source links.

## Installation

### Option 1: Install from Chrome Web Store (Recommended)

1. Open **[DeskCamo on the Chrome Web Store](https://chromewebstore.google.com/detail/deskcamo-code-sheet-readi/jickejldeicnbaipmgmcdagbdcindpgn)** and click **Add to Chrome** (works on Chrome, Edge, Arc, Brave, and other Chromium browsers).
2. Click the browser toolbar puzzle icon and **pin** DeskCamo for quick one-click access.

### Option 2: Download Source Code on GitHub (Build Locally or Sideload)

Get the full MIT-licensed source code on **[GitHub](https://github.com/shengxinjing/DeskCamo)** (or grab a prebuilt ZIP from [GitHub Releases](https://github.com/shengxinjing/DeskCamo/releases)).

Prerequisites for building from source: Node.js `>= 20` and `pnpm` (`packageManager` pinned to `pnpm@11.8.0`).

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

Then open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `release/chrome-mv3`. The same `pnpm build` command also outputs the distributable archive at `release/deskcamo-*-chrome.zip`.

## How to Use

1. **Enable a site on demand**: Visit any of the 7 supported sites (`https://www.zhihu.com/`, `https://x.com/home`, `https://www.reddit.com/` or `https://old.reddit.com/`, `https://www.v2ex.com/`, `https://xueqiu.com/`, `https://www.binance.com/zh-CN/square`, or `https://weibo.com/hot/search` / `https://s.weibo.com/top/summary` - `v2ex.com` and `s.weibo.com/top/summary` work immediately with zero login), click the DeskCamo icon in your toolbar, and toggle the site switch ON or click **开启皮肤** (Enable theme) in the current-site card. Accept Chrome's one-time site access prompt for that domain.
2. **Switch skins & code templates**: Toggle between **Dark IDE** and **Cloud Sheet** from the popup or the in-page workspace bar. DeskCamo remembers the view for each site. Sites without a saved view use your existing default. In Dark IDE, switch between `TS`, `Python`, `Go`, and `JSON` templates with one click.
3. **Browse native feeds & tabs**: Click the top Editor Tabs / left Explorer tree (Dark IDE) or bottom Sheet Tabs (Cloud Sheet) to switch native categories (`Recommend / Follow / Hot` on Zhihu, `For You / Following / Lists` on X, plus native feeds, 7x24, hashtag feeds, and ranking tabs across Reddit, V2EX, Xueqiu, Binance Square, and Weibo Hot Search). Native likes, bookmarks, comments, and expansion work as usual.
4. **Control images & videos**: Media is collapsed and videos are muted/paused by default. Hold `Shift` and hover any media badge to view a `160px` grayscale peek preview (release `Shift` to hide instantly), or click `Media: Collapsed` to switch to `Visible`.
5. **Use Boss Key & pause anytime**: Press `Alt + V` or double-tap `Esc` to switch immediately to the neutral work screen (you can paste your own sanitized code or CSV rows in the popup's **Custom Boss Screen** panel). Click **Pause site** to keep the original view across pages, tabs, and reloads until you resume the site. Choose **Pause this page only** for one page.

## Supported Sites & Roadmap

DeskCamo automatically applies skins on supported feeds and rankings. Profiles, settings, and directly opened posts use the original site view.

On X, click **Comments** under a post in Dark IDE or the underlined **R** count in Cloud Sheet. Replies appear in the bottom panel or the right inspector. Select **Return to reading** to resume the feed.

| Site | Mode | Native Tabs | Status |
|---|---|---|---|
| `zhihu.com` (Zhihu) | Mode B (`dom-observer-overlay`) | Recommend / Follow / Hot | Supported |
| `x.com` (X) | Mode B (`dom-observer-overlay`) | For You / Following / Lists | Supported |
| `reddit.com` (`www.reddit.com` / `old.reddit.com`) | Mode B (`dom-observer-overlay`) | Native feed & sort tabs | Supported |
| `v2ex.com` (V2EX) | Mode B (`dom-observer-overlay`) | Native node & hot tabs (no login needed) | Supported |
| `xueqiu.com` (Xueqiu) | Mode B (`dom-observer-overlay`) | Home feed, 7x24 & hot lists | Supported |
| `binance.com/square` (Binance Square) | Mode B (`dom-observer-overlay`) | Square feed tabs & hashtag feeds | Supported |
| `weibo.com / s.weibo.com` (Weibo Hot Search) | Mode B (`dom-observer-overlay`) | Ranked topics, heat & original topic links (no login on `s.weibo.com/top/summary`) | Supported |
| Hacker News / LINUX DO | Mode A (`css-skin`) | Site categories / Hot | Planned (Phase 2) |

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Alt + V` or double-tap `Esc` | Toggle Boss Key screen (works everywhere outside text inputs) |
| Hold `Shift` + hover media badge | Show `160px` grayscale media peek preview |
| `Alt + 1..9` | Switch tabs in Dark IDE skin |
| `1..9` | Switch sheet tabs in Cloud Sheet skin / Mode A |
| `j / k` or `Down / Up` | Move selected row / card |
| `Space` | Toggle detail drawer (Mode B Sheet) or expand/collapse post (IDE / Mode A) |

## Permissions & Privacy

DeskCamo requests the minimum Chrome Manifest V3 permissions required and never requests `<all_urls>`:

| Permission | Purpose |
|---|---|
| `storage` | Save skin, template, privacy shield toggles, local bookmarks, and read markers locally in `chrome.storage.local` |
| `activeTab` | Apply or pause the reading skin on the current tab when clicked from the popup |
| `scripting` | Dynamically register/inject the content script only for sites you explicitly authorize |
| `optional_host_permissions` | Requested strictly on demand when you enable a site (`https://www.zhihu.com/*`, `https://x.com/*`, `https://twitter.com/*`, `https://www.reddit.com/*`, `https://old.reddit.com/*`, `https://reddit.com/*`, `https://www.v2ex.com/*`, `https://v2ex.com/*`, `https://xueqiu.com/*`, `https://www.xueqiu.com/*`, `https://www.binance.com/*` for Square reading pages, `https://weibo.com/*`, `https://www.weibo.com/*`, and `https://s.weibo.com/*` for Hot Search) |

The extension itself makes zero external backend, analytics, or private API requests (`fetch`, `XMLHttpRequest`, `WebSocket`, and `sendBeacon` are absent from the runtime). When you choose to preview or reveal embedded images or videos inside the reading view, your browser loads the original page-supplied media URLs directly from the site's own CDN, just as on the native page. Zero cookies or browsing history are collected.

## Development Commands

```bash
pnpm dev        # Start WXT development server with HMR
pnpm typecheck  # Run TypeScript type check
pnpm test       # Run Vitest unit & compliance suite
pnpm build      # Auto-bump the last version segment, build release/chrome-mv3, and zip release/deskcamo-*-chrome.zip (pass -- --no-bump to keep version unchanged)
```

## Project Structure

```text
DeskCamo/
├── entrypoints/
│   ├── background.ts          # Dynamic script registration & permission sync
│   ├── deskcamo.content.ts    # Shadow DOM mount, tab mask, boss key, SPA & bfcache hooks
│   └── popup/                 # Extension toolbar popup UI
├── src/
│   ├── adapters/              # PlatformAdapter implementations (zhihu.ts, x.ts, reddit.ts, v2ex.ts, xueqiu.ts, binance.ts, weibo.ts, utils.ts)
│   ├── config/                # Brand copy & single-source site registry
│   ├── core/                  # Storage, code templates, tab mask, boss key detector
│   ├── styles/                # Shadow DOM styles & scoped Zhihu host CSS
│   ├── types/                 # UnifiedPost, SiteTab, PlatformAdapter, runtime messages
│   └── ui/                    # DarkIdeView, CloudSheetView, BossScreenOverlay, MediaPeekPreview
├── public/
│   ├── _locales/              # en & zh_CN extension manifest strings
│   └── icon/                  # 16 / 48 / 128 px extension icons
└── tests/                     # Vitest + jsdom unit and compliance test suite
```

## Contributing

Contributions and new site adapters are welcome! Every site integrates through the `PlatformAdapter` contract in `src/types/index.ts`. Please ensure all checks pass before opening a PR:

```bash
pnpm typecheck && pnpm test && pnpm build
```

## Author & Follow

Built by **Dasheng (`@shengxinjing` / 花果山大圣)**:

- GitHub: [@shengxinjing](https://github.com/shengxinjing)
- X: [@shengxj1](https://x.com/shengxj1)
- YouTube: [@shengxj](https://www.youtube.com/@shengxj)
- Bilibili: [花果山大圣](https://space.bilibili.com/26995758)
- Xiaohongshu: [花果山大圣](https://www.xiaohongshu.com/user/profile/5c7f6b130000000016008ed7)
- Douyin: Search Douyin ID `itdasheng` (花果山大圣)

## Disclaimer & License

This extension is a client-side CSS/DOM reading theme designed for distraction-free browsing and visual privacy in open workspaces. It does not scrape private endpoints, automate interactions, or bypass paywalls. Please comply with your local workplace and website policies.

Released under the [MIT License](./LICENSE).
