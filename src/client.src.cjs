/**
 * Client half of dsh-diagram-view — bundle entry.
 *
 * The plugin splits by concern:
 *
 *   lib/    React-free layers — constants, i18n dictionaries, lazy vendor
 *           access, markdown rewriting, render/rasterize pipelines, the
 *           window-shared gallery store, styles, and export helpers.
 *   react/  component groups, each an init(deps) closure receiving React
 *           (resolved from the page, never bundled) plus the lib layers:
 *           core hooks/cards, the fence renderers, the full-screen
 *           gallery, and the chat/library/document surfaces.
 *
 * This entry wires the groups inside the module-loader factory and owns
 * apply(ctx) with every slot registration. Nested vendor requires stay
 * lazy (lib/vendors.cjs), so libraries materialize on the first diagram
 * of each kind, not at script evaluation.
 *
 * 1. Language layers in the conversation.chat.markdown.fence Slot: 11
 *    fence families render as diagrams once their document stops
 *    streaming.
 * 2. A session gallery in the style of AionUi's diagram gallery
 *    (Apache-2.0, interaction reimplemented): every rendered diagram
 *    registers into a session-scoped stream, and the ⤢ button on a card
 *    opens a frame-wide overlay (the shell.overlay Slot) that pages
 *    through all of them like a photo album.
 * 3. Theme following: mermaid and echarts re-render per light/dark
 *    scheme; WaveDrom always uses its light skin on a light panel.
 */
const vendors = require('./lib/vendors.cjs')
const constants = require('./lib/constants.cjs')
const i18n = require('./lib/i18n.cjs')
const markdown = require('./lib/markdown.cjs')
const render = require('./lib/render.cjs')
const raster = require('./lib/raster.cjs')
const download = require('./lib/download.cjs')
const exportdoc = require('./lib/exportdoc.cjs')
const store = require('./lib/store.cjs')
const css = require('./lib/css.cjs')

