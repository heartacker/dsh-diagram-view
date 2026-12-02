/**
 * Gallery interaction test: click-open correctness and arrow navigation.
 * Mounts three echarts fences plus the gallery overlay, clicks each card's
 * open button, and follows the keyboard navigation, asserting which chart
 * the stage actually shows.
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

if (registrations.length !== 1) throw new Error('expected 1 bundle registration')
const React = (await import('react')).default
const { createRoot } = await import('react-dom/client')

const primitivesStub = {
  MarkdownText: React.memo(({ text }) => React.createElement('div', { 'data-stub-markdown': 'true' }, text.slice(0, 60))),
  MarkdownDelegateProvider: ({ children }) => React.createElement('div', { 'data-stub-delegate': 'true' }, children),
  FenceCodeBlock: ({ lang, code }) => React.createElement('pre', { 'data-stub-fence': lang }, code.slice(0, 30)),
}

const exports = registrations[0].factory(spec => {
  if (spec === 'react') return React
  if (spec === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
  throw new Error('unexpected require "' + spec + '"')
})

const fenceComponents = new Map()
let overlayComponent = null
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
      return () => {}
    },
  },
}
exports.apply(ctx)
if (overlayComponent === null) throw new Error('overlay component not captured')

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const children = React.createElement('pre', null, 'CODE-BLOCK-FALLBACK')
const t = (key, params) => key + (params === undefined ? '' : ' ' + JSON.stringify(params))

const chart = marker => JSON.stringify({
  title: { text: marker },
  xAxis: { type: 'category', data: ['a'] },
  yAxis: { type: 'value' },
  series: [{ type: 'bar', data: [1] }],
})

const cardsHost = window.document.createElement('div')
window.document.body.appendChild(cardsHost)
const cardsRoot = createRoot(cardsHost)
const overlayHost = window.document.createElement('div')
window.document.body.appendChild(overlayHost)
const overlayRoot = createRoot(overlayHost)

const Echarts = fenceComponents.get('echarts')
cardsRoot.render(React.createElement(React.Fragment, null,
  React.createElement(Echarts, { key: 'a', code: chart('CHART-A'), streaming: false, children, sessionId: 's1', t }),
  React.createElement(Echarts, { key: 'b', code: chart('CHART-B'), streaming: false, children, sessionId: 's1', t }),
  React.createElement(Echarts, { key: 'c', code: chart('CHART-C'), streaming: false, children, sessionId: 's1', t }),
))
overlayRoot.render(React.createElement(overlayComponent, { t }))
await wait(2500)

const stageMarker = () => {
  const canvas = overlayHost.querySelector('.dsh-diagram-view-gallery-canvas')
  if (canvas === null) return '(overlay not open)'
  const html = canvas.innerHTML
  return ['CHART-A', 'CHART-B', 'CHART-C'].filter(marker => html.includes(marker)).join('+') || '(no marker)'
}
const titleText = () => overlayHost.querySelector('.dsh-diagram-view-gallery-title')?.textContent ?? '(none)'

const openButtons = [...cardsHost.querySelectorAll('button[aria-label="gallery.open"]')]
console.log('open buttons found:', openButtons.length)

const press = async key => {
  const root = overlayHost.querySelector('.dsh-diagram-view-gallery')
  if (root === null) { console.log('press ' + key + ': overlay not open'); return }
  root.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  await wait(150)
}

// Open the SECOND card (CHART-B).
openButtons[1]?.click()
await wait(200)
console.log('after opening card B  -> stage:', stageMarker(), '| title:', titleText())

// Toolbar: copy-image button, export menu (opens with four formats), batch
// downloads and the album export are all present.
{
  const overlay = overlayHost.querySelector('.dsh-diagram-view-gallery')
  const copyImage = overlay !== null ? overlay.querySelector('button[aria-label="gallery.copyImage"]') : null
  const downloadAll = overlay !== null ? overlay.querySelector('button[aria-label="gallery.downloadAll"]') : null
  const album = overlay !== null ? overlay.querySelector('button[aria-label="gallery.exportAlbum"]') : null
  console.log('toolbar buttons:', copyImage !== null, downloadAll !== null, album !== null)
  if (copyImage === null || downloadAll === null || album === null) throw new Error('toolbar buttons missing')
  const exportButton = overlay.querySelector('button[aria-label="gallery.export.menu"]')
  if (exportButton === null) throw new Error('export menu button missing')
  exportButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  await wait(150)
  const overlayAfter = overlayHost.querySelector('.dsh-diagram-view-gallery')
  const items = [...(overlayAfter !== null ? overlayAfter.querySelectorAll('.dsh-diagram-view-gallery-export-menu button') : [])]
  console.log('export menu items:', items.length)
  if (items.length !== 4) throw new Error('export menu should offer four formats')
  window.document.body.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }))
  await wait(150)
  const closed = overlayHost.querySelectorAll('.dsh-diagram-view-gallery-export-menu').length
  console.log('export menu closed on outside mousedown:', closed === 0)
}

// Keyboard: WASD pans, ArrowUp zooms, Ctrl+D toggles the export menu,
// Alt+C runs the source copy path.
{
  const root = overlayHost.querySelector('.dsh-diagram-view-gallery')
  if (root === null) throw new Error('overlay closed before keyboard test')
  const fire = (key, mods) => root.dispatchEvent(new window.KeyboardEvent('keydown', {
    key, bubbles: true, cancelable: true, code: 'Key' + key.toUpperCase(), ...(mods ?? {}),
  }))
  const transform = () => {
    const canvas = overlayHost.querySelector('.dsh-diagram-view-gallery-canvas')
    return canvas !== null ? canvas.style.transform : ''
  }
  const panBefore = transform()
  fire('d')
  await wait(120)
  console.log('WASD pans the picture:', transform() !== panBefore)
  // jsdom stages measure 0x0, so base fit scale is 0 and the transform
  // string cannot show zoom changes; observe the zoomOut button instead -
  // it disables exactly at the clamp floor the ArrowDown presses hit.
  const zoomOut = () => overlayHost.querySelector('button[aria-label="gallery.zoomOut"]')
  fire('ArrowDown'); await wait(100)
  fire('ArrowDown'); await wait(100)
  fire('ArrowDown'); await wait(100)
  fire('ArrowDown'); await wait(150)
  const atFloor = zoomOut() !== null && zoomOut().disabled === true
  fire('ArrowUp'); await wait(150)
  const offFloor = zoomOut() !== null && zoomOut().disabled === false
  console.log('ArrowDown zooms to clamp floor:', atFloor, '| ArrowUp zooms back:', offFloor)
  if (atFloor !== true || offFloor !== true) throw new Error('arrow zoom keys should drive the zoom')
  fire('d', { ctrlKey: true })
  await wait(120)
  const open = overlayHost.querySelectorAll('.dsh-diagram-view-gallery-export-menu').length
  console.log('Ctrl+D opens the export menu:', open === 1)
  fire('c', { altKey: true })
  await wait(120)
  console.log('Alt+C handled:', overlayHost.querySelector('.dsh-diagram-view-gallery') !== null)
}

// Touch swipe paging: a fitting diagram tracks the gesture and flips on lift.
{
  const stage = overlayHost.querySelector('.dsh-diagram-view-gallery-stage')
  if (stage === null) throw new Error('stage not found for swipe test')
  const pointer = (type, x, y) => {
    const event = new window.Event(type, { bubbles: true, cancelable: true })
    event.pointerId = 7
    event.pointerType = 'touch'
    event.button = 0
    event.clientX = x
    event.clientY = y
    return event
  }
  const before = titleText()
  stage.dispatchEvent(pointer('pointerdown', 300, 200))
  stage.dispatchEvent(pointer('pointermove', 180, 205))
  stage.dispatchEvent(pointer('pointerup', 120, 208))
  await wait(250)
  console.log('after touch swipe left -> title:', titleText(), '(was:', before + ')')
  if (titleText() !== 'CHART-C') throw new Error('a left swipe should page to the next diagram')
  stage.dispatchEvent(pointer('pointerdown', 120, 200))
  stage.dispatchEvent(pointer('pointerup', 320, 202))
  await wait(250)
  console.log('after touch swipe right -> title:', titleText())
  if (titleText() !== 'CHART-B') throw new Error('a right swipe should page back')
}

await press('ArrowRight')
console.log('after ArrowRight      -> stage:', stageMarker(), '| title:', titleText())
await press('ArrowRight')
console.log('after ArrowRight      -> stage:', stageMarker(), '| title:', titleText())
await press('ArrowLeft')
console.log('after ArrowLeft       -> stage:', stageMarker(), '| title:', titleText())

// Reopen the FIRST card.
openButtons[0]?.click()
await wait(200)
console.log('after opening card A  -> stage:', stageMarker(), '| title:', titleText())

// Reopen the THIRD card.
openButtons[2]?.click()
await wait(200)
console.log('after opening card C  -> stage:', stageMarker(), '| title:', titleText())

const thumbs = [...overlayHost.querySelectorAll('.dsh-diagram-view-gallery-thumb')]
console.log('thumbnails:', thumbs.length,
  '| active thumb index:', thumbs.findIndex(thumb => thumb.getAttribute('data-active') === 'true'))

console.log('GALLERY TEST DONE')
