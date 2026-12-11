/**
 * Export test for the built client bundle: materialize the factory, then
 * exercise the document-export pipeline exposed on the window singleton —
 * filename stems, var() resolution, CSS harvesting, and the standalone
 * HTML snapshot (sanitized clone, inlined images, carried ancestor
 * classes, print rules for downstream PDF conversion).
 */
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

const dom = new JSDOM([
  '<!doctype html><html><head>',
  '<style id="probe">',
  ':root{--tone:chartreuse}',
  '.dsh-export-keep{color:var(--tone)}',
  '.dsh-export-drop{color:red}',
  '@media print{.dsh-export-keep{color:blue}}',
  '@keyframes spin{from{transform:rotate(0)}to{transform:rotate(1turn)}}',
  'body{--paper:#fafafa}',
  'body[data-ds-dark-theme]{--paper:#141414}',
  '.dsh-export-paper{background:var(--paper)}',
  'body[data-ds-dark-theme] .dsh-export-paper{outline:1px solid red}',
  '</style>',
  '</head><body>',
  '<div id="pane" class="theme-dark"><div id="inner">',
  '<div id="root">',
  '<p class="dsh-export-keep">kept</p>',
  '<p class="dsh-export-paper">paper</p>',
  '<button type="button">dead chrome</button>',
  '<svg width="300" height="120"><rect width="10" height="10"/></svg>',
  '<img alt="pic" src="data:image/png;base64,AAAA">',
  '</div>',
  '</div></div>',
  '</body></html>',
].join(''), {
  pretendToBeVisual: true,
  url: 'https://localhost/',
})
const { window } = dom
window.ResizeObserver = window.ResizeObserver ?? class { observe() {} unobserve() {} disconnect() {} }
window.matchMedia = window.matchMedia ?? (query => ({
  matches: false, media: query,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
}))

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
new Function(source)()

if (registrations.length !== 1) throw new Error('expected 1 bundle registration, got ' + registrations.length)

