/**
 * Client half of dsh-diagram-view.
 *
 * Three contributions:
 *
 * 1. Language layers in the `conversation.chat.markdown.fence` Slot: fences
 *    whose language word is `mermaid`, `echarts`/`echart`/`chart`, or
 *    `wavedrom` render as diagrams once their document stops streaming. The
 *    libraries are inlined by the build (see src/vendor.*.cjs and
 *    ../mermaid-build) and materialize on the first diagram of each kind, so
 *    registering this bundle at page boot stays cheap.
 *
 * 2. A session gallery in the style of AionUi's diagram gallery (Apache-2.0,
 *    interaction reimplemented): every rendered diagram registers into a
 *    session-scoped stream, and the ⤢ button on a card opens a frame-wide
 *    overlay (the `shell.overlay` Slot) that pages through all of them like a
 *    photo album — prev/next, thumbnail strip, zoom and pan, keyboard
 *    navigation, copy source, and SVG download.
 *
 * 3. Theme following: mermaid and echarts re-render per light/dark scheme;
 *    WaveDrom always uses its light skin on a light panel (its dark skin has
 *    contrast problems, the same conclusion AionUi reached).
 */

/** Lazy access to the inlined builds; esbuild keeps these calls lazy. */
const loadMermaid = () => require('./vendor.mermaid.cjs')

const loadEcharts = () => require('./vendor.echarts.cjs')
const loadWavedrom = () => require('./vendor.wavedrom.cjs')
const loadJson5 = () => require('./vendor.json5.cjs')
const loadViz = () => require('@viz-js/viz')
const loadMarkmapLib = () => require('markmap-lib')
const loadMarkmapView = () => require('markmap-view')
const loadAbc = () => require('abcjs')
const loadSmiles = () => require('smiles-drawer')

/** The one viz.js WASM Graphviz instance, booted on the first DOT fence. */
let vizPromise = null
function vizFor() {
  if (vizPromise === null) {
    vizPromise = loadViz().instance().catch(error => {
      vizPromise = null
      throw error
    })
  }
  return vizPromise
}

/** Locale namespace owned by this plugin. */
const NS = 'diagram-view'

/** Version reported by the diagnostics provider. */
const PLUGIN_VERSION = '1.15.8'

/** Slot-layer ids; fresh ids add layers beside Chat's math and diff layers. */
const MERMAID_LAYER_ID = 'dsh-diagram-view/fence/mermaid'
const ECHARTS_LAYER_ID = 'dsh-diagram-view/fence/echarts'
const WAVEDROM_LAYER_ID = 'dsh-diagram-view/fence/wavedrom'

/** Slot id of the gallery overlay entry in the frame-wide floating layer. */
const OVERLAY_ID = 'diagram-view.gallery'

/** Slot-layer id of the callout fence. */
const CALLOUT_LAYER_ID = 'dsh-diagram-view/fence/callout'

/** Slot-layer id of the math fence. */
const MATH_LAYER_ID = 'dsh-diagram-view/fence/math'

/** Sidebar panel id shared by the panel-list icon and the main panel key. */
const PANEL_ID = 'diagrams'

/** Slot-layer id of the PlantUML fence. */
const PLANTUML_LAYER_ID = 'dsh-diagram-view/fence/plantuml'

/** Slot-layer id of the deferred network image fence. */
const IMAGE_LAYER_ID = 'dsh-diagram-view/fence/image'

/** Slot-layer ids of the local text-diagram families. */
const DOT_LAYER_ID = 'dsh-diagram-view/fence/dot'
const MARKMAP_LAYER_ID = 'dsh-diagram-view/fence/markmap'
const ABC_LAYER_ID = 'dsh-diagram-view/fence/abc'
const SMILES_LAYER_ID = 'dsh-diagram-view/fence/smiles'

/** Official rendering service; the fence only ever loads an <img> from it. */
const PLANTUML_BASE = 'https://www.plantuml.com/plantuml/svg/'

/**
 * PlantUML's URL alphabet: raw-deflate bytes mapped 6 bits at a time onto
 * 0-9A-Za-z-_ with zero padding for the final group. Byte-for-byte the
 * encoding plantuml.com documents for /svg/{encoded} URLs.
 */
const PLANTUML_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_'
function plantumlEncode64(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i]
    const b2 = i + 1 < bytes.length ? bytes[i + 1] : 0
    const b3 = i + 2 < bytes.length ? bytes[i + 2] : 0
    out += PLANTUML_ALPHABET[b1 >> 2]
      + PLANTUML_ALPHABET[((b1 & 0x3) << 4) | (b2 >> 4)]
      + PLANTUML_ALPHABET[((b2 & 0xF) << 2) | (b3 >> 6)]
      + PLANTUML_ALPHABET[b3 & 0x3F]
  }
  return out
}

/** Document-preview implementation id shared by metadata and the keyed body. */
const DOCUMENT_MARKDOWN_ID = 'dsh-diagram-view/document/markdown'

/**
 * Split a leading YAML frontmatter block from Markdown text, reimplemented
 * after the shipped document preview's helper (same regex, same semantics:
 * only an opening `---` on the first line counts, closed by `---` or `...`).
 */
const FRONTMATTER_PATTERN = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)??(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/u
function splitFrontmatter(text) {
  const match = FRONTMATTER_PATTERN.exec(text)
  if (match === null) return undefined
  return { source: match[1] ?? '', body: text.slice(match[0].length) }
}

/** Whether a path is absolute in either spelling the Host accepts. */
function isAbsoluteWorkspacePath(value) {
  return value.startsWith('/') || /^[A-Za-z]:[/\\]/.test(value) || value.startsWith('\\\\')
}

/** Split a path into its directory prefix and final segment. */
function pathPartsOf(value) {
  const trimmed = value.replace(/[/\\]+$/, '')
  if (trimmed === '') return { directory: '', name: value }
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1
  return { directory: trimmed.slice(0, cut), name: trimmed.slice(cut) }
}

/** Address a decoded absolute file path through the authenticated file route. */
function fileMediaUrl(base, path) {
  if ((!/^https?:/u.test(base) && !base.startsWith('dsh-app://app/')) || !isAbsoluteWorkspacePath(path)
    || /^[/\\]{2}/u.test(path) || /[\u0000-\u001f\u007f]/u.test(path)) return undefined
  return new URL('api/file?path=' + encodeURIComponent(path), base).href
}

/**
 * Resolve one Markdown image destination beside the previewed file, through
 * the same rules as the shipped preview: strip query/fragment, decode once,
 * reject other protocols, join relative paths against the document's
 * directory, and address absolute paths through the file route.
 */
function markdownImageUrl(base, documentPath, destination) {
  const suffix = destination.search(/[?#]/u)
  let path
  try {
    path = decodeURIComponent(suffix === -1 ? destination : destination.slice(0, suffix))
  } catch {
    return undefined
  }
  if (path.length === 0) return undefined
  const windowsDrive = /^[a-z]:[/\\]/iu.test(path)
  if (!windowsDrive && /^[a-z][a-z\d+.-]*:/iu.test(path)) return undefined
  if (!isAbsoluteWorkspacePath(path)) {
    if (documentPath === undefined) return undefined
    path = pathPartsOf(documentPath).directory + path
  }
  return fileMediaUrl(base, path)
}

/** GitHub-alert callout types, in canonical form. */
const CALLOUT_TYPES = ['note', 'tip', 'important', 'warning', 'caution']

/** Accepted spellings beyond the canonical five (resolved to canonical). */
const CALLOUT_ALIASES = { info: 'note', hint: 'tip', success: 'tip', warn: 'warning', danger: 'caution', error: 'caution' }

/** Icon glyph per callout type (text glyphs, no icon assets bundled). */
const CALLOUT_ICONS = { note: 'ℹ', tip: '✓', important: '❗', warning: '⚠', caution: '⛔' }

/**
 * Read one callout type word: `important`, `IMPORTANT`, or `[!IMPORTANT]`.
 * Anything else (multi-word, empty) is not a type marker.
 */
function normalizeCalloutType(value) {
  if (typeof value !== 'string') return undefined
  const match = /^\[?\s*!?\s*([a-z]+)\s*\]?$/i.exec(value.trim())
  if (match === null) return undefined
  const word = match[1].toLowerCase()
  return CALLOUT_TYPES.includes(word) ? word : CALLOUT_ALIASES[word]
}

/**
 * Parse a callout fence: the type comes from the info string's meta word
 * (` ```callout important `) or, failing that, from a leading `[!TYPE]`
 * marker line in the body. A first line followed by a blank line is the
 * title; the rest is the plain-text body.
 */
function parseCallout(code, meta) {
  let type = normalizeCalloutType(meta)
  let body = code.replace(/\r\n/g, '\n')
  if (type === undefined) {
    const lines = body.split('\n')
    const first = normalizeCalloutType(lines[0])
    if (first !== undefined) {
      type = first
      body = lines.slice(1).join('\n')
    }
  }
  body = body.replace(/^\n+/, '')
  const lines = body.split('\n')
  const title = lines.length >= 2 && lines[1].trim() === '' && lines[0].trim() !== '' ? lines[0] : undefined
  if (title !== undefined) body = lines.slice(1).join('\n').replace(/^\n+/, '')
  return { type: type ?? 'note', title, body: body.trim() }
}

/** Card height for echarts containers (AionUi's default). */
const ECHARTS_HEIGHT = 420

/** Runtime dictionaries for the plugin's own namespace. */
const DICTIONARIES = {
  zh: {
    'diagram.label': 'Mermaid 图表',
    'render.failed': 'Mermaid 图表渲染失败',
    'echarts.label': 'ECharts 图表',
    'echarts.renderFailed': 'ECharts 图表渲染失败',
    'echarts.invalid': '不是有效的 ECharts 配置对象（缺少 series/坐标轴等字段）',
    'wavedrom.label': 'WaveDrom 时序图',
    'wavedrom.renderFailed': 'WaveDrom 时序图渲染失败',
    'wavedrom.invalid': '不是有效的 WaveJSON（缺少 signal/assign/reg 通道）',
    'callout.type.note': '提示',
    'callout.type.tip': '建议',
    'callout.type.important': '重要',
    'callout.type.warning': '警告',
    'callout.type.caution': '当心',
    'gallery.kind.math': '公式',
    'gallery.kind.plantuml': 'UML',
    'gallery.kind.image': '网络图片',
    'gallery.kind.dot': 'Graphviz',
    'gallery.kind.markmap': '导图',
    'gallery.kind.abc': '乐谱',
    'gallery.kind.smiles': '分子',
    'plantuml.failed': 'PlantUML 渲染不可用：需要联网访问官方渲染服务。',
    'image.load': '点击加载网络图片',
    'image.failed': '图片加载失败',
    'image.retry': '重试',
    'image.invalid': '不是有效的图片地址（首行应为 http(s) 链接）。',
    'dot.label': 'Graphviz 图',
    'dot.renderFailed': 'Graphviz 图渲染失败',
    'markmap.label': '思维导图',
    'markmap.renderFailed': '思维导图渲染失败',
    'abc.label': 'ABC 乐谱',
    'abc.renderFailed': '乐谱渲染失败',
    'smiles.label': '分子结构',
    'smiles.renderFailed': '分子结构渲染失败',
    'smiles.invalid': '不是有效的 SMILES 分子式',
    'gallery.kind.mermaid': 'Mermaid 图',
    'gallery.kind.echarts': 'ECharts 图',
    'gallery.kind.wavedrom': 'WaveDrom 时序',
    'document.markdown': 'Markdown（图表）',
    'document.fallback': 'Markdown 预览渲染失败，已回退为纯文本',
    'document.unavailable': '共享 Markdown 模块加载失败',
    'document.code.copy': '复制',
    'document.code.copied': '已复制',
    'document.codeBlock': '代码块',
    'document.codeWrap': '换行',
    'document.codeUnwrap': '取消换行',
    'document.footnotes': '脚注',
    'gallery.label': '图表画廊',
    'gallery.open': '在画廊中查看',
    'gallery.openHint': '双击打开画廊',
    'panel.title': '图库',
    'panel.search': '搜索图表…',
    'panel.empty': '还没有图表。在聊天或 .md 预览里渲染一个围栏，就会出现在这里。',
    'panel.session': '会话',
    'library.all': '全部',
    'card.preview': '预览',
    'card.source': '源码',
    'card.copyImage': '复制图片',
    'gallery.close': '关闭画廊',
    'gallery.counter': '{index} / {total}',
    'gallery.prev': '上一张',
    'gallery.next': '下一张',
    'gallery.copySource': '复制源代码',
    'gallery.copied': '已复制',
    'gallery.copyFailed': '复制失败',
    'gallery.download': '下载 SVG',
    'gallery.copyImage': '复制图片',
    'gallery.copyImageDownloaded': '剪贴板被拒，已下载 PNG',
    'gallery.export.menu': '导出图片',
    'gallery.export.svg': 'SVG（矢量）',
    'gallery.export.pngLight': 'PNG · 浅色底',
    'gallery.export.pngDark': 'PNG · 深色底',
    'gallery.export.pngTransparent': 'PNG · 透明底',
    'gallery.downloadAll': '下载全部 SVG',
    'gallery.exportAlbum': '导出 HTML 相册',
    'gallery.zoomIn': '放大',
    'gallery.zoomOut': '缩小',
    'gallery.zoomReset': '重置缩放',
    'gallery.help': '操作指南',
    'gallery.helpTooltip': '操作指南\n• 翻页：← / →、鼠标侧键、左右边缘点击、触屏滑动\n• 缩放：↑ / ↓、滚轮、双指捏合、1:1 还原\n• 平移：WASD、拖拽\n• 沉浸模式：空格或单击空白处\n• 复制：Ctrl+C 复制图片、Alt+C 复制源码\n• 导出：Ctrl+D 打开导出菜单\n• 关闭：Esc',
  },
  en: {
    'diagram.label': 'Mermaid diagram',
    'render.failed': 'Failed to render the Mermaid diagram',
    'echarts.label': 'ECharts chart',
    'echarts.renderFailed': 'Failed to render the ECharts chart',
    'echarts.invalid': 'Not a valid ECharts option object (missing series/axis fields)',
    'wavedrom.label': 'WaveDrom timing diagram',
    'wavedrom.renderFailed': 'Failed to render the WaveDrom timing diagram',
    'wavedrom.invalid': 'Not valid WaveJSON (missing signal/assign/reg lanes)',
    'callout.type.note': 'Note',
    'callout.type.tip': 'Tip',
    'callout.type.important': 'Important',
    'callout.type.warning': 'Warning',
    'callout.type.caution': 'Caution',
    'gallery.kind.math': 'Math',
    'gallery.kind.plantuml': 'UML',
    'gallery.kind.image': 'Image',
    'gallery.kind.dot': 'Graphviz',
    'gallery.kind.markmap': 'Mind map',
    'gallery.kind.abc': 'Notation',
    'gallery.kind.smiles': 'Molecule',
    'plantuml.failed': 'PlantUML rendering unavailable: the official rendering service needs network access.',
    'image.load': 'Click to load the network image',
    'image.failed': 'The image failed to load',
    'image.retry': 'Retry',
    'image.invalid': 'Not a valid image address (the first line should be an http(s) URL).',
    'dot.label': 'Graphviz graph',
    'dot.renderFailed': 'Graphviz graph failed to render',
    'markmap.label': 'Mind map',
    'markmap.renderFailed': 'Mind map failed to render',
    'abc.label': 'ABC notation',
    'abc.renderFailed': 'Notation failed to render',
    'smiles.label': 'Molecule',
    'smiles.renderFailed': 'Molecule failed to render',
    'smiles.invalid': 'Not a valid SMILES molecule',
    'gallery.kind.mermaid': 'Mermaid diagram',
    'gallery.kind.echarts': 'ECharts chart',
    'gallery.kind.wavedrom': 'WaveDrom timing',
    'document.markdown': 'Markdown (diagrams)',
    'document.fallback': 'Markdown preview rendering failed; showing raw text',
    'document.unavailable': 'The shared Markdown module failed to load',
    'document.code.copy': 'Copy',
    'document.code.copied': 'Copied',
    'document.codeBlock': 'Code',
    'document.codeWrap': 'Wrap',
    'document.codeUnwrap': 'Unwrap',
    'document.footnotes': 'Footnotes',
    'gallery.label': 'Diagram gallery',
    'gallery.open': 'Open in gallery',
    'gallery.openHint': 'Double-click to open the gallery',
    'panel.title': 'Diagrams',
    'panel.search': 'Search diagrams…',
    'panel.empty': 'No diagrams yet. Render a fence in chat or the .md preview and it lands here.',
    'panel.session': 'Session',
    'library.all': 'All',
    'card.preview': 'Preview',
    'card.source': 'Source',
    'card.copyImage': 'Copy image',
    'gallery.close': 'Close gallery',
    'gallery.counter': '{index} / {total}',
    'gallery.prev': 'Previous diagram',
    'gallery.next': 'Next diagram',
    'gallery.copySource': 'Copy source',
    'gallery.copied': 'Copied',
    'gallery.copyFailed': 'Copy failed',
    'gallery.download': 'Download SVG',
    'gallery.copyImage': 'Copy image',
    'gallery.copyImageDownloaded': 'Clipboard refused, PNG downloaded',
    'gallery.export.menu': 'Export image',
    'gallery.export.svg': 'SVG (vector)',
    'gallery.export.pngLight': 'PNG · light',
    'gallery.export.pngDark': 'PNG · dark',
    'gallery.export.pngTransparent': 'PNG · transparent',
    'gallery.downloadAll': 'Download all SVGs',
    'gallery.exportAlbum': 'Export HTML album',
    'gallery.zoomIn': 'Zoom in',
    'gallery.zoomOut': 'Zoom out',
    'gallery.zoomReset': 'Reset zoom',
    'gallery.help': 'Help & shortcuts',
    'gallery.helpTooltip': 'Controls & Shortcuts\n• Navigate: ← / →, mouse side buttons, edge click, swipe\n• Zoom: ↑ / ↓, wheel, pinch, 1:1 reset\n• Pan: WASD, drag\n• Immersive: Space or click stage\n• Copy: Ctrl+C image, Alt+C source\n• Export: Ctrl+D export menu\n• Close: Esc',
  },
}

/** English fallback used only when the locale seat is somehow absent. */
const fallbackT = key => DICTIONARIES.en[key] ?? key

/** Bounded memoization of rendered SVG markup: color scheme + source → markup. */
const SVG_CACHE_LIMIT = 48

/**
 * Cross-generation shared state. A hot upgrade can leave more than one
 * materialized copy of this bundle alive on the same page; every copy must
 * agree on one gallery store, one id sequence, and one render cache, or
 * their diagram ids collide and the visible overlay reads another copy's
 * items. The window object is the only identity shared across copies, so
 * the singletons live there.
 */
const shared = typeof window === 'object' && window !== null
  ? (window.__DSH_DIAGRAM_VIEW__ ??= {})
  : {}
shared.generations ??= []
shared.generations.push({ version: PLUGIN_VERSION, at: new Date().toISOString() })
shared.svgCache ??= new Map()
shared.diagramSeq ??= 0
const svgCache = shared.svgCache

/** Monotonic source of unique diagram ids for one page, across copies. */
const nextDiagramSeq = () => ++shared.diagramSeq

/** Theme name last applied to the inlined mermaid library. */
let appliedMermaidTheme = null

/** Zoom bounds for the gallery overlay, mirroring AionUi's viewer. */
const GALLERY_MIN_SCALE = 0.25
const GALLERY_MAX_SCALE = 4
const GALLERY_ZOOM_STEP = 0.25
/** Keyboard pan distance for WASD, in stage pixels per key press. */
const GALLERY_PAN_STEP = 60

/** Clamp a gallery zoom factor to its bounds, rounded to two decimals. */
const clampScale = scale => Math.min(GALLERY_MAX_SCALE, Math.max(GALLERY_MIN_SCALE, Math.round(scale * 100) / 100))

/** The fit scale for one diagram inside the stage: never above natural size. */
const fitScaleFor = (width, height, stage) =>
  Math.min(1, (stage.clientWidth * 0.96) / width, (stage.clientHeight * 0.94) / height)

/** Read one SVG's natural size: viewBox first, then pixel attributes. */
function svgNaturalSize(svg) {
  const viewBox = svg.getAttribute('viewBox')
  if (viewBox !== null) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number)
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3] }
    }
  }
  const width = Number(svg.getAttribute('width'))
  const height = Number(svg.getAttribute('height'))
  if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
    return { width, height }
  }
  if (typeof svg.getBBox === 'function') {
    try {
      const box = svg.getBBox()
      if (box.width > 0 && box.height > 0) return { width: box.width, height: box.height }
    } catch { /* fall through */ }
  }
  return { width: 800, height: 600 }
}

const cacheKey = (scheme, code) => scheme + '\u0000' + code

function cacheRead(key) {
  if (!svgCache.has(key)) return undefined
  const value = svgCache.get(key)
  svgCache.delete(key)
  svgCache.set(key, value)
  return value
}

function cacheWrite(key, value) {
  svgCache.delete(key)
  svgCache.set(key, value)
  if (svgCache.size > SVG_CACHE_LIMIT) svgCache.delete(svgCache.keys().next().value)
}

