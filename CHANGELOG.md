# Changelog

本文件记录 @heartacker/dsh-diagram-view 的全部版本。格式参照 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)。

## [1.19.0] — 2026-12-17

### 变更

- **图库收敛为会话级单入口**：移除侧栏面板列表的「图库」图标与 `main` 主面板注册（不再占用 `sidebar.panellist` / `main` 槽位），图库只保留会话头部「对话 | 轨迹」右侧的第三个 tab（`conversation.view`）—— 图库是会话级的浏览入口，不再出现在应用侧栏。同一组件不变：按会话分组、标题/源码搜索、点击卡片直达画廊；画廊、11 种围栏渲染与文档预览导出均不受影响。

### 修复

- **导出 E2E 适配 1.18.0 的头部导出槽位**：测试 harness 此前只挂载 `sidebar.right.tab.document` 正文组件，而 1.18.0 起 ⤓ HTML 按钮已移入 `sidebar.right.tab.document.action` 头部槽位、正文粘性条移除 —— 按钮在测试页缺席，settle 断言（含 `doc.querySelector('.dsh-diagram-view-docexport-button')` 作用域错误）必然超时。现 harness 同步挂载头部槽位（与宿主一致），断言改为在 `document` 上找头部按钮，等待改为 Node 侧有界轮询。**1.18.0 起 CI 的导出 E2E 实际一直是红的，本版转绿。**

## [1.18.0] — 2026-12-14

### 变更

- **⤓ HTML 导出按钮移入文档预览头部工具栏**（适配 DSH 0.3 的新槽位）：注册 `sidebar.right.tab.document.action`（keyed，按激活渲染器 id 派发）—— 按钮出现在宿主头部一排（刷新按钮前），且**只在本插件的 Markdown 渲染器激活时显示**；正文顶部原有的粘性导出条移除。流式读取中禁用；瞬时状态（正在生成 / 已导出 / 失败）改为按钮下方的浮动气泡。

## [1.17.0] — 2026-12-11

### 新增

- **`.md` 预览导出单文件 HTML**：预览顶部新增粘性导出条（文件读取完成后可用），**⤓ HTML** 下载单文件快照 —— 克隆当前渲染结果（图表以 SVG 内嵌、图片尽力转 data: URL），从页面收割适用 CSS、把 `var()` 主题变量解析成字面值，并把宿主祖先类搬到导出壳上让作用域后代选择器继续命中，**离线双击即看**。文件自带 `@media print` 规则（页边距、图表/表格不跨页断裂、颜色保真、`color-scheme:light`），后续用浏览器打印或任意工具转 PDF 都顺。导出与预览同源同渲染，不存在第二套渲染器。文件流式读取期间按钮禁用；交互性装饰（卡片操作钮、加载按钮）在快照中剥除，React 受控 textarea 转写为携带实时文本的 pre；固定像素的 SVG 注入 viewBox 以便整页缩放。
- **导出固定浅色纸面，与会话主题无关**：宿主把暗色面板挂在 `body[data-ds-dark-theme]`（浅色为 body 默认值），收割 CSS 期间**同步摘下该属性**、级联整体落到浅色后复原 —— 同一 JS 任务内完成，浏览器不绘制中间态，无闪烁、无宿主事件。跟随主题的图表（mermaid / echarts / SMILES）通过新增的**导出期 scheme 强制**（window 单例 `exportSchemeStore`，`useScheme` 订阅、`schemeSource` 优先读取）先重渲染为浅色：画廊登记流（galleryLog）静默检测等待全部 SVG 落地后再快照，导出完自动复原会话主题。暗色、浅色会话导出的文件逐字节同观感，转 PDF 不吃墨。
- 新增 `build/tests/export-test.mjs`（第四套 jsdom 测试）：文件名词干、var() 解析（含回退与保留）、CSS 收割（保留命中规则、丢弃未命中与 @keyframes、@media 重包裹）、独立 HTML 结构（按钮剥除、textarea 转写、viewBox 注入、data: URL 图片不动、祖先类搬运、打印基础规则）、暗色会话浅色纸面（浅色值解析、暗色值与暗色作用域规则缺席、body 属性复原）、scheme 强制与复原、以及快照不触碰活 DOM。
- 新增 `build/tests/e2e-export.mjs`（真浏览器 E2E）：**暗色会话**下 demo.md 全家族渲染，点击真实 ⤓ HTML 按钮、捕获浏览器下载，验证浅色底/浅色规则、暗色值缺席、mermaid 由暗色填充重渲染为浅色填充、会话主题复原，并把导出文件作为新页面加载验证其独立可渲染。
- render-test 新增导出条断言：settled 文档按钮可用、流式读取中禁用。

