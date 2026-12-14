/**
 * Render-level smoke test for the built client bundle: materialize the real
 * factory with the real React, run apply(), then mount each fence layer in
 * jsdom and inspect the output. Catches vendor/require/render crashes that
 * registration-level smoke cannot.
 */
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  pretendToBeVisual: true,
  url: 'https://localhost/',
})
const { window } = dom
window.ResizeObserver = window.ResizeObserver ?? class { observe() {} unobserve() {} disconnect() {} }
window.matchMedia = window.matchMedia ?? (query => ({
  matches: false, media: query,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
}))

// Node-realm globals so react-dom and the bundle's lazy vendors resolve
// browser globals with bare references.
for (const [name, value] of Object.entries({
  window,
  document: window.document,
  navigator: window.navigator,
  location: window.location,
  history: window.history,
  localStorage: window.localStorage,
  MutationObserver: window.MutationObserver,
  ResizeObserver: window.ResizeObserver,
  IntersectionObserver: window.IntersectionObserver,
  matchMedia: window.matchMedia,
  getComputedStyle: window.getComputedStyle.bind(window),
  requestAnimationFrame: cb => setTimeout(cb, 0),
  cancelAnimationFrame: id => clearTimeout(id),
  CustomEvent: window.CustomEvent,
  Event: window.Event,
  MouseEvent: window.MouseEvent,
  KeyboardEvent: window.KeyboardEvent,
  CSSStyleSheet: window.CSSStyleSheet,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  SVGElement: window.SVGElement,
  Node: window.Node,
  DOMParser: window.DOMParser,
})) {
  if (value === undefined) continue
  try { globalThis[name] = value } catch { Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }) }
}

const registrations = []
window.__ModuleLoader__ = { load: registration => { registrations.push(registration) } }

const source = readFileSync(new URL('../../client.js', import.meta.url), 'utf8')
const run = new Function(source)
run()

if (registrations.length !== 1) throw new Error('expected 1 bundle registration, got ' + registrations.length)

const React = (await import('react')).default
const { createRoot } = await import('react-dom/client')