const React = (await import('react')).default
const primitivesStub = {
  MarkdownText: React.memo(() => null),
  MarkdownDelegateProvider: ({ children }) => children,
  FenceCodeBlock: () => null,
  FenceMathBlock: () => null,
}
const exports = registrations[0].factory(spec => {
  if (spec === 'react') return React
  if (spec === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
  throw new Error('unexpected require "' + spec + '"')
})
const ctx = {
  effect: callback => { callback(); return () => {} },
  locale: { register: () => () => {}, bind: () => key => key },
  theme: { getTheme: () => ({ active: { colorScheme: 'light' } }) },
  on: () => () => {},
  documentPreviews: { register: () => () => {} },
  slots: { inject: (name, register) => { register() }, register: () => () => {} },
}
exports.apply(ctx)

const documentExport = window.__DSH_DIAGRAM_VIEW__.documentExport
if (documentExport === undefined) throw new Error('documentExport not exposed on the window singleton')

const check = (label, condition) => {
  console.log((condition === true ? 'ok  ' : 'FAIL') + ' ' + label)
  if (condition !== true) throw new Error('export test failed: ' + label)
}

// --- filename stems -------------------------------------------------------
check('stem from absolute path', documentExport.documentStemFor('C:\\ws\\my demo File.md') === 'my-demo-File')
check('stem from posix path', documentExport.documentStemFor('/home/u/README.markdown') === 'README')
check('stem fallback', documentExport.documentStemFor(undefined) === 'document')
check('stem of bare name', documentExport.documentStemFor('notes.md') === 'notes')

// --- var() resolution -----------------------------------------------------
document.documentElement.style.setProperty('--tone2', 'seagreen')
document.documentElement.style.setProperty('--tone', 'chartreuse')
const chain = [document.documentElement]
const resolved = documentExport.resolveCssVars('color:var(--tone2);padding:var(--missing, 4px);border:var(--absent)', chain, new Map())
check('var resolved from chain', resolved.includes('seagreen'))
check('var fallback used', resolved.includes('4px'))
check('unknown var kept verbatim', resolved.includes('var(--absent)'))

// --- the standalone snapshot ----------------------------------------------
const root = window.document.getElementById('root')
const textarea = window.document.createElement('textarea')
textarea.className = 'dsh-diagram-view-source-edit'
textarea.value = 'draft source text'
root.appendChild(textarea)

const html = await documentExport.buildStandaloneHtml(root, { title: 'demo doc', lang: 'zh' })
check('doctype and title', html.startsWith('<!doctype html>') && html.includes('<title>demo doc</title>'))
check('lang attribute', html.includes('<html lang="zh"'))
check('kept rule harvested', html.includes('.dsh-export-keep'))
check('dropped rule absent', html.includes('dsh-export-drop') !== true)
check('var resolved inside rule', /\.dsh-export-keep\s*\{[^}]*chartreuse/.test(html))
check('media wrapper preserved', /@media print\s*\{[^}]*\.dsh-export-keep/.test(html))
check('keyframes dropped', html.includes('@keyframes') !== true && html.includes('spin') !== true)
check('buttons stripped', html.includes('<button') !== true)
check('textarea re-serialized with its text', html.includes('draft source text') && html.includes('dsh-diagram-view-source-edit'))
check('svg gained scaling viewBox', html.includes('viewBox="0 0 300 120"') && /max-width:100%;height:auto/.test(html))
check('data url image untouched', html.includes('src="data:image/png;base64,AAAA"'))
check('ancestor classes carried', html.includes('dsh-diagram-view-docexport-wrap theme-dark'))
check('export wrapper present', html.includes('class="dsh-diagram-view-docexport-wrap theme-dark"'))
check('print base rules present', html.includes('@page{margin:12mm}') && html.includes('print-color-adjust:exact'))
check('no fetch needed for data images', html.includes('blob:') !== true)

// The sanitized clone must not touch the live DOM: the button, textarea
// and svg attributes all survive in the page.
check('live DOM untouched', window.document.querySelector('#root button') !== null
  && window.document.querySelector('#root textarea') !== null
  && window.document.querySelector('#root svg').getAttribute('viewBox') === null)

// --- dark session exports light paper --------------------------------------
// With the host dark attribute on the body, the harvest lifts it for the
// synchronous pass: vars resolve the light palette, dark-scoped rules drop,
// and the body comes back exactly as it was.
window.document.body.setAttribute('data-ds-dark-theme', '')
const paper = await documentExport.buildStandaloneHtml(root, { title: 'dark session', lang: 'zh' })
check('dark session resolves light var', /\.dsh-export-paper\s*\{[^}]*#fafafa/.test(paper))
check('dark palette value absent', paper.includes('#141414') !== true)
check('dark-scoped rule dropped', paper.includes('outline:1px solid red') !== true)
check('base surface stays light', /background:#(fff|fafafa)/.test(paper))
check('dark attribute restored on the live body', window.document.body.hasAttribute('data-ds-dark-theme') === true)
window.document.body.removeAttribute('data-ds-dark-theme')

// --- the export scheme override --------------------------------------------
const sharedState = window.__DSH_DIAGRAM_VIEW__
check('export scheme store exposed', typeof sharedState.exportSchemeStore?.get === 'function'
  && typeof sharedState.exportSchemeApi?.forceExportScheme === 'function'
  && typeof sharedState.exportSchemeApi?.waitForExportRerender === 'function')
const restoreScheme = sharedState.exportSchemeApi.forceExportScheme('light')
check('forced scheme visible', sharedState.exportSchemeStore.get().forced === 'light')
restoreScheme()
check('forced scheme restored', sharedState.exportSchemeStore.get().forced === null)
await sharedState.exportSchemeApi.waitForExportRerender()
check('rerender wait returns', true)

// The print path needs a real browser (a same-origin iframe that loads,
// paints and prints); it is exercised by manual verification, and its
// jsdom behavior is deliberately not asserted here — the frame's load
// event and print() availability are both platform-dependent.

console.log('EXPORT TEST PASSED')