### 修复

- **CSS 收割把普通规则当分组规则丢弃**（本版导出管线开发中抓到）：CSS Nesting 之后 `CSSStyleRule` 自带（通常为空的）`cssRules`，按「有 cssRules 即分组」判断会把所有普通规则整个丢掉 —— 浏览器与 jsdom 皆然。改按 at-rule 头部分支（`@font-face` 收集并重写 url、`@keyframes` 丢弃、`@import` 折叠其规则、`@media`/`@supports`/`@layer` 递归重包裹、其余 `@page` 等跳过）。

## [1.16.0] — 2026-12-04

### 新增

- **真浏览器 E2E 测试层**（Playwright + Chromium）：在宿主替身页面里加载构建产物 + React UMD，真实渲染 mermaid / echarts / smiles 并驱动画廊 —— 键盘翻页、CDP 鼠标侧键、真实尺寸舞台上的滚轮缩放、Esc 关闭。这些路径 jsdom 覆盖不到（无 canvas、无真实布局、无硬件事件管线）；`pnpm run test:e2e` 运行（首次需装一次浏览器），CI 在三套 jsdom 测试之后执行。
- **CI 修复**：工作流改用 `build/pnpm-lock.yaml` 安装构建/测试依赖（此前第一步 `npm ci` 即因缺少根 lockfile 报 EUSAGE，全部 8 次运行均为 failure）；构建后新增**产物新鲜度校验** —— 提交的 `client.js` 必须与当前源码的全新构建逐字节一致，否则红测。

### 修复

- **SMILES 渲染完全失效**（1.12.0 起即坏，本次新 E2E 首跑即抓到）：smiles-drawer 2.4.2 的 CJS 产物是无模块导出的浏览器全局 IIFE，`require()` 拿到空对象，真实浏览器里每个 SMILES 围栏都报「SvgDrawer is not a constructor」。jsdom 本就画不出分子，三套 jsdom 测试对此全盲。vendor 加载器现在依次解包直接导出 / `.default` / `window.SmilesDrawer` 全局。
- **侧键翻页仍触发浏览器后退导航**：此前只对按键 3/4 的 pointerdown preventDefault，而 Chromium 的历史导航是释放时的默认动作 —— 按后退侧键在画廊翻页的同时把整个应用导航走了。现在 pointerup 与 auxclick 也一并吞掉这两个键。
- **复制图片兜底路径 ReferenceError**（潜伏 bug，由源码拆分暴露）：`applyCopyImageResult`（模块作用域）调用 `triggerDownload`（工厂作用域）—— 剪贴板全拒且 PNG 已生成时该路径抛异常，自动下载与失败提示都不会发生。二者现已同处 `lib/` 模块层。

### 变更

- **源码拆分为模块**：3,991 行的 `src/client.src.cjs` 拆为 `src/lib/`（九个无 React 层：常量、i18n、vendor 懒加载、markdown 转写、渲染/栅格化管线、共享 store、样式、下载导出）+ `src/react/`（四个组件组：core 钩子卡片、fences、gallery、surfaces）+ 装配入口；代码经带全行覆盖断言的行区间迁移脚本逐字搬运，三套 jsdom 测试前后输出一致。
- `npm run check` 现在递归语法检查 `src/` 下全部模块。

## [1.15.8] — 2026-12-03

### 修复

- **拖拽平移时灵时不灵**：平移此前只在图片放大溢出舞台时才启用 —— 尺寸刚好的图拖不动。现在**任何时候都能拖动平移**（画布光标常显 grab）；触屏在图未放大时保留滑动翻页，放大后单指平移。
- **单击偶发失灵**：拖拽后若没有产生 click（如右键拖动），「吞 click」标志残留，**下一次真实单击被吞**（沉浸切换没反应）。现在拖拽结束时用 `setTimeout(0)` 清残留 —— click 先于定时器派发，正常吞 click 不受影响。

## [1.15.7] — 2026-12-03