// Stand-in for the platform's seed primitives module: the shapes my document
// body consumes. The delegate stub also invokes the captured renderCode on
// synthetic fences, exercising the preview's fence dispatch end to end.
// The delegate stub threads renderCode to the markdown stub, mirroring the
// platform's context contract, so fence dispatch runs end to end.
let stubRenderCode = null
const primitivesStub = {
  // The real platform export is a React.memo object, not a plain function;
  // the stub must mirror that shape so the loader's check is exercised
  // against what the page actually provides.
  MarkdownText: React.memo(({ text }) => {
    const parts = []
    // Markdown images become real <img> elements so DOM-driven features
    // (the preview image gallery sync) can be exercised end to end.
    const renderInline = (key, segment) => {
      const imageRe = /!\[([^\]]*)\]\(([^)\s]+)\)/g
      const children = []
      let last = 0
      let imageSeq = 0
      let match
      while ((match = imageRe.exec(segment)) !== null) {
        if (match.index > last) children.push(segment.slice(last, match.index))
        children.push(React.createElement('img', { key: key + '-i' + (imageSeq++), src: match[2], alt: match[1] }))
        last = imageRe.lastIndex
      }
      if (last < segment.length) children.push(segment.slice(last))
      return children
    }
    // Markdown splits paragraphs on blank lines; the stub must too, or every
    // image in a fence-less document lands in one shared paragraph.
    const renderParagraphs = (key, segment) => segment.split(/\n{2,}/).map((chunk, index) =>
      chunk.trim() === '' ? null : React.createElement('p', { key: key + '-p' + index }, renderInline(key + '-p' + index, chunk))
    ).filter(Boolean)
    const fenceRe = /```([^\n`]*)\n([\s\S]*?)```/g
    let last = 0
    let match
    let seq = 0
    while ((match = fenceRe.exec(text)) !== null) {
      if (match.index > last) parts.push(...renderParagraphs('p' + seq, text.slice(last, match.index)))
      const info = match[1].trim().split(/\s+/)
      const rendered = stubRenderCode === null ? null : stubRenderCode({
        lang: info[0] === '' ? 'text' : info[0],
        meta: info.slice(1).join(' '),
        code: match[2],
        streaming: false,
      })
      parts.push(React.createElement('div', { key: 'f' + seq }, rendered))
      last = fenceRe.lastIndex
      seq += 1
    }
    if (last < text.length) parts.push(...renderParagraphs('p-end', text.slice(last)))
    return React.createElement('div', { 'data-stub-markdown': 'true' }, parts)
  }),
  MarkdownDelegateProvider: ({ renderCode, children }) => {
    stubRenderCode = renderCode
    return React.createElement('div', { 'data-stub-delegate': 'true' },
    children,
    renderCode === undefined ? null : renderCode({ lang: 'mermaid', code: 'flowchart LR\n  A --> B', streaming: false }),
    renderCode === undefined ? null : renderCode({ lang: 'python', code: 'print(1)', streaming: false }))
  },
  FenceCodeBlock: ({ lang, code }) => React.createElement('pre', { 'data-stub-fence': lang }, code.slice(0, 30)),
  FenceMathBlock: ({ code }) => React.createElement('div', { 'data-stub-math': 'true' }, code.slice(0, 40)),
}

const exports = registrations[0].factory(spec => {
  if (spec === 'react') return React
  if (spec === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
  throw new Error('unexpected require "' + spec + '"')
})

const fenceComponents = new Map()
let overlayComponent = null
let documentBodyComponent = null
let documentActionComponent = null
let panelIconComponent = null
let mainPanelComponent = null
let alertAdaptorComponent = null
let libraryViewComponent = null
let messageImagesComponent = null
const ctx = {
  effect: callback => { callback(); return () => {} },
  locale: { register: () => () => {}, bind: () => key => key },
  theme: { getTheme: () => ({ active: { colorScheme: 'light' } }) },
  on: () => () => {},
  documentPreviews: { register: () => () => {} },
  slots: {
    inject: (name, register) => { register() },
    register: (options, component) => {
      if (options.name === 'conversation.chat.markdown.fence') fenceComponents.set(options.key, component)
      if (options.name === 'shell.overlay' && options.id === 'diagram-view.gallery') overlayComponent = component
      if (options.name === 'conversation.chat.message.images') messageImagesComponent = component
      if (options.name === 'sidebar.right.tab.document') documentBodyComponent = component
      if (options.name === 'sidebar.right.tab.document.action') documentActionComponent = component
      if (options.name === 'sidebar.panellist') panelIconComponent = component
      if (options.name === 'main') mainPanelComponent = component
      if (options.name === 'shell.overlay' && options.id === 'diagram-view.chat-alerts') alertAdaptorComponent = component
      if (options.name === 'conversation.view') libraryViewComponent = component
      return () => {}
    },
  },
}
exports.apply(ctx)
console.log('fence keys:', [...fenceComponents.keys()].join(', '),
  '| overlay:', overlayComponent !== null,
  '| document body:', documentBodyComponent !== null,
  '| panel icon:', panelIconComponent !== null,
  '| main panel:', mainPanelComponent !== null)

const captured = []
const originalError = console.error
console.error = (...args) => { captured.push(args.map(value => String(value && value.stack ? value.stack : value)).join(' ')) }

const renderCase = async (label, component, props, waitMs) => {
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  const mark = captured.length
  try {
    root.render(React.createElement(component, props))
    await new Promise(resolve => setTimeout(resolve, waitMs))
    const html = host.innerHTML
    console.log('--- ' + label + ' ---')
    console.log(' frame:', html.includes('dsh-diagram-view-frame'),
      '| svg:', html.includes('<svg'),
      '| callout:', /dsh-diagram-view-callout" data-type="([a-z]+)"/.exec(html)?.[1] ?? 'none',
      '| frontmatter:', html.includes('dsh-diagram-view-frontmatter'),
      '| stub-fence:', /data-stub-fence="([a-z]+)"/.exec(html)?.[1] ?? 'none',
      '| error-note:', html.includes('dsh-diagram-view-error'),
      '| plain-fallback:', html.includes('CODE-BLOCK-FALLBACK'),
      '| html-length:', html.length)
    const fresh = captured.slice(mark)
    for (const line of fresh.slice(0, 6)) console.log('   console.error:', line.split('\n')[0].slice(0, 220))
  } catch (error) {
    console.log('--- ' + label + ': RENDER THREW ---')
    console.log(String(error && error.stack ? error.stack : error).slice(0, 1200))
  } finally {
    root.unmount()
    host.remove()
  }
}

const children = React.createElement('pre', null, 'CODE-BLOCK-FALLBACK')
const t = (key, params) => key + (params === undefined ? '' : ' ' + JSON.stringify(params))

await renderCase('mermaid', fenceComponents.get('mermaid'), {
  code: 'flowchart LR\n  A[hi] --> B[ok]',
  streaming: false, children, sessionId: 's1', t,
}, 1500)

await renderCase('echarts', fenceComponents.get('echarts'), {
  code: JSON.stringify({ xAxis: { type: 'category', data: ['a', 'b'] }, yAxis: { type: 'value' }, series: [{ type: 'bar', data: [1, 2] }] }),
  streaming: false, children, sessionId: 's1', t,
}, 1500)

await renderCase('echarts invalid option', fenceComponents.get('echarts'), {
  code: '{ "hello": "world" }',
  streaming: false, children, sessionId: 's1', t,
}, 500)

await renderCase('echart key', fenceComponents.get('echart'), {
  code: '{ "series": [{ "type": "pie", "data": [1, 2, 3] }] }',
  streaming: false, children, sessionId: 's1', t,
}, 1500)

await renderCase('wavedrom', fenceComponents.get('wavedrom'), {
  code: "{ signal: [ { name: 'clk', wave: 'p...' } ] }",
  streaming: false, children, sessionId: 's1', t,
}, 1000)

const mathFence = fenceComponents.get('math')
if (mathFence === undefined) throw new Error('math fence component not captured')
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(mathFence, {
    code: '\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}',
    streaming: false,
    children: React.createElement('pre', null, 'MATH-FALLBACK'),
    sessionId: 's1', t,
  }))
  await new Promise(resolve => setTimeout(resolve, 200))
  const html = host.innerHTML
  console.log('--- math fence ---')
  console.log(' stub-math:', html.includes('data-stub-math="true"'),
    '| carries code:', html.includes('begin{aligned}'),
    '| fallback used:', html.includes('MATH-FALLBACK'))
  if (!html.includes('data-stub-math="true"') || !html.includes('begin{aligned}')) {
    throw new Error('math fence did not render through FenceMathBlock')
  }
  root.unmount()
  host.remove()
}
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(mathFence, {
    code: 'x + y',
    streaming: true,
    children: React.createElement('pre', null, 'MATH-FALLBACK'),
    sessionId: 's1', t,
  }))
  await new Promise(resolve => setTimeout(resolve, 100))
  const html = host.innerHTML
  console.log('--- math fence while streaming ---')
  console.log(' fallback used:', html.includes('MATH-FALLBACK'), '| stub-math:', html.includes('data-stub-math'))
  if (!html.includes('MATH-FALLBACK')) throw new Error('streaming math should fall back to children')
  root.unmount()
  host.remove()
}

if (panelIconComponent === null || mainPanelComponent === null) throw new Error('panel components not captured')
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(panelIconComponent, { size: 20, active: true }))
  await new Promise(resolve => setTimeout(resolve, 100))
  const html = host.innerHTML
  console.log('--- panel icon ---')
  console.log(' svg:', html.includes('<svg'), '| size attr:', html.includes('width="20"'))
  if (!html.includes('<svg')) throw new Error('panel icon did not render an svg')
  root.unmount()
  host.remove()
}
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(mainPanelComponent, { t }))
  await new Promise(resolve => setTimeout(resolve, 150))
  const html = host.innerHTML
  console.log('--- library panel (empty store) ---')
  console.log(' empty state:', html.includes('dsh-diagram-view-library-empty'),
    '| search box:', html.includes('dsh-diagram-view-library-search'),
    '| title:', /dsh-diagram-view-library-title[^>]*>([^<]*)</.exec(html)?.[1] ?? 'none')
  if (!html.includes('dsh-diagram-view-library-empty')) throw new Error('library panel should show the empty state')
  root.unmount()
  host.remove()
}

const callout = fenceComponents.get('callout')
await renderCase('callout meta type', callout, {
  lang: 'callout', meta: 'important',
  code: '部署前必须备份\n\n数据库与配置都要覆盖，验证后再继续。',
  streaming: false, children, sessionId: 's1', t,
}, 300)
await renderCase('callout bracket marker', callout, {
  lang: 'callout',
  code: '[!WARNING]\n磁盘空间不足 10%。',
  streaming: false, children, sessionId: 's1', t,
}, 300)
await renderCase('callout default note', callout, {
  lang: 'callout',
  code: '一段普通说明文字。',
  streaming: false, children, sessionId: 's1', t,
}, 300)

await renderCase('document markdown body', documentBodyComponent, {
  content: { kind: 'text', text: '---\ntitle: demo\n---\n\n# Hello\n', pages: [], eof: true },
  resourceAddress: 'dsh-resource://file/demo.md',
  useResource: () => ({ value: { absolutePath: 'C:\\ws\\demo.md' } }),
  sessionId: 's1',
  t,
}, 1500)

// The export action: the header component (action slot) shows a live
// button on a settled document, disabled while the file streams in.
{
  const mount = async content => {
    const host = window.document.createElement('div')
    window.document.body.appendChild(host)
    const root = createRoot(host)
    if (documentActionComponent === null) throw new Error('document action component not captured')
    root.render(React.createElement(documentActionComponent, {
      content,
      t,
    }))
    await new Promise(resolve => setTimeout(resolve, 300))
    const buttons = [...host.querySelectorAll('.dsh-diagram-view-docexport-button')]
    const labels = buttons.map(button => button.textContent)
    const disabled = buttons.map(button => button.disabled === true)
    root.unmount()
    host.remove()
    return { labels, disabled }
  }
  const settled = await mount({ kind: 'text', text: '# Hello\n', pages: [], eof: true })
  console.log('--- document export action ---')
  console.log(' buttons:', JSON.stringify(settled.labels), '| disabled:', JSON.stringify(settled.disabled))
  if (settled.labels.join(',') !== '⤓ HTML') throw new Error('export action button missing: ' + JSON.stringify(settled.labels))
  if (settled.disabled.some(value => value === true)) throw new Error('export button should be live on a settled document')
  const streaming = await mount({ kind: 'text', text: '# Hello\n', pages: [], eof: false })
  console.log(' streaming disabled:', JSON.stringify(streaming.disabled))
  if (!streaming.disabled.every(value => value === true)) throw new Error('export button should be disabled while streaming')
}

// Preview images join the gallery: a standalone trusted picture files
// itself in, badge rows (two images in one paragraph) stay out, and a
// double-click opens the viewer.
{
  const before = window.__DSH_DIAGRAM_VIEW__.galleryStore.get().items.length
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(documentBodyComponent, {
    content: {
      kind: 'text',
      text: '![截图](https://raw.githubusercontent.com/heartacker/dsh-diagram-view/main/docs/shot.png)\n\n[![a](https://img.shields.io/badge/x-y-blue)](https://e.com/u1) [![b](https://img.shields.io/badge/z-w-green)](https://e.com/u2)\n',
      pages: [], eof: true,
    },
    resourceAddress: 'dsh-resource://file/shots.md',
    useResource: () => ({ value: { absolutePath: 'C:\\ws\\shots.md' } }),
    sessionId: 's1',
    t,
  }))
  await new Promise(resolve => setTimeout(resolve, 600))
  const items = window.__DSH_DIAGRAM_VIEW__.galleryStore.get().items
  const added = items.slice(before)
  const shot = added.find(item => item.kind === 'image' && item.code.includes('shot.png'))
  const badges = added.filter(item => (item.code ?? '').includes('shields.io'))
  const img = host.querySelector('img[src*="shot.png"]')
  console.log('--- preview images into gallery ---')
  console.log(' content image registered:', shot !== undefined,
    '| badge rows excluded:', badges.length === 0,
    '| dom stamped:', img !== null && img.getAttribute('data-dsh-diagram-view-diagram') !== null)
  if (shot === undefined) throw new Error('a standalone preview image should join the gallery')
  if (badges.length !== 0) throw new Error('badge-row images should stay out of the gallery')
  if (img === null || img.getAttribute('data-dsh-diagram-view-diagram') === null) throw new Error('preview image should carry the gallery stamp')
  // Unmount first, while the viewer is closed: unregister removes at once
  // (an item the open viewer is showing only goes stale until close).
  root.unmount()
  await new Promise(resolve => setTimeout(resolve, 150))
  const after = window.__DSH_DIAGRAM_VIEW__.galleryStore.get().items.length
  console.log(' unmount unregisters:', after === before)
  if (after !== before) throw new Error('unmounting the preview should drop its image items')
  // Re-mount for the double-click flow on a fresh stamp.
  const root2 = createRoot(host)
  root2.render(React.createElement(documentBodyComponent, {
    content: {
      kind: 'text',
      text: '![截图](https://raw.githubusercontent.com/heartacker/dsh-diagram-view/main/docs/shot.png)\n',
      pages: [], eof: true,
    },
    resourceAddress: 'dsh-resource://file/shots.md',
    useResource: () => ({ value: { absolutePath: 'C:\\ws\\shots.md' } }),
    sessionId: 's1',
    t,
  }))
  await new Promise(resolve => setTimeout(resolve, 600))
  const items2 = window.__DSH_DIAGRAM_VIEW__.galleryStore.get().items
  const shot2 = items2.find(item => item.kind === 'image' && item.code.includes('shot.png'))
  const img2 = host.querySelector('img[src*="shot.png"]')
  if (shot2 === undefined || img2 === null) throw new Error('remounted preview should re-register its image')
  img2.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }))
  await new Promise(resolve => setTimeout(resolve, 150))
  const opened = window.__DSH_DIAGRAM_VIEW__.galleryStore.get().open
  console.log(' double-click opens the viewer:', opened !== null && opened.activeId === shot2.id)
  if (opened === null || opened.activeId !== shot2.id) throw new Error('double-click should open the gallery on the image')
  window.__DSH_DIAGRAM_VIEW__.galleryStore.set(state => ({ ...state, open: null }))
  root2.unmount()
  host.remove()
}

{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(documentBodyComponent, {
    content: {
      kind: 'text',
      text: '> [!NOTE]\n> GitHub 风格提示块。\n\n普通段落。\n\n> [!WARNING]\n> 警告内容。\n> 第二行。\n',
      pages: [], eof: true,
    },
    resourceAddress: 'dsh-resource://file/alerts.md',
    useResource: () => ({ value: { absolutePath: 'C:\\ws\\alerts.md' } }),
    sessionId: 's1',
    t,
  }))
  await new Promise(resolve => setTimeout(resolve, 600))
  const html = host.innerHTML
  const types = [...html.matchAll(/dsh-diagram-view-callout" data-type="([a-z]+)"/g)].map(m => m[1])
  console.log('--- document github alerts ---')
  console.log(' callout types:', types.join(',') || 'none',
    '| note body:', html.includes('GitHub 风格提示块'),
    '| warning second line:', html.includes('第二行'),
    '| marker leaked:', html.includes('[!NOTE]') || html.includes('[!WARNING]'))
  if (types.join(',') !== 'note,warning') throw new Error('github alerts should render as note + warning callouts, got: ' + types.join(','))
  if (html.includes('[!NOTE]') || html.includes('[!WARNING]')) throw new Error('alert markers leaked into the output')
  root.unmount()
  host.remove()
}

{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(documentBodyComponent, {
    content: {
      kind: 'text',
      text: [
        '$$E = mc^2$$',
        '',
        '$$',
        '\\int_0^1 x\\,dx = \\tfrac{1}{2}',
        '$$',
        '',
        '```text',
        '$$ stay raw $$',
        '```',
        '',
        '$$unterminated block',
      ].join('\n'),
      pages: [], eof: true,
    },
    resourceAddress: 'dsh-resource://file/math.md',
    useResource: () => ({ value: { absolutePath: 'C:\\ws\\math.md' } }),
    sessionId: 's1',
    t,
  }))
  await new Promise(resolve => setTimeout(resolve, 600))
  const html = host.innerHTML
  const stubs = [...host.querySelectorAll('[data-stub-math]')].map(node => node.textContent)
  console.log('--- document $$ display math ---')
  console.log(' math stubs:', JSON.stringify(stubs),
    '| raw $$ kept in code fence:', html.includes('$$ stay raw $$'),
    '| unterminated preserved:', html.includes('$$unterminated block'))
  if (!stubs.some(v => v.includes('E = mc^2'))) throw new Error('one-line $$ did not become a math fence')
  if (!stubs.some(v => v.includes('x\\,dx'))) throw new Error('multi-line $$ did not become a math fence')
  if (!html.includes('$$ stay raw $$')) throw new Error('$$ inside a code fence was rewritten')
  if (!html.includes('$$unterminated block')) throw new Error('unterminated $$ block should stay verbatim')
  root.unmount()
  host.remove()
}

