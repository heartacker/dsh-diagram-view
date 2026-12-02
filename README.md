# @heartacker/dsh-diagram-view

为 DeepSeek Harness 的聊天消息与工作区 `.md` 预览渲染**图表围栏**与**提示块**，并提供会话级**图库（gallery）**。原名 `dsh-mermaid-view`，因早已不止 mermaid 而更名。

一张图看清全貌（本图由本插件渲染，即自演示）：

```mermaid
flowchart TD
    subgraph sources ["输入源"]
        chat["💬 聊天消息"]
        md["📄 .md 预览"]
    end

    subgraph syntax ["围栏与语法适配"]
        local["本地渲染 · 9 种围栏<br/>mermaid · echarts · wavedrom · dot<br/>markmap · abc · smiles · math · callout"]
        remote["联网可选（默认源码 / 占位）<br/>plantuml · 网络图片"]
        alert["GitHub alert 引用块<br/>NOTE / TIP / WARNING …"]
        dmath["块级数学 $$ 公式"]
    end

    card["🗂 交互卡片<br/>预览 / 源码切换 · 复制 · 热编辑 · 主题跟随"]

    subgraph surfaces ["浏览与复用"]
        gallery["🖼 全屏画廊<br/>键盘 · 鼠标侧键 · 触屏手势 · 沉浸模式<br/>批量导出 · HTML 相册"]
        library["📚 图库面板<br/>跨会话聚合 · 搜索 · 类型筛选<br/>会话视图条 + 侧栏双入口"]
    end

    chat --> card
    md --> card
    local --> card
    remote --> card
    alert --> card
    dmath --> card
    card --> gallery
    card --> library
    library -.->|双击直达| gallery
```

## 功能

### 1. 围栏渲染（聊天 + 文档预览同一套）

| 围栏语言 | 说明 |
| --- | --- |
| ` ```mermaid `（` ```diagram ` 别名同样识别） | flowchart / sequence / gantt 等，跟随明暗主题重渲染 |
| ` ```echarts `（或 `echart` / `chart`） | JSON5 宽容解析（支持注释、尾逗号），**绝不执行代码**；跟随明暗主题 |
| ` ```wavedrom ` | 时序波，固定浅色面板（官方暗色皮肤对比度不足） |
| ` ```plantuml ` / ` ```uml ` | **PlantUML UML 图**：源码经 `deflate-raw` 压缩 + PlantUML 字符表编码，由官方渲染服务出图；**默认显示源码**（联网渲染是可选项，点「预览」才请求）；离线/失败回退源码块；进卡片、进画廊 |
| ` ```dot `（或 `graphviz`） | **Graphviz DOT**：viz.js WASM 本地渲染（首次使用约 1.5MB 懒加载）；自动布局最强，画依赖图/状态机 |
| ` ```markmap ` | **思维导图**：围栏里直接写 markdown 大纲 → 交互式导图（节点折叠、平移、缩放），固定高度容器 |
| ` ```abc ` | **ABC 乐谱**：abcjs 本地渲染五线谱 |
| ` ```smiles ` | **SMILES 分子式**：smiles-drawer 画 2D 分子结构，跟随明暗主题 |
| ` ![alt](https://…) ` 网络图片 | `.md` 预览中的**远程图片默认不加载**：转写为占位卡（🖼 + 说明 + 「点击加载网络图片」按钮），点击才发起请求；失败可重试；代码围栏内的图片语法与相对路径图片不受影响 |
| ` $$ … $$ ` 块级公式 | **双美元数学块**在 `.md` 预览中与 ` ```math ` 同款渲染（渲染前自动转写；代码围栏内的 `$$` 不受影响，未闭合块原样保留） |
| `> [!NOTE]` 引用块 | **GitHub 风格 alert**（`[!NOTE/TIP/IMPORTANT/WARNING/CAUTION]` 开头的引用块）：`.md` 预览走渲染前转写；**聊天**里由常驻 DOM 适配器就地美化（MutationObserver 只改属性/类名/标记文本，不动节点结构，流式重渲染自动重处理） |
| ` ```math ` | LaTeX 公式，委托平台 `FenceMathBlock`（KaTeX 管线）渲染，聊天与预览同源 |

流式输出期间显示原始代码块，消息停止流式后再渲染，避免半张图闪烁。每张卡片带交互头：**语言徽标、预览/源码切换、复制源码、画廊按钮；双击头部打开画廊**（交互集学习自 AionUi 的 inline block header）。

### 示例

用工作区预览打开本文件，下面的围栏就是本插件的自演示（源码即所见）。PlantUML 需要联网（渲染服务在远端），其余全部本地渲染：

```mermaid
flowchart LR
  U[用户发送消息] --> F{围栏语言?}
  F -->|mermaid| M[流程图]
  F -->|echarts| C[图表]
  F -->|wavedrom| W[时序波]
```

