# dsh-diagram-view

[![npm version](https://img.shields.io/npm/v/dsh-diagram-view?logo=npm)](https://www.npmjs.com/package/dsh-diagram-view)
[![GitHub stars](https://img.shields.io/github/stars/heartacker/dsh-diagram-view?logo=github)](https://github.com/heartacker/dsh-diagram-view/stargazers)
[![license](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)
[![CI](https://github.com/heartacker/dsh-diagram-view/actions/workflows/ci.yml/badge.svg)](https://github.com/heartacker/dsh-diagram-view/actions/workflows/ci.yml)
[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-Plugin-6f42c1)](https://github.com/heartacker/dsh-diagram-view)

为 DeepSeek Harness 带来一个**会话级全屏图表画廊**：聊天与 `.md` 预览里的每一张 mermaid、echarts、Graphviz、思维导图、乐谱、分子式、PlantUML、数学公式 —— **连同聊天里的图片** —— 全部汇入同一本相册，一键翻页、缩放、复制、导出、分享。渲染层支撑 11 种围栏与 GitHub alert / `$$` 数学块语法，`.md` 预览还可**一键导出单文件 HTML**。原名 `dsh-mermaid-view`，因早已不止 mermaid 而更名。

> [!TIP]
> 开源靠爱发电，也可以靠投喂 —— 一点 token、一杯咖啡，都会变成下一行代码。

| ⚡ 买点 token · 让 AI 写得更 6 | ☕ 请喝杯咖啡 · 给作者提提神 |
| :---: | :---: |
| ![微信收款码 · 给 AI 买 token](docs/sponsor-wechat.png) | ![支付宝收款码 · 请作者喝咖啡](docs/sponsor-alipay.png) |
| 微信扫一扫 | 支付宝扫一扫 |

## 安装

需要较新的 DSH（含 `conversation.view` / `conversation.chat.message.images` 等槽位；0.2.x 系列）。

### 方式一：CLI 一键安装（推荐）

```bash
dsh plugin --profile web add dsh-diagram-view
```

### 方式二：复制给 AI 助手安装

> [!TIP]
> **懒人一键装**：把下面代码块整段复制、粘贴给你的 DSH AI 助手，它会帮你装好 👇

```text
为我的 DeepSeek Harness 安装插件 dsh-diagram-view ——
会话级全屏图表画廊：聊天与 .md 预览里的 mermaid / echarts / Graphviz / 思维导图 / 乐谱 / 分子式 / PlantUML / 数学公式，连同聊天图片全部汇入同一本相册，一键翻页、缩放、复制、导出、分享单文件 HTML 相册。
GitHub 仓库：https://github.com/heartacker/dsh-diagram-view
npm 包：dsh-diagram-view
请执行：dsh plugin --profile web add dsh-diagram-view
```

### 其他安装方式

- **GitHub 直装**（`client.js` 构建产物随仓库分发，git 安装无需本地构建）：

  ```text
  install_bundle  github:heartacker/dsh-diagram-view
  ```

- **本地路径**（clone 后）：

  ```bash
  git clone https://github.com/heartacker/dsh-diagram-view.git
  # 然后执行：install_bundle <clone 的路径>
  ```

## 效果预览

| 全屏画廊（翻页 · 缩放 · 复制 · 导出） | 聊天卡片 + `.md` 实时预览 |
| :---: | :---: |
| ![全屏画廊预览](docs/gallery-preview.png) | ![聊天与文档预览](docs/chat-and-readme-preview.png) |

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

### 0. 杀手级功能：全屏画廊

一个会话里散落十几张图？点任意卡片头部的 **⤢**，它们变成**一本相册**：

| 能力 | 细节 |
| --- | --- |
| **万物入册** | 11 种围栏渲染器 + 聊天图片（双击消息图片即入册），同一本相册统一浏览 |
| **三套手势** | 键盘（`←→` 翻页、`↑↓` 缩放、`WASD` 平移）、鼠标（**侧键翻页**、滚轮缩放、拖拽平移、边缘箭头、双击）、触屏（滑动翻页、双指捏合） |
| **沉浸模式** | `空格` 或单击隐藏全部界面元素，只留图 —— 专注审图 |
| **复制即所得** | `Ctrl+C` 把当前图复制成 **PNG 位图**（2x 清晰度、主题底色），直接粘贴到任何地方 |
| **导出任选** | `Ctrl+D` 呼出菜单：SVG 矢量 / PNG 浅色 / PNG 深色 / PNG 透明 |
| **批量带走** | 一键下载全部 SVG；**导出单文件 HTML 相册** —— 内嵌全部图表 + 自带翻页，发给任何人离线可看 |
| **主题跟随** | 明暗主题切换时已渲染的图自动重渲（mermaid / echarts / 分子式等全部支持） |
| **热升级安全** | 画廊状态挂在窗口单例上，插件升级不打断正在浏览的相册 |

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
| ` ![alt](https://…) ` 网络图片 | `.md` 预览中的**远程图片默认不加载**：转写为占位卡（🖼 + 说明 + 「点击加载网络图片」按钮），点击才发起请求；失败可重试；代码围栏内的图片语法与相对路径图片不受影响。**可信图源白名单**（shields.io / badge.fury.io / GitHub 图床等）直接内联渲染 —— README 徽章与 GitHub 上观感一致，无需逐个点击 |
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
| **左键拖动** | 平移（任何时候，图未放大也可拖动） |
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

**⤓ HTML 导出按钮位于预览头部工具栏**（刷新按钮左侧，DSH 0.3+；文件读取完成后可用）：

| 按钮 | 行为 |
| --- | --- |
| **⤓ HTML** | 下载**单文件 HTML** —— 克隆当前渲染结果：图表以 SVG 内嵌、图片尽力转 data: URL、从页面收割适用 CSS 并把主题变量解析成字面值，**离线双击即看**；文件自带 `@media print` 规则（页边距、图表/表格不跨页断裂），后续用任意工具转 PDF 都顺 |

导出与预览**同源同渲染** —— 不存在第二套渲染器，预览里什么样，导出就是什么样。

导出固定为**浅色纸面样式**，与会话主题无关：暗色会话下，跟随主题的图表（mermaid / echarts / SMILES）会先以浅色重渲染再进快照，CSS 收割也在浅色级联下解析（宿主的暗色面板挂在 `body[data-ds-dark-theme]` 上，收割期间同步摘下、完即复原，全程无闪烁）—— 暗色、浅色会话导出的文件一模一样，转 PDF 不吃墨。

### 4. 「图库」入口（两处）

- **会话视图条**：会话头部「对话 | 轨迹」右侧的第三个 tab（`conversation.view`）；
- **侧栏面板列表**：左侧图标栏（浏览更多插件 / 定时任务旁）的「图库」图标 + 主面板；
- 两侧同一组件：按会话分组列出运行页面注册过的全部图表，支持按标题/源码搜索，点击任意卡片直接打开画廊定位到该图。

### 5. 诊断通道（client Inspect）

注册只读 provider `diagram-view-diagnostics`，`state` 方法返回：插件世代、React/基础组件探测、图库条目与 48 条事件环日志、画廊打开时的 DOM 排序/印章/快照探针。

## 从源码构建 / 测试

```bash
pnpm install        # devDependencies: esbuild + 全部渲染库 + jsdom 测试环境
pnpm run build      # 产出 client.js（IIFE，vendor 全内联，懒加载）
pnpm test           # 注册级 smoke + jsdom 渲染级 + 画廊交互级 + 导出管线四套测试
pnpm run test:e2e   # 真浏览器 E2E（首次先 pnpm --dir build exec playwright install chromium）
```

源码在 `src/client.src.cjs`，构建脚本 `build/build.mjs`，测试 `build/tests/`。

安装/升级到 DSH 桌面：先 `remove_bundle` 旧包，再 `install_bundle` 本目录（热升级即时生效，无需刷新页面）。

## 未实现的想法

见 [TODO.md](TODO.md)。

## 版本

完整版本历史见 [CHANGELOG.md](CHANGELOG.md)。

## 致谢

画廊交互灵感来自 [AionUi](https://github.com/iOfficeAI/AionUi)（Apache-2.0），全部行为重新实现，未复制其代码。
