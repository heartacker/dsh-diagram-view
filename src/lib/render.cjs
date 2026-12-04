/**
 * Rendering helpers: mermaid theme/materialization, the settled-SVG
 * cache seeds, error summaries, display titles, the tolerant echarts
 * option parser, SVG surgery (backdrops, foreignObject-to-text, sizing),
 * and the WaveDrom renderer.
 */
const { loadMermaid, loadJson5, loadWavedrom } = require('./vendors.cjs')

/** Theme name last applied to the inlined mermaid library. */
let appliedMermaidTheme = null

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

module.exports = {
  mermaidThemeFor, mermaidFor, describeError,
  titleFromCode, titleFromEchartsOption,
  parseEchartsOption, extractBracesBlock, isEchartsOptionObject, normalizeEchartsOption,
  echartsSvgForGallery, withBakedBackdrop,
  svgNaturalSize, ensureSvgNamespaces, measureTextWidth, wrapTextToWidth,
  convertForeignObjectToSvgText, colorReadsDark, svgStringNaturalSize, sizedSvgForRaster,
  renderWavedromSvg,
}