if (!fenceComponents.has('diagram') || !fenceComponents.has('plantuml') || !fenceComponents.has('uml')) {
  throw new Error('diagram/plantuml/uml fences not captured')
}
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  const layer = fenceComponents.get('diagram')
  root.render(React.createElement(layer, {
    code: 'graph TD\nA --> B',
    children: React.createElement('pre', null, 'DIAGRAM-RAW'),
    sessionId: 's1', t,
  }))
  await new Promise(resolve => setTimeout(resolve, 1500))
  const html = host.innerHTML
  const sameComponent = fenceComponents.get('diagram') === fenceComponents.get('mermaid')
  const engaged = html.includes('dsh-diagram-view-card-head') || html.includes('dsh-diagram-view-error')
  console.log('--- diagram alias (mermaid) ---')
  console.log(' same component as mermaid:', sameComponent, '| mermaid layer engaged:', engaged)
  if (sameComponent !== true) throw new Error('diagram key must map to the mermaid layer')
  if (engaged !== true) throw new Error('diagram fence did not reach the mermaid layer')
  root.unmount()
  host.remove()
}
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  const realCompressionStream = globalThis.CompressionStream
  globalThis.CompressionStream = undefined
  const layer = fenceComponents.get('plantuml')
  root.render(React.createElement(layer, {
    code: '@startuml\nAlice -> Bob: hi\n@enduml',
    children: React.createElement('pre', null, 'UML-RAW'),
    sessionId: 's1', t,
  }))
  await new Promise(resolve => setTimeout(resolve, 300))
  const html = host.innerHTML
  console.log('--- plantuml without CompressionStream ---')
  console.log(' fallback note:', html.includes('rendering unavailable') || html.includes('渲染不可用'),
    '| source kept:', html.includes('UML-RAW'))
  if (!html.includes('UML-RAW')) throw new Error('plantuml failure should keep the source block')
  root.unmount()
  host.remove()
  globalThis.CompressionStream = realCompressionStream
}
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  const realCompressionStream = globalThis.CompressionStream
  globalThis.CompressionStream = class {
    constructor() {
      const pair = new globalThis.TransformStream({ transform(chunk, controller) { controller.enqueue(chunk) } })
      this.readable = pair.readable
      this.writable = pair.writable
    }
  }
  const layer = fenceComponents.get('uml')
  root.render(React.createElement(layer, {
    code: '@startuml\nAlice -> Bob: hi\n@enduml',
    children: React.createElement('pre', null, 'UML-RAW'),
    sessionId: 's1', t,
  }))
  await new Promise(resolve => setTimeout(resolve, 900))
  // PlantUML defaults to the source view; opt into the preview first.
  let htmlBefore = host.innerHTML
  const sourceFirst = htmlBefore.includes('UML-RAW') === true
  const previewButton = [...host.querySelectorAll('button')]
    .find(button => button.textContent === 'card.preview')
  if (previewButton === undefined) throw new Error('preview toggle button not found')
  previewButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  await new Promise(resolve => setTimeout(resolve, 900))
  const html = host.innerHTML
  const img = /<img[^>]*src="(https:\/\/www\.plantuml\.com\/plantuml\/svg\/[^"]*)"/.exec(html)
  console.log('--- uml alias with stubbed compression ---')
  console.log(' source by default:', sourceFirst, '| remote img after preview:', img !== null,
    '| src prefix ok:', img !== null && img[1].length > 60)
  if (sourceFirst !== true) throw new Error('plantuml should default to the source view')
  if (img === null) throw new Error('uml fence should render a plantuml.com img after opting into preview')
  root.unmount()
  host.remove()
  globalThis.CompressionStream = realCompressionStream
}

