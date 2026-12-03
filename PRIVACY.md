# DeskCamo Privacy Policy / 隐私政策

**Effective Date:** December 3, 2026  
**Extension Name:** DeskCamo - Code & Sheet Reading Theme (`DeskCamo 工位迷彩服`)  
**Repository:** [https://github.com/shengxinjing/DeskCamo](https://github.com/shengxinjing/DeskCamo)  
**Hosted Policy Page:** [https://github.com/shengxinjing/DeskCamo/blob/main/PRIVACY.md](https://github.com/shengxinjing/DeskCamo/blob/main/PRIVACY.md)

---

## English Version

### 1. Summary

DeskCamo is a 100% free, open-source, local-first Chrome Manifest V3 browser extension. **DeskCamo does not collect, store on external servers, transmit, sell, or share any personal data or browsing activity.** Everything happens strictly inside your local browser.

### 2. Data We Do NOT Collect

DeskCamo does **not** collect, log, or transmit:

- Personally identifiable information (name, email, account ID, IP address)
- Authentication credentials, session tokens, or cookies
- Browsing history, search queries, or visited page contents
- Analytics, crash telemetry, usage statistics, or advertising identifiers
- Financial, payment, location, or health information

### 3. Zero Extension Network Requests & Zero Remote Code

- DeskCamo operates with **zero developer-backend servers**, **zero analytics SDKs**, and **zero private API calls**.
- The extension runtime contains no `fetch()`, `XMLHttpRequest`, `WebSocket`, or `navigator.sendBeacon()` calls (verified by automated compliance tests in `tests/compliance.test.ts`).
- DeskCamo only reads DOM elements already rendered in your active browser tab on websites you explicitly enable, and renders a local Shadow DOM reading theme (Dark IDE or Cloud Sheet) directly in your browser.
- Embedded images and videos are collapsed by default. When you choose to preview or reveal embedded media inside the reading view, your browser loads the original page-supplied media URLs directly from that website's own media CDN, just as on the native page.
- All extension code is bundled locally inside the Chrome Web Store package. No remote code is fetched or executed.

### 4. Local-Only Browser Storage (`chrome.storage.local`)

To remember your reading preferences across browser sessions, DeskCamo stores general settings (`deskcamo_settings_v1`) and each site’s selected view (`deskcamo_skin_<site>`) in `chrome.storage.local` on your device. This data never leaves your browser and includes only:

- Active reading theme (`ide` or `sheet`) and IDE syntax template (`ts`, `python`, `go`, `json`)
- Media display preference (`collapsed` or `visible`) and tab title/icon masking preference (`maskTab`)
- Focus screen toggle (`bossKeyEnabled`) and optional user-entered focus screen text templates (`customBossCode`, `customBossSheet`)
- Per-site activation switches (`zhihu`, `x`, `reddit`, `v2ex`, `xueqiu`, `binance`, `weibo`)
- Local reading helpers created by you: local bookmarks (`localBookmarks`), bounded read-item IDs (`readPostIds`, capped at 500 entries), and paused page paths (`pausedPages`, capped at 200 entries)
- Layout preferences (`sheetDensity`, `sheetWrap`, `terminalHeight`)

### 5. Permissions Used & Minimal Scope

DeskCamo follows the principle of least privilege and does **not** request `<all_urls>` or broad host access:

- **`storage`**: Saves and reads your local extension preferences in `chrome.storage.local`.
- **`activeTab`**: Lets the popup detect whether the current tab matches a supported site and lets you trigger the theme or focus screen on the active tab.
- **`scripting`**: Dynamically registers and injects the local reading-theme content script only on supported origins you explicitly enable.
- **`optional_host_permissions`** (requested strictly on demand when you toggle a site ON):
  - `https://www.zhihu.com/*`
  - `https://x.com/*`, `https://twitter.com/*`
  - `https://www.reddit.com/*`, `https://old.reddit.com/*`, `https://reddit.com/*`
  - `https://www.v2ex.com/*`, `https://v2ex.com/*`
  - `https://xueqiu.com/*`, `https://www.xueqiu.com/*`
  - `https://weibo.com/*`, `https://www.weibo.com/*`, `https://s.weibo.com/*` (desktop navigation detection and Hot Search ranking views)
  - `https://www.binance.com/*` (the extension runs only on supported Square reading pages)

### 6. Your Control & Data Deletion

You remain in complete control at all times:

- **Disable or pause any site/page**: Toggle any site switch OFF in the DeskCamo popup or click "Pause current page" to view the original webpage immediately.
- **Revoke site access**: Open `chrome://extensions` -> DeskCamo -> Details -> Site access to revoke any granted domain at any time.
- **Delete all local preferences**: Uninstall the extension or clear extension storage in Chrome to permanently remove all saved preferences.

### 7. Chrome Web Store User Data Policy Compliance

DeskCamo's use of information received from Chrome APIs strictly adheres to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements. Because DeskCamo does not collect or transmit user data off-device, no user data is ever transferred to third parties or used for advertising, profiling, or creditworthiness.

### 8. Changes & Contact

If this policy is updated in future versions, the revised policy will be published in this repository and on the hosted policy page with an updated effective date.

For privacy questions or security reports, please open an issue at:  
[https://github.com/shengxinjing/DeskCamo/issues](https://github.com/shengxinjing/DeskCamo/issues)

---

## 中文版（简体中文）

**生效日期：** 2026 年 12 月 3 日  
**扩展名称：** DeskCamo 工位迷彩服 - 极简代码与表格阅读皮肤

### 1. 核心承诺

DeskCamo 是一款 **100% 免费开源、纯本地运行、零后端、零埋点** 的 Chrome Manifest V3 浏览器扩展。**DeskCamo 不会收集、上传、存储到外部服务器、出售或向任何第三方共享您的个人数据或浏览记录。** 所有页面皮肤渲染均仅在您的本地浏览器内完成。

### 2. 我们不收集任何数据

DeskCamo **不收集、不记录、不上传**以下任何信息：

- 个人身份信息（姓名、邮箱、账号 ID、IP 地址等）
- 登录凭证、Cookie 或会话令牌
- 浏览历史、搜索记录或网页正文内容
- 统计埋点、崩溃遥测、使用分析或广告标识符
- 支付、位置或健康等任何敏感信息

### 3. 扩展零网络请求与零远程代码

- 本扩展**无开发者后端服务器、无第三方统计 SDK、无平台私有接口调用**。
- 扩展运行时代码中不包含任何 `fetch()`、`XMLHttpRequest`、`WebSocket` 或 `navigator.sendBeacon()` 调用（并由仓库内自动化合规测试 `tests/compliance.test.ts` 持续校验）。
- 扩展仅在您主动开启的受支持网站上，读取浏览器当前标签页已渲染的页面 DOM 结构，在本地 Shadow DOM 中渲染极简代码编辑器（Dark IDE）或表格（Cloud Sheet）阅读视图。
- 信息流中的图片与视频默认处于折叠状态；当您主动选择微窥或展开内嵌媒体时，浏览器会像访问原生页面一样直接从该网站自身的媒体 CDN 加载页面原链接。
- 所有脚本均随扩展安装包完整打包并在本地执行，不加载或执行任何远程代码。

### 4. 仅限本地存储的配置数据（`chrome.storage.local`）

为在浏览器重启后保留您的个人偏好，DeskCamo 仅在您的本地设备 `chrome.storage.local` 中保存通用配置（`deskcamo_settings_v1`）和各站点选用的阅读视图（`deskcamo_skin_<site>`），绝不离开您的浏览器，内容仅包含：

- 阅读皮肤（`ide` / `sheet`）与 IDE 代码模板（`ts` / `python` / `go` / `json`）
- 媒体折叠偏好（`collapsed` / `visible`）与标签页标题/图标伪装开关（`maskTab`）
- 专注覆盖屏开关（`bossKeyEnabled`）及您自行编辑的专注屏文本模板
- 各受支持站点的启停状态（`zhihu`、`x`、`reddit`、`v2ex`、`xueqiu`、`binance`、`weibo`）
- 本地阅读辅助数据：本地书签（`localBookmarks`）、最多 500 条已读帖子 ID（`readPostIds`）与最多 200 条当前页暂停路径（`pausedPages`）
- 界面排版偏好（行距密度 `sheetDensity`、自动换行 `sheetWrap`、底部终端高度 `terminalHeight`）

### 5. 最小化权限说明

DeskCamo 严格遵循最小权限原则，**绝不申请 `<all_urls>` 宽泛权限**：

- **`storage`**：仅用于在本地 `chrome.storage.local` 保存与读取上述个人阅读设置。
- **`activeTab`**：用于在您点击扩展弹窗时识别当前标签页所属站点，并对当前标签页执行启停皮肤或切换专注屏。
- **`scripting`**：用于仅向您主动启用并授权的受支持站点动态注册/注入本地阅读皮肤脚本。
- **`optional_host_permissions`**（按需授权，仅在您手动开启对应站点开关时向 Chrome 申请）：
  - `https://www.zhihu.com/*`
  - `https://x.com/*`、`https://twitter.com/*`
  - `https://www.reddit.com/*`、`https://old.reddit.com/*`、`https://reddit.com/*`
  - `https://www.v2ex.com/*`、`https://v2ex.com/*`
  - `https://xueqiu.com/*`、`https://www.xueqiu.com/*`
  - `https://weibo.com/*`、`https://www.weibo.com/*`、`https://s.weibo.com/*`（在主站识别进入热搜的导航，仅在热搜榜显示阅读视图）
  - `https://www.binance.com/*`（扩展仅在受支持的币安广场阅读页面运行）

### 6. 数据控制与清除方式

- **随时暂停或关闭**：在扩展弹窗中关闭对应站点开关或点击「暂停当前页」，即可立即恢复原始网页。
- **随时撤销域名权限**：在 `chrome://extensions` -> DeskCamo -> 详细信息 -> 网站访问权限 中可随时撤销任意域名授权。
- **彻底清除本地设置**：卸载扩展或清除 Chrome 扩展存储数据，即可永久删除所有本地阅读设置。

### 7. 联系方式

如对隐私政策或安全问题有任何疑问，欢迎在 GitHub 仓库提交 Issue：  
[https://github.com/shengxinjing/DeskCamo/issues](https://github.com/shengxinjing/DeskCamo/issues)
