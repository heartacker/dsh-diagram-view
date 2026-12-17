/**
 * End-to-end document-export test in a real Chromium (Playwright): mounts
 * the diagram-aware markdown preview on the repository's own demo.md
 * (every fence family plus a same-origin image), clicks the real ⤓ HTML
 * button, captures the browser download, and re-loads the exported file
 * as a page to prove it renders standalone. The exported file keeps
 * @media print rules for whichever downstream tool converts it to PDF.
 *
 * Run from the repository root:  node build/tests/e2e-export.mjs
 * (needs `pnpm --dir build exec playwright install chromium` once)
 */
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const clientJs = readFileSync(path.join(root, 'client.js'))
const reactJs = readFileSync(path.resolve(here, '..', 'node_modules', 'react', 'umd', 'react.production.min.js'))
const reactDomJs = readFileSync(path.resolve(here, '..', 'node_modules', 'react-dom', 'umd', 'react-dom.production.min.js'))
const demoText = readFileSync(path.join(root, 'demo.md'), 'utf8') + '\n\n## 内嵌图片（导出转 data: URL）\n\n![内嵌图](/pic.png)\n'
// A 1x1 transparent PNG served same-origin, so the export's image
// inlining has something real to fetch.
const pngBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

/** The in-page host stand-in: the document body on demo.md, in-page. The
 *  session is DARK (theme service, body attribute, and palette vars) so the
 *  export's paper-mode path runs for real. */
const harnessPage = () => '<!doctype html>\n' + [
  '<html><head><meta charset="utf-8"><style>',
  'body{margin:0;font-family:system-ui;--dsw-alias-bg-layer-1:#f4f5f7;--dsw-alias-label-primary:#1c1e21}',
  'body[data-ds-dark-theme]{--dsw-alias-bg-layer-1:#15171a;--dsw-alias-label-primary:#e8e9ea}',
  '</style></head><body>',
  '<div id="doc-actions"></div>',
  '<div id="doc"></div>',
  '<script>window.__ModuleLoader__ = { load: function (r) { window.__registration = r } }</scr' + 'ipt>',
  '<script src="/react.js"></scr' + 'ipt>',
  '<script src="/react-dom.js"></scr' + 'ipt>',
  '<script src="/client.js"></scr' + 'ipt>',
  '<script>',
  '(function () {',
  "  'use strict'",
  '  var React = window.React',
  '  var createRoot = window.ReactDOM.createRoot',
  '  var stubRenderCode = null',
  '  var primitivesStub = {',
  '    MarkdownText: React.memo(function (props) {',
  '      var parts = []',
  '      var renderInline = function (key, segment) {',
  '        var imageRe = /!\\[([^\\]]*)\\]\\(([^)\\s]+)\\)/g',
  '        var children = []',
  '        var last = 0',
  '        var match',
  '        var imageSeq = 0',
  '        while ((match = imageRe.exec(segment)) !== null) {',
  '          if (match.index > last) children.push(segment.slice(last, match.index))',
  '          children.push(React.createElement("img", { key: key + "-i" + (imageSeq++), src: match[2], alt: match[1] }))',
  '          last = imageRe.lastIndex',
  '        }',
  '        if (last < segment.length) children.push(segment.slice(last))',
  '        return children',
  '      }',
  '      var renderParagraphs = function (key, segment) {',
  '        return segment.split(/\\n{2,}/).map(function (chunk, index) {',
  '          return chunk.trim() === "" ? null : React.createElement("p", { key: key + "-p" + index }, renderInline(key + "-p" + index, chunk))',
  '        }).filter(Boolean)',
  '      }',
  '      var fenceRe = /```([^\\n`]*)\\n([\\s\\S]*?)```/g',
  '      var last = 0',
  '      var match',
  '      var seq = 0',
  '      var text = props.text',
  '      while ((match = fenceRe.exec(text)) !== null) {',
  '        if (match.index > last) parts.push.apply(parts, renderParagraphs("p" + seq, text.slice(last, match.index)))',
  '        var info = match[1].trim().split(/\\s+/)',
  '        var rendered = stubRenderCode === null ? null : stubRenderCode({',
  '          lang: info[0] === "" ? "text" : info[0],',
  '          meta: info.slice(1).join(" "),',
  '          code: match[2],',
  '          streaming: false,',
  '        })',
  '        parts.push(React.createElement("div", { key: "f" + seq }, rendered))',
  '        last = fenceRe.lastIndex',
  '        seq += 1',
  '      }',
  '      if (last < text.length) parts.push.apply(parts, renderParagraphs("p-end", text.slice(last)))',
  '      return React.createElement("div", { "data-stub-markdown": "true" }, parts)',
  '    }),',
  '    MarkdownDelegateProvider: function (props) {',
  '      stubRenderCode = props.renderCode',
  '      return React.createElement("div", { "data-stub-delegate": "true" }, props.children)',
  '    },',
  '    FenceCodeBlock: function (props) { return React.createElement("pre", { "data-stub-fence": props.lang }, String(props.code).slice(0, 30)) },',
  '    FenceMathBlock: function (props) { return React.createElement("div", { "data-stub-math": "true" }, String(props.code).slice(0, 40)) },',
  '  }',
  '  var documentBodyComponent = null',
  '  var documentActionComponent = null',
  '  document.body.setAttribute("data-ds-dark-theme", "")',
  '  var ctx = {',
  '    effect: function (callback) { callback(); return function () {} },',
  '    locale: { register: function () { return function () {} }, bind: function () { return function (key) { return key } } },',
  '    theme: { getTheme: function () { return { active: { colorScheme: "dark" } } } },',
  '    on: function () { return function () {} },',
  '    documentPreviews: { register: function () { return function () {} } },',
  '    slots: {',
  '      inject: function (name, register) { register() },',
  '      register: function (options, component) {',
  '        if (options.name === "sidebar.right.tab.document") documentBodyComponent = component',
  '        if (options.name === "sidebar.right.tab.document.action") documentActionComponent = component',
  '        return function () {}',
  '      },',
  '    },',
  '  }',
  '  var exports = window.__registration.factory(function (spec) {',
  '    if (spec === "react") return React',
  '    if (spec === "@deepseek-ai/dsh-client-ui-primitives") return primitivesStub',
  '    throw new Error("unexpected require " + spec)',
  '  })',
  '  exports.apply(ctx)',
  '  if (documentBodyComponent === null) throw new Error("document body component not captured")',
  '  if (documentActionComponent === null) throw new Error("document action component not captured")',
  '  var t = function (key, params) { return key + (params === undefined ? "" : " " + JSON.stringify(params)) }',
  '  var content = { kind: "text", text: ' + JSON.stringify(demoText) + ', pages: [], eof: true }',
  '  var previewProps = {',
  '    content: content,',
  '    resourceAddress: "dsh-resource://file/demo.md",',
  '    useResource: function () { return { value: { absolutePath: "C:\\\\ws\\\\demo.md" } } },',
  '    sessionId: "s1",',
  '    t: t,',
  '  }',
  '  createRoot(document.getElementById("doc")).render(React.createElement(documentBodyComponent, previewProps))',
  '  createRoot(document.getElementById("doc-actions")).render(React.createElement(documentActionComponent, { content: content, t: t }))',
  '})()',
  '</scr' + 'ipt>',
  '</body></html>',
].join('\n')