```echarts
{
  // JSON5：支持注释与尾逗号
  "title": { "text": "季度示例", "left": "center" },
  "tooltip": {},
  "xAxis": { "type": "category", "data": ["Q1", "Q2", "Q3", "Q4"] },
  "yAxis": { "type": "value" },
  "series": [{ "type": "bar", "data": [82, 95, 88, 91] }]
}
```

```wavedrom
{ signal: [
  { name: 'clk', wave: 'p........' },
  { name: 'req', wave: '01......0' },
  { name: 'ack', wave: '0.......1' }
] }
```

```callout important
meta 写法：语言行直接带类型，如 ```callout important`。
```

```callout
[!TIP]
标记写法：首行用 [!WARNING] / [!TIP] 等 Markdown 标记。
```

### math 示例（1.6.0 起由插件接管，1.7.0 起收进画廊）

```math
\begin{aligned}
  \nabla \cdot \mathbf{E} &= \frac{\rho}{\varepsilon_0} \\
  \nabla \cdot \mathbf{B} &= 0
\end{aligned}
```

$$
e^{i\pi} + 1 = 0 \qquad \sum_{n=1}^{\infty} \frac{1}{n^2} = \frac{\pi^2}{6}
$$

行内写法：质能方程 $E = mc^2$；积分 $\int_0^1 x^2\,dx = \tfrac{1}{3}$；括号形式 \( \sqrt{a^2+b^2} \)。（行内与 `$$` 是否渲染取决于宿主的 Markdown 管线；`math` 围栏由本插件保证。）

### Graphviz / markmap / ABC / SMILES 示例（1.12.0 起，全部本地渲染）

```dot
digraph {
  rankdir=LR
  提问 -> 方案 -> 实现 -> 验证
  实现 -> 修正 [label="测试反馈"]
}
```

```markmap
# dsh-diagram-view
## 围栏渲染
### mermaid / echarts
### dot / markmap / abc / smiles
## 会话画廊
## 图库面板
```

```abc
X:1
T:小星星
K:G
L:1/4
DDGG|AAG2|DDGG|AAG2|
```

```smiles
CC(=O)Oc1ccccc1C(=O)O
```

### PlantUML 示例（1.10.0 起；1.11.0 起默认源码，点「预览」联网渲染）

```plantuml
@startuml
Alice -> Bob: 认证请求
Bob --> Alice: 认证响应
Alice -> Bob: 数据请求
Alice <-- Bob: 数据响应
@enduml
```

```uml
@startuml
class DiagramPlugin {
  +render(fence)
  +openGallery(sessionId)
}
DiagramPlugin ..|> FenceLayer
DiagramPlugin o-- Gallery
@enduml
```


### 2. 会话画廊

点击卡片头部的 **⤢**（或双击卡片、双击卡片头部）打开全屏画廊，浏览当前会话的全部图表。画廊状态挂在 `window` 单例上，插件热升级不打断浏览。

#### 键盘快捷键（画廊内）

| 按键 | 功能 |
| --- | --- |
| `←` / `→` | 上一张 / 下一张 |
| `↑` / `↓` | 放大 / 缩小（步进 25%） |
| `W` `A` `S` `D` | 平移**视角**（看向 上 / 左 / 下 / 右；与鼠标拖拽同向，放大后使用） |
| `Ctrl+C` | **复制当前图片**（PNG 位图进剪贴板，主题底色） |
| `Alt+C` | 复制当前源代码 |
| `Ctrl+D` | 呼出 / 收起导出菜单（SVG / PNG 浅色 / PNG 深色 / PNG 透明） |
| `1` | 还原 1:1（精确原始像素，重新居中） |
| `空格` | 切换沉浸模式（隐藏 / 恢复顶栏与缩略图条） |
| `Esc` | 关闭画廊 |

#### 触屏操作（移动设备）

| 手势 | 功能 |
| --- | --- |
| **左/右滑动**（图未放大时） | 下一张 / 上一张 |
| **双指捏合** | 缩放（第二指落下即接管，抬起恢复） |
| 单击 | 沉浸切换；双击放大/复位 |
| 放大后单指拖动 | 平移 |
| 边缘箭头 | 触屏无 hover，**常显**（更小尺寸） |
| 窄屏（≤640px） | 顶栏自动换行、按钮紧凑、标题截断 |

#### 鼠标操作（画廊内）