### 修复

- **图片条目复制失败**：聊天图片、预览图片、dsh-image、PlantUML 这类条目的快照是 `<img src>` 包装而非 `<svg>`，塞进 SVG 栅格化管线必然失败。新增**图片专用管线**：`fetch` 取字节（data: / blob: / 同源 / 带 CORS 的远程都通）→ `createImageBitmap` 解码 → canvas 合成（无污染）→ PNG；已是 PNG 且无需底色时直接复用字节。无 CORS 的远程图按浏览器安全模型无法复制，自动降级为下载。复制（Ctrl+C / 🖼）与导出菜单（PNG 三档）统一走路由。

## [1.15.6] — 2026-12-03

### 新增

- **`.md` 预览图片入画廊**：预览里由宿主直渲的图片（相对路径截图、可信内联图）此前从不经过围栏管线，进不了画廊。新增 DOM 同步（与聊天警示块适配器同思路，只加属性/监听、不动结构）：预览容器的 MutationObserver 把**内容图片**登记进会话画廊（盖章 `data-dsh-diagram-view-diagram` 保持 DOM 顺序、光标 zoom-in），**双击打开画廊**；卸载预览自动注销。**徽章行**（同一段落多图）与插件自身卡片内的图片排除在外。

## [1.15.5] — 2026-12-02

### 修复

- **徽章横排**：GitHub 把连续的徽章图片行合成一个段落（一行横排），宿主 markdown 却把软换行当硬换行 —— 同一份 README 在预览里每个徽章掉一行。预览预处理新增 `joinBadgeRows`：**连续的可信图源徽章行合并为一行**再渲染，与 GitHub 观感一致；不可信图源的行保持原样（各自占位卡）。

## [1.15.4] — 2026-12-02

### 新增

- **可信图源白名单**：shields.io / badge.fury.io / badges.gitter.im / GitHub 系图床（githubusercontent.com / github.io / github.com / gitlab.com）的远程图片在 `.md` 预览中**直接内联渲染**，不再转写为点击加载占位卡 —— README 徽章与 GitHub 观感一致，且 `![]()` 标准写法两边通用。未知域仍保持默认不加载（点击发起）。
- 手写 `dsh-image` 围栏指向可信域时同样自动加载。

### 文档

- README 头部新增 shields 徽章行：DSH 插件 / npm 版本 / 下载量 / GitHub stars / last commit / license；
- 「安装」节新增**懒人一键装**：整段复制 text 围栏发给 DSH AI 助手即可代装（含 GitHub 仓库、npm 包名与 `install_bundle` 命令）。

### 说明

- npm 徽章显示 "package not found or too new" 是 shields.io 的数据延迟（包刚发布），稍后自动恢复。

## [1.15.3] — 2026-12-02

### 修复

- **Alt+C 后画廊「失灵」**：Windows Chromium 在裸 Alt 抬起时把焦点抢到应用菜单栏（keydown 的 preventDefault 拦不住），复制其实成功了但后续按键全被菜单吃掉。现在画廊吞掉 Alt 的 keyup；同时全部字母快捷键改按**物理键位 `event.code`** 匹配，中文输入法与 AltGr 布局不再漏键。

### 变更

- README 与 npm 描述重写为**画廊优先**：新增「杀手级功能：全屏画廊」一节（万物入册 / 三套手势 / 沉浸模式 / 复制即所得 / 导出任选 / 批量带走 / 主题跟随 / 热升级安全）。

## [1.15.2] — 2026-12-02

### 修复

- **复制图片失败的真正根因**：mermaid 默认 `htmlLabels` 把文字画进 `<foreignObject>`，独立加载的 SVG 会**污染 canvas**，`toBlob` 抛 SecurityError —— 位图从未生成，复制必然失败。移植 AionUi 的解法（Apache-2.0，重新实现）：栅格化前把 foreignObject 标签**转写为纯 SVG `<text>`**（多行居中、CJK 换行、粗体识别、内联颜色保留；KaTeX 公式快照保留原样）。
- **三层复制降级链**（学 AionUi）：① 异步剪贴板 API（blob Promise 塞进 ClipboardItem 保活点击手势）→ ② 落定 blob 重写 → ③ **遗留 execCommand 复制**（离屏 contentEditable + 图片解码 + 选区复制，突破权限策略拒绝）→ 全拒时自动下载 PNG。每层失败原因记入 `console.warn`。
- PNG 导出路径同样受益（共用栅格化入口）。