window.__ModuleLoader__.load({
  id: 'dsh-diagram-view',
  factory(loaderRequire) {
    const React = loaderRequire('react')
    const { createElement } = React
    const core = require('./react/core.cjs')({ React, loaderRequire, store, render, raster, i18n })
    const fences = require('./react/fences.cjs')({ React, core, store, render, vendors, markdown, constants, download, i18n })
    const gallery = require('./react/gallery.cjs')({ React, core, store, constants, render, raster, download, i18n })
    const surfaces = require('./react/surfaces.cjs')({ React, core, fences, markdown, store, render, download, exportdoc, i18n })

    const {
      NS, PLUGIN_VERSION,
      MERMAID_LAYER_ID, ECHARTS_LAYER_ID, WAVEDROM_LAYER_ID, CALLOUT_LAYER_ID, MATH_LAYER_ID,
      PLANTUML_LAYER_ID, IMAGE_LAYER_ID, DOT_LAYER_ID, MARKMAP_LAYER_ID, ABC_LAYER_ID, SMILES_LAYER_ID,
      PANEL_ID, OVERLAY_ID, DOCUMENT_MARKDOWN_ID,
    } = constants
    const { DICTIONARIES } = i18n
    const { LAYER_CSS } = css
    const { shared, galleryStore, galleryLog, itemsInDomOrder } = store
    // The document-export pipeline rides the window singleton too: tests
    // and the diagnostics provider reach it across materialized copies.
    if (shared.documentExport === undefined) shared.documentExport = exportdoc
    const { describeError } = render
    const {
      MermaidFenceLayer, EchartsFenceLayer, WavedromFenceLayer, CalloutFenceLayer, MathFenceLayer,
      PlantUmlFenceLayer, GraphvizFenceLayer, MarkmapFenceLayer, AbcFenceLayer, SmilesFenceLayer, ImageFenceLayer,
    } = fences
    const { GalleryOverlay } = gallery
    const { ChatMessageImages, ChatAlertAdaptor, PanelLibraryIcon, DiagramLibraryPanel, MarkdownDiagramBody, DocumentHeaderExport } = surfaces

    return {
      inject: ['slots', 'locale', 'theme', 'documentPreviews'],
      apply(ctx) {
        // One stylesheet for every fence and the gallery, owned by the plugin.
        ctx.effect(() => {
          const element = document.createElement('style')
          element.setAttribute('data-plugin', 'diagram-view')
          element.textContent = LAYER_CSS
          document.head.appendChild(element)
          return () => { element.remove() }
        }, 'diagram-view: layer styles')
        ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), 'diagram-view: dictionaries')
        const boundT = ctx.locale.bind(NS)
        // The export-time scheme override wins while set: a forced scheme
        // re-renders scheme-following fences without touching the theme.
        const schemeSource = {
          getSnapshot: () => shared.exportSchemeStore.get().forced ?? ctx.theme.getTheme().active.colorScheme,
          subscribe: listener => ctx.on('theme/change', listener),
        }
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'mermaid',
          id: MERMAID_LAYER_ID,
          locale: NS,
          inject: () => ({ schemeSource }),
        }, MermaidFenceLayer))
        for (const key of ['echarts', 'echart', 'chart']) {
          ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
            name: 'conversation.chat.markdown.fence',
            key,
            id: ECHARTS_LAYER_ID,
            locale: NS,
            inject: () => ({ schemeSource }),
          }, EchartsFenceLayer))
        }
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'wavedrom',
          id: WAVEDROM_LAYER_ID,
          locale: NS,
        }, WavedromFenceLayer))
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'callout',
          id: CALLOUT_LAYER_ID,
          locale: NS,
        }, CalloutFenceLayer))
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'math',
          id: MATH_LAYER_ID,
          locale: NS,
        }, MathFenceLayer))
        // Generic "diagram" fences read as mermaid in the wild.
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'diagram',
          id: MERMAID_LAYER_ID,
          locale: NS,
          inject: () => ({ schemeSource }),
        }, MermaidFenceLayer))
        // PlantUML: server-rendered UML, also reachable via the uml alias.
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'plantuml',
          id: PLANTUML_LAYER_ID,
          locale: NS,
        }, PlantUmlFenceLayer))
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'uml',
          id: PLANTUML_LAYER_ID,
          locale: NS,
        }, PlantUmlFenceLayer))
        // Deferred network images: placeholder until the user clicks load.
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'dsh-image',
          id: IMAGE_LAYER_ID,
          locale: NS,
        }, ImageFenceLayer))
        // Local text-rendered diagram families: Graphviz DOT (WASM),
        // markmap mind maps, ABC notation, SMILES molecules.
        for (const [key, layer, id, extra] of [
          ['dot', GraphvizFenceLayer, DOT_LAYER_ID],
          ['graphviz', GraphvizFenceLayer, DOT_LAYER_ID],
          ['markmap', MarkmapFenceLayer, MARKMAP_LAYER_ID],
          ['abc', AbcFenceLayer, ABC_LAYER_ID],
          ['smiles', SmilesFenceLayer, SMILES_LAYER_ID, { inject: () => ({ schemeSource }) }],
        ]) {
          ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
            name: 'conversation.chat.markdown.fence',
            key,
            id,
            locale: NS,
            ...extra,
          }, layer))
        }
        // The diagram library: an icon in the sidebar panel list (beside
        // Conversation / Schedules / Plugins) whose central panel browses
        // every registered diagram across sessions.
        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 20,
          label: () => boundT('panel.title'),
        }, PanelLibraryIcon)), 'diagram-view: library panel icon')
        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, DiagramLibraryPanel)), 'diagram-view: library panel')
        // The session's View tab row (Chat | Trajectory | ...): the library
        // joins as a view beside the shipped ones, to the right of Trajectory.
        ctx.effect(() => ctx.slots.inject('conversation.view', () => ctx.slots.register({
          name: 'conversation.view',
          id: PANEL_ID,
          order: 20,
          label: () => boundT('panel.title'),
        }, DiagramLibraryPanel)), 'diagram-view: library view tab')
        // Workspace file preview: a diagram-aware Markdown implementation
        // registered beside the builtin one. Extension priority wins the
        // automatic selection, and the builtin stays selectable in the
        // preview toolbar as the fallback implementation.
        ctx.effect(() => {
          const previews = ctx.documentPreviews
          if (previews === undefined || typeof previews.register !== 'function') return () => {}
          return previews.register({
            id: DOCUMENT_MARKDOWN_ID,
            extensions: ['md', 'markdown'],
            priority: 'extension',
            title: () => boundT('document.markdown'),
            loading: 'text-pages',
            wrap: false,
          })
        }, 'diagram-view: document preview metadata')
        ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register(
          {
            name: 'sidebar.right.tab.document',
            key: DOCUMENT_MARKDOWN_ID,
            locale: NS,
          },
          // The theme source rides a plain prop through this wrapper: a
          // registration-level inject would compete with the slot's own
          // declared hook injection.
          props => createElement(MarkdownDiagramBody, { ...props, schemeSource }),
        )), 'diagram-view: document preview body')
        // The export button rides the host document toolbar: the keyed
        // action slot dispatches by the active renderer's id, so the ⤓
        // HTML control appears in the header row only while this plugin's
        // markdown renderer owns the preview.
        ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document.action', () => ctx.slots.register(
          {
            name: 'sidebar.right.tab.document.action',
            key: DOCUMENT_MARKDOWN_ID,
            locale: NS,
          },
          props => createElement(DocumentHeaderExport, props),
        )), 'diagram-view: document export header action')
        // A read-only diagnostics provider for live inspection through the
        // client Cordis inspect registry: what the platform's module table
        // resolves on this page, and what the document preview captured.
        ctx.effect(() => {
          if (typeof ctx.get !== 'function') return
          const registry = ctx.get('cordisInspect')
          if (registry === undefined || typeof registry.register !== 'function') return
          const probe = spec => {
            try {
              const module = loaderRequire(spec)
              const object = module !== null && typeof module === 'object' ? module : undefined
              return {
                ok: true,
                keys: object === undefined ? [] : Object.keys(object).slice(0, 40),
                markdownText: object === undefined ? undefined : typeof object.MarkdownText,
                markdownDelegateProvider: object === undefined ? undefined : typeof object.MarkdownDelegateProvider,
                fenceCodeBlock: object === undefined ? undefined : typeof object.FenceCodeBlock,
              }
            } catch (error) { return { ok: false, error: describeError(error) } }
          }
          let registered
          try {
            registered = registry.register({
              manifest: {
                id: 'diagram-view-diagnostics',
                description: 'Live diagram-view diagnostics: platform module resolution and document preview state.',
                methods: [{
                  name: 'state',
                  description: 'Captured diagnostics and live module-table probes.',
                  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
                  outputSchema: { description: 'Diagnostics data.' },
                }],
              },
              query: async (method, input, context) => {
                if (method !== 'state') throw new Error('unknown method "' + method + '"')
                const previews = typeof ctx.get === 'function' ? ctx.get('documentPreviews') : undefined
                const gallery = galleryStore.get()
                const galleryRoot = typeof document === 'object' && document !== null
                  ? document.querySelector('.dsh-diagram-view-gallery') : null
                const canvas = galleryRoot === null ? null : galleryRoot.querySelector('.dsh-diagram-view-gallery-canvas')
                const canvasHtml = canvas === null ? '' : canvas.innerHTML
                const stageSvg = canvas === null ? null : canvas.querySelector('svg')
                const stageRect = stageSvg === null ? null : stageSvg.getBoundingClientRect()
                const thumbs = galleryRoot === null ? [] : [...galleryRoot.querySelectorAll('.dsh-diagram-view-gallery-thumb')]
                const stamps = typeof document === 'object' && document !== null
                  ? [...document.querySelectorAll('[data-dsh-diagram-view-diagram]')]
                    .map(node => node.getAttribute('data-dsh-diagram-view-diagram'))
                  : []
                const open = gallery.open
                const sorted = open === null ? [] : itemsInDomOrder(gallery.items
                  .filter(item => item.sessionId === open.sessionId)).map(item => item.id)
                return {
                  domStamps: stamps,
                  sortedItemIds: sorted,
                  pluginVersion: PLUGIN_VERSION,
                  generations: shared.generations.slice(-8),
                  sessionId: context === undefined || context.sessionId === undefined ? null : context.sessionId,
                  reactComponent: typeof React.Component,
                  reactProbe: probe('react'),
                  primitives: {
                    loaded: primitivesModule != null,
                    error: primitivesError === undefined ? null : primitivesError,
                    liveProbe: probe('@deepseek-ai/dsh-client-ui-primitives'),
                  },
                  documentPreviews: previews === undefined ? 'unavailable' : 'available',
                  dom: {
                    overlayOpen: galleryRoot !== null,
                    titleText: galleryRoot === null ? null
                      : (galleryRoot.querySelector('.dsh-diagram-view-gallery-title')?.textContent ?? null),
                    counterText: galleryRoot === null ? null
                      : (galleryRoot.querySelector('.dsh-diagram-view-gallery-counter')?.textContent ?? null),
                    thumbCount: thumbs.length,
                    activeThumbIndex: thumbs.findIndex(thumb => thumb.getAttribute('data-active') === 'true'),
                    canvasSvgCount: canvas === null ? 0 : canvas.querySelectorAll('svg').length,
                    canvasHtmlLength: canvasHtml.length,
                    canvasHasMermaidClass: /flowchart|sequenceDiagram|cluster|edgePath/.test(canvasHtml),
                    stageSvg: stageSvg === null ? null : {
                      widthAttr: stageSvg.getAttribute('width'),
                      heightAttr: stageSvg.getAttribute('height'),
                      viewBoxAttr: stageSvg.getAttribute('viewBox'),
                      renderedWidth: stageRect === null ? null : Math.round(stageRect.width),
                      renderedHeight: stageRect === null ? null : Math.round(stageRect.height),
                    },
                  },
                  gallery: {
                    open: gallery.open,
                    items: gallery.items.map(item => ({
                      id: item.id,
                      title: item.title,
                      kind: item.kind ?? null,
                      stale: item.stale === true,
                      sessionId: item.sessionId,
                      svgLength: typeof item.svg === 'string' ? item.svg.length : 0,
                    })),
                    log: galleryLog.slice(-48),
                  },
                }
              },
            })
          } catch (error) {
            // An older materialized copy of this bundle still holds the
            // provider id; it reads the same window-shared store, so letting
            // it serve is safe.
            if (typeof console !== 'undefined' && typeof console.warn === 'function') {
              console.warn('diagram-view: diagnostics provider already registered:', error)
            }
          }
          return registered
        }, 'diagram-view: diagnostics provider')
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: OVERLAY_ID,
          order: 50,
          locale: NS,
        }, GalleryOverlay))
        // Chat alert adaptor: restyles "> [!NOTE]" blockquotes the host
        // markdown pipeline renders plainly.
        ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'diagram-view.chat-alerts',
          order: 60,
          locale: NS,
        }, ChatAlertAdaptor)), 'diagram-view: chat alert adaptor')
        // Message image groups: render them and register each picture into
        // the gallery so conversations are browsable like diagrams.
        ctx.effect(() => ctx.slots.inject('conversation.chat.message.images', () => ctx.slots.register({
          name: 'conversation.chat.message.images',
          locale: NS,
        }, ChatMessageImages)), 'diagram-view: chat message images')
      },
    }
  },
})
