# TODO / 路线图

`@local/dsh-diagram-view` 尚未实现的想法，按价值与工作量分组。勾掉一项就把它挪进 README 的版本历史。

## 高价值（下一步候选）

- [ ] **画廊批量导出**
  一键下载当前会话全部 SVG（逐个或 ZIP）、复制全部源码、导出单文件 HTML 相册（内嵌缩略图 + 翻页 + 键盘导航，可脱机分发）。
- [ ] **图库面板打磨**
  用 `useSessions` 标准钩子显示真实会话标题（取代现在的短 id）；按类型（mermaid / echarts / wavedrom / math / UML / dot / markmap / abc / smiles / image）筛选标签；每张卡片的复制 / 下载按钮。
- [ ] **聊天图片进画廊**
  注册 `conversation.chat.message.images` 槽（single，session 作用域）：消息里的图片组也能双击进画廊翻页、缩放 —— 与 ui-attachment 的 MessageImage / ImageGallery 对齐。搁置最久的大件。
- [ ] **Mermaid 源码热编辑**
  源码视图可编辑 → 防抖重渲染预览，改图不用重发消息。需要把 children（宿主代码块）替换为自绘 textarea。

## 体验打磨

- [ ] **预览行内公式 `$x$`**
  预处理把单美元行内公式转写为 `\(x\)` 括号形式 —— 前提是宿主管线支持括号写法，需先验证。
- [ ] **ABC 乐谱播放**
  abcjs 自带 synth（`synth.SynthController`），加 ▶ 按钮即可放音；目前只渲染。
- [ ] **画廊 Home/End** 跳到首张/末张；`+`/`-` 作为 W/S 别名。
- [ ] **PlantUML / kroki 端点可配置**
  插件 Config 加渲染服务地址（自建 / 镜像 / kroki.io），应对 plantuml.com 访问不畅。

## 远期 / 大件

- [ ] **kroki.io 兜底**：excalidraw、d2、tikz、pikchr 等几十种格式，走 opt-in 点击加载（复用 plantuml 模式）。
- [ ] **Vega-Lite**（`​```vegalite`）：声明式 JSON 图表语法，~3MB，echarts 已覆盖大半场景。
- [ ] **Excalidraw JSON**（`​```excalidraw`）：手绘风白板场景，体积大、源码不好手写。
- [ ] **Nomnoml / flowchart.js**：UML-lite，mermaid class + plantuml 已覆盖。

## 已知限制（不打算修 / 依赖宿主）

- 聊天消息里的远程 `<img>` 无法在首次请求前拦截（宿主 markdown 管线渲染，DOM 层来不及）；`.md` 预览已通过 `dsh-image` 占位卡解决。
- 聊天 markdown 文本层不开放：GitHub alert 靠 DOM 适配器（v1.10.1），行内公式 / 行内图同理无法文本预处理。
- `​```callout` 正文是纯文本（不支持嵌套 markdown 渲染）。
- echarts 正文不响应双击进画廊（留给图表自身交互），经卡片头部 ⤢ 进入。
- smiles-drawer 在 jsdom 测试环境无法产出 SVG（缺绘图 API），靠层接管断言覆盖，真实验证在浏览器。
- markmap-lib / markmap-view 0.18.13 已标记 deprecated，升级时留意替代包。

## 已完成（供参考，详见 README 版本历史）

mermaid/echarts/wavedrom/math/callout 渲染、会话画廊（沉浸/平移/边缘翻页/侧键）、卡片交互头、图库三入口、GitHub alert（预览 + 聊天）、`$$` 块级公式、PlantUML（opt-in 联网）、`​```diagram` 别名、网络图片 opt-in、dot/markmap/abc/smiles 四种本地图型。