## [1.15.1] — 2026-12-02

### 修复

- **复制图片失败**（Chromium 用户激活过期）：栅格化的 blob Promise 直接传入 `ClipboardItem`，`clipboard.write` 在点击手势的有效窗口内先行调用；仍被拒时用已落定的 blob 重试一次。
- **优雅降级**：剪贴板仍拒绝时自动**下载 PNG**并提示「剪贴板被拒，已下载 PNG」，不让用户空手而归；失败原因记入 `console.warn` 便于诊断。

## [1.15.0] — 2026-12-02

### 新增

- **卡片头 🖼 复制图片**：从画廊存储取已定稿的 SVG，以主题底色栅格化成 PNG 写入剪贴板（无 layer 接线，卡片自治）。
- **画廊复制图片**（`Ctrl+C`）：当前图表按 PNG 位图复制，主题底色烘焙，粘贴到任何地方可读。
- **导出格式可选**（`Ctrl+D` 或顶栏「⤓ 导出图片」）：小菜单提供 **SVG（矢量）/ PNG · 浅色底 / PNG · 深色底 / PNG · 透明底**；PNG 以 2x 自然尺寸栅格化，HiDPI 屏幕依旧清晰（交互学自 AionUi 的 diagramExport，外点 mousedown 关闭菜单）。

### 变更

- **键位重排**：`←`/`→` 切换图表；`↑`/`↓` 缩放；`W`/`A`/`S`/`D` 以**视角方向**平移（W = 看向上方，图片向下滑动 —— 与鼠标拖拽、文档滚动同向）。`Alt+C` 复制源码。
- 画廊顶栏「⧉* 复制全部源码」让位给「🖼 复制图片」（批量导出保留下载全部 SVG 与 HTML 相册）。
- **构建环境独立**进 `build/`（自带 devDependencies）：从 git 安装不再拉取 esbuild/jsdom 等开发依赖，也不再触发 pnpm 的 allowBuilds 审批。
- 新增 `build/parse-check.mjs`：用真实 mermaid 库逐个解析 README 中的 mermaid 围栏，语法滑落直接红测（排在 `pnpm test` 链首）。

## [1.14.0] — 2026-11-30

### 新增

- **移动设备画廊支持**：左右滑动翻页（图未放大时）、双指捏合缩放（第二指落下接管，抬起恢复）。
- 触屏（`hover:none`）下边缘翻页箭头**常显**（更小尺寸，不依赖 hover）；窄屏（≤640px）顶栏自动换行、按钮紧凑、标题截断。
- 邻近判定区随舞台宽度自适应；滑动翻页有合成 pointer 事件的端到端测试。

## [1.13.0] — 2026-11-29

### 新增

- **画廊批量导出**：⤓* 下载全部 SVG（按标题命名）、▤ 导出**单文件 HTML 相册**（内嵌全部图表 + 翻页 + 方向键导航，脱机可分发）。
- **图库面板打磨**：`useSessions` 钩子取真实会话标题（防御式解析，失败回退短 id）、类型筛选标签（全部/mermaid/echarts/…）、卡片悬停 ⧉ 复制 / ⤓ 下载。
- **聊天图片进画廊**：接管 `conversation.chat.message.images` 槽，授权 loader 与本地预览双臂渲染，双击进画廊翻页浏览。
- **Mermaid 源码热编辑**：源码视图变 textarea，600ms 防抖重渲染；**渲染失败的图也能就地修改**（改对即恢复）。

### 修复

- 测试误捕获第二个 `shell.overlay` 注册（警示适配器遮住画廊）：改为按注册 id 精确捕获。

## [1.12.0] — 2026-11-29

### 新增

- 四种**本地渲染**的文本图围栏：`dot`/`graphviz`（Graphviz WASM，viz.js 单例）、`markmap`（markdown 大纲 → 交互式思维导图）、`abc`（五线谱，abcjs）、`smiles`（分子结构，跟随明暗主题）。
- 全部接入卡片 / 画廊 / 图库管线；viz / markmap / abc 在 jsdom 测试中产出真实 SVG。

## [1.11.1] — 2026-11-29

### 修复