if (alertAdaptorComponent === null) throw new Error('chat alert adaptor not captured')
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(alertAdaptorComponent, { t }))
  await new Promise(resolve => setTimeout(resolve, 100))
  // A host-style markdown blockquote, as the chat pipeline would render it.
  const quote = window.document.createElement('blockquote')
  quote.innerHTML = '<p>[!NOTE]\n聊天里的提示内容。</p>'
  window.document.body.appendChild(quote)
  const plain = window.document.createElement('blockquote')
  plain.innerHTML = '<p>普通引用不受影响。</p>'
  window.document.body.appendChild(plain)
  await new Promise(resolve => setTimeout(resolve, 200))
  const marked = quote.getAttribute('data-dsh-alert')
  const label = quote.getAttribute('data-dsh-alert-label')
  const blanked = quote.textContent.includes('[!NOTE]') === false
  const body = quote.textContent.includes('聊天里的提示内容')
  const untouched = plain.getAttribute('data-dsh-alert') === null
  console.log('--- chat alert adaptor ---')
  console.log(' type:', marked, '| label:', label, '| marker blanked:', blanked,
    '| body kept:', body, '| plain quote untouched:', untouched)
  if (marked !== 'note') throw new Error('chat alert adaptor did not mark the blockquote')
  if (blanked !== true || body !== true) throw new Error('chat alert adaptor mangled the content')
  if (untouched !== true) throw new Error('chat alert adaptor touched a plain blockquote')
  // A streaming-style text restoration gets re-processed.
  quote.querySelector('p').firstChild.data = '[!WARNING]\n恢复的警告。'
  await new Promise(resolve => setTimeout(resolve, 200))
  const reType = quote.getAttribute('data-dsh-alert')
  const reBlanked = quote.textContent.includes('[!WARNING]') === false
  console.log(' re-processed after text restore:', reType, '| marker blanked again:', reBlanked)
  if (reType !== 'warning' || reBlanked !== true) throw new Error('chat alert adaptor did not re-process restored text')
  root.unmount()
  host.remove()
  quote.remove()
  plain.remove()
}