| 操作 | 功能 |
| --- | --- |
| 单击舞台空白处 | 切换沉浸模式（与空格等价） |
| **鼠标侧键 后退 / 前进** | **上一张 / 下一张**（画廊内任意位置生效，并拦截浏览器的默认导航） |
| 双击舞台 | 放大 ↔ 复位切换 |
| 滚轮 | 以步进缩放 |
| **左键拖动** | 平移（图片放大溢出舞台时） |
| **右键拖动** | 同样平移；拖动后松开不弹右键菜单，单纯右键点击保留菜单 |
| 鼠标移近**左右边缘**（110px 内） | 浮现该侧大箭头 ‹ ›，点击快速翻页；沉浸模式下依然有效，流的尽头自动隐藏 |
| 点击缩略图 | 跳转到对应图表 |
| 顶栏按钮 | 缩放 −/+/1:1、复制源码、**🖼 复制图片**、**⤓ 导出菜单（SVG / PNG 浅色 / PNG 深色 / PNG 透明）**、**⤓\* 下载全部 SVG / ▤ 导出 HTML 相册**、关闭 |

#### 卡片交互（聊天与预览内）

| 操作 | 功能 |
| --- | --- |
| 双击图表主体 | 打开画廊（echarts 除外，正文留给图表交互） |
| 双击卡片头部 | 打开画廊 |
| 头部 `预览 / 源码` | 切换渲染图与原始代码块 |
| 头部 `⧉` | 复制源码（1.5s 内联反馈） |
| 头部 `⤢` | 打开画廊 |
| 数学公式卡片 | 同样支持上述全部操作，公式以快照形式进画廊 |

### 3. 工作区 `.md` 预览

接管 `md` / `markdown` 扩展的文档预览（右侧栏 tab）：frontmatter 元数据、同款围栏渲染。预览中的卡片**正文不可点击**（避免误触全屏画廊），⤢ 仍可打开画廊。

### 4. 「图库」入口（三处）

- **会话视图条**：会话头部「对话 | 轨迹」右侧的第三个 tab（`conversation.view`）；
- **侧栏面板列表**：左侧图标栏（浏览更多插件 / 定时任务旁）的「图库」图标 + 主面板；
- 两侧同一组件：按会话分组列出运行页面注册过的全部图表，支持按标题/源码搜索，点击任意卡片直接打开画廊定位到该图。

### 5. 诊断通道（client Inspect）

注册只读 provider `diagram-view-diagnostics`，`state` 方法返回：插件世代、React/基础组件探测、图库条目与 48 条事件环日志、画廊打开时的 DOM 排序/印章/快照探针。

## 安装

需要较新的 DSH（含 `conversation.view` / `conversation.chat.message.images` 等槽位；0.2.x 系列）。

**方式一：GitHub 直装**（让 agent 执行，或用 plugin_manager）：

```
install_bundle  github:heartacker/dsh-diagram-view
```

`client.js` 构建产物随仓库分发，git 安装无需本地构建。

**方式二：本地路径**（clone 后）：

```
git clone https://github.com/heartacker/dsh-diagram-view.git
install_bundle  <clone 的路径>
```

**方式三：npm**（发布后）：

```
install_bundle  @heartacker/dsh-diagram-view
```

## 从源码构建 / 测试

```bash
pnpm install        # devDependencies: esbuild + 全部渲染库 + jsdom 测试环境
pnpm run build      # 产出 client.js（IIFE，vendor 全内联，懒加载）
pnpm test           # 注册级 smoke + jsdom 渲染级 + 画廊交互级三套测试
```

源码在 `src/client.src.cjs`，构建脚本 `build/build.mjs`，测试 `build/tests/`。

## 未实现的想法

见 [TODO.md](TODO.md)。

构建环境在相邻目录 `../mermaid-build`（esbuild iife + 内联 vendor）：

```powershell
node build.mjs        # 产出 ../dsh-diagram-view/client.js
node smoke.mjs        # 物化 + 槽注册断言
node render-test.mjs  # jsdom + React 18 挂载渲染
node gallery-test.mjs # 画廊交互流（点击打开、键盘翻页、缩略图）
```

安装/升级到 DSH 桌面：先 `remove_bundle` 旧包，再 `install_bundle` 本目录（热升级即时生效，无需刷新页面）。

## 版本