- 图库入口补进**会话视图条**（「对话 | 轨迹」右侧第三个 tab，`conversation.view` 槽）—— 之前只挂侧栏面板列表，不在那条上。

## [1.11.0] — 2026-11-29

### 变更

- **联网内容默认不自动加载**：PlantUML 默认源码视图（点「预览」才请求官方渲染服务）；`.md` 预览中的远程图片转写为「点击加载」占位卡（`dsh-image` 围栏；代码块内与相对路径不受影响）；plantuml 画廊缩略图 `loading="lazy"`。

## [1.10.1] — 2026-11-29

### 新增

- 聊天里的 **GitHub 风格 alert 引用块**（`> [!NOTE]` 等）：宿主不开放聊天 markdown 文本层，插件改走 DOM 适配器 —— 常驻 overlay + MutationObserver 就地重排版引用块（只改属性/类名/标记文本，不碰节点结构，不与 React reconciliation 冲突）。

## [1.10.0] — 2026-11-29

### 新增

- **PlantUML / UML**（`plantuml` / `uml` 围栏）：官方渲染服务出图，无需本地 Java；`diagram` 注册为 mermaid 别名。
- 预览端围栏派发表补齐全部新键；测试的 MarkdownText 桩升级为真实围栏拆分派发（端到端断言 alert、`$$` 块与 callout 渲染）。

## [1.9.8] — 2026-11-29

### 新增

- `.md` 预览支持双美元块级公式（`$$…$$`）：渲染前自动转写为 `math` 围栏；代码块内的 `$$` 不受影响，未闭合（流式中）块原样保留。

## [1.9.7] — 2026-11-29

### 新增

- 鼠标侧键（后退 / 前进）翻页画廊，画廊内任意位置生效，并拦截浏览器的默认历史导航。

## [1.9.6] — 2026-11-29

### 新增

- `.md` 预览支持 GitHub 风格 alert 引用块：渲染前自动转写为 callout 围栏，与 github.com 同款五色提示块。

## [1.9.5] — 2026-11-29

### 变更

- 键位定稿：`空格` 沉浸切换、`1` 还原 1:1、`W/S` 缩放、`A/D` 翻页；README 补全键鼠操作手册。

### 新增

- 近边才浮现的边缘翻页箭头（110px 邻近区）。

## [1.9.0] — 2026-11-29

### 新增

- 侧栏「图库」主面板：面板列表注册图标 + `main` 槽位面板，跨会话浏览全部已注册图表 —— 按会话分组、按标题/源码搜索、点击直达画廊。

## [1.8.0] — 2026-11-29

### 变更

- **卡片交互头**（学自 AionUi 的 inline block header）：语言徽标 `<mermaid>` + 预览/源码视图切换 + 复制源码 + 画廊按钮；双击头部打开画廊；取消旧的悬浮角标按钮。1.8.1–1.8.3：双击正文开画廊、双击与选词冲突修复、右键拖动平移。

## [1.7.0] — 2026-11-29

### 新增

- 数学块进画廊：KaTeX 公式以 foreignObject 快照（实测尺寸 + 计算样式颜色/字号）注册为画廊条目；画廊标题栏左侧胶囊显示「类型标签 + 图表标题」；下载 math SVG 时自动内嵌页面 KaTeX 样式。

## [1.6.0] — 2026-11-29

### 新增

- `math` 围栏：委托平台 `FenceMathBlock`，聊天与 `.md` 预览同源渲染 LaTeX。

## [1.5.0] — 2026-11-29

### 变更

- 包更名 `dsh-mermaid-view` → `dsh-diagram-view`。

### 修复

- echarts 快照 SVG 携带的内联 `position:absolute` 样式逃出缩略图按钮、铺满画廊覆盖一切（快照净化 + CSS 双保险）。

## [1.4.x] — 2026-11-29

系列加固：窗口单例共享状态（热升级分裂修复）、stale 去重、DOM 快照探针、画廊 z-index、预览卡片禁点击等。

## [1.0–1.3] — 2026-11-29

初始系列：mermaid 围栏渲染、会话画廊、echarts + wavedrom、callout、工作区 `.md` 预览。

[1.15.0]: https://github.com/heartacker/dsh-diagram-view/releases/tag/v1.15.0
[1.14.0]: https://github.com/heartacker/dsh-diagram-view/releases/tag/v1.14.0