if (!fenceComponents.has('dsh-image')) throw new Error('dsh-image fence not captured')
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  const layer = fenceComponents.get('dsh-image')
  root.render(React.createElement(layer, {
    code: 'https://example.com/cat.png\n一只猫',
    children: React.createElement('pre', null, 'IMG-RAW'),
    sessionId: 's1', t,
  }))
  await new Promise(resolve => setTimeout(resolve, 300))
  let html = host.innerHTML
  const placeholderFirst = html.includes('dsh-diagram-view-image-ph') && !html.includes('<img')
  const loadButton = host.querySelector('.dsh-diagram-view-image-load')
  loadButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  await new Promise(resolve => setTimeout(resolve, 300))
  html = host.innerHTML
  console.log('--- dsh-image fence ---')
  console.log(' placeholder first:', placeholderFirst, '| img after click:', /<img[^>]*src="https:\/\/example\.com\/cat\.png"/.test(html),
    '| alt kept:', html.includes('一只猫'))
  if (placeholderFirst !== true) throw new Error('network image should start as a placeholder')
  if (!/<img[^>]*src="https:\/\/example\.com\/cat\.png"/.test(html)) throw new Error('clicking load should mount the img')
  root.unmount()
  host.remove()
}
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(documentBodyComponent, {
    content: {
      kind: 'text',
      text: '前文\n\n![远程图](https://example.com/pic.jpg)\n\n```text\n![代码里](https://e.com/r)\n```\n\n![相对图](./local.png)\n',
      pages: [], eof: true,
    },
    resourceAddress: 'dsh-resource://file/images.md',
    useResource: () => ({ value: { absolutePath: 'C:\\ws\\images.md' } }),
    sessionId: 's1',
    t,
  }))
  await new Promise(resolve => setTimeout(resolve, 600))
  const html = host.innerHTML
  const remoteDeferred = html.includes('dsh-diagram-view-image-ph')
  const codeFenceKept = html.includes('![代码里](https://e.com/r)')
  // The stub renders the markdown image; "untouched" means it passed through
  // as a plain img (relative src intact), not a placeholder fence.
  const relativeUntouched = /<img[^>]*src="\.\/local\.png"/.test(html) && /alt="相对图"/.test(html)
  console.log('--- document remote images ---')
  console.log(' remote deferred:', remoteDeferred, '| code-fence image kept:', codeFenceKept,
    '| relative image untouched:', relativeUntouched)
  if (remoteDeferred !== true) throw new Error('remote markdown image should become a placeholder fence')
  if (codeFenceKept !== true) throw new Error('image syntax inside a code fence was rewritten')
  if (relativeUntouched !== true) throw new Error('relative image should stay a plain img')
  root.unmount()
  host.remove()
}

