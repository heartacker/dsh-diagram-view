# TODO / 路线图

`dsh-diagram-view` 尚未实现的想法，按价值与工作量分组。勾掉一项就把它挪进 README 的版本历史。

## 高价值（下一步候选）

- [x] **画廊批量导出**（1.13.0）：⧉* 复制全部源码、⤓* 下载全部 SVG、▤ 导出单文件 HTML 相册（内嵌翻页，脱机可看）。
- [x] **图库面板打磨**（1.13.0）：`useSessions` 真实会话标题（防御式解析，失败回退短 id）、类型筛选标签、卡片悬停 ⧉/⤓ 操作。
- [x] **聊天图片进画廊**（1.13.0）：`conversation.chat.message.images` 槽 —— 授权 loader + 本地预览双臂，双击进画廊。
- [x] **Mermaid 源码热编辑**（1.13.0）：源码视图即 textarea，600ms 防抖重渲；错误态同样可编辑（改好即恢复）。

## 体验打磨

- [ ] **预览行内公式 `$x$`**
  预处理把单美元行内公式转写为 `\(x\)` 括号形式 —— 前提是宿主管线支持括号写法，需先验证。
- [ ] **ABC 乐谱播放**
  abcjs 自带 synth（`synth.SynthController`），加 ▶ 按钮即可放音；目前只渲染。
- [ ] **画廊 Home/End** 跳到首张/末张；`+`/`-` 作为 W/S 别名。
- [ ] **PlantUML / kroki 端点可配置**
  插件 Config 加渲染服务地址（自建 / 镜像 / kroki.io），应对 plantuml.com 访问不畅。

## 远期 / 大件

- [ ] **markmap 1.x 迁移**（调查于 2026-12-04，npm 实查）：0.18.13 已弃用，官方指引 <https://markmap.js.org/docs/migration>。
  包映射：`markmap-lib` → `@markmap/parse`，`markmap-view` → `@markmap/view`（1.1.2，依赖 d3-zoom/selection、flatbush、lowlight、hast 栈、@markmap/core、@markmap/render）。
  代码映射（MarkmapFenceLayer）：
  `const { root } = new lib.Transformer().transform(code)` → `const { root } = parse(code)`；
  `view.Markmap.create(svg, { autoFit: true }, root)` → `Markmap.create(svg, root)`（确认默认 fit 行为）。
  **风险（升级动机与代价并存）**：1.x 是 clean break —— 段落/代码块/表格降级为节点 notes、原始 HTML 被丢弃（仅保留 magic 注释与单个 `<img>`）、数学改用 MathJax。现有导图渲染结果会变化，迁移须配 E2E 截图对照单独发版，不与其他改动混提。
- [ ] **kroki.io 兜底**：excalidraw、d2、tikz、pikchr 等几十种格式，走 opt-in 点击加载（复用 plantuml 模式）。
- [ ] **Vega-Lite**（`​```vegalite`）：声明式 JSON 图表语法，~3MB，echarts 已覆盖大半场景。
- [ ] **Excalidraw JSON**（`​```excalidraw`）：手绘风白板场景，体积大、源码不好手写。
- [ ] **Nomnoml / flowchart.js**：UML-lite，mermaid class + plantuml 已覆盖。

## 已知限制（不打算修 / 依赖宿主）

- **产物体积（决策记录，2026-12-04）**：`client.js` 10.7 MB（gzip 3.2 MB），mermaid + echarts 约占 9 MB。DSH 插件的 client 形态是**单文件 IIFE**（`window.__ModuleLoader__.load`），不支持多文件 bundle，无法按需分包 vendor。可选路线：(a) 维持现状——离线可用、无供应链信任问题（当前决策）；(b) CDN 懒加载模式（首次渲染对应图型时从 jsdelivr 拉 vendor）——体积换网络依赖与信任链，需产品决策；(c) lite 构建（去 mermaid/echarts）——同一插件 id 只能有一个 client，需宿主支持或另发包。宿主支持多文件 bundle 之前维持 (a)。
- 聊天消息里的远程 `<img>` 无法在首次请求前拦截（宿主 markdown 管线渲染，DOM 层来不及）；`.md` 预览已通过 `dsh-image` 占位卡解决。
- 聊天 markdown 文本层不开放：GitHub alert 靠 DOM 适配器（v1.10.1），行内公式 / 行内图同理无法文本预处理。
- `​```callout` 正文是纯文本（不支持嵌套 markdown 渲染）。
- echarts 正文不响应双击进画廊（留给图表自身交互），经卡片头部 ⤢ 进入。
- smiles-drawer 在 jsdom 测试环境无法产出 SVG（缺绘图 API），靠层接管断言覆盖，真实验证在浏览器。
- markmap-lib / markmap-view 0.18.13 已标记 deprecated，升级时留意替代包。

## 已完成（供参考，详见 README 版本历史）

mermaid/echarts/wavedrom/math/callout 渲染、会话画廊（沉浸/平移/边缘翻页/侧键）、卡片交互头、图库三入口、GitHub alert（预览 + 聊天）、`$$` 块级公式、PlantUML（opt-in 联网）、`​```diagram` 别名、网络图片 opt-in、dot/markmap/abc/smiles 四种本地图型。
