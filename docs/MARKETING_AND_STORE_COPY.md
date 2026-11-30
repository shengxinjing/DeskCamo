# 商店上架与多平台传播文案库（内外双口径）

> **核心原则**：
> - **Chrome Web Store（对内过审）**：绝对克制、正向生产力、零第三方商标（不提 `VS Code`、`Excel`、`飞书`、`Lark`、`Google Sheets`、`Slack`）。
> - **社媒与开源社区（对外引爆）**：轻松幽默、狠打「摸鱼放松 / 装忙反差 / 免费开源」钩子，驱动评论区 `@同事` 转发与涨粉。

---

## 一、Chrome Web Store 过审安全文案（英文 + 中文）

### 英文版（主上架语言，覆盖全球与国内 Chrome 用户）

- **Extension Name Options**（最终定名后任选其一）：
  - `BusyKoi - Code & Spreadsheet Reading Theme`
  - `DeskCamo - Minimalist Code & Sheet Web Reader`
  - `KoiGrid - Distraction-Free Code & Grid Theme`
- **Short Description（<= 132 字符，实测 118 字符）**：
  > Restyle noisy web feeds into a calm dark code editor or clean spreadsheet layout for distraction-free private reading.
- **Full Store Description**：
  ```text
  Read busy web feeds in a calm, structured, distraction-free workspace.

  BusyKoi (DeskCamo) is a 100% free, local-first reading theme extension that transforms cluttered social feeds into two clean, high-density layouts you already love working in:

  - Dark IDE Theme: Reflows posts into tidy monospace code blocks and comments, with replies organized in a bottom log panel and site categories in a clean tab bar.
  - Cloud Sheet Theme: Organizes posts into scannable spreadsheet-style rows with keyboard navigation (j/k, arrow keys), an expandable detail bar for long reads, and bottom sheet tabs.
  - Visual Privacy & Media Shield: Collapses distracting images and auto-playing videos by default. Hold Shift and hover whenever you want a quick low-saturation thumbnail preview.
  - Instant Focus Toggle (Alt+V): Switch cleanly to a neutral workspace screen and customize tab title/icon masking for open offices, cafes, and shared monitors.

  Privacy First & Zero Tracking:
  - 100% local CSS and DOM restyling inside your browser.
  - Zero backend servers, zero analytics, zero API scraping, and zero cookie collection.
  - Site permissions are requested strictly on demand only for websites you explicitly enable.

  Free and open-source forever. Built for calm, focused reading.
  ```
- **Permission Justification（提交审核单用途说明）**：
  - `storage`: Saves user theme selection (Dark IDE / Cloud Sheet), media collapse preference, and custom tab-masking settings locally in Chrome storage.
  - `activeTab` / `optional_host_permissions`: Applies client-side CSS and Shadow DOM reading skins only on sites the user explicitly activates. No user data leaves the device.

### 中文版（商店本地化 `_locales/zh_CN`）

- **简短说明**：将嘈杂信息流原地切换为极简代码编辑器或电子表格阅读界面，默认折叠媒体降噪，适合开放办公区隐私阅读。
- **详细介绍**：
  > 100% 免费开源、纯本地运行的极简网页阅读皮肤插件。无需账号、不调用任何私有接口、不上传浏览记录，一键将信息流重排为更专注、更护眼的深色代码编辑风或云端表格风，并支持快捷键切换视图与媒体默认折叠降噪。

---

## 二、社媒爆款传播文案（摸鱼放松向，免费涨粉磁铁）

### 1. 15 秒必爆短视频分镜脚本（B 站 / 小红书 / 抖音 / 视频号通用）

| 时间 | 画面（第一视角工位实拍） | 旁白 / 字幕（轻松口吻） |
|---|---|---|
| `0-3s` | 从工位后方斜拍电脑屏幕：满屏深色代码（或翠绿数据报表），氛围极度专注 | 「同事路过以为我在改高并发代码……」 |
| `3-7s` | 镜头猛地推进放大：代码注释里竟是推特 AI 热帖，点底部 Sheet 标签秒切「知乎热榜」表格 | 「其实注释里在刷推特，切个表还在看知乎热榜！」 |
| `7-11s` | 演示按住 `Shift` 悬停弹出迷你灰阶微窥图，松手消失；接着按一下 `Alt+V` 秒切真工作代码 | 「大图默认隐身，老板走近按一下 `Alt+V`，一秒切回正经代码。」 |
| `11-15s` | 弹出圆润微笑的摸鱼锦鲤小鱼 Logo + GitHub 主页画面 | 「周末随手搓的，**100% 免费开源不收费**，觉得好玩点个关注，拿走慢慢摸！」 |

### 2. 小红书图文 / 视频文案