if (libraryViewComponent === null) throw new Error('library view tab not captured')
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(libraryViewComponent, { t, sessionId: 's1' }))
  await new Promise(resolve => setTimeout(resolve, 150))
  const html = host.innerHTML
  console.log('--- library view tab ---')
  console.log(' renders the library:', html.includes('dsh-diagram-view-library'),
    '| empty state:', html.includes('dsh-diagram-view-library-empty'))
  if (!html.includes('dsh-diagram-view-library')) throw new Error('conversation.view entry should render the library panel')
  root.unmount()
  host.remove()
}

for (const [name, layerKey] of [
  ['dot', 'dot'],
  ['markmap', 'markmap'],
  ['abc', 'abc'],
  ['smiles', 'smiles'],
]) {
  if (!fenceComponents.has(layerKey)) throw new Error(layerKey + ' fence not captured')
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(fenceComponents.get(layerKey), {
    code: name === 'dot' ? 'digraph{a->b}'
      : name === 'markmap' ? '# 大纲\n## 分支一\n## 分支二'
      : name === 'abc' ? 'X:1\nT:Test\nK:C\nL:1/4\nCDEF|'
      : 'CCOc1ccccc1',
    children: React.createElement('pre', null, name.toUpperCase() + '-RAW'),
    sessionId: 's1', t,
  }))
  await new Promise(resolve => setTimeout(resolve, 1500))
  const html = host.innerHTML
  const engaged = html.includes('dsh-diagram-view-card-head') || html.includes('dsh-diagram-view-error')
  const rendered = html.includes('<svg')
  console.log('--- ' + name + ' fence ---')
  console.log(' engaged:', engaged, '| svg rendered:', rendered)
  if (engaged !== true) throw new Error(name + ' fence did not engage its layer')
  root.unmount()
  host.remove()
}