/** Map the active host color scheme onto a mermaid theme. */
function mermaidThemeFor(scheme) {
  return scheme === 'dark' ? 'dark' : 'default'
}

/** Materialize mermaid and reconfigure it when the theme changed. */
function mermaidFor(theme) {
  const mermaid = loadMermaid()
  if (theme !== appliedMermaidTheme) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme })
    appliedMermaidTheme = theme
  }
  return mermaid
}

/** One-line summary of a render failure. */
function describeError(error) {
  const message = error !== null && typeof error === 'object' && typeof error.message === 'string' && error.message !== '' ? error.message : String(error)
  return message.length > 200 ? message.slice(0, 197) + '…' : message
}

/**
 * A diagram's display title: the first meaningful source line, or undefined
 * when every line is structural noise. Mermaid's first meaningful line is
 * usually its diagram-type keyword ("flowchart LR", "sequenceDiagram"), which
 * is not a title; WaveDrom opens with its `{ signal:` property line. Both
 * fall through to the localized kind title at the call site.
 */
const MERMAID_KIND_LINE = /^(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|gitGraph|quadrantChart|xychart(?:-beta)?|sankey(?:-beta)?|block-beta|requirementDiagram|packet|architecture-beta|C4Context|C4Container|C4Component|C4Dynamic|C4Deployment|userFlow)\b/i
const WAVEDROM_PROPERTY_LINE = /^\{?\s*(?:signal|head|foot|config|edge|assign)\s*:/i
function titleFromCode(code, kind) {
  const line = code.split(/\r?\n/).map(part => part.trim()).find(part => {
    if (part === '') return false
    if (kind === 'wavedrom') {
      if (part.startsWith('//')) return false
      if (WAVEDROM_PROPERTY_LINE.test(part)) return false
      return !/^[{}[\],]*$/.test(part)
    }
    if (part.startsWith('%%')) return false
    if (MERMAID_KIND_LINE.test(part)) return false
    return true
  })
  if (line === undefined) return undefined
  return line.length > 48 ? line.slice(0, 48) + '…' : line
}

/** The display title of an echarts option: its title text, else undefined. */
function titleFromEchartsOption(option) {
  if (option === null || typeof option !== 'object') return undefined
  const title = option.title
  if (typeof title === 'string' && title !== '') return title.length > 48 ? title.slice(0, 48) + '…' : title
  if (Array.isArray(title) && title.length > 0 && typeof title[0] === 'object' && title[0] !== null && typeof title[0].text === 'string' && title[0].text !== '') {
    return title[0].text.length > 48 ? title[0].text.slice(0, 48) + '…' : title[0].text
  }
  if (typeof title === 'object' && title !== null && typeof title.text === 'string' && title.text !== '') {
    return title.text.length > 48 ? title.text.slice(0, 48) + '…' : title.text
  }
  return undefined
}

/** A download-safe file stem for one diagram. */
function fileStemFor(item) {
  const raw = item.title ?? 'diagram'
  const stem = raw.replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^-+|-+$/g, '')
  return stem === '' ? 'diagram' : 'diagram-' + stem
}

/**
 * Parse an echarts fence body into an option object. Tolerant like AionUi's
 * parser — JSON5, an optional `var option =` assignment wrapper, and a
 * first-{...}-block fallback — but never evaluates code.
 */
function parseEchartsOption(code) {
  let cleaned = code.trim()
  cleaned = cleaned.replace(/^(?:\s*\/\/[^\n]*\n|\s*\/\*[\s\S]*?\*\/\s*)*(?:const|let|var)?\s*\w+\s*=\s*/m, '')
  cleaned = cleaned.replace(/export\s+default\s+\w+\s*;?$/, '')
  cleaned = cleaned.trim().replace(/;+$/, '')
  const JSON5 = loadJson5()
  for (const candidate of [cleaned, extractBracesBlock(cleaned)]) {
    if (candidate === null) continue
    try {
      const parsed = JSON5.parse(candidate)
      if (isEchartsOptionObject(parsed)) return parsed
    } catch { /* try the next candidate */ }
  }
  return null
}

/** The first `{...}` block of a cleaned option body, or null. */
function extractBracesBlock(text) {
  const first = text.indexOf('{')
  const last = text.lastIndexOf('}')
  if (first < 0 || last <= first) return null
  return text.slice(first, last + 1)
}

/** Whether a parsed object resembles an echarts option (AionUi's key set). */
function isEchartsOptionObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = ['series', 'xAxis', 'yAxis', 'dataset', 'options', 'geo', 'radar', 'polar', 'angleAxis', 'radiusAxis', 'grid', 'timeline', 'title', 'legend', 'tooltip']
  return keys.some(key => key in value)
}

/**
 * Normalize an echarts option to avoid common visual glitches, following
 * AionUi's findings: contain axis labels, keep title and legend apart, and
 * center pie/funnel charts below their title.
 */
function normalizeEchartsOption(rawOption) {
  const option = { ...rawOption }
  const hasCartesian = Boolean(option.xAxis || option.yAxis)
  const hasTitle = Boolean(option.title)
  const hasLegend = Boolean(option.legend)

  if (hasTitle && hasLegend) {
    if (Array.isArray(option.legend)) {
      option.legend = option.legend.map(item => (item !== null && typeof item === 'object' && !('top' in item) && !('bottom' in item) && !('y' in item) ? { ...item, top: 46 } : item))
    } else if (typeof option.legend === 'object' && option.legend !== null && !('top' in option.legend) && !('bottom' in option.legend) && !('y' in option.legend)) {
      option.legend = { ...option.legend, top: 46 }
    }
  }

  if (hasCartesian) {
    const defaultTop = hasTitle && hasLegend ? 88 : hasTitle ? 68 : hasLegend ? 52 : 32
    if (option.grid === undefined) {
      option.grid = { containLabel: true, left: '3%', right: '4%', bottom: '5%', top: defaultTop }
    } else if (Array.isArray(option.grid)) {
      option.grid = option.grid.map(g => (g !== null && typeof g === 'object' ? { containLabel: true, top: g.top ?? defaultTop, ...g } : g))
    } else if (typeof option.grid === 'object' && option.grid !== null) {
      option.grid = { containLabel: true, top: option.grid.top ?? defaultTop, ...option.grid }
    }
  }

  if (hasTitle && !hasCartesian && Array.isArray(option.series)) {
    option.series = option.series.map(s => {
      if (s !== null && typeof s === 'object' && (s.type === 'pie' || s.type === 'funnel' || s.type === 'sunburst') && !('center' in s) && !('top' in s)) {
        return { ...s, center: ['50%', '56%'] }
      }
      return s
    })
  }

  return option
}

/**
 * Make an echarts SVG self-contained for the gallery: echarts emits fixed
 * width/height attributes without a viewBox (swap them for a viewBox so it
 * scales), and renders theme-colored text on a transparent background (bake
 * the matching backdrop in so a dark chart stays legible anywhere).
 */
function echartsSvgForGallery(svg, dark) {
  const match = /<svg\b([^>]*)>/i.exec(svg)
  if (match === null) return svg
  const attrs = match[1]
  let x = 0
  let y = 0
  let w = NaN
  let h = NaN
  const viewBox = /viewBox\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrs)
  if (viewBox !== null) {
    const parts = (viewBox[2] ?? viewBox[3]).trim().split(/[\s,]+/).map(Number)
    if (parts.length === 4 && parts.every(Number.isFinite)) { x = parts[0]; y = parts[1]; w = parts[2]; h = parts[3] }
  } else {
    const width = /\bwidth\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrs)
    const height = /\bheight\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrs)
    w = Number(width === null ? NaN : width[2] ?? width[3])
    h = Number(height === null ? NaN : height[2] ?? height[3])
  }
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return svg
  // Strip the inline style too: echarts emits position:absolute;left:0;top:0
  // sizing so the svg fills its chart container. Inside a gallery thumbnail
  // (a static, overflow-clipped button) that style would instead resolve
  // against the fixed gallery root and paint the snapshot over the overlay.
  const cleaned = attrs
    .replace(/\s*(width|height|viewBox)\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s*style\s*=\s*("[^"]*"|'[^']*')/gi, '')
  const fill = dark ? '#100c2a' : '#ffffff'
  const rect = '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + fill + '"/>'
  return '<svg' + cleaned + ' viewBox="' + x + ' ' + y + ' ' + w + ' ' + h + '">' + rect + svg.slice(match.index + match[0].length)
}

/** Bake an opaque backdrop rect into an SVG that draws dark strokes. */
function withBakedBackdrop(svg, fill) {
  const match = /<svg\b([^>]*)>/i.exec(svg)
  if (match === null) return svg
  const viewBox = /viewBox\s*=\s*("([^"]*)"|'([^']*)')/i.exec(match[1])
  const parts = viewBox === null ? null : (viewBox[2] ?? viewBox[3]).trim().split(/[\s,]+/).map(Number)
  if (parts === null || parts.length !== 4 || !parts.every(Number.isFinite) || parts[2] <= 0 || parts[3] <= 0) return svg
  const rect = '<rect x="' + parts[0] + '" y="' + parts[1] + '" width="' + parts[2] + '" height="' + parts[3] + '" fill="' + fill + '"/>'
  return svg.slice(0, match.index + match[0].length) + rect + svg.slice(match.index + match[0].length)
}

/**
 * Export rasterization, learned from AionUi's diagramExport: size the SVG to
 * a fixed multiple of its natural box, load it through a blob URL, and paint
 * it on a canvas so PNG exports stay crisp on HiDPI screens.
 */
const PNG_EXPORT_SCALE = 2

function ensureSvgNamespaces(svg) {
  if (/<svg\b[^>]*\sxmlns\s*=/i.test(svg)) return svg
  return svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"')
}

/**
 * foreignObject → plain SVG text, the technique AionUi's diagramExport uses
 * (Apache-2.0, reimplemented): standalone SVG images carrying
 * <foreignObject> taint the canvas in Chromium, and mermaid's default
 * htmlLabels draw every label that way — so PNG rasterization and clipboard
 * copies die in toBlob. Each label becomes a centered multi-line <text>
 * with CJK-aware wrapping; KaTeX snapshots keep their foreignObject (the
 * math layout needs it).
 */
function measureTextWidth(text) {
  let width = 0
  for (let i = 0; i < text.length; i++) width += text.charCodeAt(i) > 255 ? 14 : 7.8
  return width
}

function wrapTextToWidth(text, maxWidth) {
  if (text === '' || maxWidth <= 0) return [text]
  if (measureTextWidth(text) <= maxWidth) return [text]
  // Tokenize into words and CJK characters, breaking after punctuation.
  const tokens = []
  let current = ''
  for (const char of text) {
    if (char.charCodeAt(0) > 255 || /\s/.test(char) || /[，。、；：！？（）()[\],.]/.test(char)) {
      if (current !== '') { tokens.push(current); current = '' }
      tokens.push(char)
    } else {
      current += char
    }
  }
  if (current !== '') tokens.push(current)
  const lines = []
  let line = ''
  let lineWidth = 0
  for (const token of tokens) {
    const tokenWidth = measureTextWidth(token)
    if (lineWidth + tokenWidth > maxWidth && line.length > 0) {
      lines.push(line.trim())
      line = token.trimStart()
      lineWidth = measureTextWidth(line)
    } else {
      line += token
      lineWidth += tokenWidth
    }
  }
  if (line.trim() !== '') lines.push(line.trim())
  return lines
}

function convertForeignObjectToSvgText(svg, defaultTextColor) {
  if (svg.includes('foreignObject') !== true) return svg
  return svg.replace(
    /<foreignObject\b([^>]*)>([\s\S]*?)<\/foreignObject>/gi,
    (fullMatch, attrs, content) => {
      // KaTeX formulas keep their foreignObject: rich layout, inlined fonts.
      if (content.includes('katex')) return fullMatch
      const x = Number(/\bx\s*=\s*["']([-+]?[\d.]+)["']/i.exec(attrs)?.[1]) || 0
      const y = Number(/\by\s*=\s*["']([-+]?[\d.]+)["']/i.exec(attrs)?.[1]) || 0
      const w = Number(/\bwidth\s*=\s*["']([\d.]+)["']/i.exec(attrs)?.[1]) || 0
      const h = Number(/\bheight\s*=\s*["']([\d.]+)["']/i.exec(attrs)?.[1]) || 0
      const centerX = x + w / 2
      const centerY = y + h / 2
      const maxLineWidth = Math.max(140, w > 0 ? w * 1.08 : 200)
      const colorMatch = /\bcolor\s*:\s*([^;"]+)/i.exec(content)
      const fill = colorMatch !== null ? colorMatch[1].trim() : defaultTextColor
      const normalized = content
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n')
        .replace(/<\/div>/gi, '\n')
        .replace(/<\/h[1-6]>/gi, '\n')
      const lines = []
      for (const rawLine of normalized.split('\n')) {
        const trimmed = rawLine.trim()
        if (trimmed === '') continue
        const isBold = /<(b|strong)\b/i.test(trimmed)
        const cleanText = trimmed
          .replace(/<[^>]*>/g, '')
          .replace(/&nbsp;/g, ' ')
          .replace(/&bull;/g, '•')
          .replace(/&hellip;/g, '…')
          .replace(/&mdash;/g, '—')
          .replace(/&ndash;/g, '–')
          .replace(/&copy;/g, '©')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .trim()
        if (cleanText === '') continue
        for (const wrapped of wrapTextToWidth(cleanText, maxLineWidth)) {
          lines.push({ text: wrapped, isBold })
        }
      }
      if (lines.length === 0) return ''
      const lineHeight = 1.45
      const startDy = -((lines.length - 1) * lineHeight) / 2
      const tspans = lines
        .map((line, index) => {
          const dy = index === 0 ? startDy.toFixed(2) + 'em' : lineHeight + 'em'
          const boldAttr = line.isBold ? ' font-weight="600"' : ' font-weight="400"'
          const escaped = line.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
          return '<tspan x="' + centerX + '" dy="' + dy + '"' + boldAttr + '>' + escaped + '</tspan>'
        })
        .join('')
      return '<text x="' + centerX + '" y="' + centerY + '" text-anchor="middle" dominant-baseline="central" stroke="none" fill="' + fill
        + '" font-family="-apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, \'Helvetica Neue\', Arial, \'Noto Sans\', sans-serif" font-size="14">' + tspans + '</text>'
    },
  )
}

/** Whether a CSS color string reads as dark, for label-text defaults. */
function colorReadsDark(color) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color ?? '').trim())
  if (hex === null) return false
  let digits = hex[1]
  if (digits.length === 3) digits = digits.split('').map(c => c + c).join('')
  const r = parseInt(digits.slice(0, 2), 16)
  const g = parseInt(digits.slice(2, 4), 16)
  const b = parseInt(digits.slice(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5
}

/** The string twin of svgNaturalSize: viewBox first, then width/height. */
function svgStringNaturalSize(svg) {
  const attrs = /<svg\b([^>]*)>/i.exec(svg)
  const attrText = attrs === null ? '' : attrs[1]
  const viewBox = /viewBox\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrText)
  if (viewBox !== null) {
    const parts = (viewBox[2] ?? viewBox[3]).trim().split(/[\s,]+/).map(Number)
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3] }
    }
  }
  const width = Number(/(?:^|\s)width\s*=\s*"([^"]*)"/i.exec(attrText)?.[1])
  const height = Number(/(?:^|\s)height\s*=\s*"([^"]*)"/i.exec(attrText)?.[1])
  if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
    return { width, height }
  }
  return { width: 800, height: 600 }
}

function sizedSvgForRaster(svg, scale) {
  const size = svgStringNaturalSize(svg)
  const width = Math.max(1, Math.round(size.width * scale))
  const height = Math.max(1, Math.round(size.height * scale))
  return svg.replace(/<svg\b([^>]*)>/i, (match, attrs) =>
    '<svg' + attrs.replace(/\s*(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '')
      + ' width="' + width + '" height="' + height + '">')
}

/** Rasterize one diagram SVG into a PNG blob; transparent or filled bg. */
function rasterizeSvgToPng(svg, options) {
  const scale = (options && options.scale) || PNG_EXPORT_SCALE
  const background = options === undefined || options.background === undefined ? null : options.background
  return new Promise((resolve, reject) => {
    // foreignObject labels become plain text first, or the canvas taints.
    const textColor = colorReadsDark(background) ? '#e5e6eb' : '#1d2129'
    const prepared = convertForeignObjectToSvgText(ensureSvgNamespaces(svg), textColor)
    const markup = sizedSvgForRaster(prepared, scale)
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const image = new Image()
    let settled = false
    const cleanup = () => {
      window.clearTimeout(timer)
      URL.revokeObjectURL(url)
    }
    const timer = window.setTimeout(() => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error('rasterization timed out'))
    }, 4000)
    image.onload = () => {
      if (settled) return
      try {
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth || 1
        canvas.height = image.naturalHeight || 1
        const context = canvas.getContext('2d')
        if (context === null) throw new Error('canvas 2d context unavailable')
        if (background !== null && background !== 'transparent') {
          context.fillStyle = background
          context.fillRect(0, 0, canvas.width, canvas.height)
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        canvas.toBlob(result => {
          if (settled) return
          settled = true
          cleanup()
          if (result !== null) resolve(result)
          else reject(new Error('canvas toBlob failed'))
        }, 'image/png')
      } catch (error) {
        settled = true
        cleanup()
        reject(error)
      }
    }
    image.onerror = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error('svg rasterization failed'))
    }
    image.src = url
  })
}

/**
 * Copy a PNG blob through the legacy execCommand path — the fallback for
 * pages whose permission policy rejects navigator.clipboard.write, learned
 * from AionUi (Apache-2.0, reimplemented): an offscreen contentEditable
 * area holding the decoded image, selected, then copied.
 */
async function copyPngViaExecCommand(pngBlob) {
  const url = URL.createObjectURL(pngBlob)
  const container = document.createElement('div')
  container.contentEditable = 'true'
  container.style.position = 'fixed'
  container.style.left = '-9999px'
  const image = document.createElement('img')
  image.src = url
  container.appendChild(image)
  document.body.appendChild(container)
  try {
    await image.decode()
    const selection = window.getSelection()
    const range = document.createRange()
    range.selectNodeContents(container)
    if (selection !== null) {
      selection.removeAllRanges()
      selection.addRange(range)
    }
    if (document.execCommand('copy') !== true) throw new Error('execCommand copy returned false')
  } finally {
    if (window.getSelection() !== null) window.getSelection().removeAllRanges()
    document.body.removeChild(container)
    URL.revokeObjectURL(url)
  }
}

/**
 * Rasterize one image-kind gallery snapshot — an <img> wrapper, not SVG —
 * into a PNG blob. The bytes are fetched first (data:, blob:, same-origin
 * and CORS-enabled remotes all pass), then decoded through
 * createImageBitmap, so the canvas never taints. Non-CORS remote pictures
 * cannot be copied from a page at all; those degrade to the download path.
 */
async function rasterizeImageTagToPng(imgHtml, background) {
  const src = (/<img\b[^>]*\ssrc="([^"]*)"/i.exec(imgHtml)?.[1] ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
  if (src === '') throw new Error('image snapshot has no src')
  const response = await fetch(src)
  if (response.ok !== true) throw new Error('image fetch failed: ' + response.status)
  const blob = await response.blob()
  if ((blob.type ?? '') === 'image/png' && (background === null || background === 'transparent')) {
    return blob
  }
  if (typeof createImageBitmap !== 'function') throw new Error('createImageBitmap unavailable')
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('canvas 2d context unavailable')
  if (background !== null && background !== 'transparent') {
    context.fillStyle = background
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.drawImage(bitmap, 0, 0)
  if (typeof bitmap.close === 'function') bitmap.close()
  return await new Promise((resolve, reject) => {
    canvas.toBlob(result => {
      if (result !== null) resolve(result)
      else reject(new Error('canvas toBlob failed'))
    }, 'image/png')
  })
}

/** Rasterize any gallery snapshot — SVG diagrams and image wrappers alike. */
function rasterizeSnapshotToPng(svg, options) {
  return svg.startsWith('<img')
    ? rasterizeImageTagToPng(svg, options === undefined ? null : options.background)
    : rasterizeSvgToPng(svg, options)
}

/**
 * Copy one diagram SVG to the clipboard as a PNG image, AionUi's three-tier
 * ladder: the async clipboard API (blob Promise inside the ClipboardItem so
 * write() fires inside the click's activation window), then the settled
 * blob again, then the legacy execCommand copy. The result carries the
 * settled blob so a total refusal can still degrade to a download.
 */