- **标题备选**：
  1. 写了款免费摸鱼插件，装上之后刷推特和知乎像在写代码😂
  2. 打工人自救！一键把知乎和 X 变成深色 IDE 和表格，还完全免费
  3. 谁懂啊，工位摸鱼终于不用秒切 Alt+Tab 了（免费开源）
- **正文**：
  > 以前在工位想趁午休或脑子卡壳时刷两眼知乎和 X，满屏大图太显眼，总怕路过的同事社死😅
  >
  > 参考当年很火的网页微信云笔记插件，周末花 1 天自己搓了个免费 Chrome 小插件 **「忙里偷鱼 BusyKoi」**（也可以叫 `DeskCamo`）：
  >
  > 1. **程序员模式**：帖子直接藏进深色代码注释里，评论在底部终端面板滚，左边文件树切分类和 Lists；
  > 2. **打工人表格模式**：热榜秒变云端数据表，点哪行在顶部 `fx` 栏默默看全文，纯键盘上下刷；
  > 3. **防社死小细节**：图片视频默认全折叠（按住 `Shift` 才悄悄看一眼），还有 `Alt+V` 一键老板键；
  > 4. **纯改前端样式、零接口**：不碰账号不上传任何数据，**完全免费开源，不收一分钱**！
  >
  > 顺手给它画了个眯眼吐泡泡的摸鱼小锦鲤 Logo 🐟 代码尾巴 `<` + 表格鱼鳞，看着就挺松弛的～
  >
  > 大家还希望支持哪些摸鱼站点？（V2EX / 小红书网页版 / Reddit / 雪球？）评论区点菜，呼声高的我下周继续加！
  >
  > `#打工人摸鱼神器 #Chrome插件推荐 #独立开发 #开源项目 #程序员日常 #办公好物`

### 3. V2EX「分享创造」首发贴模板

- **标题**：`[分享创造] 周末搓了个 100% 免费开源的摸鱼换皮插件：把 X 和知乎变成深色 IDE / 电子表格，零接口纯前端`
- **正文要点**：
  - 致敬当年 `YGYOOO/WeChat-Shelter` 2 小时做出 852 Stars 的极客精神；
  - 交代关键工程细节（V2EX 佬友最爱看）：为什么知乎能纯 CSS 换皮，而 X 因为 React 虚拟列表绝对定位必须走 `MutationObserver` + Shadow DOM + 原生 `.click()` 透传才能做到 **0 接口调用且不重叠**；
  - 明确承诺：**永久免费、无后端、无统计、全开源（MIT）**，欢迎 PR 新站点 Adapter（下一批优先 V2EX / HN / LINUX DO）。

### 4. 海外 X（Twitter）& Reddit `r/SideProject` 英文发布稿

- **Hook**：
  > I built a 100% free, open-source Chrome extension that turns noisy X & web feeds into a calm Dark IDE or Spreadsheet view - zero API calls, zero backend, 100% local CSS/DOM restyling.
  >
  > - Posts become clean code comments or spreadsheet rows
  > - Images collapse by default (hold `Shift` to peek)
  > - Press `Alt+V` for an instant clean workspace toggle
  > - Even handles X's virtualized timeline cleanly via `MutationObserver` + Shadow DOM without touching a single API endpoint.
  >
  > Free forever on GitHub. What site should I add an adapter for next? (Reddit / HN / Substack?)

---

## 三、插件内部克制引流栏文案（状态栏最右侧，绝不弹窗）

- **常驻极小状态栏按钮**：`🐟 免费开源 · 关注作者`（英文：`🐟 Free & OSS · Follow`）
- **点击后展开的轻量 Popover 面板文案**：
  - 标题：`100% 免费开源 · 祝你摸鱼愉快`
  - 副标题：`本插件完全本地运行、零接口、永不收费。如果帮你在工位喘了口气，欢迎顺手点个 Star 或关注作者：`
  - 作者公开主页（已纳入全局 `/author-card` 真源 `~/vibe/dotfiles/agents/skills/author-card/profile.json`）：
    - `GitHub`：`https://github.com/shengxinjing`（插件上线后可直链本项目仓库求 Star）
    - `B 站`：`https://space.bilibili.com/26995758`
    - `小红书`：`https://www.xiaohongshu.com/user/profile/5c7f6b130000000016008ed7`
    - `X（Twitter）`：`https://x.com/shengxj1`
    - `YouTube`：`https://www.youtube.com/@shengxj`
    - `抖音`：抖音号 `itdasheng`（扫码原图见全局 `author-card/assets/douyin-qr.png`）
    - `可选赞赏 / Buy Me a Coffee`（备注：英国工签期间正式开启收款前请先核实合规边界，首发阶段可先仅保留免费关注与 Star）