const server = createServer((request, response) => {
  if (request.url === '/') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(harnessPage())
  } else if (request.url === '/client.js') {
    response.writeHead(200, { 'content-type': 'text/javascript' })
    response.end(clientJs)
  } else if (request.url === '/react.js') {
    response.writeHead(200, { 'content-type': 'text/javascript' })
    response.end(reactJs)
  } else if (request.url === '/react-dom.js') {
    response.writeHead(200, { 'content-type': 'text/javascript' })
    response.end(reactDomJs)
  } else if (request.url === '/pic.png') {
    response.writeHead(200, { 'content-type': 'image/png' })
    response.end(pngBytes)
  } else {
    response.writeHead(404)
    response.end('not found')
  }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const pageErrors = []
page.on('pageerror', error => pageErrors.push(String(error && error.message ? error.message : error)))
page.on('console', message => {
  if (message.type() === 'error') console.log('[page error]', message.text().slice(0, 200))
})

let failed = 0
const check = (label, ok, detail) => {
  console.log((ok === true ? 'PASS' : 'FAIL') + ' | ' + label + (detail === undefined ? '' : ' | ' + detail))
  if (ok !== true) failed += 1
}

try {
  await page.goto('http://127.0.0.1:' + port + '/')

  // Every demo.md fence family settles into a rendered card. Seven SVG
  // families render (mermaid/echarts/wavedrom/dot/markmap/abc/smiles);
  // math is KaTeX-less stub markup here and plantuml stays source-first.
  // Node-side bounded poll: page.waitForFunction's in-page polling proved
  // unreliable for this page in some environments (predicate true while the
  // waiter never resolves), so the settle check evaluates explicitly.
  const waitForSettled = async (predicate, timeoutMs) => {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      if (await page.evaluate(predicate)) return
      if (Date.now() > deadline) throw new Error('preview did not settle within ' + timeoutMs + 'ms')
      await new Promise(resolve => setTimeout(resolve, 250))
    }
  }
  await waitForSettled(() => {
    const doc = document.getElementById('doc')
    if (doc === null) return false
    return doc.querySelectorAll('.dsh-diagram-view-frame').length >= 9
      && doc.querySelectorAll('svg').length >= 7
      && doc.querySelectorAll('img').length >= 1
      && document.querySelector('.dsh-diagram-view-docexport-button') !== null
  }, 60000)
  const liveStats = await page.evaluate(() => ({
    frames: document.querySelectorAll('.dsh-diagram-view-frame').length,
    svgs: document.querySelectorAll('svg').length,
    images: document.querySelectorAll('img').length,
  }))
  console.log('preview rendered:', JSON.stringify(liveStats))

  // The export bar is live on a settled document.
  const barDisabled = await page.evaluate(() =>
    [...document.querySelectorAll('.dsh-diagram-view-docexport-button')].map(button => button.disabled))
  check('export button live on settled document', barDisabled.join(',') === 'false', JSON.stringify(barDisabled))

  // The dark session's mermaid colors, captured before the export: the
  // export must re-render the diagram light, not ship the dark SVG. The
  // signature reads both spellings — fill: in the SVG's embedded styles,
  // fill=" as presentation attributes.
  const colorSignature = text => [...text.matchAll(/fill\s*[:=]\s*["']?([^;"'}]+)/g)].map(match => match[1])
  const darkFills = await page.evaluate(() => {
    const svg = document.querySelector('.dsh-diagram-view-diagram svg')
    if (svg === null) return []
    return [...svg.outerHTML.matchAll(/fill\s*[:=]\s*["']?([^;"'}]+)/g)].map(match => match[1])
  })
  check('dark mermaid rendered before export', darkFills.length >= 4, 'fills: ' + JSON.stringify(darkFills.slice(0, 6)))

  // Click the real ⤓ HTML button and capture the browser download.
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.locator('.dsh-diagram-view-docexport-button', { hasText: 'HTML' }).click(),
  ])
  const suggested = download.suggestedFilename()
  const exportedPath = path.join(tmpdir(), 'dsh-diagram-view-e2e-export.html')
  await download.saveAs(exportedPath)
  const exported = readFileSync(exportedPath, 'utf8')
  check('download named after the document', suggested === 'demo.html', suggested)
  check('export carries the title', exported.includes('<title>demo</title>'))
  check('export embeds mermaid svg', exported.includes('.dsh-diagram-view-diagram') && /<svg[^>]*viewBox/.test(exported))
  check('export embeds multiple diagram families', (exported.match(/<svg/g) ?? []).length >= 7,
    'svg count: ' + (exported.match(/<svg/g) ?? []).length)
  check('export inlines the same-origin image', exported.includes('src="data:image/png'))
  check('export strips buttons', exported.includes('<button') !== true)
  check('export carries print rules', exported.includes('@media print') && exported.includes('print-color-adjust:exact'))
  check('export harvested plugin layer css', /\.dsh-diagram-view-frame\s*\{/.test(exported))
  check('export carries the export wrapper', exported.includes('dsh-diagram-view-docexport-wrap'))

  // Paper mode: the dark session exports light values everywhere.
  check('base surface resolved light', exported.includes('background:#f4f5f7'))
  check('dark palette value absent', exported.includes('#15171a') !== true)
  check('harvested rules carry light values', /\.dsh-diagram-view-frame\s*\{[^}]*#f4f5f7/.test(exported))
  const firstSvgStart = exported.indexOf('<svg')
  const firstSvg = firstSvgStart === -1 ? '' : exported.slice(firstSvgStart, exported.indexOf('</svg>', firstSvgStart))
  const exportedFills = colorSignature(firstSvg)
  check('mermaid re-rendered light for the snapshot', exportedFills.length >= 4
    && exportedFills.some(fill => darkFills.includes(fill) !== true),
    'fills: ' + JSON.stringify(exportedFills.slice(0, 6)))
  const darkRestored = await page.evaluate(() =>
    document.body.hasAttribute('data-ds-dark-theme') === true
    && window.__DSH_DIAGRAM_VIEW__.exportSchemeStore.get().forced === null)
  check('session theme restored after export', darkRestored)

  // The exported file must render standalone: load it as a fresh page.
  const viewer = await browser.newPage()
  const viewerErrors = []
  viewer.on('pageerror', error => viewerErrors.push(String(error && error.message ? error.message : error)))
  await viewer.goto('file:///' + exportedPath.replaceAll('\\', '/'))
  await viewer.waitForFunction(() => document.querySelectorAll('svg').length >= 7, null, { timeout: 20000 })
  const standalone = await viewer.evaluate(() => ({
    svgs: document.querySelectorAll('svg').length,
    images: document.querySelectorAll('img[src^="data:"]').length,
    buttons: document.querySelectorAll('button').length,
    text: document.body.textContent.includes('能力演示'),
  }))
  check('exported file renders standalone', standalone.svgs >= 7 && standalone.images >= 1 && standalone.text,
    JSON.stringify(standalone))
  check('exported file logs no page errors', viewerErrors.length === 0, viewerErrors.slice(0, 2).join(' | '))
  await viewer.close()

  check('no page errors during the run', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '))
} catch (error) {
  failed += 1
  console.log('FAIL | e2e-export crashed:', String(error && error.stack ? error.stack : error).slice(0, 1500))
} finally {
  await browser.close()
  server.close()
}

console.log(failed === 0 ? 'EXPORT E2E PASSED' : 'EXPORT E2E FAILED (' + failed + ')')
process.exit(failed === 0 ? 0 : 1)