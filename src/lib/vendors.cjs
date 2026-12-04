/**
 * Lazy access to the inlined vendor builds (see build/build.mjs aliases).
 * esbuild keeps these arrow-body requires lazy, so each library only
 * materializes when the first diagram of its kind renders.
 */
const loadMermaid = () => require('../vendor.mermaid.cjs')

const loadEcharts = () => require('../vendor.echarts.cjs')
const loadWavedrom = () => require('../vendor.wavedrom.cjs')
const loadJson5 = () => require('../vendor.json5.cjs')
const loadViz = () => require('@viz-js/viz')
const loadMarkmapLib = () => require('markmap-lib')
const loadMarkmapView = () => require('markmap-view')
const loadAbc = () => require('abcjs')
/**
 * smiles-drawer 2.4.2's CJS dist is a browser-global IIFE with no module
 * exports (a packaging bug: only the .mjs build has a real default export),
 * and it assigns its class — statics SvgDrawer/parse/... and all — onto
 * window.SmilesDrawer when a document exists. Read the API back through
 * every plausible shape so a fixed package keeps working too.
 */
const loadSmiles = () => {
  const mod = require('smiles-drawer')
  if (mod !== null && typeof mod === 'object') {
    if (mod.SvgDrawer !== undefined) return mod
    if (mod.default !== null && typeof mod.default === 'object' && mod.default.SvgDrawer !== undefined) return mod.default
  }
  if (typeof window === 'object' && window !== null && window.SmilesDrawer !== undefined) return window.SmilesDrawer
  return mod
}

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

module.exports = {
  loadMermaid, loadEcharts, loadWavedrom, loadJson5, loadViz,
  loadMarkmapLib, loadMarkmapView, loadAbc, loadSmiles, vizFor,
}