async function copySvgImageToClipboard(svg, background) {
  const warn = message => {
    if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      console.warn('diagram-view: copy image:', message)
    }
  }
  const canWrite = typeof ClipboardItem === 'function'
    && typeof navigator === 'object' && navigator !== null && navigator.clipboard !== undefined
    && typeof navigator.clipboard.write === 'function'
  const raster = rasterizeSnapshotToPng(svg, { background })
  if (canWrite) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': raster })])
      return { ok: true }
    } catch (error) { warn('async clipboard rejected: ' + String(error && error.name)) }
  }
  let blob = null
  try { blob = await raster } catch (error) { warn('rasterization failed: ' + String(error && error.message)) }
  if (blob !== null) {
    if (canWrite) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
        return { ok: true }
      } catch (error) { warn('settled clipboard write rejected: ' + String(error && error.name)) }
    }
    try {
      await copyPngViaExecCommand(blob)
      return { ok: true }
    } catch (error) { warn('execCommand copy failed: ' + String(error && error.message)) }
  }
  return { ok: false, reason: 'all-tiers-failed', blob }
}

/** Turn a copy-image failure into the best available user outcome. */
function applyCopyImageResult(result, note, item) {
  if (result.ok === true) { note('copied'); return }
  if (typeof console !== 'undefined' && typeof console.warn === 'function') {
    console.warn('diagram-view: copy image failed:', result.reason)
  }
  if (result.blob !== null && item !== undefined) {
    // The clipboard said no; a downloaded PNG beats an empty hand.
    triggerDownload(fileStemFor(item) + '.png', 'image/png', result.blob)
    note('downloaded')
    return
  }
  note('failed')
}

/** The page's current surface color, for theme-matched PNG backgrounds. */
function themeSurfaceColor(fallback) {
  try {
    const value = getComputedStyle(document.body).getPropertyValue('--dsw-alias-bg-layer-1').trim()
    return value === '' ? fallback : value
  } catch {
    return fallback
  }
}

/** Locale key for one transient copy note state. */
function copyNoteKeyFor(state) {
  if (state === 'copied') return 'gallery.copied'
  if (state === 'downloaded') return 'gallery.copyImageDownloaded'
  return 'gallery.copyFailed'
}

/**
 * Render WaveJSON source into an SVG string. Lenient parsing (JSON5, the
 * parser the official editor uses) so comments and trailing commas still
 * render; anything without signal/assign/reg lanes is rejected.
 */
function renderWavedromSvg(code, index) {
  const parsed = loadJson5().parse(code.trim())
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
  if (!Array.isArray(parsed.signal) && !Array.isArray(parsed.assign) && !Array.isArray(parsed.reg)) return null
  const { wavedrom, skin } = loadWavedrom()
  return wavedrom.onml.stringify(wavedrom.renderAny(index, parsed, skin))
}

/** Minimal observable store; the gallery state is plugin-wide and plain. */
function createStore(initial) {
  let state = initial
  const listeners = new Set()
  return {
    get: () => state,
    subscribe: listener => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: next => {
      state = typeof next === 'function' ? next(state) : next
      for (const listener of listeners) listener()
    },
  }
}

/**
 * Gallery state: registered items (id → latest render) plus the open overlay
 * ({ sessionId, activeId } or null). One store shared by every materialized
 * copy of this bundle through the window singleton.
 */
shared.galleryStore ??= createStore({ items: [], open: null })
const galleryStore = shared.galleryStore

/**
 * Ring log of gallery actions for live inspection: which diagrams register
 * and unregister, what opens and what closes the overlay, with session ids.
 * Shared across copies with the store.
 */
shared.galleryLog ??= []
const galleryLog = shared.galleryLog
const noteGallery = (type, detail) => {
  galleryLog.push({ type, ...detail, at: new Date().toISOString() })
  if (galleryLog.length > 48) galleryLog.splice(0, galleryLog.length - 48)
}

/**
 * Delayed overlay close: when the viewed session loses its last live item,
 * wait through a remount grace window before dismissing the gallery, and
 * cancel whenever a live diagram, an open, or a navigation lands again.
 */
const scheduleGalleryClose = () => {
  if (shared.pendingClose !== null && shared.pendingClose !== undefined) return
  shared.pendingClose = setTimeout(() => {
    shared.pendingClose = null
    galleryStore.set(state => {
      if (state.open === null) return state
      const remains = state.items.some(item => item.stale !== true && item.sessionId === state.open.sessionId)
      if (remains) return state
      return { items: state.items.filter(item => item.stale !== true), open: null }
    })
    noteGallery('delayed-close', {})
  }, 400)
}
const cancelScheduledGalleryClose = () => {
  if (shared.pendingClose === null || shared.pendingClose === undefined) return
  clearTimeout(shared.pendingClose)
  shared.pendingClose = null
}

const galleryActions = {
  /** Register or refresh one diagram in place, without changing its position. */
  register(sessionId, item) {
    cancelScheduledGalleryClose()
    galleryStore.set(state => {
      // A remounted card (hot upgrade, reparsing) re-registers the same
      // source under a fresh id; drop the stale snapshot it replaces so the
      // gallery never lists one diagram twice, and retarget the overlay when
      // it was viewing the stale twin.
      const duplicate = state.items.find(existing =>
        existing.stale === true && existing.code === item.code && existing.sessionId === sessionId)
      const items = state.items.filter(existing => existing !== duplicate)
      const index = items.findIndex(existing => existing.id === item.id)
      const nextItems = index < 0 ? [...items, item] : items.map((existing, i) => (i === index ? item : existing))
      const open = duplicate !== undefined && state.open !== null && state.open.activeId === duplicate.id
        ? { ...state.open, activeId: item.id }
        : state.open
      return { ...state, items: nextItems, open }
    })
    noteGallery('register', { id: item.id, sessionId })
  },
  /**
   * Drop a diagram. The viewed one only goes stale while another live diagram
   * of the same session remains: its card may have unmounted transiently
   * (virtualization re-measure, streaming text reparsing), so its snapshot
   * stays for browsing and is purged when the overlay moves on or closes.
   * When nothing live remains — the session switched away, or every card is
   * remounting — the overlay closes after a grace period instead of
   * flashing shut, so a transient remount never dismisses the gallery.
   */
  unregister(id) {
    let outcome
    galleryStore.set(state => {
      if (state.open === null || state.open.activeId !== id) {
        outcome = 'removed'
        return { ...state, items: state.items.filter(item => item.id !== id) }
      }
      const remains = state.items.some(item => item.id !== id && item.stale !== true && item.sessionId === state.open.sessionId)
      if (!remains) {
        outcome = 'scheduled-close'
        return { ...state, items: state.items.map(item => (item.id === id ? { ...item, stale: true } : item)) }
      }
      outcome = 'went-stale'
      return { ...state, items: state.items.map(item => (item.id === id ? { ...item, stale: true } : item)) }
    })
    if (outcome === 'scheduled-close') scheduleGalleryClose()
    noteGallery('unregister', { id, outcome })
  },
  /** Open the overlay on one diagram of one session. */
  open(sessionId, id) {
    cancelScheduledGalleryClose()
    galleryStore.set(state => ({ ...state, open: { sessionId, activeId: id } }))
    const items = galleryStore.get().items
    noteGallery('open', {
      id,
      sessionId,
      found: items.some(item => item.id === id),
      itemCount: items.length,
      itemIds: items.map(item => item.id).join(','),
    })
  },
  /** Move the overlay highlight, dropping the stale diagram it leaves. */
  navigate(id) {
    cancelScheduledGalleryClose()
    galleryStore.set(state => {
      if (state.open === null || state.open.activeId === id) return state
      const leaving = state.open.activeId
      return {
        items: state.items.filter(item => !(item.stale === true && item.id === leaving)),
        open: { ...state.open, activeId: id },
      }
    })
    noteGallery('navigate', { id })
  },
  /** Close the overlay and purge stale snapshots. */
  close() {
    cancelScheduledGalleryClose()
    galleryStore.set(state => (state.open === null
      ? state
      : { items: state.items.filter(item => item.stale !== true), open: null }))
    noteGallery('close', {})
  },
}

/**
 * Order gallery items by the DOM position of this plugin's own diagram cards
 * (stamped with data-dsh-diagram-view-diagram), so the stream follows the
 * visible top-to-bottom order regardless of mounting order. Only elements
 * owned by this plugin are read.
 */
function itemsInDomOrder(items) {
  if (items.length <= 1) return items
  const positions = new Map()
  document.querySelectorAll('[data-dsh-diagram-view-diagram]').forEach((node, index) => {
    const id = node.getAttribute('data-dsh-diagram-view-diagram')
    if (id !== null && !positions.has(id)) positions.set(id, index)
  })
  return [...items].sort((left, right) =>
    (positions.get(left.id) ?? Number.MAX_SAFE_INTEGER) - (positions.get(right.id) ?? Number.MAX_SAFE_INTEGER))
}

/**
 * Layer styles: host theme tokens only, so light and dark both hold. A wide
 * diagram keeps its natural width and the card scrolls horizontally; a narrow
 * one centers through the flex item's auto margins, which never hide overflow.
 * The gallery overlay opts back into pointer events because the shell layer
 * itself is click-through. The WaveDrom panel is the one literal color: its
 * light skin pairs with a light backdrop on any theme (artwork pairing, the
 * same conclusion AionUi reached after its dark-skin contrast problems).
 */
const LAYER_CSS = `
.dsh-diagram-view{margin:2px 0}
.dsh-diagram-view-frame{position:relative;display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.dsh-diagram-view-card-head{display:flex;align-items:center;gap:8px;flex:0 0 auto;padding:4px 8px 4px 10px;background:var(--dsw-alias-bg-layer-2);border-bottom:1px solid var(--dsw-alias-border-l1)}
.dsh-diagram-view-card-lang{color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:20px}
.dsh-diagram-view-card-modes{display:flex;align-items:center;gap:2px}
.dsh-diagram-view-card-mode{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px;padding:1px 7px;border-radius:5px;cursor:pointer}
.dsh-diagram-view-card-mode[data-active="true"]{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}
.dsh-diagram-view-card-actions{margin-left:auto;display:flex;align-items:center;gap:4px}
.dsh-diagram-view-card-action{display:flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1;cursor:pointer}
.dsh-diagram-view-card-action:hover{border-color:var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.dsh-diagram-view-card-note{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px}
.dsh-diagram-view-card-body{padding:12px 14px;overflow-x:auto}
.dsh-diagram-view-diagram{display:flex;cursor:zoom-in}
.dsh-diagram-view-math{cursor:zoom-in}
.dsh-diagram-view-plantuml{display:block;max-width:100%;height:auto;cursor:zoom-in}
.dsh-diagram-view-image{display:block;max-width:100%;height:auto}
.dsh-diagram-view-image-ph{display:flex;flex-direction:column;align-items:center;gap:8px;padding:26px 16px;border:1px dashed var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2)}
.dsh-diagram-view-image-glyph{font-size:22px;line-height:1}
.dsh-diagram-view-image-alt{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--dsw-alias-label-primary)}
.dsh-diagram-view-image-note{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsh-diagram-view-image-load{padding:6px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:12.5px;cursor:pointer}
.dsh-diagram-view-image-load:hover{border-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-dot svg{max-width:100%;height:auto}
.dsh-diagram-view-markmap{height:420px;overflow:hidden;border:1px solid var(--dsw-alias-border-l1);border-radius:8px}
.dsh-diagram-view-abc{overflow-x:auto;padding:8px 0}
.dsh-diagram-view-abc svg{max-width:100%;height:auto}
.dsh-diagram-view-smiles{display:flex;justify-content:center}
.dsh-diagram-view-smiles svg{max-width:100%;height:auto}
.dsh-diagram-view-gallery-canvas img,.dsh-diagram-view-gallery-thumb img,.dsh-diagram-view-library-thumb img{max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;display:block;position:static!important}
.dsh-diagram-view-diagram svg{margin:0 auto;flex:0 0 auto;height:auto}
.dsh-diagram-view-echarts{flex:1 1 auto;min-width:0;height:${ECHARTS_HEIGHT}px;cursor:default}
.dsh-diagram-view-echarts svg{margin:0;flex:none}
.dsh-diagram-view-wave{background:#f9fafb;border-radius:6px;padding:10px;box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2)}
.dsh-diagram-view-error{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;margin:2px 0 6px;padding:6px 12px;border:1px solid var(--dsw-alias-border-l1);border-left:3px solid var(--dsw-alias-state-error-primary);border-radius:8px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
.dsh-diagram-view-error-text{color:var(--dsw-alias-state-error-primary);font-weight:600}
.dsh-diagram-view-error-detail{word-break:break-all}
.dsh-diagram-view-callout{margin:2px 0;padding:10px 14px;border:1px solid var(--dsw-alias-border-l1);border-left-width:3px;border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.dsh-diagram-view-callout-head{display:flex;align-items:center;gap:7px;font-weight:600;font-size:13px}
.dsh-diagram-view-callout-icon{font-size:14px;line-height:1}
.dsh-diagram-view-callout-title{margin-top:4px;font-weight:600}
.dsh-diagram-view-callout-body{margin-top:4px;white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:1.6;color:var(--dsw-alias-label-primary)}
.dsh-diagram-view-callout[data-type="note"]{border-left-color:var(--dsw-alias-state-idle-primary)}
.dsh-diagram-view-alert{margin:2px 0;padding:10px 14px;border:1px solid var(--dsw-alias-border-l1);border-left-width:3px;border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.dsh-diagram-view-alert::before{display:block;font-weight:600;font-size:13px;margin-bottom:4px}
.dsh-diagram-view-alert[data-dsh-alert="note"]{border-left-color:var(--dsw-alias-state-idle-primary)}
.dsh-diagram-view-alert[data-dsh-alert="note"]::before{content:"ℹ " attr(data-dsh-alert-label);color:var(--dsw-alias-state-idle-primary)}
.dsh-diagram-view-alert[data-dsh-alert="tip"]{border-left-color:var(--dsw-alias-state-success-primary)}
.dsh-diagram-view-alert[data-dsh-alert="tip"]::before{content:"✔ " attr(data-dsh-alert-label);color:var(--dsw-alias-state-success-primary)}
.dsh-diagram-view-alert[data-dsh-alert="important"]{border-left-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-alert[data-dsh-alert="important"]::before{content:"❗ " attr(data-dsh-alert-label);color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-alert[data-dsh-alert="warning"]{border-left-color:var(--dsw-alias-state-warn-primary)}
.dsh-diagram-view-alert[data-dsh-alert="warning"]::before{content:"⚠ " attr(data-dsh-alert-label);color:var(--dsw-alias-state-warn-primary)}
.dsh-diagram-view-alert[data-dsh-alert="caution"]{border-left-color:var(--dsw-alias-state-error-primary)}
.dsh-diagram-view-alert[data-dsh-alert="caution"]::before{content:"⛔ " attr(data-dsh-alert-label);color:var(--dsw-alias-state-error-primary)}
.dsh-diagram-view-callout[data-type="note"] .dsh-diagram-view-callout-icon,.dsh-diagram-view-callout[data-type="note"] .dsh-diagram-view-callout-label{color:var(--dsw-alias-state-idle-primary)}
.dsh-diagram-view-callout[data-type="tip"]{border-left-color:var(--dsw-alias-state-success-primary)}
.dsh-diagram-view-callout[data-type="tip"] .dsh-diagram-view-callout-icon,.dsh-diagram-view-callout[data-type="tip"] .dsh-diagram-view-callout-label{color:var(--dsw-alias-state-success-primary)}
.dsh-diagram-view-callout[data-type="important"]{border-left-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-callout[data-type="important"] .dsh-diagram-view-callout-icon,.dsh-diagram-view-callout[data-type="important"] .dsh-diagram-view-callout-label{color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-callout[data-type="warning"]{border-left-color:var(--dsw-alias-state-warn-primary)}
.dsh-diagram-view-callout[data-type="warning"] .dsh-diagram-view-callout-icon,.dsh-diagram-view-callout[data-type="warning"] .dsh-diagram-view-callout-label{color:var(--dsw-alias-state-warn-primary)}
.dsh-diagram-view-callout[data-type="caution"]{border-left-color:var(--dsw-alias-state-error-primary)}
.dsh-diagram-view-callout[data-type="caution"] .dsh-diagram-view-callout-icon,.dsh-diagram-view-callout[data-type="caution"] .dsh-diagram-view-callout-label{color:var(--dsw-alias-state-error-primary)}
.dsh-diagram-view-document{min-width:0;padding:10px 12px;font-family:var(--dsw-font,inherit);white-space:normal}
.dsh-diagram-view-frontmatter{margin:0 0 16px;padding:10px 12px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);font:var(--dsw-font-markdown-small);color:var(--dsw-alias-label-primary);white-space:pre-wrap;overflow-wrap:anywhere}
.dsh-diagram-view-frontmatter:empty{display:none}
.dsh-diagram-view-frontmatter-source{margin:0;font-family:var(--ds-font-family-code);white-space:inherit}
.dsh-diagram-view-raw{margin:0;padding:4px 0;white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:1.6;color:var(--dsw-alias-label-primary)}
.dsh-diagram-view-gallery{position:fixed;top:var(--dsh-windows-titlebar-height,0px);right:0;bottom:0;left:0;z-index:calc(var(--dsh-dockkit-float-layer, 60) + 40);display:flex;flex-direction:column;pointer-events:auto;background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);font-size:13px}
.dsh-diagram-view-gallery-top{display:flex;align-items:center;gap:10px;padding:10px 14px;transition:opacity .18s ease,transform .18s ease}
.dsh-diagram-view-gallery[data-immersive="true"] .dsh-diagram-view-gallery-top{opacity:0;transform:translateY(-10px);pointer-events:none}
.dsh-diagram-view-gallery-footer{transition:opacity .18s ease,transform .18s ease}
.dsh-diagram-view-gallery[data-immersive="true"] .dsh-diagram-view-gallery-footer{opacity:0;transform:translateY(10px);pointer-events:none}
.dsh-diagram-view-gallery-head{display:flex;align-items:center;gap:8px;flex:0 1 auto;min-width:0;max-width:52%;padding:5px 12px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-secondary,var(--dsw-alias-bg-layer-3));border-radius:8px;overflow:hidden}
.dsh-diagram-view-gallery-kind{flex:0 0 auto;color:var(--dsw-alias-label-secondary);font-size:12.5px;white-space:nowrap}
.dsh-diagram-view-gallery-title{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.dsh-diagram-view-gallery-counter{flex:0 0 auto;color:var(--dsw-alias-label-secondary)}
.dsh-diagram-view-gallery-spacer{flex:1 1 auto}
.dsh-diagram-view-gallery-stage{flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative;touch-action:none}
.dsh-diagram-view-gallery-edge{position:absolute;top:50%;transform:translateY(-50%);z-index:2;width:44px;height:76px;display:flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:26px;line-height:1;cursor:pointer;opacity:0;transition:opacity .15s,background .15s}
.dsh-diagram-view-gallery-edge[data-near="true"]:not(:disabled){opacity:.85}
.dsh-diagram-view-gallery-edge[data-near="true"]:hover{opacity:1;background:var(--dsw-alias-bg-layer-2)}
.dsh-diagram-view-gallery-edge:disabled{opacity:0;pointer-events:none}
@media (hover:none){.dsh-diagram-view-gallery-edge:not(:disabled){opacity:.85;width:40px;height:64px;font-size:22px}}
@media (max-width:640px){
.dsh-diagram-view-gallery-top{flex-wrap:wrap;row-gap:6px;padding:8px 10px}
.dsh-diagram-view-gallery-button{padding:4px 8px;font-size:12px}
.dsh-diagram-view-gallery-head{max-width:100%}
.dsh-diagram-view-gallery-title{max-width:38vw}
.dsh-diagram-view-gallery-nav{gap:6px}
}
.dsh-diagram-view-gallery-edge-prev{left:14px}
.dsh-diagram-view-gallery-edge-next{right:14px}
.dsh-diagram-view-gallery-canvas{width:max-content;transform-origin:center center;cursor:grab}
.dsh-diagram-view-gallery-canvas svg{display:block}
.dsh-diagram-view-gallery-canvas[data-panning="true"]{cursor:grabbing}
.dsh-diagram-view-gallery-footer{display:flex;flex-direction:column;align-items:center;gap:8px;padding:8px 14px 16px}
.dsh-diagram-view-gallery-nav{display:flex;align-items:center;gap:14px}
.dsh-diagram-view-gallery-thumbs{display:flex;gap:8px;max-width:92vw;overflow-x:auto;padding:4px}
.dsh-diagram-view-gallery-thumb{flex:0 0 auto;width:72px;height:48px;padding:2px;border:2px solid transparent;border-radius:7px;background:var(--dsw-alias-bg-layer-2);overflow:hidden;cursor:pointer}
.dsh-diagram-view-gallery-thumb[data-active="true"]{border-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-gallery-thumb svg{width:100%;height:100%;display:block}
.dsh-diagram-view-gallery-thumb svg,.dsh-diagram-view-gallery-canvas svg,.dsh-diagram-view-library-thumb svg{position:static!important;left:auto!important;top:auto!important;right:auto!important;bottom:auto!important}
.dsh-diagram-view-library{flex:1 1 auto;min-width:0;overflow-y:auto;padding:20px 24px;color:var(--dsw-alias-label-primary)}
.dsh-diagram-view-library-head{display:flex;align-items:center;gap:14px;margin:0 0 18px}
.dsh-diagram-view-library-title{margin:0;font-size:17px;font-weight:700}
.dsh-diagram-view-library-search{flex:0 1 320px;min-width:120px;margin-left:auto;padding:7px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px}
.dsh-diagram-view-library-empty{margin:48px auto;max-width:420px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:13.5px;line-height:1.7}
.dsh-diagram-view-library-group{margin:0 0 22px}
.dsh-diagram-view-library-group-title{display:flex;align-items:baseline;gap:8px;margin:0 0 10px;font-size:13px;color:var(--dsw-alias-label-secondary)}
.dsh-diagram-view-library-group-count{padding:1px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:99px;font-size:11.5px}
.dsh-diagram-view-library-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px}
.dsh-diagram-view-library-card{display:flex;flex-direction:column;padding:0;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);overflow:hidden;cursor:pointer;text-align:start}
.dsh-diagram-view-library-card:hover{border-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-library-thumb{display:flex;align-items:center;justify-content:center;height:118px;padding:8px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}
.dsh-diagram-view-library-thumb svg{width:100%;height:100%;display:block}
.dsh-diagram-view-library-meta{display:flex;flex-direction:column;gap:2px;padding:8px 10px 10px}
.dsh-diagram-view-library-kind{color:var(--dsw-alias-label-secondary);font-size:11.5px}
.dsh-diagram-view-library-card-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;color:var(--dsw-alias-label-primary)}
.dsh-diagram-view-library-filters{display:flex;flex-wrap:wrap;gap:6px;margin:-8px 0 14px}
.dsh-diagram-view-library-chip{padding:4px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:99px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer}
.dsh-diagram-view-library-chip[data-active="true"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-library-note{margin:-6px 0 10px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsh-diagram-view-library-card{position:relative;cursor:pointer}
.dsh-diagram-view-library-actions{position:absolute;top:6px;right:6px;display:flex;gap:4px;opacity:0;transition:opacity .15s}
.dsh-diagram-view-library-card:hover .dsh-diagram-view-library-actions,.dsh-diagram-view-library-actions:focus-within{opacity:1}
.dsh-diagram-view-library-action{width:26px;height:26px;display:flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px;cursor:pointer}
.dsh-diagram-view-library-action:hover{border-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-source-edit{display:block;width:100%;min-height:140px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:12.5px/1.55 ui-monospace,Consolas,monospace;resize:vertical}
.dsh-diagram-view-source-edit:focus{outline:none;border-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-chat-images{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;margin:6px 0}
.dsh-diagram-view-chat-images[data-align="start"]{justify-content:flex-start}
.dsh-diagram-view-chat-image{max-width:100%;width:240px;height:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;cursor:zoom-in}
.dsh-diagram-view-chat-images[data-compact="true"] .dsh-diagram-view-chat-image{width:120px}
.dsh-diagram-view-chat-images[data-thumbnail="true"] .dsh-diagram-view-chat-image{width:56px;height:56px;object-fit:cover}
.dsh-diagram-view-chat-image-pending{width:240px;height:150px;background:var(--dsw-alias-bg-layer-2)}
.dsh-diagram-view-gallery-button{display:inline-flex;align-items:center;justify-content:center;min-width:30px;height:30px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1;cursor:pointer}
.dsh-diagram-view-gallery-export{position:relative;display:inline-flex}
.dsh-diagram-view-gallery-export-menu{position:absolute;top:calc(100% + 6px);right:0;z-index:20;display:flex;flex-direction:column;gap:2px;min-width:160px;padding:6px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:9px;box-shadow:0 10px 28px rgba(0,0,0,.18)}
.dsh-diagram-view-gallery-export-menu button{display:block;width:100%;border:none;border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;text-align:left;padding:7px 10px;cursor:pointer;white-space:nowrap}
.dsh-diagram-view-gallery-export-menu button:hover{background:var(--dsw-alias-bg-layer-3,rgba(128,128,128,.16))}
.dsh-diagram-view-gallery-button:hover{background:var(--dsw-alias-bg-layer-2)}
.dsh-diagram-view-gallery-button[disabled]{opacity:.45;cursor:default}
.dsh-diagram-view-gallery-copied{color:var(--dsw-alias-state-success-primary)}
.dsh-diagram-view-gallery-failed{color:var(--dsw-alias-state-error-primary)}
`

