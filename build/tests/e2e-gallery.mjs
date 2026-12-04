/**
 * End-to-end gallery test in a real Chromium (Playwright): covers what
 * jsdom cannot - smiles-drawer actually drawing SVG, mouse side-button
 * paging through CDP Input events, wheel zoom on a stage with real
 * dimensions, and real keyboard navigation. Mirrors gallery-test.mjs's
 * fake host contract inside the browser page.
 *
 * Run from the repository root:  npm run test:e2e
 * (needs `pnpm exec playwright install chromium` once)
 */
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const clientJs = readFileSync(path.join(root, 'client.js'))
const reactJs = readFileSync(path.resolve(here, '..', 'node_modules', 'react', 'umd', 'react.production.min.js'))
const reactDomJs = readFileSync(path.resolve(here, '..', 'node_modules', 'react-dom', 'umd', 'react-dom.production.min.js'))

/** The in-page host stand-in: mirrors gallery-test.mjs's fakeCtx. */
const harnessPage = () => '<!doctype html>\n' + [
  '<html><head><meta charset="utf-8"><style>body{margin:0;font-family:system-ui}</style></head><body>',
  '<div id="cards"></div><div id="overlay"></div>',
  '<script>window.__ModuleLoader__ = { load: function (r) { window.__registration = r } }</scr' + 'ipt>',
  '<script src="/react.js"></scr' + 'ipt>',
  '<script src="/react-dom.js"></scr' + 'ipt>',
  '<script src="/client.js"></scr' + 'ipt>',
  '<script>',
  '(function () {',
  "  'use strict'",
  '  var React = window.React',
  '  var createRoot = window.ReactDOM.createRoot',
  '  var primitivesStub = {',
  '    MarkdownText: React.memo(function () { return React.createElement("div", null, "") }),',
  '    MarkdownDelegateProvider: function (props) { return React.createElement("div", null, props.children) },',
  '    FenceCodeBlock: function (props) { return React.createElement("pre", null, String(props.code).slice(0, 30)) },',
  '  }',
  '  var fenceComponents = new Map()',
  '  var overlayComponent = null',
  '  var ctx = {',
  '    effect: function (callback) { callback(); return function () {} },',
  '    locale: { register: function () { return function () {} }, bind: function () { return function (key) { return key } } },',
  '    theme: { getTheme: function () { return { active: { colorScheme: "light" } } } },',
  '    on: function () { return function () {} },',
  '    documentPreviews: { register: function () { return function () {} } },',
  '    slots: {',
  '      inject: function (name, register) { register() },',
  '      register: function (options, component) {',
  '        if (options.name === "conversation.chat.markdown.fence") fenceComponents.set(options.key, component)',
  '        if (options.name === "shell.overlay" && options.id === "diagram-view.gallery") overlayComponent = component',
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
  '  var children = React.createElement("pre", null, "CODE-BLOCK-FALLBACK")',
  '  var t = function (key, params) { return key + (params === undefined ? "" : " " + JSON.stringify(params)) }',
  '  var chart = function (marker) {',
  '    return JSON.stringify({ title: { text: marker }, xAxis: { type: "category", data: ["a"] }, yAxis: { type: "value" }, series: [{ type: "bar", data: [1] }] })',
  '  }',
  '  var cardsRoot = createRoot(document.getElementById("cards"))',
  '  var overlayRoot = createRoot(document.getElementById("overlay"))',
  '  cardsRoot.render(React.createElement(React.Fragment, null,',
  '    React.createElement(fenceComponents.get("mermaid"), { key: "m", code: "flowchart LR\\n  A[E2E] --> B[Browser]", streaming: false, children: children, sessionId: "s1", t: t }),',
  '    React.createElement(fenceComponents.get("echarts"), { key: "a", code: chart("CHART-A"), streaming: false, children: children, sessionId: "s1", t: t }),',
  '    React.createElement(fenceComponents.get("echarts"), { key: "b", code: chart("CHART-B"), streaming: false, children: children, sessionId: "s1", t: t }),',
  '    React.createElement(fenceComponents.get("echarts"), { key: "c", code: chart("CHART-C"), streaming: false, children: children, sessionId: "s1", t: t }),',
  '    React.createElement(fenceComponents.get("smiles"), { key: "s", code: "CC(=O)Oc1ccccc1C(=O)O", streaming: false, children: children, sessionId: "s1", t: t })',
  '  ))',
  '  overlayRoot.render(React.createElement(overlayComponent, { t: t }))',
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
  } else {
    response.writeHead(404)
    response.end('not found')
  }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const pageErrors = []
