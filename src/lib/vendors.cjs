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

module.exports = {
  loadMermaid, loadEcharts, loadWavedrom, loadJson5, loadViz,
  loadMarkmapLib, loadMarkmapView, loadAbc, loadSmiles, vizFor,
}