if (messageImagesComponent === null) throw new Error('message images component not captured')
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  const singleton = window.__DSH_DIAGRAM_VIEW__
  const before = singleton !== undefined && singleton.galleryStore !== undefined
    ? singleton.galleryStore.get().items.length : -1
  root.render(React.createElement(messageImagesComponent, {
    images: [
      { preview: { url: 'data:image/png;base64,AAAA' }, name: '截图' },
      { ref: { kind: 'image', id: 'img-2' }, name: '第二张' },
    ],
    loadImage: source => Promise.resolve({ url: 'data:image/png;base64,BBBB' }),
    align: 'end',
    sessionId: 's1',
    t,
  }))
  await new Promise(resolve => setTimeout(resolve, 300))
  const html = host.innerHTML
  const imgs = [...host.querySelectorAll('img.dsh-diagram-view-chat-image')]
  const after = singleton !== undefined && singleton.galleryStore !== undefined
    ? singleton.galleryStore.get().items.length : -1
  console.log('--- chat message images ---')
  console.log(' images rendered:', imgs.length, '| preview arm:', html.includes('AAAA'),
    '| loader arm:', html.includes('BBBB'), '| gallery registered:', after - before)
  if (imgs.length !== 2) throw new Error('message images should render two images')
  if (!html.includes('AAAA') || !html.includes('BBBB')) throw new Error('both arms should resolve URLs')
  if (after - before !== 2) throw new Error('both images should register into the gallery, got ' + (after - before))
  root.unmount()
  host.remove()
}
{
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(fenceComponents.get('mermaid'), {
    code: 'graph TD\nA --> B',
    children: React.createElement('pre', null, 'MER-RAW'),
    sessionId: 's1', t,
  }))
  await new Promise(resolve => setTimeout(resolve, 1500))
  // mermaid fails in jsdom, so the layer lands in the error state - which
  // now carries the editable textarea too.
  const textarea = host.querySelector('textarea.dsh-diagram-view-source-edit')
  console.log('--- mermaid hot edit ---')
  console.log(' textarea in error state:', textarea !== null)
  if (textarea === null) throw new Error('the error state should expose the editable textarea')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  setter.call(textarea, 'graph TD\nA --> C')
  textarea.dispatchEvent(new window.Event('input', { bubbles: true }))
  await new Promise(resolve => setTimeout(resolve, 1000))
  const stillEditable = host.querySelector('textarea.dsh-diagram-view-source-edit')
  const value = stillEditable !== null ? stillEditable.value : ''
  const errorStillShown = host.innerHTML.includes('dsh-diagram-view-error')
  console.log(' draft kept after debounce:', value.includes('A --> C'), '| layer still engaged:', errorStillShown)
  if (value.includes('A --> C') !== true) throw new Error('draft should survive the debounce cycle')
  if (errorStillShown !== true) throw new Error('layer should stay engaged after re-rendering the draft')
  root.unmount()
  host.remove()
}

