/**
 * Smoke test: materialize the built client bundle and run its plugin `apply`
 * in a sandboxed browser-like environment, verifying both slot registrations
 * happen without throwing. Mermaid itself stays lazy and is never touched.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import vm from 'node:vm'

const here = path.dirname(fileURLToPath(import.meta.url))
const bundle = readFileSync(path.resolve(here, '..', '..', 'client.js'), 'utf8')

let registration = null
const sandbox = {
  console,
  window: {
    __ModuleLoader__: {
      load(entry) { registration = entry },
    },
  },
  document: {
    createElement: () => ({ setAttribute() {}, textContent: '', remove() {} }),
    head: { appendChild() {} },
    getElementById: () => null,
    querySelectorAll: () => [],
    body: { style: {} },
  },
  navigator: {},
  setTimeout: () => 0,
  clearTimeout: () => {},
  URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
  Blob: class {},
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(bundle, sandbox, { filename: 'client.js' })

if (registration === null) throw new Error('bundle did not register a factory')
console.log('factory registered for:', registration.id)

const ReactStub = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {},
  useRef: () => ({ current: null }),
  useMemo: factory => factory(),
  Component: class StubComponent { constructor(props) { this.props = props } },
}
const exports = registration.factory(spec => {
  if (spec === 'react') return ReactStub
  throw new Error('unexpected module request: ' + spec)
})
console.log('factory materialized; inject:', exports.inject)

const registrations = []
const documentDefinitions = []
const effects = []
const fakeCtx = {
  effect: (callback, label) => { effects.push(label ?? 'unnamed'); const dispose = callback(); return () => { if (typeof dispose === 'function') dispose() } },
  locale: {
    register: (ns, dicts) => { console.log('locale registered:', ns, Object.keys(dicts).join(',')); return () => {} },
    bind: ns => key => ns + '.' + key,
  },
  theme: { getTheme: () => ({ active: { colorScheme: 'light' } }) },
  on: (name, listener) => { console.log('event subscribed:', name); listener; return () => {} },
  documentPreviews: { register: definition => { documentDefinitions.push(definition); return () => {} } },
  slots: {
    inject: (ownerKey, callback) => { callback() },
    register: (options, component) => { registrations.push({ slot: options.name, id: options.id, key: options.key, order: options.order, isComponent: typeof component === 'function' }) },
  },
}
exports.apply(fakeCtx)

console.log('effects:', effects.join(' | '))
console.log('document preview definitions:', documentDefinitions.map(d => d.id + ' (' + d.priority + ')').join(', '))
console.log('slot registrations:')
for (const reg of registrations) console.log(' ', JSON.stringify(reg))
if (registrations.length !== 24) throw new Error('expected 24 slot registrations, got ' + registrations.length)
const fenceMermaid = registrations.find(reg => reg.slot === 'conversation.chat.markdown.fence' && reg.key === 'mermaid')
const documentAction = registrations.find(reg => reg.slot === 'sidebar.right.tab.document.action' && reg.key === 'dsh-diagram-view/document/markdown')
if (documentAction === undefined) throw new Error('the document export action should register under the markdown renderer key')
const fenceEcharts = registrations.find(reg => reg.slot === 'conversation.chat.markdown.fence' && reg.key === 'echarts')
const fenceEchart = registrations.find(reg => reg.slot === 'conversation.chat.markdown.fence' && reg.key === 'echart')
const fenceChart = registrations.find(reg => reg.slot === 'conversation.chat.markdown.fence' && reg.key === 'chart')
const fenceWavedrom = registrations.find(reg => reg.slot === 'conversation.chat.markdown.fence' && reg.key === 'wavedrom')
const fenceCallout = registrations.find(reg => reg.slot === 'conversation.chat.markdown.fence' && reg.key === 'callout')
const fenceMath = registrations.find(reg => reg.slot === 'conversation.chat.markdown.fence' && reg.key === 'math')
const documentBody = registrations.find(reg => reg.slot === 'sidebar.right.tab.document')
const overlay = registrations.find(reg => reg.slot === 'shell.overlay')
const panelIcon = registrations.find(reg => reg.slot === 'sidebar.panellist')
const mainPanel = registrations.find(reg => reg.slot === 'main')
for (const [name, reg] of Object.entries({ fenceMermaid, fenceEcharts, fenceEchart, fenceChart, fenceWavedrom, fenceCallout, fenceMath, documentBody, overlay, panelIcon, mainPanel })) {
  if (reg === undefined) throw new Error('missing registration: ' + name)
  if (reg.isComponent !== true) throw new Error('component is not a function: ' + name)
}
if (fenceMermaid.id !== 'dsh-diagram-view/fence/mermaid') throw new Error('mermaid layer id wrong')
if (fenceEcharts.id !== 'dsh-diagram-view/fence/echarts') throw new Error('echarts layer id wrong')
if (fenceWavedrom.id !== 'dsh-diagram-view/fence/wavedrom') throw new Error('wavedrom layer id wrong')
if (fenceCallout.id !== 'dsh-diagram-view/fence/callout') throw new Error('callout layer id wrong')
if (fenceMath.id !== 'dsh-diagram-view/fence/math') throw new Error('math layer id wrong')
if (documentBody.key !== 'dsh-diagram-view/document/markdown') throw new Error('document body key wrong')
if (overlay.id !== 'diagram-view.gallery') throw new Error('overlay registration wrong')
if (panelIcon.id !== 'diagrams' || panelIcon.order !== 20) throw new Error('panel icon registration wrong')
if (mainPanel.key !== 'diagrams') throw new Error('main panel registration wrong')
const fenceDiagram = registrations.find(reg => reg.slot === 'conversation.chat.markdown.fence' && reg.key === 'diagram')
const fencePlantuml = registrations.find(reg => reg.slot === 'conversation.chat.markdown.fence' && (reg.key === 'plantuml' || reg.key === 'uml'))
if (fenceDiagram === undefined || fencePlantuml === undefined) throw new Error('diagram/plantuml fence registrations missing')
const alertAdaptor = registrations.find(reg => reg.slot === 'shell.overlay' && reg.id === 'diagram-view.chat-alerts')
if (alertAdaptor === undefined || alertAdaptor.order !== 60) throw new Error('chat alert adaptor registration missing')
const fenceImage = registrations.find(reg => reg.slot === 'conversation.chat.markdown.fence' && reg.key === 'dsh-image')
if (fenceImage === undefined) throw new Error('dsh-image fence registration missing')
const libraryView = registrations.find(reg => reg.slot === 'conversation.view')
if (libraryView === undefined || libraryView.id !== 'diagrams' || libraryView.order !== 20) throw new Error('library view tab registration missing')
for (const key of ['dot', 'graphviz', 'markmap', 'abc', 'smiles']) {
  if (!registrations.some(reg => reg.slot === 'conversation.chat.markdown.fence' && reg.key === key)) {
    throw new Error('fence key ' + key + ' missing')
  }
}
if (!registrations.some(reg => reg.slot === 'conversation.chat.message.images')) {
  throw new Error('message images registration missing')
}
if (documentDefinitions.length !== 1) throw new Error('expected 1 document preview definition, got ' + documentDefinitions.length)
if (documentDefinitions[0].priority !== 'extension') throw new Error('document preview priority wrong')
console.log('SMOKE TEST PASSED')
