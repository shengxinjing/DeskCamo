# 项目产品与技术方案（PRD & Architecture）

> **来源归档**：同步自 `writing/职场伪装阅读器Chrome插件-IDE与表格风刷社媒方案.md`（编号 `I-070`），日期 `2026-11-29`。  
> **核心定位**：100% 免费开源 Chrome MV3 插件 —— **零接口纯前端换皮 × Dark IDE 代码风 / Cloud Sheet 云表格风 × 站内 Tab 分类切换 × 摸鱼放松美学**。

---

## 一、竞品洞察与差异化定位

| 参考先例 / 竞品 | 市场验证信号 | 我们的差异化突破口 |
|---|---|---|
| **[YGYOOO/WeChat-Shelter](https://github.com/YGYOOO/WeChat-Shelter)** | 2 小时写出、网页微信换皮云笔记，商店名「悄悄上微信」，免费开源获 **852 Stars / 121 Forks** | 沿用「免费开源 + 轻量纯前端换皮 + 摸鱼爽点」爆款基因，把阵地升级为 2026 高频刚需 **X + 知乎 + V2EX + Reddit** |
| **VSCode Zhihu** | 把知乎变成编辑器、底部 Terminal 看评论、`Alt+V` 老板键 | 仅知乎单平台、仅代码风；我们升级为 **跨平台 + IDE / 云表格双皮肤**，兼顾程序员与非技术白领 |
| **GPTDisguise**（5,000+ 用户） | 把 AI 聊天框伪装成在线文档，登上 TechRadar | 验证海外用户对「开放办公区防社死 + 工作台皮肤」有真实下载与自发传播欲 |
| **Workmask / Focus Cloak**（仅 5-8 用户） | 仅在网页外层套一层假办公软件边框 | **反面教材**：纯套壳假框一眼穿帮；核心必须是「把社媒内容本身重排成代码注释或表格单元格」 |

### 商业与传播原则
- **100% 免费，零付费墙**：不设会员订阅、不写支付与后端；把产品做成 **个人 IP 涨粉磁铁 + 开源名片**，只在 IDE 状态栏最右侧 / 表格底栏放极克制的 `★ 免费开源 · 关注作者 / 请喝咖啡` 按钮。
- **内外双口径分离**：
  - **社媒传播（对外引爆）**：狠打「摸鱼放松 / 装忙反差 / 15 秒工位实拍」；
  - **Chrome 商店上架（对内过审）**：写为「无干扰极简代码/表格阅读主题 · 去广告降噪 · 办公区隐私防窥」。

---

## 二、品牌命名与原创 Logo 资产（开工前二选一拍板）

### 5 组「摸鱼放松梗」双语品牌名（已检索排雷，零已知扩展/大厂商标冲突）

1. **忙里偷鱼 · BusyKoi**〔首选推荐〕——「忙里偷闲 × 摸鱼」谐音绝配；外看很忙（`Busy`），内里像锦鲤一样悠闲放松（`Koi`），过审极安全（`busykoi.app` / `.dev`）。
2. **摸鱼皮肤 · MoyuSkin** —— 直给超级搜索词，小红书 / B 站 / V2EX 传播效率最高（`moyuskin.app` / `.dev`）。
3. **带薪划水 · LoafGrid** —— 英语地道摸鱼词 `loaf` × 代码表格网格 `Grid`，海内外打工人秒懂（`loafgrid.app` / `.dev`）。
4. **鱼游码表 · KoiGrid** —— 摸鱼彩蛋 × 日式禅意松弛感，Chrome 商店审美最耐看（`koigrid.app` / `.dev`）。
5. **偷闲小鱼 · ChillKoi** —— 治愈松弛呼吸感，与微笑吐泡泡的小鱼 Logo 天作之合（`chillkoi.app` / `.dev`）。

> 备选硬核风：**工位迷彩 · DeskCamo** / **班味表格 · BossGrid** / **双面工位 · AltDesk** / **隐流面纱 · FeedVeil** / **码表庇护所 · FeedShelter**。

### 两套已落盘的原创 Logo 包（均含 `SVG` + `16 / 48 / 128 / 512 px` 透明 PNG）
- **主推 · 摸鱼放松小鱼版**：`assets/logos/busykoi/`（眯眼微笑橘金锦鲤 + 青蓝 `<` 代码尾 + 翠绿 `2×2` 表格鱼鳞 + 温柔海浪泡泡）
- **备选 · 硬核双面切屏版**：`assets/logos/deskcamo/`（深色浏览器窗口斜切对半分：左 IDE 代码 `<` / 右 Cloud Sheet 单元格）

---

## 三、双皮肤视觉与交互设计规范

### 皮肤 1：Dark IDE 代码编辑器风（通用原创深色编辑器 UI，禁止使用官方商标）
1. **三栏布局**：
   - 左侧极窄 **Activity Bar**：资源管理器（平台与分类树）、过滤搜索、本地收藏、皮肤与老板键设置。
   - 左侧 **Explorer 文件树**：将当前站点的分类、热榜与 X Lists 渲染成目录结构（如 `src/x/for-you.ts`、`src/x/list-ai-agents.ts`、`src/zhihu/hot-rank.json`）。
   - 顶部 **Editor Tabs**：平铺可切换标签页，支持点击或 `Alt + 1~9` 快速切换。
2. **4 种代码文案伪装模板（一键切换）**：
   - `TypeScript`：标题变 `export interface Thread_xxx`，正文拆成带缩进的 `/** JSDoc 注释 */`，点赞/评论数变类型字段或断言。
   - `Python`：正文藏进 `"""docstring"""` 与 `# NOTE:` 注释。
   - `Go` / `JSON`：适配后端与接口日志排查画风。
3. **评论区 = 底部 `TERMINAL` / `PROBLEMS` 面板**：
   - 评论按日志行流式展示：`[10:24:11 INFO] @handle (likes=182): 评论正文...`。

### 皮肤 2：Cloud Sheet 云表格风（通用原创电子表格 UI，禁止使用官方商标）
1. **高仿真工作表布局**：
   - 顶部极简工具栏：筛选（真可按关键词/最小点赞过滤）、排序（热度/时间）、列宽紧凑度、皮肤切换。
   - **顶部 `fx` 公式栏 / 右侧详情抽屉**：选中任意一行时，在加宽的 `fx` 栏或右侧批注抽屉完整展开长文与评论，外观与核对表格备注完全一致。
   - **底部 Sheet 标签栏**：`[ 推荐 ] [ 关注 ] [ 热榜 ] [ AI 列表 ]` 一键切换当前站点原生分类与热榜。
2. **结构化列映射**：
   - `A` 序号/热度 · `B` 分类彩色胶囊 · `C` 作者/来源 · `D` 标题/正文摘要（单行截断） · `E` 互动指标 · `F` 阅读标记（已读/收藏）
3. **纯键盘高速浏览**：`↑ / ↓` 或 `j / k` 移动选中行、`Space` 展开/收起全文抽屉、`1-9` 切底部 Sheet Tab。

### 三重防社死护盾
1. **三档图片/视频控制**：
   - 默认档：完全折叠图片与视频，仅显示一行低调提示 `// [media: 2 images · hold Shift to peek]`，视频强制静音不自动播放；
   - 微窥档：按住 `Shift` + 鼠标悬停时，在右下角弹出 `160px` 低饱和/灰阶迷你预览图，松手即消失；
   - 彩蛋档（V2 可选）：极客 ASCII 字符画预览。
2. **真工作态老板键（`Alt+V` 或双击 `Esc`）**：瞬间切回可滚动的拟真工作屏（内置干净的 TypeScript 工具源码或季度 OKR 数据表，支持用户本地自定义贴入脱敏模板）。
3. **动态伪装标签页 Title 与 Favicon**：开启皮肤时自动将 `document.title` 改为如 `useFeedParser.ts - workspace` 或 `Q4-Metrics-Sheet`，并替换标签页小图标为通用极简代码/文档图标。

---

## 四、零接口纯前端技术架构

### 1. 两类站点的分流策略（核心避坑！）
- **模式 A：常规流式 DOM 站点（知乎、V2EX、LINUX DO、微博热搜、豆瓣）**
  - **做法**：纯 CSS 样式覆盖 + 在页面边缘挂载 Shadow DOM 外壳（顶栏 Tabs、左侧 Explorer、底部状态栏/Sheet 标签）。
  - **优点**：100% 复用站点原生点赞、收藏、展开全文、评论加载与分类 Tab，开发极快且永不触碰风控。
- **模式 B：React 虚拟滚动站点（X / Twitter）**
  - **避坑原因**：X 使用 `position: absolute; transform: translateY(...)` 动态计算每条推文像素高度，且类名混淆（`css-175oi2r`）。若用纯 CSS 强行压矮每条推文，虚拟列表会立刻算错偏移量，导致卡片重叠或大段空白。
  - **零接口正确解法**：
    1. 保留原生页面在底层正常渲染（隐藏或置于底层容器）；
    2. 通过 `MutationObserver` 监听稳定语义选择器（如 `article[data-testid="tweet"]`、`[data-testid="tweetText"]`、`[data-testid="User-Name"]`、`time`、`[data-testid="like"]`），按推文 URL/ID 去重提取为 `UnifiedPost[]`；
    3. 在全屏隔离的 **Shadow DOM** 内将 `UnifiedPost[]` 渲染为丝滑的 Dark IDE 或 Cloud Sheet 视图；
    4. 用户在 Shadow DOM 滚动到底部时，程序化同步滚动底层原生容器触发 X 自动分页加载；
    5. 用户切换 `For You / Following / Lists` 或点击点赞/书签时，直接转发 `.click()` 到对应的原生 DOM 节点，全程 **0 接口请求**。

### 2. 标准化数据与适配器契约（便于后续扩展 18+ 平台）

```ts
export interface UnifiedComment {
  id: string;
  author: string;
  body: string;
  publishedAt?: string;
  likes?: number;
}

export interface UnifiedPost {
  id: string;
  platform: 'x' | 'zhihu' | 'v2ex' | 'hn' | 'reddit' | 'linuxdo' | 'rss' | string;
  tabKey: string;
  title?: string;
  body: string;
  author: { name: string; handle?: string };
  publishedAt: string;
  metrics: { likes?: number; replies?: number; views?: number; heat?: string };
  tags?: string[];
  media?: Array<{ type: 'image' | 'video'; url: string; alt?: string }>;
  url: string;
  comments?: UnifiedComment[];
  /** Optional native DOM hook for zero-API click forwarding */
  nativeElement?: HTMLElement;
}

export interface SiteTab {
  key: string;
  label: string;
  kind: 'feed' | 'hot' | 'list';
}

export interface PlatformAdapter {
  id: string;
  displayName: string;
  mode: 'css-skin' | 'dom-observer-overlay';
  matches(url: URL): boolean;
  getTabs(): SiteTab[];
  switchTab(tabKey: string): void;
  start(onUpdate: (posts: UnifiedPost[]) => void): () => void;
  loadMore?(): void;
  triggerAction?(postId: string, action: 'like' | 'bookmark' | 'open'): void;
}
```

### 3. 平台扩展路线图
- **MVP（Day 1）**：知乎（推荐 / 热榜 / 关注，Mode A）+ X / Twitter（For You / Following / Lists，Mode B）。
- **Phase 2（高性价比开源增量）**：V2EX、Hacker News、Reddit、LINUX DO。
- **Phase 3（呼声驱动扩展）**：掘金 / 少数派 / 36Kr、小红书网页版（仅 DOM 兜底）、微博热搜 / 豆瓣、雪球（Excel 财务表格绝配）、微信读书网页版 / 自定义 RSS。

---

## 五、Day-1 MVP 开发里程碑与验收标准

1. **M1 · 脚手架搭建**：用 `WXT` + TypeScript + React 19 + Tailwind 初始化 MV3 插件，配置 `optional_host_permissions`、选定 Logo 图标与 Popup 开关面板。
2. **M2 · 共用壳层与护盾**：实现 Shadow DOM 渲染框架、Dark IDE 皮肤、Cloud Sheet 皮肤、`Alt+V` / 双击 `Esc` 老板键、Tab 标题/Favicon 伪装、图片默认折叠 + `Shift` 微窥，以及底部极简 `★ 免费开源 · 关注作者` 栏。
3. **M3 · 双站点首发适配**：
   - **知乎适配器**（`zhihu.com`）：推荐流 + 热榜在 IDE 与表格皮肤间一键切换，图片默认折叠，原生展开与点赞可用。
   - **X 适配器**（`x.com`）：`MutationObserver` 提取时间线推文到 Shadow DOM，滚动分页顺滑不重叠，顶部/底部 Tabs 可切换原生 `For You / Following / Lists`。
4. **M4 · 真机验证**：在本地 Chrome `chrome://extensions` 加载构建产物实测知乎与 X：
   - 切换两套皮肤无样式泄漏、无白屏重叠；
   - `Alt+V` 响应 `< 50 ms`；
   - Network 面板确认扩展自身发出 **0 个第三方或平台私有接口请求**；
   - `pnpm build` 与单元测试全部通过。