- **1.15.0** — **图片复制与可选格式导出**（交互学自 AionUi）：卡片头新增 **🖼 复制图片**；画廊 **Ctrl+C** 复制图片、**Alt+C** 复制源码、**Ctrl+D** 呼出导出菜单（**SVG / PNG 浅色 / PNG 深色 / PNG 透明**，PNG 以 2x 栅格化保持 HiDPI 清晰）；顶栏「复制全部源码」让位给复制图片。**键位重排**：`←→` 切换、`↑↓` 缩放、`WASD` 视角平移（与拖拽同向）。构建环境独立进 `build/`（git 安装不再拉取 dev 依赖）。
- **1.14.0** — **移动设备画廊支持**：左右滑动翻页（图未放大时）、双指捏合缩放、触屏常显边缘箭头（无 hover 依赖）、窄屏响应式顶栏（自动换行 + 紧凑按钮）；邻近判定按舞台宽度自适应。
- **1.13.0** — 四件高价值全落地：**画廊批量导出**（⧉* 复制全部源码、⤓* 下载全部 SVG、▤ 导出单文件 HTML 相册，自带翻页可脱机分发）；**图库面板打磨**（`useSessions` 真实会话标题、类型筛选标签、卡片悬停复制/下载）；**聊天图片进画廊**（`conversation.chat.message.images` 槽：授权加载 + 本地预览双臂渲染，双击进画廊翻页）；**Mermaid 源码热编辑**（源码视图变 textarea，600ms 防抖重渲，错误态也能就地修复）。测试捕获改按 overlay id 精确匹配（修复双 overlay 注册后的串位）。
- **1.12.0** — 新增四种**本地渲染**的文本图格式：`​```dot`（Graphviz WASM）、`​```markmap`（markdown 大纲 → 交互式思维导图）、`​```abc`（五线谱）、`​```smiles`（分子结构，跟随明暗主题）；全部接入卡片/画廊/图库管线，viz/markmap/abc 在 jsdom 测试中均产出真实 SVG。
- **1.11.1** — 修复入口位置：图库除了侧栏图标 + 主面板，现在也注册进**会话视图条**（「对话 | 轨迹」右侧第三个 tab，`conversation.view` 槽）—— 之前只挂在侧栏面板列表，不在那条上。
- **1.11.0** — **联网内容默认不自动加载**：PlantUML 默认源码视图（点「预览」才请求渲染服务）；`.md` 预览中的远程图片转写为「点击加载」占位卡（`dsh-image` 围栏，代码块内/相对路径不受影响）；plantuml 画廊缩略图 `loading="lazy"`。
- **1.10.1** — 聊天里的 **GitHub 风格 alert 引用块**（`> [!NOTE]` 等）也能渲染了：宿主不开放聊天 markdown 文本层，插件改走 DOM 适配器 —— 常驻 overlay + MutationObserver 就地重排版引用块，不与 React reconciliation 冲突。
- **1.10.0** — 新增 **PlantUML/UML** 支持（`​```plantuml` / `​```uml`）：官方渲染服务出图，无需 Java；`​```diagram` 注册为 mermaid 别名；预览端 fence 派发表补齐全部新键；测试的 MarkdownText 桩升级为真实围栏拆分派发（端到端断言 GitHub alert、`$$` 块与 callout 渲染）。
- **1.9.8** — `.md` 预览支持双美元块级公式（`$$…$$`）：渲染前自动转写为 ` ```math ` 围栏；代码块内的 `$$` 不受影响，未闭合（流式中）块原样保留。
- **1.9.6** — `.md` 预览支持 GitHub 风格 alert 引用块（`> [!NOTE]` 等）——渲染前自动转写为 callout 围栏，与 github.com 同款五色提示块。
- **1.9.5** — 键位定稿：`空格` 沉浸切换、`1` 还原 1:1、`W/S` 缩放、`A/D` 翻页；README 补全键鼠操作手册；近边才浮现的边缘翻页箭头。
- **1.9.0** — 侧栏「图库」主面板：在面板列表（对话 / 定时任务 / 浏览更多插件 旁）注册图标 + `main` 槽位面板，跨会话浏览全部已注册图表 —— 按会话分组、按标题/源码搜索、点击直达画廊。
- **1.8.0** — 卡片交互头（学习 AionUi 的 inline block header）：语言徽标 `<mermaid>` + 预览/源码视图切换 + 复制源码 + 画廊按钮；双击头部打开画廊；取消旧的悬浮角标按钮。
- **1.7.0** — 数学块进画廊：KaTeX 公式以 foreignObject 快照（实测尺寸 + 计算样式颜色/字号）注册为画廊条目；画廊标题栏学习 AionUi —— 左侧胶囊显示「类型标签 + 图表标题」，条目携带类型；下载 math SVG 时自动内嵌页面 KaTeX 样式。
- **1.6.0** — 新增 `math` 围栏：委托平台 `FenceMathBlock`，聊天与 `.md` 预览同源渲染 LaTeX。
- **1.5.0** — 包更名 `dsh-mermaid-view` → `dsh-diagram-view`；根因修复：echarts 快照 SVG 携带的内联 `position:absolute` 样式会逃出缩略图按钮、铺满画廊覆盖一切（快照净化 + CSS 双保险）。
- 1.4.x — 窗口单例共享状态（热升级分裂修复）、stale 去重、DOM 快照探针、画廊 z-index、预览卡片禁点击等系列加固。
- 1.0–1.3 — mermaid / 画廊 / echarts + wavedrom / callout / 工作区预览。

## 致谢

画廊交互灵感来自 [AionUi](https://github.com/iOfficeAI/AionUi)（Apache-2.0），全部行为重新实现，未复制其代码。