// Card header copy-image: an echarts card exposes the picture-copy button;
// clicking it without ClipboardItem support degrades to the failed note.
{
  // jsdom never loads blob URLs in Image; fail fast so the rasterization
  // promise rejects immediately instead of waiting out the 4s timeout.
  const realImage = window.Image
  window.Image = class {
    set src(value) {
      window.setTimeout(() => {
        if (typeof this.onerror === 'function') this.onerror(new window.Event('error'))
      }, 0)
    }
  }
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  root.render(React.createElement(fenceComponents.get('echarts'), {
    code: JSON.stringify({ title: { text: 'COPY-IMG' }, xAxis: { type: 'category', data: ['a'] }, yAxis: { type: 'value' }, series: [{ type: 'bar', data: [1] }] }),
    children: React.createElement('pre', null, 'ECH-RAW'),
    sessionId: 's1', t,
  }))
  await new Promise(resolve => setTimeout(resolve, 1500))
  const button = host.querySelector('button[aria-label="card.copyImage"]')
  console.log('--- card copy image ---')
  console.log(' copy-image button on card head:', button !== null)
  if (button === null) throw new Error('card head should expose the copy-image button')
  button.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  await new Promise(resolve => setTimeout(resolve, 300))
  const note = host.querySelector('.dsh-diagram-view-card-note')
  console.log(' feedback note shown:', note !== null, '| text:', note?.textContent ?? 'none')
  if (note === null) throw new Error('copy-image click should show a feedback note')
  window.Image = realImage
  root.unmount()
  host.remove()
}

console.log('RENDER TEST DONE')
