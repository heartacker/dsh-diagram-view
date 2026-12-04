/**
 * Plugin-wide constants: locale namespace and version, slot/layer ids,
 * the PlantUML rendering endpoint, the echarts panel height, and the
 * gallery's zoom/pan arithmetic. Nothing here touches the DOM.
 */
/** Locale namespace owned by this plugin. */
const NS = 'diagram-view'

/** Version reported by the diagnostics provider. */
const PLUGIN_VERSION = '1.16.0'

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

/** Document-preview implementation id shared by metadata and the keyed body. */
const DOCUMENT_MARKDOWN_ID = 'dsh-diagram-view/document/markdown'

/** Card height for echarts containers (AionUi's default). */
const ECHARTS_HEIGHT = 420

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

module.exports = {
  NS, PLUGIN_VERSION,
  MERMAID_LAYER_ID, ECHARTS_LAYER_ID, WAVEDROM_LAYER_ID, CALLOUT_LAYER_ID, MATH_LAYER_ID,
  PLANTUML_LAYER_ID, IMAGE_LAYER_ID, DOT_LAYER_ID, MARKMAP_LAYER_ID, ABC_LAYER_ID, SMILES_LAYER_ID,
  OVERLAY_ID, PANEL_ID, DOCUMENT_MARKDOWN_ID, PLANTUML_BASE, ECHARTS_HEIGHT,
  GALLERY_MIN_SCALE, GALLERY_MAX_SCALE, GALLERY_ZOOM_STEP, GALLERY_PAN_STEP, clampScale, fitScaleFor,
}