/** Seed a mount from the cache so a virtualized remount paints the diagram. */
function seedState(scheme, streaming, code) {
  if (streaming) return { status: 'pending' }
  const cached = cacheRead(cacheKey(scheme, code))
  return cached === undefined ? { status: 'pending' } : { status: 'ok', svg: cached, code }
}

window.__ModuleLoader__.load({
  id: 'dsh-diagram-view',
  factory(loaderRequire) {
    const React = loaderRequire('react')
    const { createElement, useCallback, useEffect, useMemo, useRef, useState } = React

    /** Subscribe a component to one observable store. */
    function useStoreValue(store) {
      const [value, setValue] = useState(store.get)
      useEffect(() => {
        setValue(store.get())
        return store.subscribe(() => { setValue(store.get()) })
      }, [store])
      return value
    }

    /** Follow the host color scheme through the injected source. */
    function useScheme(schemeSource) {
      const [scheme, setScheme] = useState(() => (schemeSource === undefined ? 'light' : schemeSource.getSnapshot()))
      useEffect(() => {
        if (schemeSource === undefined) return undefined
        let mounted = true
        const update = () => { if (mounted) setScheme(schemeSource.getSnapshot()) }
        update()
        const stop = schemeSource.subscribe(update)
        return () => {
          mounted = false
          if (typeof stop === 'function') stop()
        }
      }, [schemeSource])
      return scheme
    }

    /** Reserve a unique diagram identity: gallery id plus numeric index. */
    function useDiagramSlot() {
      const ref = useRef(null)
      if (ref.current === null) {
        const seq = nextDiagramSeq()
        ref.current = { id: 'dsh-diagram-view-' + seq, index: seq }
      }
      return ref.current
    }

    /**
     * Session gallery membership for one card: register the settled diagram,
     * refresh it in place on re-renders, and drop it when the card unmounts
     * (message scrolled out of the virtualized range).
     */
    function useGalleryItem(sessionId, galleryId, svg, code, title, kind) {
      useEffect(() => {
        if (svg === null || sessionId === undefined) return undefined
        galleryActions.register(sessionId, { id: galleryId, sessionId, svg, code, title, kind })
        return undefined
      }, [svg, code, sessionId, galleryId, title, kind])
      useEffect(() => () => { galleryActions.unregister(galleryId) }, [galleryId])
    }

    /**
     * Host-rendered preview images — relative screenshots, trusted inline
     * pictures — never pass a fence, so they would miss the gallery. This DOM
     * sync (the chat-alert adaptor's philosophy: attributes and listeners
     * only, never structure) watches the preview container and files every
     * content <img> into the session gallery; double-click opens the viewer.
     * Badge rows (several images in one paragraph) stay out — they are
     * chrome, not content — and so do images inside this plugin's own cards.
     */
    function usePreviewImageGallery(rootRef, sessionId, active) {
      useEffect(() => {
        const root = rootRef.current
        if (active !== true || root === null || sessionId === undefined) return undefined
        const managed = new Map()
        let seq = 0
        const isContent = img => {
          if (img.closest('.dsh-diagram-view') !== null) return false
          const paragraph = img.closest('p')
          if (paragraph !== null && paragraph.querySelectorAll('img').length > 1) return false
          return true
        }
        const sync = () => {
          const seen = new Set()
          for (const img of root.querySelectorAll('img')) {
            const src = img.getAttribute('src') ?? ''
            if (src === '' || isContent(img) === false) continue
            let entry = managed.get(img)
            if (entry === undefined) {
              seq += 1
              const id = 'dsh-diagram-view-img-' + seq
              entry = { id, open: () => { galleryActions.open(sessionId, id) } }
              managed.set(img, entry)
              img.setAttribute('data-dsh-diagram-view-diagram', id)
              img.addEventListener('dblclick', entry.open)
              img.style.cursor = 'zoom-in'
            }
            seen.add(img)
            const alt = img.getAttribute('alt') ?? ''
            const title = alt !== '' ? alt : decodeURIComponent(src.split('/').pop() ?? src).slice(0, 48)
            const attr = src.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
            galleryActions.register(sessionId, {
              id: entry.id, sessionId,
              svg: '<img alt="" loading="lazy" src="' + attr + '">',
              code: src, title, kind: 'image',
            })
          }
          for (const [img, entry] of managed) {
            if (seen.has(img) === true) continue
            img.removeEventListener('dblclick', entry.open)
            img.removeAttribute('data-dsh-diagram-view-diagram')
            img.style.cursor = ''
            managed.delete(img)
            galleryActions.unregister(entry.id)
          }
        }
        const observer = new MutationObserver(sync)
        observer.observe(root, { childList: true, subtree: true })
        sync()
        return () => {
          observer.disconnect()
          for (const [img, entry] of managed) {
            img.removeEventListener('dblclick', entry.open)
            img.removeAttribute('data-dsh-diagram-view-diagram')
            galleryActions.unregister(entry.id)
          }
          managed.clear()
        }
      }, [sessionId])
    }

    /**
     * Card-header copy feedback: a transient note ("copied"/"failed") that
     * clears itself after 1.5s, shared by every fence layer.
     */
    function useCopyNote() {
      const [copyNote, setCopyNote] = useState(null)
      const copySource = useCallback(text => {
        if (typeof navigator === 'object' && navigator !== null && navigator.clipboard !== undefined
          && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(() => { setCopyNote('copied') }, () => { setCopyNote('failed') })
        } else {
          setCopyNote('failed')
        }
      }, [])
      useEffect(() => {
        if (copyNote === null) return undefined
        const timer = window.setTimeout(() => { setCopyNote(null) }, 1500)
        return () => { window.clearTimeout(timer) }
      }, [copyNote])
      return [copyNote, copySource]
    }

    /**
     * The bordered card. Its header bar carries the interaction set learned
     * from AionUi's inline block header: a language badge, a preview/source
     * view toggle, a copy-source action and the gallery button; double-
     * clicking the header opens the gallery. The body is the caller's
     * diagram content (or the host's raw code block in source mode).
     */
    function DiagramCard({ t, lang, openGallery, galleryId, content, sourceView, onToggleSource, copyNote, onCopySource }) {
      // Copy-image lives inside the card: the settled SVG is already filed in
      // the gallery store under this card's id, so no layer needs to wire a
      // callback. The note clears itself like the copy-source one.
      const [imageNote, setImageNote] = useState(null)
      useEffect(() => {
        if (imageNote === null) return undefined
        const timer = window.setTimeout(() => { setImageNote(null) }, 1500)
        return () => { window.clearTimeout(timer) }
      }, [imageNote])
      const onCopyImage = () => {
        const items = galleryStore.get().items
        const filed = items.find(item => item.id === galleryId)
        const svg = filed !== undefined && typeof filed.svg === 'string' && filed.svg.startsWith('<svg') ? filed.svg : null
        if (svg === null) { setImageNote('failed'); return }
        copySvgImageToClipboard(svg, themeSurfaceColor('#ffffff'))
          .then(result => { applyCopyImageResult(result, setImageNote, filed) }, () => { setImageNote('failed') })
      }
      return createElement('div', {
        className: 'dsh-diagram-view-frame',
        'data-dsh-diagram-view-diagram': galleryId,
        'data-source-view': sourceView === true ? 'true' : 'false',
      },
        createElement('div', {
          className: 'dsh-diagram-view-card-head',
          title: t('gallery.openHint'),
          onDoubleClick: openGallery,
        },
          createElement('span', { className: 'dsh-diagram-view-card-lang' }, '<' + lang + '>'),
          createElement('span', { className: 'dsh-diagram-view-card-modes' },
            createElement('button', {
              type: 'button',
              className: 'dsh-diagram-view-card-mode',
              'data-active': sourceView === true ? 'false' : 'true',
              onClick: () => { onToggleSource(false) },
            }, t('card.preview')),
            createElement('button', {
              type: 'button',
              className: 'dsh-diagram-view-card-mode',
              'data-active': sourceView === true ? 'true' : 'false',
              onClick: () => { onToggleSource(true) },
            }, t('card.source')),
          ),
          createElement('span', { className: 'dsh-diagram-view-card-actions' },
            (copyNote === null && imageNote === null) ? null : createElement('span', { className: 'dsh-diagram-view-card-note' },
              t(copyNoteKeyFor(imageNote ?? copyNote))),
            createElement('button', {
              type: 'button',
              className: 'dsh-diagram-view-card-action',
              'aria-label': t('card.copyImage'),
              title: t('card.copyImage'),
              onClick: onCopyImage,
            }, '🖼'),
            createElement('button', {
              type: 'button',
              className: 'dsh-diagram-view-card-action',
              'aria-label': t('gallery.copySource'),
              title: t('gallery.copySource'),
              onClick: onCopySource,
            }, '⧉'),
            createElement('button', {
              type: 'button',
              className: 'dsh-diagram-view-card-action',
              'aria-label': t('gallery.open'),
              title: t('gallery.open'),
              onClick: openGallery,
            }, '⤢'),
          ),
        ),
        createElement('div', { className: 'dsh-diagram-view-card-body' }, content),
      )
    }

    /** The error fallback: a localized note plus the raw source block. */
    function ErrorCard({ t, text, message, children }) {
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement('div', { className: 'dsh-diagram-view-error', role: 'note' },
          createElement('span', { className: 'dsh-diagram-view-error-text' }, text),
          message === undefined ? null : createElement('span', { className: 'dsh-diagram-view-error-detail' }, message),
        ),
        children,
      )
    }

    /**
     * The shared Markdown building blocks live in the platform's seed module
     * (the same module the shipped packages require): MarkdownText, its
     * delegate provider, and the plain fence code block. Loaded lazily and
     * shape-checked so a missing or changed export degrades instead of
     * crashing the preview.
     */
    let primitivesModule
    let primitivesError
    const loadPrimitives = () => {
      if (primitivesModule === undefined) {
        try {
          const module = loaderRequire('@deepseek-ai/dsh-client-ui-primitives')
          // React.memo and forwardRef wrap components into objects, so a
          // usable export is a function or a non-null object.
          const isComponent = value => typeof value === 'function' || (typeof value === 'object' && value !== null)
          primitivesModule = module !== null && typeof module === 'object'
            && isComponent(module.MarkdownText)
            && typeof module.MarkdownDelegateProvider === 'function'
            && typeof module.FenceCodeBlock === 'function' ? module : null
          if (primitivesModule === null) {
            primitivesError = 'unexpected module shape: '
              + (module !== null && typeof module === 'object' ? Object.keys(module).slice(0, 16).join(',') : String(module))
          }
        } catch (error) { primitivesModule = null; primitivesError = describeError(error) }
      }
      return primitivesModule
    }
    // The platform's shared Markdown module: the official UI bundles request
    // it at factory time, so match that timing. Wrapped above, so a failure
    // degrades the document preview instead of killing materialization.
    loadPrimitives()

    /** Fence-language dispatch for the document preview's markdown delegate. */
    const FENCE_RENDERERS = {
      mermaid: MermaidFenceLayer,
      diagram: MermaidFenceLayer,
      echarts: EchartsFenceLayer,
      echart: EchartsFenceLayer,
      chart: EchartsFenceLayer,
      wavedrom: WavedromFenceLayer,
      callout: CalloutFenceLayer,
      math: MathFenceLayer,
      plantuml: PlantUmlFenceLayer,
      uml: PlantUmlFenceLayer,
      'dsh-image': ImageFenceLayer,
      dot: GraphvizFenceLayer,
      graphviz: GraphvizFenceLayer,
      markmap: MarkmapFenceLayer,
      abc: AbcFenceLayer,
      smiles: SmilesFenceLayer,
    }

    /**
     * Double-clicking a diagram opens the gallery. The gesture inherently
     * word-selects when it lands on text, so clear that selection instead of
     * treating it as a text-selection attempt (the single-click era rule).
     */
    function diagramDoubleClick(open) {
      return () => {
        try {
          const selection = window.getSelection()
          if (selection !== null && typeof selection.removeAllRanges === 'function') {
            selection.removeAllRanges()
          }
        } catch { /* ignore */ }
        open()
      }
    }

    /**
     * One mermaid fence: show the plain code block while the document streams
     * or the first SVG renders, the diagram once ready, and an error note plus
     * the source when mermaid rejects the code. A color-scheme change keeps
     * the last diagram mounted until the re-themed SVG arrives.
     */
    function MermaidFenceLayer({ code, streaming, children, sessionId, t = fallbackT, schemeSource, documentBody }) {
      const scheme = useScheme(schemeSource)
      const [state, setState] = useState(() => seedState(scheme, streaming, code))
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const diagramRef = useRef(null)
      const slot = useDiagramSlot()
      const renderedSvg = state.status === 'ok' ? state.svg : null
      // Hot editing: the source view is a textarea; a debounced draft feeds
      // the render pipeline so the preview follows along without resending.
      const [renderCode, setRenderCode] = useState(code)
      const [draft, setDraft] = useState(null)
      useEffect(() => { setRenderCode(code); setDraft(null) }, [code])
      useEffect(() => {
        if (draft === null) return undefined
        const timer = setTimeout(() => { setRenderCode(draft) }, 600)
        return () => { clearTimeout(timer) }
      }, [draft])

      useEffect(() => {
        if (streaming) {
          setState({ status: 'pending' })
          return undefined
        }
        const key = cacheKey(scheme, renderCode)
        const cached = cacheRead(key)
        if (cached !== undefined) {
          setState({ status: 'ok', svg: cached, code: renderCode })
          return undefined
        }
        // Keep the last-good SVG for this source while another color scheme
        // renders, so a theme switch never flashes the raw source.
        setState(prev => (prev.status === 'ok' && prev.code === renderCode ? prev : { status: 'pending' }))
        let cancelled = false
        const diagramId = 'dsh-diagram-view-' + nextDiagramSeq()
        void (async () => {
          try {
            const { svg, bindFunctions } = await mermaidFor(mermaidThemeFor(scheme)).render(diagramId, renderCode)
            if (cancelled) return
            cacheWrite(key, svg)
            setState(bindFunctions === undefined ? { status: 'ok', svg, code: renderCode } : { status: 'ok', svg, code: renderCode, bindFunctions })
          } catch (error) {
            if (!cancelled) setState({ status: 'error', message: describeError(error), code: renderCode })
          } finally {
            // mermaid leaves its measuring element behind when render throws.
            const orphan = document.getElementById(diagramId)
            if (orphan !== null) orphan.remove()
          }
        })()
        return () => { cancelled = true }
      }, [renderCode, streaming, scheme])

      // Interactive labels (tooltips, task bounds) bind to the inserted nodes.
      useEffect(() => {
        if (state.status !== 'ok' || typeof state.bindFunctions !== 'function' || diagramRef.current === null) return
        state.bindFunctions(diagramRef.current)
      }, [state])

      useGalleryItem(sessionId, slot.id, renderedSvg, renderCode, titleFromCode(renderCode, 'mermaid') ?? t('gallery.kind.mermaid'), 'mermaid')

      const openGallery = () => {
        if (state.status === 'ok' && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'error') {
        // Broken sources stay editable: fix the code here and the debounced
        // re-render picks it up without resending anything.
        return createElement(ErrorCard, { t, text: t('render.failed'), message: state.message },
          createElement('textarea', {
            className: 'dsh-diagram-view-source-edit',
            value: draft ?? renderCode,
            spellCheck: false,
            'aria-label': t('card.source'),
            onChange: event => { setDraft(event.target.value) },
          }))
      }
      if (streaming || state.status === 'pending') return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'mermaid',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(draft ?? renderCode) },
          content: sourceView === true ? createElement('textarea', {
            className: 'dsh-diagram-view-source-edit',
            value: draft ?? renderCode,
            spellCheck: false,
            'aria-label': t('card.source'),
            onChange: event => { setDraft(event.target.value) },
          }) : createElement('div', {
            ref: diagramRef,
            className: 'dsh-diagram-view-diagram',
            role: 'img',
            'aria-label': t('diagram.label'),
            onDoubleClick: diagramDoubleClick(openGallery),
            dangerouslySetInnerHTML: { __html: state.svg },
          }),
        }),
      )
    }

    /**
     * One PlantUML fence: UML sources cannot run in the browser, so the code
     * is deflate-raw compressed with the platform's CompressionStream,
     * encoded in PlantUML's alphabet, and rendered as an <img> from the
     * official rendering server. Missing CompressionStream or a load error
     * falls back to the source block with a note.
     */
    function PlantUmlFenceLayer({ code, streaming, children, sessionId, t = fallbackT }) {
      const [state, setState] = useState({ status: 'pending' })
      // Network rendering is opt-in: show the source until the user asks
      // for the preview, so no request leaves the machine by default.
      const [sourceView, setSourceView] = useState(true)
      const [copyNote, copySource] = useCopyNote()
      const slot = useDiagramSlot()

      useEffect(() => {
        if (streaming === true) {
          setState({ status: 'pending' })
          return undefined
        }
        if (typeof TextEncoder === 'undefined' || typeof CompressionStream === 'undefined') {
          setState({ status: 'failed' })
          return undefined
        }
        let cancelled = false
        setState({ status: 'pending' })
        let stream
        try {
          stream = new Blob([new TextEncoder().encode(code)]).stream()
            .pipeThrough(new CompressionStream('deflate-raw'))
        } catch (error) {
          setState({ status: 'failed' })
          return undefined
        }
        new Response(stream).arrayBuffer().then(buffer => {
          if (cancelled) return
          setState({ status: 'img', src: PLANTUML_BASE + plantumlEncode64(new Uint8Array(buffer)) })
        }, () => { if (!cancelled) setState({ status: 'failed' }) })
        return () => { cancelled = true }
      }, [code, streaming])

      const gallerySvg = state.status === 'img' ? '<img alt="plantuml" loading="lazy" src="' + state.src + '">' : null
      useGalleryItem(sessionId, slot.id, gallerySvg, code, titleFromCode(code, 'plantuml') ?? t('gallery.kind.plantuml'), 'plantuml')

      const openGallery = () => {
        if (state.status === 'img' && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (streaming === true || state.status === 'pending') return children
      if (state.status === 'failed') {
        return createElement(ErrorCard, { t, text: t('plantuml.failed') }, children)
      }
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'plantuml',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('img', {
            className: 'dsh-diagram-view-plantuml',
            src: state.src,
            alt: t('diagram.label'),
            onError: () => { setState({ status: 'failed' }) },
            onDoubleClick: diagramDoubleClick(openGallery),
          }),
        }),
      )
    }

    /** Trigger one browser download of a text blob. */
    function triggerDownload(name, mime, content) {
      if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return
      const url = URL.createObjectURL(new Blob([content], { type: mime }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      anchor.click()
      setTimeout(() => { URL.revokeObjectURL(url) }, 5000)
    }

    /** File-system-safe name piece for one gallery item. */
    function fileNameFor(item, index) {
      const base = (item.title ?? 'diagram').replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
      return (base === '' ? 'diagram' : base) + '-' + String(index + 1).padStart(2, '0') + '-' + (item.kind ?? 'svg')
    }

    /** Minimal HTML text escaping for the album export. */
    function escapeHtml(value) {
      return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    }

    /** A single-file, offline-browsable album of every gallery item. */
    function buildHtmlAlbum(items, t) {
      const figures = items.map((item, index) =>
        '<figure class="fig" data-i="' + index + '">' +
        '<figcaption>' + escapeHtml((index + 1) + '. ' + (item.title ?? t('diagram.label'))) +
        ' <span class="kind">' + escapeHtml(t('gallery.kind.' + (item.kind ?? 'mermaid'))) + '</span></figcaption>' +
        '<div class="art">' + item.svg + '</div></figure>')
      const pager = 'var figs=document.querySelectorAll(".fig");var i=0;function show(n){i=(n+figs.length)%figs.length;' +
        'figs.forEach(function(f,j){f.style.display=j===i?"":"none"});' +
        'document.getElementById("c").textContent=(i+1)+" / "+figs.length;}' +
        'document.getElementById("p").onclick=function(){show(i-1)};' +
        'document.getElementById("n").onclick=function(){show(i+1)};' +
        'document.addEventListener("keydown",function(e){if(e.key==="ArrowLeft")show(i-1);if(e.key==="ArrowRight")show(i+1)});show(0);'
      return '<!doctype html>\n<html lang="zh">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>' +
        escapeHtml(t('gallery.label')) + '</title>\n<style>' +
        'body{margin:0;background:#17181c;color:#e6e6e9;font:14px/1.6 system-ui,sans-serif;display:flex;flex-direction:column;min-height:100vh}' +
        'main{flex:1;display:flex;align-items:center;justify-content:center;padding:24px}' +
        '.fig{margin:0;max-width:min(92vw,1100px);text-align:center}.fig .art svg{max-width:100%;height:auto}.fig .art img{max-width:100%;height:auto}' +
        'figcaption{color:#9aa0ab;margin-bottom:14px}.kind{border:1px solid #3a3d45;border-radius:99px;padding:1px 8px;font-size:12px;margin-left:6px}' +
        'header{display:flex;align-items:center;gap:10px;padding:12px 18px;border-bottom:1px solid #2a2c33}' +
        'button{background:#232530;color:#e6e6e9;border:1px solid #3a3d45;border-radius:8px;padding:6px 16px;font-size:15px;cursor:pointer}' +
        '</style>\n</head>\n<body>\n<header><button id="p" aria-label="prev">&#8249;</button><span id="c"></span>' +
        '<button id="n" aria-label="next">&#8250;</button><span style="flex:1"></span><span>' +
        escapeHtml(t('gallery.label')) + '</span></header>\n<main>\n' + figures.join('\n') +
        '\n</main>\n<script>' + pager + '</script>\n</body>\n</html>'
    }

    /**
     * One Graphviz DOT fence: viz.js boots a WASM Graphviz once, then every
     * fence renders synchronously from it. DOT colors are the author's own,
     * so no scheme following; the gallery gets the rendered SVG.
     */
    function GraphvizFenceLayer({ code, streaming, children, sessionId, t = fallbackT }) {
      const [state, setState] = useState({ status: 'pending' })
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const slot = useDiagramSlot()

      useEffect(() => {
        if (streaming === true) {
          setState({ status: 'pending' })
          return undefined
        }
        let cancelled = false
        setState({ status: 'pending' })
        void (async () => {
          try {
            const viz = await vizFor()
            if (cancelled) return
            const svg = viz.renderSVGElement(code)
            setState({ status: 'ok', svg: svg.outerHTML })
          } catch (error) {
            if (!cancelled) setState({ status: 'error', message: describeError(error) })
          }
        })()
        return () => { cancelled = true }
      }, [code, streaming])

      const renderedSvg = state.status === 'ok' ? state.svg : null
      useGalleryItem(sessionId, slot.id, renderedSvg, code, titleFromCode(code, 'dot') ?? t('gallery.kind.dot'), 'dot')

      const openGallery = () => {
        if (state.status === 'ok' && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'error') {
        return createElement(ErrorCard, { t, text: t('dot.renderFailed'), message: state.message }, children)
      }
      if (streaming === true || state.status === 'pending') return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'dot',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('div', {
            className: 'dsh-diagram-view-dot',
            role: 'img',
            'aria-label': t('dot.label'),
            onDoubleClick: diagramDoubleClick(openGallery),
            dangerouslySetInnerHTML: { __html: state.svg },
          }),
        }),
      )
    }

    /**
     * One markmap fence: the code is plain markdown, transformed into a tree
     * and rendered as an interactive mind map (fold, pan, zoom) in a
     * fixed-height container. The gallery receives a settled snapshot.
     */
    function MarkmapFenceLayer({ code, streaming, children, sessionId, t = fallbackT }) {
      const [state, setState] = useState({ status: 'pending' })
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const hostRef = useRef(null)
      const slot = useDiagramSlot()

      useEffect(() => {
        if (streaming === true) {
          setState({ status: 'pending' })
          return undefined
        }
        if (sourceView === true) return undefined
        const host = hostRef.current
        if (host === null) return undefined
        let cancelled = false
        setState({ status: 'pending' })
        void (async () => {
          try {
            const [lib, view] = await Promise.all([loadMarkmapLib(), loadMarkmapView()])
            if (cancelled || hostRef.current !== host) return
            host.replaceChildren()
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
            svg.setAttribute('style', 'width:100%;height:100%')
            host.appendChild(svg)
            const { root } = new lib.Transformer().transform(code)
            view.Markmap.create(svg, { autoFit: true }, root)
            setState({ status: 'ok' })
          } catch (error) {
            if (!cancelled) setState({ status: 'error', message: describeError(error) })
          }
        })()
        return () => { cancelled = true }
      }, [code, streaming, sourceView])

      // Snapshot the d3-built svg once it settles, for the gallery.
      const [snapshot, setSnapshot] = useState(null)
      useEffect(() => {
        if (state.status !== 'ok') return undefined
        const timer = setTimeout(() => {
          const svg = hostRef.current !== null ? hostRef.current.querySelector('svg') : null
          if (svg !== null) setSnapshot(svg.outerHTML)
        }, 350)
        return () => { clearTimeout(timer) }
      }, [state])

      useGalleryItem(sessionId, slot.id, snapshot, code, titleFromCode(code, 'markmap') ?? t('gallery.kind.markmap'), 'markmap')

      const openGallery = () => {
        if (snapshot !== null && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'error') {
        return createElement(ErrorCard, { t, text: t('markmap.renderFailed'), message: state.message }, children)
      }
      if (streaming === true) return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'markmap',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('div', {
            ref: hostRef,
            className: 'dsh-diagram-view-markmap',
            role: 'img',
            'aria-label': t('markmap.label'),
            onDoubleClick: diagramDoubleClick(openGallery),
          }),
        }),
      )
    }

    /**
     * One ABC notation fence: abcjs renders staff notation synchronously;
     * the gallery snapshot is the rendered SVG.
     */
    function AbcFenceLayer({ code, streaming, children, sessionId, t = fallbackT }) {
      const [state, setState] = useState({ status: 'pending' })
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const hostRef = useRef(null)
      const slot = useDiagramSlot()

      useEffect(() => {
        if (streaming === true) {
          setState({ status: 'pending' })
          return undefined
        }
        if (sourceView === true) return undefined
        const host = hostRef.current
        if (host === null) return undefined
        let cancelled = false
        setState({ status: 'pending' })
        void (async () => {
          try {
            const abc = loadAbc()
            if (cancelled || hostRef.current !== host) return
            host.replaceChildren()
            const target = document.createElement('div')
            host.appendChild(target)
            abc.renderAbc(target, code, { responsive: 'resize', add_classes: true })
            setState({ status: 'ok' })
          } catch (error) {
            if (!cancelled) setState({ status: 'error', message: describeError(error) })
          }
        })()
        return () => { cancelled = true }
      }, [code, streaming, sourceView])

      const [snapshot, setSnapshot] = useState(null)
      useEffect(() => {
        if (state.status !== 'ok') return undefined
        const timer = setTimeout(() => {
          const svg = hostRef.current !== null ? hostRef.current.querySelector('svg') : null
          if (svg !== null) setSnapshot(svg.outerHTML)
        }, 120)
        return () => { clearTimeout(timer) }
      }, [state])

      useGalleryItem(sessionId, slot.id, snapshot, code, titleFromCode(code, 'abc') ?? t('gallery.kind.abc'), 'abc')

      const openGallery = () => {
        if (snapshot !== null && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'error') {
        return createElement(ErrorCard, { t, text: t('abc.renderFailed'), message: state.message }, children)
      }
      if (streaming === true) return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'abc',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('div', {
            ref: hostRef,
            className: 'dsh-diagram-view-abc',
            'aria-label': t('abc.label'),
            onDoubleClick: diagramDoubleClick(openGallery),
          }),
        }),
      )
    }

    /**
     * One SMILES fence: smiles-drawer parses the molecule and draws it as
     * SVG, themed light or dark to follow the scheme.
     */
    function SmilesFenceLayer({ code, streaming, children, sessionId, t = fallbackT, schemeSource }) {
      const scheme = useScheme(schemeSource)
      const [state, setState] = useState({ status: 'pending' })
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const hostRef = useRef(null)
      const slot = useDiagramSlot()

      useEffect(() => {
        if (streaming === true) {
          setState({ status: 'pending' })
          return undefined
        }
        if (sourceView === true) return undefined
        const host = hostRef.current
        if (host === null) return undefined
        let cancelled = false
        setState({ status: 'pending' })
        void (async () => {
          try {
            const SmilesDrawer = loadSmiles()
            if (cancelled || hostRef.current !== host) return
            host.replaceChildren()
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
            svg.setAttribute('style', 'width:100%;height:auto')
            host.appendChild(svg)
            const drawer = new SmilesDrawer.SvgDrawer({ width: 640, height: 480 })
            SmilesDrawer.parse(code.trim().split('\n')[0], tree => {
              if (cancelled) return
              try {
                drawer.draw(tree, svg, scheme === 'dark' ? 'dark' : 'light')
                setState({ status: 'ok' })
              } catch (error) {
                if (!cancelled) setState({ status: 'error', message: describeError(error) })
              }
            }, () => {
              if (!cancelled) setState({ status: 'error', message: t('smiles.invalid') })
            })
          } catch (error) {
            if (!cancelled) setState({ status: 'error', message: describeError(error) })
          }
        })()
        return () => { cancelled = true }
      }, [code, streaming, scheme, sourceView])

      const [snapshot, setSnapshot] = useState(null)
      useEffect(() => {
        if (state.status !== 'ok') return undefined
        const timer = setTimeout(() => {
          const svg = hostRef.current !== null ? hostRef.current.querySelector('svg') : null
          if (svg !== null) setSnapshot(svg.outerHTML)
        }, 120)
        return () => { clearTimeout(timer) }
      }, [state])

      useGalleryItem(sessionId, slot.id, snapshot, code, code.trim().split('\n')[0], 'smiles')

      const openGallery = () => {
        if (snapshot !== null && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'error') {
        return createElement(ErrorCard, { t, text: t('smiles.renderFailed'), message: state.message }, children)
      }
      if (streaming === true) return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'smiles',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('div', {
            ref: hostRef,
            className: 'dsh-diagram-view-smiles',
            role: 'img',
            'aria-label': t('smiles.label'),
            onDoubleClick: diagramDoubleClick(openGallery),
          }),
        }),
      )
    }

    /**
     * One echarts fence: parse the settled option (tolerantly), render it with
     * the SVG renderer into a fixed-height container that follows resizes, and
     * re-init when the theme flips. The gallery receives a scalable snapshot.
     * Tooltips stay interactive, so the body never opens the gallery; the
     * header carries that action.
     */
    function EchartsFenceLayer({ code, streaming, children, sessionId, t = fallbackT, schemeSource }) {
      const scheme = useScheme(schemeSource)
      const [state, setState] = useState({ status: 'pending' })
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const chartRef = useRef(null)
      const chartInstance = useRef(null)
      const slot = useDiagramSlot()
      const gallerySvg = state.status === 'ok' ? state.svg : null

      useEffect(() => {
        if (streaming) {
          setState({ status: 'pending' })
          return undefined
        }
        const option = parseEchartsOption(code)
        setState(option === null ? { status: 'invalid' } : { status: 'ok', option })
        return undefined
      }, [code, streaming])

      useEffect(() => {
        if (state.status !== 'ok' || sourceView === true) return undefined
        const container = chartRef.current
        if (container === null) return undefined
        let disposed = false
        try {
          if (chartInstance.current !== null) {
            chartInstance.current.dispose()
            chartInstance.current = null
          }
          const echarts = loadEcharts()
          const instance = echarts.init(container, scheme === 'dark' ? 'dark' : undefined, { renderer: 'svg' })
          instance.on('finished', () => {
            if (disposed) return
            const svg = container.querySelector('svg')
            if (svg === null) return
            setState(prev => (prev.status === 'ok' ? { ...prev, svg: echartsSvgForGallery(svg.outerHTML, scheme === 'dark') } : prev))
          })
          instance.setOption({ backgroundColor: 'transparent', ...normalizeEchartsOption(state.option) }, true)
          chartInstance.current = instance
        } catch (error) {
          setState({ status: 'error', message: describeError(error) })
        }
        let observer = null
        if (typeof ResizeObserver === 'function') {
          let lastWidth = container.clientWidth
          // Resize echarts only when the width actually moved, so a resize
          // cannot feed back into the observer and loop.
          observer = new ResizeObserver(() => {
            const width = container.clientWidth
            if (width === lastWidth) return
            lastWidth = width
            if (chartInstance.current !== null) chartInstance.current.resize()
          })
          observer.observe(container)
        }
        return () => {
          disposed = true
          if (observer !== null) observer.disconnect()
          if (chartInstance.current !== null) {
            chartInstance.current.dispose()
            chartInstance.current = null
          }
        }
      }, [state.status, state.option, scheme, sourceView])

      useGalleryItem(sessionId, slot.id, gallerySvg, code, titleFromEchartsOption(state.status === 'ok' ? state.option : null) ?? t('gallery.kind.echarts'), 'echarts')

      const openGallery = () => {
        if (state.status === 'ok' && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'invalid' || state.status === 'error') {
        return createElement(ErrorCard, { t, text: t('echarts.renderFailed'), message: state.status === 'invalid' ? t('echarts.invalid') : state.message }, children)
      }
      if (streaming || state.status === 'pending') return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'echarts',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('div', { className: 'dsh-diagram-view-diagram' },
            createElement('div', { ref: chartRef, className: 'dsh-diagram-view-echarts', role: 'img', 'aria-label': t('echarts.label') }),
          ),
        }),
      )
    }

    /**
     * One WaveDrom fence: render the settled WaveJSON synchronously with the
     * light skin on a light panel (the skin's dark variant has contrast
     * problems), and register the SVG into the session gallery.
     */
    function WavedromFenceLayer({ code, streaming, children, sessionId, t = fallbackT, documentBody }) {
      const [state, setState] = useState({ status: 'pending' })
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const slot = useDiagramSlot()

      useEffect(() => {
        if (streaming) {
          setState({ status: 'pending' })
          return undefined
        }
        try {
          const svg = renderWavedromSvg(code, slot.index)
          // Bake the light panel into the SVG itself so the gallery snapshot
          // stays legible on any backdrop (black strokes need the light fill).
          setState(svg === null ? { status: 'invalid' } : { status: 'ok', svg: withBakedBackdrop(svg, '#f9fafb') })
        } catch (error) {
          setState({ status: 'error', message: describeError(error) })
        }
        return undefined
      }, [code, streaming, slot.index])

      useGalleryItem(sessionId, slot.id, state.status === 'ok' ? state.svg : null, code, titleFromCode(code, 'wavedrom') ?? t('gallery.kind.wavedrom'), 'wavedrom')

      const openGallery = () => {
        if (state.status === 'ok' && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'invalid' || state.status === 'error') {
        return createElement(ErrorCard, { t, text: t('wavedrom.renderFailed'), message: state.status === 'invalid' ? t('wavedrom.invalid') : state.message }, children)
      }
      if (streaming || state.status === 'pending') return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'wavedrom',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('div', {
            className: 'dsh-diagram-view-diagram dsh-diagram-view-wave',
            role: 'img',
            'aria-label': t('wavedrom.label'),
            onDoubleClick: diagramDoubleClick(openGallery),
            dangerouslySetInnerHTML: { __html: state.svg },
          }),
        }),
      )
    }

    /**
     * One callout fence: a GitHub-alert-style colored note. The type comes
     * from the info string's meta word or a leading `[!TYPE]` line; a first
     * line followed by a blank line is the title. The body stays plain text
     * (pre-wrapped) — inline markdown inside the body is not rendered.
     */
    function CalloutFenceLayer({ code, streaming, meta, children, t = fallbackT }) {
      const parsed = useMemo(() => parseCallout(code, meta), [code, meta])
      if (streaming) return children
      return createElement('div', {
        className: 'dsh-diagram-view-callout',
        'data-type': parsed.type,
        role: 'note',
        'aria-label': t('callout.type.' + parsed.type),
      },
        createElement('div', { className: 'dsh-diagram-view-callout-head' },
          createElement('span', { className: 'dsh-diagram-view-callout-icon', 'aria-hidden': 'true' }, CALLOUT_ICONS[parsed.type]),
          createElement('span', { className: 'dsh-diagram-view-callout-label' }, t('callout.type.' + parsed.type)),
        ),
        parsed.title === undefined ? null : createElement('div', { className: 'dsh-diagram-view-callout-title' }, parsed.title),
        parsed.body === '' ? null : createElement('div', { className: 'dsh-diagram-view-callout-body' }, parsed.body),
      )
    }

    /**
     * Math fence: the platform's FenceMathBlock (KaTeX) renders the LaTeX.
     * Once painted, a foreignObject snapshot — same document, so KaTeX's own
     * stylesheet keeps styling the wrapped markup — registers the formula
     * into the session gallery like any other diagram, measured to its
     * natural size with generous padding for glyph overhangs.
     */
    function MathFenceLayer({ code, streaming, children, sessionId, t = fallbackT, documentBody }) {
      const slot = useDiagramSlot()
      const wrapRef = useRef(null)
      const [snapshot, setSnapshot] = useState(null)
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const openGallery = () => {
        if (sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }
      useGalleryItem(sessionId, slot.id, snapshot === null ? null : snapshot.svg, code, t('gallery.kind.math'), 'math')

      useEffect(() => {
        if (streaming) {
          setSnapshot(null)
          return undefined
        }
        let cancelled = false
        const capture = () => {
          if (cancelled || wrapRef.current === null) return
          const target = wrapRef.current.querySelector('.katex-display') ?? wrapRef.current.querySelector('.katex')
          if (target === null) return
          const rect = target.getBoundingClientRect()
          if (rect.width <= 0 || rect.height <= 0) return
          const style = getComputedStyle(target)
          // KaTeX sizes itself in em units; pin the measured font size so the
          // snapshot never reflows to a different base inside the gallery.
          const pad = 16
          const w = Math.ceil(rect.width) + pad * 2
          const h = Math.ceil(rect.height) + pad * 2
          let html = target.outerHTML
          // The page stylesheet gives the display wrapper a 1em vertical
          // margin; the snapshot box already carries its own spacing.
          html = html.replace('<span class="katex-display"', '<span class="katex-display" style="margin:0"')
          const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">'
            + '<foreignObject x="0" y="0" width="' + w + '" height="' + h + '">'
            + '<div xmlns="http://www.w3.org/1999/xhtml" style="color:' + style.color + ';font-size:' + style.fontSize
            + ';width:' + w + 'px;height:' + h + 'px;display:flex;align-items:center;justify-content:center;overflow:hidden">'
            + html
            + '</div></foreignObject></svg>'
          setSnapshot({ svg })
        }
        const timer = window.setTimeout(capture, 80)
        return () => { cancelled = true; window.clearTimeout(timer) }
      }, [code, streaming])

      if (streaming) return children
      const FenceMathBlock = primitivesModule === null ? undefined : primitivesModule.FenceMathBlock
      // A memo-wrapped export is an object, a plain one a function; accept both.
      const usable = typeof FenceMathBlock === 'function'
        || (typeof FenceMathBlock === 'object' && FenceMathBlock !== null)
      if (!usable) return children
      return createElement(DiagramCard, {
        t,
        lang: 'math',
        openGallery,
        galleryId: slot.id,
        sourceView,
        onToggleSource: setSourceView,
        copyNote,
        onCopySource: () => { copySource(code) },
        content: sourceView === true ? children : createElement('div', {
          ref: wrapRef,
          className: 'dsh-diagram-view-math',
          role: 'math',
          'aria-label': t('gallery.kind.math'),
          onDoubleClick: diagramDoubleClick(openGallery),
        },
          createElement(FenceMathBlock, { code })),
      })
    }

    /**
     * Panel-list icon: a 2x2 diagram grid; the fourth cell carries a small
     * wave to read as "diagrams", not "apps". currentColor follows the
     * sidebar's own icon tinting, active adds weight.
     */
    function PanelLibraryIcon({ size = 24, active }) {
      return createElement('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: active === true ? 2 : 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
        createElement('rect', { x: 3, y: 3, width: 7.5, height: 7.5, rx: 1.6 }),
        createElement('rect', { x: 13.5, y: 3, width: 7.5, height: 7.5, rx: 1.6 }),
        createElement('rect', { x: 3, y: 13.5, width: 7.5, height: 7.5, rx: 1.6 }),
        createElement('path', { d: 'M14 19.5c1-2.6 2.2-2.6 3 0 .8 2.4 2.2 2.4 3-1.5' }),
      )
    }

    /**
     * Message image groups in the chat flow. The host hands durable
     * references (resolved through its authorized loader) plus local echo
     * previews; we render the grid and register every image into the
     * gallery, so a double-click pages through a conversation's pictures
     * like any other diagram.
     */
    function ChatMessageImages({ images, loadImage, align, compact, thumbnail, sessionId, t = fallbackT }) {
      const list = Array.isArray(images) ? images : []
      const listKey = list.map(source => {
        if (typeof source === 'string') return source
        if (source !== null && typeof source === 'object') {
          return [previewUrlOf(source) ?? '', source.url ?? '', source.id ?? '', source.path ?? '', source.fileId ?? '', source.name ?? ''].join('\0')
        }
        return ''
      }).join('\n')
      const [urls, setUrls] = useState(() => list.map(() => null))
      useEffect(() => {
        let cancelled = false
        setUrls(list.map(() => null))
        list.forEach((source, index) => {
          const preview = previewUrlOf(source)
          if (preview !== null) {
            setUrls(prev => { const next = [...prev]; next[index] = preview; return next })
            return
          }
          if (typeof loadImage !== 'function') return
          Promise.resolve().then(() => loadImage(source)).then(result => {
            if (cancelled) return
            const url = typeof result === 'string' ? result
              : result !== null && typeof result === 'object' && typeof result.url === 'string' ? result.url
              : null
            if (url !== null) setUrls(prev => { const next = [...prev]; next[index] = url; return next })
          }).catch(() => { /* one dead image never blocks the group */ })
        })
        return () => { cancelled = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [listKey, loadImage])
      return createElement('div', {
        className: 'dsh-diagram-view-chat-images',
        'data-align': align === 'start' ? 'start' : 'end',
        'data-compact': compact === true ? 'true' : 'false',
        'data-thumbnail': thumbnail === true ? 'true' : 'false',
      },
        list.map((source, index) => createElement(ChatMessageImage, {
          key: index,
          url: urls[index],
          source,
          sessionId,
          t,
        })))
    }

    /** The preview arm of a message image source, when it has one. */
    function previewUrlOf(source) {
      if (source === null || typeof source !== 'object') return null
      const preview = source.preview ?? source.echo ?? source.localUrl
      if (typeof preview === 'string') return preview
      if (preview !== null && typeof preview === 'object' && typeof preview.url === 'string') return preview.url
      return null
    }

    /** One message image: loads, registers into the gallery, opens on dblclick. */
    function ChatMessageImage({ url, source, sessionId, t }) {
      const slot = useDiagramSlot()
      const gallerySvg = typeof url === 'string' && url !== '' ? '<img alt="" loading="lazy" src="' + escapeHtml(url) + '">' : null
      const name = typeof source === 'object' && source !== null
        ? (source.name ?? source.alt ?? source.fileName ?? '')
        : ''
      useGalleryItem(sessionId, slot.id, gallerySvg, url ?? '', name === '' ? t('gallery.kind.image') : name, 'image')
      const openGallery = () => {
        if (gallerySvg !== null && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }
      if (url === null) {
        return createElement('div', { className: 'dsh-diagram-view-chat-image dsh-diagram-view-chat-image-pending', 'aria-hidden': 'true' })
      }
      return createElement('img', {
        className: 'dsh-diagram-view-chat-image',
        src: url,
        alt: name,
        loading: 'lazy',
        onDoubleClick: diagramDoubleClick(openGallery),
      })
    }

    /** Defensive session-title extraction from the workspace snapshot. */
    function sessionTitlesFrom(snapshot) {
      const map = new Map()
      const push = entry => {
        if (entry === null || typeof entry !== 'object') return
        const id = entry.id ?? entry.sessionId ?? entry.session?.id
        const title = entry.title ?? entry.name ?? entry.label ?? entry.header?.title
        if (typeof id === 'string' && typeof title === 'string' && title !== '') map.set(id, title)
      }
      let list = null
      if (Array.isArray(snapshot)) list = snapshot
      else if (snapshot !== null && typeof snapshot === 'object') {
        const raw = snapshot.sessions ?? snapshot.items ?? snapshot.sessionList
        if (Array.isArray(raw)) list = raw
        else if (raw !== null && typeof raw === 'object') {
          list = typeof raw.values === 'function' && raw instanceof Map ? [...raw.values()] : Object.values(raw)
        }
      }
      if (list !== null) for (const entry of list) push(entry)
      return map
    }

    /**
     * The diagram library main panel: every diagram the running page has
     * registered, grouped by session (real titles when the workspace
     * snapshot offers them), searchable, filterable by kind, and each card
     * carries copy/download actions. One click opens the gallery overlay
     * straight onto that diagram.
     */
    function DiagramLibraryPanel(props) {
      const t = props.t ?? fallbackT
      const state = useStoreValue(galleryStore)
      const [query, setQuery] = useState('')
      const [kindFilter, setKindFilter] = useState(null)
      const [copyNote, copySource] = useCopyNote()
      // The standard sessions hook, called defensively: any shape we do not
      // recognize simply falls back to short ids.
      let sessionsSnapshot
      try {
        sessionsSnapshot = typeof props.useSessions === 'function' ? props.useSessions(s => s) : undefined
      } catch { sessionsSnapshot = undefined }
      const sessionTitles = useMemo(() => sessionTitlesFrom(sessionsSnapshot), [sessionsSnapshot])
      const kinds = useMemo(() => {
        const set = new Set()
        for (const item of state.items) {
          if (item.stale !== true) set.add(item.kind ?? 'mermaid')
        }
        return [...set].sort()
      }, [state.items])
      const groups = useMemo(() => {
        const needle = query.trim().toLowerCase()
        const live = state.items.filter(item => item.stale !== true)
        const filtered = live.filter(item => {
          if (kindFilter !== null && (item.kind ?? 'mermaid') !== kindFilter) return false
          if (needle === '') return true
          return ((item.title ?? '') + '\n' + (item.code ?? '')).toLowerCase().includes(needle)
        })
        const bySession = new Map()
        for (const item of filtered) {
          const list = bySession.get(item.sessionId)
          if (list === undefined) bySession.set(item.sessionId, [item])
          else list.push(item)
        }
        return [...bySession.entries()]
      }, [state.items, query, kindFilter])
      const total = groups.reduce((sum, [, items]) => sum + items.length, 0)

      return createElement('div', { className: 'dsh-diagram-view-library' },
        createElement('div', { className: 'dsh-diagram-view-library-head' },
          createElement('h1', { className: 'dsh-diagram-view-library-title' }, t('panel.title')),
          createElement('input', {
            type: 'search',
            className: 'dsh-diagram-view-library-search',
            placeholder: t('panel.search'),
            value: query,
            'aria-label': t('panel.search'),
            onChange: event => { setQuery(event.target.value) },
          }),
        ),
        kinds.length <= 1 ? null : createElement('div', { className: 'dsh-diagram-view-library-filters', role: 'tablist' },
          createElement('button', {
            type: 'button',
            className: 'dsh-diagram-view-library-chip',
            'data-active': kindFilter === null ? 'true' : 'false',
            onClick: () => { setKindFilter(null) },
          }, t('library.all') + ' (' + String(state.items.filter(item => item.stale !== true).length) + ')'),
          kinds.map(kind => createElement('button', {
            key: kind,
            type: 'button',
            className: 'dsh-diagram-view-library-chip',
            'data-active': kindFilter === kind ? 'true' : 'false',
            onClick: () => { setKindFilter(kind) },
          }, t('gallery.kind.' + kind))),
        ),
        copyNote === null ? null : createElement('div', { className: 'dsh-diagram-view-library-note' },
          t(copyNote === 'copied' ? 'gallery.copied' : 'gallery.copyFailed')),
        total === 0
          ? createElement('div', { className: 'dsh-diagram-view-library-empty' }, t('panel.empty'))
          : groups.map(([sessionId, items]) => createElement('section', {
              key: sessionId,
              className: 'dsh-diagram-view-library-group',
            },
              createElement('h2', { className: 'dsh-diagram-view-library-group-title' },
                sessionTitles.get(sessionId) ?? (t('panel.session') + ' ' + sessionId.replace(/^session-/, '').slice(0, 8)),
                createElement('span', { className: 'dsh-diagram-view-library-group-count' }, String(items.length))),
              createElement('div', { className: 'dsh-diagram-view-library-grid' },
                items.map(item => createElement('div', {
                  key: item.id,
                  className: 'dsh-diagram-view-library-card',
                  role: 'button',
                  tabIndex: 0,
                  title: item.title ?? t('diagram.label'),
                  onClick: () => { galleryActions.open(item.sessionId, item.id) },
                  onKeyDown: event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      galleryActions.open(item.sessionId, item.id)
                    }
                  },
                },
                  createElement('div', {
                    className: 'dsh-diagram-view-library-thumb',
                    'aria-hidden': 'true',
                    dangerouslySetInnerHTML: { __html: item.svg },
                  }),
                  createElement('div', { className: 'dsh-diagram-view-library-meta' },
                    createElement('span', { className: 'dsh-diagram-view-library-kind' },
                      t('gallery.kind.' + (item.kind ?? 'mermaid'))),
                    createElement('span', { className: 'dsh-diagram-view-library-card-title' },
                      item.title ?? t('diagram.label')),
                  ),
                  createElement('div', { className: 'dsh-diagram-view-library-actions' },
                    createElement('button', {
                      type: 'button',
                      className: 'dsh-diagram-view-library-action',
                      title: t('gallery.copySource'),
                      onClick: event => { event.stopPropagation(); copySource(item.code ?? '') },
                    }, '⧉'),
                    typeof item.svg === 'string' && item.svg.startsWith('<svg')
                      ? createElement('button', {
                          type: 'button',
                          className: 'dsh-diagram-view-library-action',
                          title: t('gallery.download'),
                          onClick: event => {
                            event.stopPropagation()
                            triggerDownload(fileNameFor(item, 0) + '.svg', 'image/svg+xml', item.svg)
                          },
                        }, '⤓')
                      : null,
                  ),
                )),
              ),
            )),
      )
    }

    /**
     * Rewrite GitHub-style alert blockquotes ("> [!NOTE] ...") into callout
     * fences before the markdown renders, so the preview shows the same
     * colored notes as github.com. Only blockquote runs whose first line is a
     * bare [!TYPE] marker are converted; everything else passes untouched.
     */
    function githubAlertsToFences(source) {
      if (typeof source !== 'string' || !source.includes('[!')) return source
      const lines = source.split('\n')
      const out = []
      let inCodeFence = false
      let i = 0
      while (i < lines.length) {
        const line = lines[i]
        if (/^[ \t]*(```|~~~)/.test(line)) {
          inCodeFence = !inCodeFence
          out.push(line)
          i++
          continue
        }
        if (inCodeFence === true || !/^[ \t]*>/.test(line)) {
          out.push(line)
          i++
          continue
        }
        const block = []
        while (i < lines.length && /^[ \t]*>/.test(lines[i])) {
          block.push(lines[i])
          i++
        }
        const first = (block[0] ?? '').replace(/^[ \t]*>[ \t]?/, '').trim()
        const marker = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i.exec(first)
        if (marker === null) {
          out.push(...block)
          continue
        }
        const type = marker[1].toLowerCase()
        const rest = block.slice(1).map(l => l.replace(/^[ \t]*>[ \t]?/, ''))
        while (rest.length > 0 && rest[rest.length - 1].trim() === '') rest.pop()
        out.push('```callout ' + type, ...rest, '```')
      }
      return out.join('\n')
    }

    /**
     * Rewrite remote markdown images (![alt](https://...)) into dsh-image
     * fences before the markdown renders, so network pictures load only on
     * request. Trusted read-only badge and GitHub image hosts stay inline —
     * README badges should look the same as on GitHub, with no click per
     * badge. A fence state machine skips image syntax inside code fences;
     * relative and resource-path images are untouched.
     */
    const TRUSTED_IMAGE_HOST = /(?:^|\.)(?:shields\.io|badge\.fury\.io|badges\.gitter\.im|githubusercontent\.com|github\.io|github\.com|gitlab\.com)$/i
    function isTrustedImageUrl(url) {
      try {
        return TRUSTED_IMAGE_HOST.test(new URL(url, 'https://localhost').hostname)
      } catch {
        return false
      }
    }
    function remoteImagesToFences(source) {
      if (typeof source !== 'string' || !/!\[[^\]]*\]\(https?:/.test(source)) return source
      const lines = source.split('\n')
      const out = []
      let inCodeFence = false
      for (const line of lines) {
        if (/^[ \t]*(```|~~~)/.test(line)) {
          inCodeFence = !inCodeFence
          out.push(line)
          continue
        }
        if (inCodeFence === true) {
          out.push(line)
          continue
        }
        out.push(line.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\)/g,
          (all, alt, url) => isTrustedImageUrl(url) === true
            ? all
            : '```dsh-image\n' + url + '\n' + alt.replace(/\n/g, ' ') + '\n```'))
      }
      return out.join('\n')
    }

    /**
     * Rewrite $$ display-math blocks into math fences before the markdown
     * renders, so block formulas get the same FenceMathBlock pipeline as
     * ```math fences. A line-based fence state machine skips $$ inside code
     * fences, single-dollar inline math is untouched, and an unterminated $$
     * block (still streaming) is flushed back unchanged.
     */
    /**
     * Whether one line is nothing but trusted-host markdown images (bare or
     * link-wrapped) — a README badge row member.
     */
    function isBadgeRowLine(line) {
      const stripped = line.trim()
      if (stripped === '') return false
      const image = /(?:\[!\[[^\]]*\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\)\]\([^)]*\)|!\[[^\]]*\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\))/g
      let consumed = 0
      let match
      while ((match = image.exec(stripped)) !== null) {
        if (isTrustedImageUrl(match[1] ?? match[2]) !== true) return false
        consumed += match[0].length
      }
      return consumed > 0 && consumed === stripped.length
    }

    /**
     * GitHub renders consecutive badge-image lines as one flowing row; chat
     * markdown turns every soft break into a hard break, so the same README
     * shows one badge per line. Runs of trusted-image lines are joined back
     * into a single line before the markdown renders. Untrusted lines are
     * left alone — each still becomes its own opt-in placeholder card.
     */
    function joinBadgeRows(source) {
      if (typeof source !== 'string' || !/!\[[^\]]*\]\(https?:/.test(source)) return source
      const lines = source.split('\n')
      const out = []
      let run = []
      let inCodeFence = false
      const flush = () => {
        if (run.length >= 2) out.push(run.join(' '))
        else out.push(...run)
        run = []
      }
      for (const line of lines) {
        if (/^[ \t]*(```|~~~)/.test(line)) {
          flush()
          inCodeFence = !inCodeFence
          out.push(line)
          continue
        }
        if (inCodeFence === true || isBadgeRowLine(line) === false) {
          flush()
          out.push(line)
          continue
        }
        run.push(line.trim())
      }
      flush()
      return out.join('\n')
    }

    function displayMathToFences(source) {
      if (typeof source !== 'string' || !source.includes('$$')) return source
      const lines = source.split('\n')
      const out = []
      let inCodeFence = false
      let math = null
      for (const line of lines) {
        if (math === null && /^[ \t]*(```|~~~)/.test(line)) {
          inCodeFence = !inCodeFence
          out.push(line)
          continue
        }
        if (math === null) {
          if (!inCodeFence) {
            const trimmed = line.trim()
            if (trimmed.startsWith('$$')) {
              const rest = trimmed.slice(2)
              if (rest.endsWith('$$') && rest.length >= 2) {
                out.push('```math', rest.slice(0, -2).trim(), '```')
                continue
              }
              math = { buffer: [], original: [line] }
              if (rest.trim() !== '') math.buffer.push(rest.trim())
              continue
            }
          }
          out.push(line)
          continue
        }
        math.original.push(line)
        const trimmed = line.trim()
        if (trimmed.endsWith('$$') && trimmed !== '') {
          const last = trimmed.slice(0, -2).trim()
          if (last !== '') math.buffer.push(last)
          out.push('```math', math.buffer.join('\n'), '```')
          math = null
          continue
        }
        math.buffer.push(line)
      }
      if (math !== null) out.push(...math.original)
      return out.join('\n')
    }

    /**
     * Chat-side GitHub alert adaptor. The host owns the chat markdown
     * pipeline (plugins only see fences), so alerts typed as "> [!NOTE]"
     * blockquotes reach the DOM as plain blockquotes. This always-mounted
     * overlay renders nothing itself: a MutationObserver restyles those
     * blockquotes in place - attributes, class and marker text only, never
     * node structure, so React reconciliation stays intact and streaming
     * re-renders simply get re-processed.
     */
    function ChatAlertAdaptor(props) {
      const t = props.t ?? fallbackT
      useEffect(() => {
        if (typeof MutationObserver !== 'function' || typeof document === 'undefined' || document.body === null) return undefined
        const MARKER = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*\r?\n?/
        const processQuote = quote => {
          const first = quote.querySelector('p')
          if (first === null || first.firstChild === null || typeof first.firstChild.data !== 'string') return
          const match = MARKER.exec(first.firstChild.data)
          if (match === null) return
          const type = match[1].toLowerCase()
          quote.setAttribute('data-dsh-alert', type)
          quote.setAttribute('data-dsh-alert-label', t('callout.type.' + type))
          quote.classList.add('dsh-diagram-view-alert')
          first.firstChild.data = first.firstChild.data.slice(match[0].length)
        }
        const processRoot = root => {
          if (root.tagName === 'BLOCKQUOTE') processQuote(root)
          if (typeof root.querySelectorAll !== 'function') return
          for (const quote of root.querySelectorAll('blockquote')) processQuote(quote)
        }
        processRoot(document.body)
        const quoteOf = node => {
          for (let el = node.parentElement; el !== null; el = el.parentElement) {
            if (el.tagName === 'BLOCKQUOTE') return el
          }
          return null
        }
        const observer = new MutationObserver(records => {
          for (const record of records) {
            if (record.type === 'characterData') {
              const quote = quoteOf(record.target)
              if (quote !== null) processQuote(quote)
              continue
            }
            for (const node of record.addedNodes) {
              if (node.nodeType === 1) processRoot(node)
            }
          }
        })
        observer.observe(document.body, { childList: true, subtree: true, characterData: true })
        return () => { observer.disconnect() }
      }, [t])
      return null
    }

    /**
     * One deferred network image: the preview rewrites remote markdown
     * images into dsh-image fences, and this layer keeps the request opt-in
     * - a placeholder card until the user clicks load, then the real img.
     * Load failures fall back to a retry card.
     */
    function ImageFenceLayer({ code, streaming, children, sessionId, t = fallbackT }) {
      const parsed = useMemo(() => {
        const lines = (code ?? '').replace(/\r\n/g, '\n').split('\n')
        const url = (lines[0] ?? '').trim()
        const alt = lines.slice(1).join('\n').trim()
        return url.startsWith('http') ? { url, alt } : null
      }, [code])
      // Trusted badge/GitHub hosts load on sight — README badges should not
      // demand a click per pixel; everything else stays opt-in.
      const trusted = parsed !== null && isTrustedImageUrl(parsed.url)
      const [loaded, setLoaded] = useState(trusted)
      const [failed, setFailed] = useState(false)
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const slot = useDiagramSlot()

      useEffect(() => { setLoaded(isTrustedImageUrl(parsed?.url)); setFailed(false) }, [parsed])

      const gallerySvg = parsed !== null && loaded === true && failed !== true
        ? '<img alt="" loading="lazy" src="' + escapeHtml(parsed.url) + '">'
        : null
      useGalleryItem(sessionId, slot.id, gallerySvg, parsed === null ? (code ?? '') : parsed.url,
        parsed !== null && parsed.alt !== '' ? parsed.alt : t('gallery.kind.image'), 'image')

      const openGallery = () => {
        if (gallerySvg !== null && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (parsed === null) {
        return createElement(ErrorCard, { t, text: t('image.invalid') }, children)
      }
      if (streaming === true) return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'image',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(parsed.url) },
          content: sourceView === true ? children : failed === true
            ? createElement('div', { className: 'dsh-diagram-view-image-ph' },
                createElement('span', { className: 'dsh-diagram-view-image-note' }, t('image.failed')),
                createElement('button', {
                  type: 'button',
                  className: 'dsh-diagram-view-image-load',
                  onClick: () => { setFailed(false); setLoaded(true) },
                }, t('image.retry')))
            : loaded === true
              ? createElement('img', {
                  className: 'dsh-diagram-view-image',
                  src: parsed.url,
                  alt: parsed.alt === '' ? parsed.url : parsed.alt,
                  onError: () => { setFailed(true) },
                  onDoubleClick: diagramDoubleClick(openGallery),
                })
              : createElement('div', { className: 'dsh-diagram-view-image-ph' },
                  createElement('span', { className: 'dsh-diagram-view-image-glyph' }, '🖼'),
                  createElement('span', { className: 'dsh-diagram-view-image-alt' },
                    parsed.alt === '' ? parsed.url : parsed.alt),
                  createElement('span', { className: 'dsh-diagram-view-image-note' }, t('image.load')),
                  createElement('button', {
                    type: 'button',
                    className: 'dsh-diagram-view-image-load',
                    onClick: () => { setLoaded(true) },
                  }, t('image.load'))),
        }),
      )
    }

    /** The never-blank fallback: an error note plus the raw file text. */
    function documentFallback(text, note, t) {
      return createElement('div', { className: 'dsh-diagram-view-document', 'data-diagram-view-fallback': 'true' },
        createElement('div', { className: 'dsh-diagram-view-error', role: 'note' },
          createElement('span', { className: 'dsh-diagram-view-error-text' }, t('document.fallback')),
          createElement('span', { className: 'dsh-diagram-view-error-detail' }, note)),
        createElement('pre', { className: 'dsh-diagram-view-raw' }, text))
    }

    /**
     * Catches render failures in the document body: whatever breaks, the
     * preview degrades to the note plus readable raw text instead of blank.
     * Built only when the platform's React exposes Component; otherwise the
     * boundary is a pass-through, never a crash at materialization.
     */
    const DocumentBodyBoundary = typeof React.Component === 'function'
      ? class extends React.Component {
          constructor(props) {
            super(props)
            this.state = { error: null }
          }

          static getDerivedStateFromError(error) {
            return { error }
          }

          componentDidCatch(error) {
            if (typeof console !== 'undefined' && typeof console.error === 'function') {
              console.error('diagram-view: document body failed:', error)
            }
          }

          render() {
            if (this.state.error !== null) {
              return documentFallback(this.props.text, describeError(this.state.error), this.props.t ?? fallbackT)
            }
            return this.props.children
          }
        }
      : ({ children }) => children

    /**
     * The diagram-aware Markdown document body for the workspace file
     * preview: the shipped preview's rendering (frontmatter split, relative
     * image resolution beside the file, streamed text pages) with this
     * plugin's fence layers dispatched through the shared Markdown delegate,
     * so mermaid/echarts/wavedrom/callout fences render in the preview like
     * they do in chat. Reimplemented after the shipped MarkdownBody
     * (Apache-2.0); the frontmatter field list degrades to its verbatim
     * source, and fences without a layer keep the plain code block.
     */
    function MarkdownDiagramBodyInner({ content, resourceAddress, useResource, sessionId, t = fallbackT, schemeSource }) {
      const primitives = loadPrimitives()
      const fileSnapshot = useResource(resourceAddress)
      const absolutePath = fileSnapshot !== null && typeof fileSnapshot === 'object'
        && fileSnapshot.value !== null && typeof fileSnapshot.value === 'object'
        && typeof fileSnapshot.value.absolutePath === 'string' ? fileSnapshot.value.absolutePath : undefined
      // Host-rendered <img> elements never pass a fence; this sync files them
      // into the session gallery so preview pictures browse like diagrams.
      const documentRootRef = useRef(null)
      usePreviewImageGallery(documentRootRef, sessionId, primitives !== null)
      const pathImages = useMemo(() => ({
        resolve: value => markdownImageUrl(document.baseURI, absolutePath, value),
      }), [absolutePath])
      const labels = useMemo(() => ({
        code: {
          copyLabel: t('document.code.copy'),
          copiedLabel: t('document.code.copied'),
          toolbarLabels: {
            codeLabel: t('document.codeBlock'),
            wrapLabel: t('document.codeWrap'),
            unwrapLabel: t('document.codeUnwrap'),
          },
        },
        footnotes: t('document.footnotes'),
      }), [t])
      // The chat hands every fence to the layer stack with the plain code
      // block as its content; this delegate mirrors that contract exactly.
      const renderCode = useMemo(() => fence => {
        const Layer = FENCE_RENDERERS[fence.lang]
        const block = createElement(primitives.FenceCodeBlock, {
          lang: fence.lang, code: fence.code, streaming: fence.streaming, labels: labels.code, diff: false,
        })
        if (Layer === undefined) return block
        return createElement(Layer, { ...fence, children: block, sessionId, t, schemeSource, documentBody: true })
      }, [primitives, labels, sessionId, t, schemeSource])
      const text = content !== null && typeof content === 'object' && content.kind === 'text' ? content.text : ''
      const split = useMemo(() => splitFrontmatter(text), [text])
      const body = useMemo(() => displayMathToFences(githubAlertsToFences(remoteImagesToFences(joinBadgeRows(split === undefined ? text : split.body)))), [split, text])
      if (primitives === null) {
        return documentFallback(text, t('document.unavailable') + (primitivesError === undefined ? '' : ' — ' + primitivesError), t)
      }
      if (content === null || typeof content !== 'object' || content.kind !== 'text') {
        return documentFallback('', t('document.fallback') + ' — unexpected content', t)
      }
      return createElement('div', { className: 'dsh-diagram-view-document', ref: documentRootRef },
        split === undefined ? null : createElement('div', { className: 'dsh-diagram-view-frontmatter' },
          createElement('pre', { className: 'dsh-diagram-view-frontmatter-source' }, split.source)),
        createElement(primitives.MarkdownDelegateProvider, { renderCode },
          createElement(primitives.MarkdownText, {
            text: body,
            streaming: content.eof !== true,
            labels,
            pathImages,
          }),
        ),
      )
    }

    /**
     * The document body's outer shell: the error boundary above the real
     * renderer, so a render failure never blanks the preview tab.
     */
    function MarkdownDiagramBody(props) {
      const text = props.content !== null && typeof props.content === 'object' && props.content.kind === 'text'
        ? props.content.text : ''
      return createElement(DocumentBodyBoundary, { text, t: props.t },
        createElement(MarkdownDiagramBodyInner, props))
    }

    /**
     * The open gallery overlay: one full-frame viewer for the session's
     * diagrams, like a photo album. Mounted only while the gallery is open.
     */
    function GalleryOverlayActive({ state, t = fallbackT }) {
      const open = state.open
      const items = itemsInDomOrder(state.items.filter(item => item.sessionId === open.sessionId))
      // The opened id can vanish between click and render (a remounted card
      // gets a fresh id); fall back to the first item instead of an empty
      // stage, so the overlay never opens onto nothing.
      const activeIndex = Math.max(0, items.findIndex(item => item.id === open.activeId))
      const active = items.length > 0 ? items[activeIndex] : null
      const rootRef = useRef(null)
      const stageRef = useRef(null)
      const canvasRef = useRef(null)
      const naturalRef = useRef({ width: 800, height: 600 })
      const [view, setView] = useState({ base: 1, zoom: 1, x: 0, y: 0 })
      const [panning, setPanning] = useState(false)
      const [immersive, setImmersive] = useState(false)
      const [edgeZone, setEdgeZone] = useState(null)
      const suppressClickRef = useRef(false)
      const [copyNote, setCopyNote] = useState(null)
      // The export popover: a small format menu (SVG / PNG light / dark /
      // transparent) that closes on outside mousedown, like AionUi's save menu.
      const [exportMenuOpen, setExportMenuOpen] = useState(false)
      const exportMenuRef = useRef(null)
      useEffect(() => {
        if (exportMenuOpen !== true) return undefined
        const closeMenus = event => {
          if (exportMenuRef.current === null || exportMenuRef.current.contains(event.target) === false) {
            setExportMenuOpen(false)
          }
        }
        document.addEventListener('mousedown', closeMenus)
        return () => { document.removeEventListener('mousedown', closeMenus) }
      }, [exportMenuOpen])
      const dragRef = useRef(null)
      // Touch gesture state: every finger on the stage, and the active pinch.
      const pointersRef = useRef(null)
      if (pointersRef.current === null) pointersRef.current = new Map()
      const pinchRef = useRef(null)
      const rightDragRef = useRef(false)
      const single = items.length <= 1
      const effectiveScale = view.base * view.zoom

      // Focus the dialog, trap the page scroll, and restore both — plus the
      // trigger's focus — on close.
      useEffect(() => {
        const root = rootRef.current
        const trigger = document.activeElement
        if (root !== null) root.focus()
        const body = document.body
        const previousOverflow = body.style.overflow
        body.style.overflow = 'hidden'
        return () => {
          body.style.overflow = previousOverflow
          if (trigger !== null && trigger !== root && typeof trigger.focus === 'function' && document.contains(trigger)) trigger.focus()
        }
      }, [])

      // Pin each diagram to its natural pixel size, then fit it inside the
      // stage through the transform alone: the fit is a computed base scale
      // (never above natural), zoom multiplies it, and 1:1 means exactly the
      // natural size. CSS never resizes the SVG, so nothing is ever stretched
      // or rasterized at the wrong resolution.
      useEffect(() => {
        const canvas = canvasRef.current
        const stage = stageRef.current
        if (canvas === null || stage === null) return undefined
        const svg = canvas.querySelector('svg')
        if (svg !== null) {
          const { width, height } = svgNaturalSize(svg)
          svg.setAttribute('width', String(width))
          svg.setAttribute('height', String(height))
          // Library-injected caps (mermaid's inline max-width) would fight the
          // natural-size base; the transform owns all scaling here.
          svg.style.maxWidth = 'none'
          naturalRef.current = { width, height }
          setView({ base: fitScaleFor(width, height, stage), zoom: 1, x: 0, y: 0 })
          return undefined
        }
        const img = canvas.querySelector('img')
        if (img === null) {
          setView({ base: 1, zoom: 1, x: 0, y: 0 })
          return undefined
        }
        const fitImg = () => {
          const width = img.naturalWidth || 800
          const height = img.naturalHeight || 600
          img.style.maxWidth = 'none'
          naturalRef.current = { width, height }
          setView({ base: fitScaleFor(width, height, stage), zoom: 1, x: 0, y: 0 })
        }
        if (img.complete && img.naturalWidth > 0) {
          fitImg()
          return undefined
        }
        setView({ base: 1, zoom: 1, x: 0, y: 0 })
        img.addEventListener('load', fitImg)
        return () => { img.removeEventListener('load', fitImg) }
      }, [active === null ? '' : active.id])

      // A resized window refits the current diagram.
      useEffect(() => {
        const onResize = () => {
          const stage = stageRef.current
          if (stage === null) return
          const { width, height } = naturalRef.current
          setView(prev => ({ ...prev, base: fitScaleFor(width, height, stage) }))
        }
        window.addEventListener('resize', onResize)
        return () => { window.removeEventListener('resize', onResize) }
      }, [])

      // Wheel zoom needs a non-passive native listener.
      useEffect(() => {
        const stage = stageRef.current
        if (stage === null) return undefined
        const onWheel = event => {
          event.preventDefault()
          const direction = event.deltaY > 0 ? -1 : 1
          setView(prev => ({ ...prev, zoom: clampScale(prev.zoom + direction * GALLERY_ZOOM_STEP) }))
        }
        stage.addEventListener('wheel', onWheel, { passive: false })
        return () => { stage.removeEventListener('wheel', onWheel) }
      }, [])

      // Clear the transient copy note.
      useEffect(() => {
        if (copyNote === null) return undefined
        const timer = window.setTimeout(() => { setCopyNote(null) }, 1500)
        return () => { window.clearTimeout(timer) }
      }, [copyNote])

      if (active === null) return null
      const goTo = index => {
        const next = items[index]
        if (next !== undefined && next.id !== active.id) galleryActions.navigate(next.id)
      }
      const zoomBy = delta => {
        setView(prev => ({ ...prev, zoom: clampScale(prev.zoom + delta) }))
      }
      // WASD pans the viewport, camera-style: W looks up, so the picture
      // slides down and content above enters view — matching mouse dragging
      // and document scrolling, not flicking the picture.
      const panBy = (dx, dy) => {
        setView(prev => ({ ...prev, x: prev.x + dx, y: prev.y + dy }))
      }
      // Whether the scaled diagram overflows the stage, and panning is due.
      const contentOverflows = () => {
        const stage = stageRef.current
        if (stage === null) return false
        return naturalRef.current.width * effectiveScale > stage.clientWidth + 4
          || naturalRef.current.height * effectiveScale > stage.clientHeight + 4
      }
      const onStagePointerDown = event => {
        if (event.button !== 0 && event.button !== 2) return
        // Every stage finger joins the pinch map first.
        pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (pointersRef.current.size === 2) {
          // A second finger ends any pan or swipe and starts a pinch.
          dragRef.current = null
          setPanning(false)
          const points = [...pointersRef.current.values()]
          pinchRef.current = {
            startDist: Math.max(1, Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)),
            startZoom: view.zoom,
          }
          suppressClickRef.current = true
          return
        }
        // Both buttons pan at any zoom — dragging moves the picture even
        // while it fits, matching what a hand expects; a plain right-click
        // without movement keeps the native context menu. Only a touch
        // finger on a fitting diagram still tracks a paging swipe.
        const touchSwipe = event.pointerType === 'touch' && contentOverflows() !== true
        if (touchSwipe !== true) {
          event.preventDefault()
          try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* ignore */ }
          setPanning(true)
          dragRef.current = {
            mode: 'pan',
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            originX: view.x,
            originY: view.y,
            right: event.button === 2,
            moved: false,
          }
          return
        }
        dragRef.current = {
          mode: 'swipe',
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          moved: false,
        }
      }
      const onStagePointerMove = event => {
        // Proximity reveal: only the edge the pointer actually approaches
        // shows its chevron, not both on any stage hover.
        {
          const stage = stageRef.current
          if (stage !== null) {
            const rect = stage.getBoundingClientRect()
            const near = Math.min(110, Math.max(64, rect.width * 0.22))
            const zone = event.clientX - rect.left < near ? 'prev'
              : rect.right - event.clientX < near ? 'next'
              : null
            setEdgeZone(prev => (prev === zone ? prev : zone))
          }
        }
        if (pointersRef.current.has(event.pointerId)) {
          pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
        }
        if (pinchRef.current !== null && pointersRef.current.size >= 2) {
          const points = [...pointersRef.current.values()]
          const dist = Math.max(1, Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y))
          const zoom = Math.min(GALLERY_MAX_SCALE, Math.max(GALLERY_MIN_SCALE,
            pinchRef.current.startZoom * dist / pinchRef.current.startDist))
          setView(prev => ({ ...prev, zoom, x: 0, y: 0 }))
          return
        }
        const drag = dragRef.current
        if (drag === null || drag.pointerId !== event.pointerId) return
        if (drag.moved !== true
          && Math.abs(event.clientX - drag.startX) + Math.abs(event.clientY - drag.startY) > 4) {
          drag.moved = true
          // The click a browser fires after this drag must not toggle chrome.
          suppressClickRef.current = true
        }
        if (drag.mode === 'swipe') return
        setView(prev => ({ ...prev, x: drag.originX + event.clientX - drag.startX, y: drag.originY + event.clientY - drag.startY }))
      }
      const endPan = event => {
        if (event !== undefined) pointersRef.current.delete(event.pointerId)
        if (pointersRef.current.size < 2) pinchRef.current = null
        const drag = dragRef.current
        if (drag === null || (event !== undefined && drag.pointerId !== event.pointerId)) return
        dragRef.current = null
        setPanning(false)
        if (drag.moved === true) {
          // Swallow the click that follows this drag, then clear the flag:
          // the browser dispatches click before any timer runs, but a drag
          // that ends without a click (a right-drag, say) must not leave the
          // flag stuck and eat the NEXT real click.
          window.setTimeout(() => { suppressClickRef.current = false }, 0)
        }
        if (drag.mode === 'swipe') {
          const endX = event !== undefined ? event.clientX : drag.startX
          const endY = event !== undefined ? event.clientY : drag.startY
          const dx = endX - drag.startX
          const dy = endY - drag.startY
          if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            goTo(dx < 0 ? activeIndex + 1 : activeIndex - 1)
          }
          return
        }
        // Windows fires contextmenu after the right button lifts; remember a
        // genuine right-drag so the stage can swallow that menu.
        if (drag.right === true && drag.moved === true) rightDragRef.current = true
      }
      const onStageContextMenu = event => {
        if (rightDragRef.current !== true) return
        rightDragRef.current = false
        event.preventDefault()
      }
      // Mouse back/forward side buttons page the gallery from anywhere in
      // it, and swallow the browser's history navigation while open.
      const onRootPointerDown = event => {
        if (event.button === 3) { event.preventDefault(); goTo(activeIndex - 1) }
        else if (event.button === 4) { event.preventDefault(); goTo(activeIndex + 1) }
      }
      // Windows Chromium moves keyboard focus to the app menu bar when a
      // bare Alt lifts — a keydown preventDefault cannot stop it. Swallowing
      // the Alt keyup keeps the gallery holding the keyboard after Alt+C.
      const onRootKeyUp = event => {
        if (event.key === 'Alt') event.preventDefault()
      }
      const onRootKeyDown = event => {
        if (event.defaultPrevented === true) return
        // Clipboard and export shortcuts come first, matched on physical
        // key codes so IMEs and AltGr layouts cannot mangle them: Ctrl+C
        // copies the picture, Alt+C the source, Ctrl+D pops the export menu.
        if (event.ctrlKey === true && event.code === 'KeyC') {
          event.preventDefault()
          event.stopPropagation()
          copyImageActive()
          return
        }
        if (event.altKey === true && event.code === 'KeyC') {
          event.preventDefault()
          event.stopPropagation()
          copySource()
          return
        }
        if (event.ctrlKey === true && event.code === 'KeyD') {
          event.preventDefault()
          event.stopPropagation()
          setExportMenuOpen(prev => !prev)
          return
        }
        if (event.key === 'Escape') { event.stopPropagation(); galleryActions.close() }
        else if (event.key === 'ArrowLeft') goTo(activeIndex - 1)
        else if (event.key === 'ArrowRight') goTo(activeIndex + 1)
        else if (event.key === 'ArrowUp') { event.preventDefault(); zoomBy(GALLERY_ZOOM_STEP) }
        else if (event.key === 'ArrowDown') { event.preventDefault(); zoomBy(-GALLERY_ZOOM_STEP) }
        // WASD pans the viewport on physical key codes, IME-proof: W looks
        // up (picture slides down), D looks right (picture slides left) —
        // the same direction a drag would go.
        else if (event.code === 'KeyW') panBy(0, GALLERY_PAN_STEP)
        else if (event.code === 'KeyS') panBy(0, -GALLERY_PAN_STEP)
        else if (event.code === 'KeyA') panBy(GALLERY_PAN_STEP, 0)
        else if (event.code === 'KeyD') panBy(-GALLERY_PAN_STEP, 0)
        else if (event.key === ' ') {
          // Space toggles immersive, mirroring a stage click; preventDefault
          // keeps any focused button from double-firing.
          event.preventDefault()
          setImmersive(prev => !prev)
        }
        else if (event.key === '1') {
          setView(prev => ({ ...prev, zoom: prev.base > 0 ? 1 / prev.base : 1, x: 0, y: 0 }))
        }
      }
      const onStageDoubleClick = () => {
        setView(prev => {
          if (prev.zoom > 1.001) return { ...prev, zoom: 1, x: 0, y: 0 }
          const natural = prev.base > 0 ? 1 / prev.base : 1
          return { ...prev, zoom: clampScale(Math.max(natural, 2)), x: 0, y: 0 }
        })
      }
      // A clean single click on the stage toggles the chrome (immersive
      // viewing); a click that ends a pan gesture never counts. Esc and the
      // header's close button remain the ways out.
      const onStageClick = event => {
        if (event.target !== event.currentTarget) return
        if (suppressClickRef.current === true) {
          suppressClickRef.current = false
          return
        }
        setImmersive(prev => !prev)
      }
      const copySource = () => {
        const text = active.code ?? ''
        if (navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(() => { setCopyNote('copied') }, () => { setCopyNote('failed') })
        } else {
          setCopyNote('failed')
        }
      }
      // Ctrl+C / 🖼: the active diagram onto the clipboard as a PNG bitmap,
      // theme backdrop baked in so pasted images stay readable anywhere.
      const copyImageActive = () => {
        copySvgImageToClipboard(svgForDownload(), themeSurfaceColor('#ffffff'))
          .then(result => { applyCopyImageResult(result, setCopyNote, active) }, () => { setCopyNote('failed') })
      }
      // The export menu: SVG keeps the vector path; PNG rasterizes at 2x with
      // the chosen backdrop painted under the picture.
      const exportActive = format => {
        setExportMenuOpen(false)
        if (format === 'svg') { downloadSvg(); return }
        const background = format === 'transparent' ? 'transparent' : format === 'dark' ? '#1d2129' : '#ffffff'
        rasterizeSnapshotToPng(svgForDownload(), { background })
          .then(blob => {
            const url = URL.createObjectURL(blob)
            const anchor = document.createElement('a')
            anchor.href = url
            anchor.download = fileStemFor(active) + '.png'
            anchor.click()
            window.setTimeout(() => { URL.revokeObjectURL(url) }, 1000)
          })
          .catch(() => { setCopyNote('failed') })
      }
      // A math snapshot wraps KaTeX HTML; the page stylesheet styles it here
      // but a standalone file needs the rules embedded to keep the layout.
      const svgForDownload = () => {
        if (active.kind !== 'math') return active.svg
        let css = ''
        try {
          const chunks = []
          for (const sheet of document.styleSheets) {
            let rules
            try { rules = [...sheet.cssRules] } catch { continue }
            for (const rule of rules) {
              if (rule.cssText.toLowerCase().includes('katex')) chunks.push(rule.cssText)
            }
          }
          css = chunks.join('\n')
        } catch { /* download the raw snapshot */ }
        if (css === '') return active.svg
        return active.svg.replace(/<svg\b([^>]*)>/i, (match, attrs) =>
          '<svg' + attrs + '><style><![CDATA[' + css + ']]></style>')
      }
      const downloadSvg = () => {
        const blob = new Blob([svgForDownload()], { type: 'image/svg+xml' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = fileStemFor(active) + '.svg'
        anchor.click()
        window.setTimeout(() => { URL.revokeObjectURL(url) }, 1000)
      }

      return createElement('div', {
        ref: rootRef,
        className: 'dsh-diagram-view-gallery',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('gallery.label'),
        tabIndex: -1,
        'data-immersive': immersive === true ? 'true' : 'false',
        onPointerDown: onRootPointerDown,
        onKeyDown: onRootKeyDown,
        onKeyUp: onRootKeyUp,
      },
        createElement('div', { className: 'dsh-diagram-view-gallery-top' },
          createElement('div', { className: 'dsh-diagram-view-gallery-head' },
            createElement('span', { className: 'dsh-diagram-view-gallery-kind' }, t('gallery.kind.' + (active.kind ?? 'mermaid'))),
            createElement('span', { className: 'dsh-diagram-view-gallery-title', title: active.title ?? undefined }, active.title ?? t('diagram.label')),
          ),
          single ? null : createElement('span', { className: 'dsh-diagram-view-gallery-counter' }, t('gallery.counter', { index: activeIndex + 1, total: items.length })),
          createElement('span', { className: 'dsh-diagram-view-gallery-spacer' }),
          copyNote === null ? null : createElement('span', { className: copyNote === 'copied' ? 'dsh-diagram-view-gallery-copied' : 'dsh-diagram-view-gallery-failed' }, t(copyNoteKeyFor(copyNote))),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.help'), title: t('gallery.helpTooltip') }, 'ⓘ'),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.zoomOut'), title: t('gallery.zoomOut'), disabled: view.zoom <= GALLERY_MIN_SCALE + 0.001, onClick: () => { zoomBy(-GALLERY_ZOOM_STEP) } }, '−'),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.zoomIn'), title: t('gallery.zoomIn'), disabled: view.zoom >= GALLERY_MAX_SCALE - 0.001, onClick: () => { zoomBy(GALLERY_ZOOM_STEP) } }, '+'),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.zoomReset'), title: t('gallery.zoomReset'), onClick: () => { setView(prev => ({ ...prev, zoom: prev.base > 0 ? 1 / prev.base : 1, x: 0, y: 0 })) } }, '1:1'),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', disabled: active.kind === 'image', onClick: copySource, title: t('gallery.copySource') + ' (Alt+C)' }, t('gallery.copySource')),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.copyImage'), title: t('gallery.copyImage') + ' (Ctrl+C)', onClick: copyImageActive }, '🖼'),
          createElement('span', { className: 'dsh-diagram-view-gallery-export', ref: exportMenuRef },
            createElement('button', {
              type: 'button',
              className: 'dsh-diagram-view-gallery-button',
              'aria-label': t('gallery.export.menu'),
              title: t('gallery.export.menu') + ' (Ctrl+D)',
              'data-open': exportMenuOpen === true ? 'true' : 'false',
              onClick: () => { setExportMenuOpen(prev => !prev) },
            }, '⤓ ' + t('gallery.export.menu')),
            exportMenuOpen === true ? createElement('div', { className: 'dsh-diagram-view-gallery-export-menu', role: 'menu' },
              createElement('button', { type: 'button', role: 'menuitem', disabled: active.kind === 'image', onClick: () => { exportActive('svg') } }, t('gallery.export.svg')),
              createElement('button', { type: 'button', role: 'menuitem', onClick: () => { exportActive('light') } }, t('gallery.export.pngLight')),
              createElement('button', { type: 'button', role: 'menuitem', onClick: () => { exportActive('dark') } }, t('gallery.export.pngDark')),
              createElement('button', { type: 'button', role: 'menuitem', onClick: () => { exportActive('transparent') } }, t('gallery.export.pngTransparent')),
            ) : null,
          ),
          single ? null : createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.downloadAll'), title: t('gallery.downloadAll'), onClick: () => {
            items.forEach((item, index) => {
              if (typeof item.svg === 'string' && item.svg.startsWith('<svg')) {
                triggerDownload(fileNameFor(item, index) + '.svg', 'image/svg+xml', item.svg)
              }
            })
          } }, '⤓*'),
          single ? null : createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.exportAlbum'), title: t('gallery.exportAlbum'), onClick: () => {
            triggerDownload('diagrams-album.html', 'text/html', buildHtmlAlbum(items, t))
          } }, '▤'),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.close'), title: t('gallery.close'), onClick: () => { galleryActions.close() } }, '✕'),
        ),
        createElement('div', {
          ref: stageRef,
          className: 'dsh-diagram-view-gallery-stage',
          onPointerDown: onStagePointerDown,
          onPointerMove: onStagePointerMove,
          onPointerUp: endPan,
          onPointerCancel: endPan,
          onPointerLeave: () => { setEdgeZone(null) },
          onClick: onStageClick,
          onDoubleClick: onStageDoubleClick,
          onContextMenu: onStageContextMenu,
        },
          createElement('div', {
            ref: canvasRef,
            className: 'dsh-diagram-view-gallery-canvas',
            'data-panning': panning ? 'true' : 'false',
            style: { transform: 'translate(' + view.x + 'px, ' + view.y + 'px) scale(' + effectiveScale + ')' },
            dangerouslySetInnerHTML: { __html: active.svg },
          }),
          // Edge paging zones: quick mouse flipping without leaving the
          // stage; they answer to hover even while immersive hides chrome.
          single ? null : createElement('button', {
            type: 'button',
            className: 'dsh-diagram-view-gallery-edge dsh-diagram-view-gallery-edge-prev',
            'data-near': edgeZone === 'prev' ? 'true' : 'false',
            'aria-label': t('gallery.prev'),
            title: t('gallery.prev'),
            disabled: activeIndex <= 0,
            onClick: () => { goTo(activeIndex - 1) },
          }, '‹'),
          single ? null : createElement('button', {
            type: 'button',
            className: 'dsh-diagram-view-gallery-edge dsh-diagram-view-gallery-edge-next',
            'data-near': edgeZone === 'next' ? 'true' : 'false',
            'aria-label': t('gallery.next'),
            title: t('gallery.next'),
            disabled: activeIndex >= items.length - 1,
            onClick: () => { goTo(activeIndex + 1) },
          }, '›'),
        ),
        single ? null : createElement('div', { className: 'dsh-diagram-view-gallery-footer' },
          createElement('div', { className: 'dsh-diagram-view-gallery-nav' },
            createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.prev'), title: t('gallery.prev'), disabled: activeIndex <= 0, onClick: () => { goTo(activeIndex - 1) } }, '‹'),
            createElement('span', { className: 'dsh-diagram-view-gallery-counter' }, t('gallery.counter', { index: activeIndex + 1, total: items.length })),
            createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.next'), title: t('gallery.next'), disabled: activeIndex >= items.length - 1, onClick: () => { goTo(activeIndex + 1) } }, '›'),
          ),
          createElement('div', { className: 'dsh-diagram-view-gallery-thumbs' },
            items.map(item => createElement('button', {
              key: item.id,
              type: 'button',
              className: 'dsh-diagram-view-gallery-thumb',
              'data-active': item.id === active.id ? 'true' : 'false',
              'aria-label': item.title ?? t('diagram.label'),
              title: item.title ?? t('diagram.label'),
              onClick: () => { galleryActions.navigate(item.id) },
              dangerouslySetInnerHTML: { __html: item.svg },
            })),
          ),
        ),
      )
    }

    /** Gallery overlay entry: renders nothing while the gallery is closed. */
    function GalleryOverlay(props) {
      const state = useStoreValue(galleryStore)
      if (state.open === null) return null
      return createElement(GalleryOverlayActive, { ...props, state })
    }

    return {
      inject: ['slots', 'locale', 'theme', 'documentPreviews'],
      apply(ctx) {
        // One stylesheet for every fence and the gallery, owned by the plugin.
        ctx.effect(() => {
          const element = document.createElement('style')
          element.setAttribute('data-plugin', 'diagram-view')
          element.textContent = LAYER_CSS
          document.head.appendChild(element)
          return () => { element.remove() }
        }, 'diagram-view: layer styles')
        ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), 'diagram-view: dictionaries')
        const boundT = ctx.locale.bind(NS)
        const schemeSource = {
          getSnapshot: () => ctx.theme.getTheme().active.colorScheme,
          subscribe: listener => ctx.on('theme/change', listener),
        }
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'mermaid',
          id: MERMAID_LAYER_ID,
          locale: NS,
          inject: () => ({ schemeSource }),
        }, MermaidFenceLayer))
        for (const key of ['echarts', 'echart', 'chart']) {
          ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
            name: 'conversation.chat.markdown.fence',
            key,
            id: ECHARTS_LAYER_ID,
            locale: NS,
            inject: () => ({ schemeSource }),
          }, EchartsFenceLayer))
        }
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'wavedrom',
          id: WAVEDROM_LAYER_ID,
          locale: NS,
        }, WavedromFenceLayer))
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'callout',
          id: CALLOUT_LAYER_ID,
          locale: NS,
        }, CalloutFenceLayer))
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'math',
          id: MATH_LAYER_ID,
          locale: NS,
        }, MathFenceLayer))
        // Generic "diagram" fences read as mermaid in the wild.
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'diagram',
          id: MERMAID_LAYER_ID,
          locale: NS,
          inject: () => ({ schemeSource }),
        }, MermaidFenceLayer))
        // PlantUML: server-rendered UML, also reachable via the uml alias.
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'plantuml',
          id: PLANTUML_LAYER_ID,
          locale: NS,
        }, PlantUmlFenceLayer))
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'uml',
          id: PLANTUML_LAYER_ID,
          locale: NS,
        }, PlantUmlFenceLayer))
        // Deferred network images: placeholder until the user clicks load.
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'dsh-image',
          id: IMAGE_LAYER_ID,
          locale: NS,
        }, ImageFenceLayer))
        // Local text-rendered diagram families: Graphviz DOT (WASM),
        // markmap mind maps, ABC notation, SMILES molecules.
        for (const [key, layer, id, extra] of [
          ['dot', GraphvizFenceLayer, DOT_LAYER_ID],
          ['graphviz', GraphvizFenceLayer, DOT_LAYER_ID],
          ['markmap', MarkmapFenceLayer, MARKMAP_LAYER_ID],
          ['abc', AbcFenceLayer, ABC_LAYER_ID],
          ['smiles', SmilesFenceLayer, SMILES_LAYER_ID, { inject: () => ({ schemeSource }) }],
        ]) {
          ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
            name: 'conversation.chat.markdown.fence',
            key,
            id,
            locale: NS,
            ...extra,
          }, layer))
        }
        // The diagram library: an icon in the sidebar panel list (beside
        // Conversation / Schedules / Plugins) whose central panel browses
        // every registered diagram across sessions.
        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 20,
          label: () => boundT('panel.title'),
        }, PanelLibraryIcon)), 'diagram-view: library panel icon')
        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, DiagramLibraryPanel)), 'diagram-view: library panel')
        // The session's View tab row (Chat | Trajectory | ...): the library
        // joins as a view beside the shipped ones, to the right of Trajectory.
        ctx.effect(() => ctx.slots.inject('conversation.view', () => ctx.slots.register({
          name: 'conversation.view',
          id: PANEL_ID,
          order: 20,
          label: () => boundT('panel.title'),
        }, DiagramLibraryPanel)), 'diagram-view: library view tab')
        // Workspace file preview: a diagram-aware Markdown implementation
        // registered beside the builtin one. Extension priority wins the
        // automatic selection, and the builtin stays selectable in the
        // preview toolbar as the fallback implementation.
        ctx.effect(() => {
          const previews = ctx.documentPreviews
          if (previews === undefined || typeof previews.register !== 'function') return () => {}
          return previews.register({
            id: DOCUMENT_MARKDOWN_ID,
            extensions: ['md', 'markdown'],
            priority: 'extension',
            title: () => boundT('document.markdown'),
            loading: 'text-pages',
            wrap: false,
          })
        }, 'diagram-view: document preview metadata')
        ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register(
          {
            name: 'sidebar.right.tab.document',
            key: DOCUMENT_MARKDOWN_ID,
            locale: NS,
          },
          // The theme source rides a plain prop through this wrapper: a
          // registration-level inject would compete with the slot's own
          // declared hook injection.
          props => createElement(MarkdownDiagramBody, { ...props, schemeSource }),
        )), 'diagram-view: document preview body')
        // A read-only diagnostics provider for live inspection through the
        // client Cordis inspect registry: what the platform's module table
        // resolves on this page, and what the document preview captured.
        ctx.effect(() => {
          if (typeof ctx.get !== 'function') return
          const registry = ctx.get('cordisInspect')
          if (registry === undefined || typeof registry.register !== 'function') return
          const probe = spec => {
            try {
              const module = loaderRequire(spec)
              const object = module !== null && typeof module === 'object' ? module : undefined
              return {
                ok: true,
                keys: object === undefined ? [] : Object.keys(object).slice(0, 40),
                markdownText: object === undefined ? undefined : typeof object.MarkdownText,
                markdownDelegateProvider: object === undefined ? undefined : typeof object.MarkdownDelegateProvider,
                fenceCodeBlock: object === undefined ? undefined : typeof object.FenceCodeBlock,
              }
            } catch (error) { return { ok: false, error: describeError(error) } }
          }
          let registered
          try {
            registered = registry.register({
              manifest: {
                id: 'diagram-view-diagnostics',
                description: 'Live diagram-view diagnostics: platform module resolution and document preview state.',
                methods: [{
                  name: 'state',
                  description: 'Captured diagnostics and live module-table probes.',
                  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
                  outputSchema: { description: 'Diagnostics data.' },
                }],
              },
              query: async (method, input, context) => {
                if (method !== 'state') throw new Error('unknown method "' + method + '"')
                const previews = typeof ctx.get === 'function' ? ctx.get('documentPreviews') : undefined
                const gallery = galleryStore.get()
                const galleryRoot = typeof document === 'object' && document !== null
                  ? document.querySelector('.dsh-diagram-view-gallery') : null
                const canvas = galleryRoot === null ? null : galleryRoot.querySelector('.dsh-diagram-view-gallery-canvas')
                const canvasHtml = canvas === null ? '' : canvas.innerHTML
                const stageSvg = canvas === null ? null : canvas.querySelector('svg')
                const stageRect = stageSvg === null ? null : stageSvg.getBoundingClientRect()
                const thumbs = galleryRoot === null ? [] : [...galleryRoot.querySelectorAll('.dsh-diagram-view-gallery-thumb')]
                const stamps = typeof document === 'object' && document !== null
                  ? [...document.querySelectorAll('[data-dsh-diagram-view-diagram]')]
                    .map(node => node.getAttribute('data-dsh-diagram-view-diagram'))
                  : []
                const open = gallery.open
                const sorted = open === null ? [] : itemsInDomOrder(gallery.items
                  .filter(item => item.sessionId === open.sessionId)).map(item => item.id)
                return {
                  domStamps: stamps,
                  sortedItemIds: sorted,
                  pluginVersion: PLUGIN_VERSION,
                  generations: shared.generations.slice(-8),
                  sessionId: context === undefined || context.sessionId === undefined ? null : context.sessionId,
                  reactComponent: typeof React.Component,
                  reactProbe: probe('react'),
                  primitives: {
                    loaded: primitivesModule != null,
                    error: primitivesError === undefined ? null : primitivesError,
                    liveProbe: probe('@deepseek-ai/dsh-client-ui-primitives'),
                  },
                  documentPreviews: previews === undefined ? 'unavailable' : 'available',
                  dom: {
                    overlayOpen: galleryRoot !== null,
                    titleText: galleryRoot === null ? null
                      : (galleryRoot.querySelector('.dsh-diagram-view-gallery-title')?.textContent ?? null),
                    counterText: galleryRoot === null ? null
                      : (galleryRoot.querySelector('.dsh-diagram-view-gallery-counter')?.textContent ?? null),
                    thumbCount: thumbs.length,
                    activeThumbIndex: thumbs.findIndex(thumb => thumb.getAttribute('data-active') === 'true'),
                    canvasSvgCount: canvas === null ? 0 : canvas.querySelectorAll('svg').length,
                    canvasHtmlLength: canvasHtml.length,
                    canvasHasMermaidClass: /flowchart|sequenceDiagram|cluster|edgePath/.test(canvasHtml),
                    stageSvg: stageSvg === null ? null : {
                      widthAttr: stageSvg.getAttribute('width'),
                      heightAttr: stageSvg.getAttribute('height'),
                      viewBoxAttr: stageSvg.getAttribute('viewBox'),
                      renderedWidth: stageRect === null ? null : Math.round(stageRect.width),
                      renderedHeight: stageRect === null ? null : Math.round(stageRect.height),
                    },
                  },
                  gallery: {
                    open: gallery.open,
                    items: gallery.items.map(item => ({
                      id: item.id,
                      title: item.title,
                      kind: item.kind ?? null,
                      stale: item.stale === true,
                      sessionId: item.sessionId,
                      svgLength: typeof item.svg === 'string' ? item.svg.length : 0,
                    })),
                    log: galleryLog.slice(-48),
                  },
                }
              },
            })
          } catch (error) {
            // An older materialized copy of this bundle still holds the
            // provider id; it reads the same window-shared store, so letting
            // it serve is safe.
            if (typeof console !== 'undefined' && typeof console.warn === 'function') {
              console.warn('diagram-view: diagnostics provider already registered:', error)
            }
          }
          return registered
        }, 'diagram-view: diagnostics provider')
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: OVERLAY_ID,
          order: 50,
          locale: NS,
        }, GalleryOverlay))
        // Chat alert adaptor: restyles "> [!NOTE]" blockquotes the host
        // markdown pipeline renders plainly.
        ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'diagram-view.chat-alerts',
          order: 60,
          locale: NS,
        }, ChatAlertAdaptor)), 'diagram-view: chat alert adaptor')
        // Message image groups: render them and register each picture into
        // the gallery so conversations are browsable like diagrams.
        ctx.effect(() => ctx.slots.inject('conversation.chat.message.images', () => ctx.slots.register({
          name: 'conversation.chat.message.images',
          locale: NS,
        }, ChatMessageImages)), 'diagram-view: chat message images')
      },
    }
  },
})