page.on('pageerror', error => pageErrors.push(String(error && error.message ? error.message : error)))
page.on('console', message => {
  if (message.type() === 'error' || message.type() === 'warning') console.log('[page ' + message.type() + ']', message.text().slice(0, 200))
})

let failed = 0
const check = (label, ok, detail) => {
  console.log((ok === true ? 'PASS' : 'FAIL') + ' | ' + label + (detail === undefined ? '' : ' | ' + detail))
  if (ok !== true) failed += 1
}

try {
  await page.goto('http://127.0.0.1:' + port + '/')

  // Wait for every card family to actually render in the real browser.
  await page.waitForFunction(() => {
    const cards = document.getElementById('cards')
    if (cards === null) return false
    return cards.querySelectorAll('.dsh-diagram-view-frame').length === 5
      && cards.querySelectorAll('.dsh-diagram-view-smiles svg').length >= 1
      && cards.querySelectorAll('.dsh-diagram-view-echarts svg').length >= 3
      && cards.querySelectorAll('.dsh-diagram-view-diagram svg').length >= 1
  }, null, { timeout: 45000 })
  console.log('cards rendered: 5 frames, smiles/echarts/mermaid SVGs present')

  // smiles-drawer cannot draw in jsdom (no canvas/DOM drawing API); here it
  // must produce real <path> elements for the aspirin molecule.
  const smilesStats = await page.evaluate(() => {
    const svg = document.querySelector('#cards .dsh-diagram-view-smiles svg')
    if (svg === null) return { total: 0 }
    const counts = {}
    for (const child of svg.querySelectorAll('*')) {
      counts[child.tagName] = (counts[child.tagName] ?? 0) + 1
    }
    return { total: svg.querySelectorAll('*').length, counts }
  })
  // SvgDrawer draws molecules with line/circle primitives (and text atoms),
  // not <path> elements; aspirin yields a dozen-plus strokes.
  const smilesDrawn = smilesStats.counts !== undefined
    && ((smilesStats.counts.path ?? 0) + (smilesStats.counts.line ?? 0) + (smilesStats.counts.circle ?? 0)) >= 10
  check('smiles draws a real molecule (jsdom cannot)', smilesDrawn,
    'elements: ' + JSON.stringify(smilesStats.counts ?? {}))

  const title = () => page.evaluate(() =>
    document.querySelector('#overlay .dsh-diagram-view-gallery-title')?.textContent ?? '(none)')
  const overlayOpen = () => page.evaluate(() =>
    document.querySelector('#overlay .dsh-diagram-view-gallery') !== null)
  const canvasScale = () => page.evaluate(() => {
    const canvas = document.querySelector('#overlay .dsh-diagram-view-gallery-canvas')
    if (canvas === null) return -1
    const match = /scale\(([\d.]+)\)/.exec(canvas.style.transform)
    return match === null ? -1 : Number(match[1])
  })

  // Open the third card (CHART-B: mermaid, A, B, C, smiles).
  const openButtons = page.locator('#cards button[aria-label="gallery.open"]')
  check('five card open buttons', (await openButtons.count()) === 5)
  await openButtons.nth(2).click()
  await page.waitForFunction(() =>
    (document.querySelector('#overlay .dsh-diagram-view-gallery-title')?.textContent ?? '') === 'CHART-B')
  check('clicking the card opens the gallery on CHART-B', true, 'title: ' + await title())

  // Real keyboard navigation.
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() =>
    (document.querySelector('#overlay .dsh-diagram-view-gallery-title')?.textContent ?? '') === 'CHART-C')
  check('ArrowRight pages to CHART-C', true, 'title: ' + await title())
  await page.keyboard.press('ArrowLeft')
  await page.waitForFunction(() =>
    (document.querySelector('#overlay .dsh-diagram-view-gallery-title')?.textContent ?? '') === 'CHART-B')
  check('ArrowLeft pages back to CHART-B', true, 'title: ' + await title())

  // Mouse side buttons (back/forward) page the gallery - CDP input events,
  // the same hardware path a real mouse takes.
  const cdp = await page.context().newCDPSession(page)
  const sideButton = async button => {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', button, x: 640, y: 400, clicks: 1 })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button, x: 640, y: 400, clicks: 1 })
  }
  await sideButton('forward')
  await page.waitForFunction(() =>
    (document.querySelector('#overlay .dsh-diagram-view-gallery-title')?.textContent ?? '') === 'CHART-C')
  check('mouse forward side-button pages to CHART-C', true, 'title: ' + await title())
  await sideButton('back')
  await page.waitForFunction(() =>
    (document.querySelector('#overlay .dsh-diagram-view-gallery-title')?.textContent ?? '') === 'CHART-B')
  check('mouse back side-button pages to CHART-B', true, 'title: ' + await title())

  // Wheel zoom on a stage with real dimensions: the transform's scale must
  // actually grow (jsdom stages measure 0x0, so it can never move there).
  const scaleBefore = await canvasScale()
  await page.mouse.move(640, 400)
  await page.mouse.wheel(0, -600)
  await page.waitForTimeout(300)
  const scaleAfter = await canvasScale()
  check('wheel zoom grows the stage scale', scaleAfter > scaleBefore && scaleBefore > 0,
    'scale ' + scaleBefore.toFixed(3) + ' -> ' + scaleAfter.toFixed(3))

  // Esc closes the overlay.
  await page.keyboard.press('Escape')
  await page.waitForFunction(() =>
    document.querySelector('#overlay .dsh-diagram-view-gallery') === null)
  check('Escape closes the gallery', (await overlayOpen()) === false)

  check('no page errors during the run', pageErrors.length === 0, pageErrors.slice(0, 3).join(' ~ '))
} catch (error) {
  failed += 1
  console.error('E2E run threw:', error && error.stack ? error.stack : error)
  try {
    const dump = await page.evaluate(() => ({
      registration: window.__registration !== undefined,
      react: window.React !== undefined,
      reactDom: window.ReactDOM !== undefined,
      cardsChildren: (document.getElementById('cards')?.children.length ?? -1),
      frames: document.querySelectorAll('#cards .dsh-diagram-view-frame').length,
      smilesSvg: document.querySelectorAll('#cards .dsh-diagram-view-smiles svg').length,
      echartsSvg: document.querySelectorAll('#cards .dsh-diagram-view-echarts svg').length,
      mermaidSvg: document.querySelectorAll('#cards .dsh-diagram-view-diagram svg').length,
      bodyStart: document.body.innerHTML.slice(0, 400),
      smilesCard: [...document.querySelectorAll('#cards > div')].map(div => div.className).join(','),
      lastCardHtml: (document.querySelectorAll('#cards > div')[4]?.innerHTML ?? '').slice(0, 400),
    }))
    console.error('page diagnostics:', JSON.stringify(dump, null, 2))
    console.error('page errors so far:', pageErrors.join(' ~ ').slice(0, 600) || '(none)')
  } catch { /* browser may be gone */ }
} finally {
  await browser.close()
  server.close()
}

console.log(failed === 0 ? 'E2E GALLERY TEST DONE - ALL PASS' : 'E2E GALLERY TEST FAILED (' + failed + ')')
process.exit(failed === 0 ? 0 : 1)
