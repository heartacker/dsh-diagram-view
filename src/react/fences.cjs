/**
 * The fence renderers: one React layer per diagram family — mermaid,
 * echarts, wavedrom, callout, math, PlantUML, Graphviz DOT, markmap,
 * ABC, SMILES, and deferred network images — plus FENCE_RENDERERS, the
 * language dispatch table the document preview shares. Streaming fences
 * render the host's plain code block until the document settles.
 */
module.exports = function initFences(deps) {
    const { React, core, store, render, vendors, markdown, constants, download, i18n } = deps
    const { createElement, useEffect, useMemo, useRef, useState } = React
    const {
      useScheme, useDiagramSlot, useGalleryItem, useCopyNote,
      DiagramCard, ErrorCard, diagramDoubleClick, loadPrimitives,
    } = core
    const { seedState, cacheKey, cacheRead, cacheWrite, nextDiagramSeq, galleryActions } = store
    const {
      mermaidFor, mermaidThemeFor, describeError, titleFromCode, titleFromEchartsOption,
      parseEchartsOption, normalizeEchartsOption, echartsSvgForGallery, renderWavedromSvg, withBakedBackdrop,
    } = render
    const { vizFor, loadMarkmapLib, loadMarkmapView, loadAbc, loadSmiles, loadEcharts } = vendors
    const { parseCallout, CALLOUT_ICONS, plantumlEncode64, isTrustedImageUrl } = markdown
    const { PLANTUML_BASE } = constants
    const { escapeHtml } = download
    const { fallbackT } = i18n

    /** Fence-language dispatch for the document preview's markdown delegate. */
    const FENCE_RENDERERS = {
      mermaid: MermaidFenceLayer,
      diagram: MermaidFenceLayer,
      echarts: EchartsFenceLayer,
      echart: EchartsFenceLayer,
      chart: EchartsFenceLayer,
      wavedrom: WavedromFenceLayer,
      callout: CalloutFenceLayer,
      math: MathFenceLayer,
      plantuml: PlantUmlFenceLayer,
      uml: PlantUmlFenceLayer,
      'dsh-image': ImageFenceLayer,
      dot: GraphvizFenceLayer,
      graphviz: GraphvizFenceLayer,
      markmap: MarkmapFenceLayer,
      abc: AbcFenceLayer,
      smiles: SmilesFenceLayer,
    }

    /**
     * One mermaid fence: show the plain code block while the document streams
     * or the first SVG renders, the diagram once ready, and an error note plus
     * the source when mermaid rejects the code. A color-scheme change keeps
     * the last diagram mounted until the re-themed SVG arrives.
     */
    function MermaidFenceLayer({ code, streaming, children, sessionId, t = fallbackT, schemeSource, documentBody }) {
      const scheme = useScheme(schemeSource)
      const [state, setState] = useState(() => seedState(scheme, streaming, code))
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const diagramRef = useRef(null)
      const slot = useDiagramSlot()
      const renderedSvg = state.status === 'ok' ? state.svg : null
      // Hot editing: the source view is a textarea; a debounced draft feeds
      // the render pipeline so the preview follows along without resending.
      const [renderCode, setRenderCode] = useState(code)
      const [draft, setDraft] = useState(null)
      useEffect(() => { setRenderCode(code); setDraft(null) }, [code])
      useEffect(() => {
        if (draft === null) return undefined
        const timer = setTimeout(() => { setRenderCode(draft) }, 600)
        return () => { clearTimeout(timer) }
      }, [draft])

      useEffect(() => {
        if (streaming) {
          setState({ status: 'pending' })
          return undefined
        }
        const key = cacheKey(scheme, renderCode)
        const cached = cacheRead(key)
        if (cached !== undefined) {
          setState({ status: 'ok', svg: cached, code: renderCode })
          return undefined
        }
        // Keep the last-good SVG for this source while another color scheme
        // renders, so a theme switch never flashes the raw source.
        setState(prev => (prev.status === 'ok' && prev.code === renderCode ? prev : { status: 'pending' }))
        let cancelled = false
        const diagramId = 'dsh-diagram-view-' + nextDiagramSeq()
        void (async () => {
          try {
            const { svg, bindFunctions } = await mermaidFor(mermaidThemeFor(scheme)).render(diagramId, renderCode)
            if (cancelled) return
            cacheWrite(key, svg)
            setState(bindFunctions === undefined ? { status: 'ok', svg, code: renderCode } : { status: 'ok', svg, code: renderCode, bindFunctions })
          } catch (error) {
            if (!cancelled) setState({ status: 'error', message: describeError(error), code: renderCode })
          } finally {
            // mermaid leaves its measuring element behind when render throws.
            const orphan = document.getElementById(diagramId)
            if (orphan !== null) orphan.remove()
          }
        })()
        return () => { cancelled = true }
      }, [renderCode, streaming, scheme])

      // Interactive labels (tooltips, task bounds) bind to the inserted nodes.
      useEffect(() => {
        if (state.status !== 'ok' || typeof state.bindFunctions !== 'function' || diagramRef.current === null) return
        state.bindFunctions(diagramRef.current)
      }, [state])

      useGalleryItem(sessionId, slot.id, renderedSvg, renderCode, titleFromCode(renderCode, 'mermaid') ?? t('gallery.kind.mermaid'), 'mermaid')

      const openGallery = () => {
        if (state.status === 'ok' && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'error') {
        // Broken sources stay editable: fix the code here and the debounced
        // re-render picks it up without resending anything.
        return createElement(ErrorCard, { t, text: t('render.failed'), message: state.message },
          createElement('textarea', {
            className: 'dsh-diagram-view-source-edit',
            value: draft ?? renderCode,
            spellCheck: false,
            'aria-label': t('card.source'),
            onChange: event => { setDraft(event.target.value) },
          }))
      }
      if (streaming || state.status === 'pending') return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'mermaid',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(draft ?? renderCode) },
          content: sourceView === true ? createElement('textarea', {
            className: 'dsh-diagram-view-source-edit',
            value: draft ?? renderCode,
            spellCheck: false,
            'aria-label': t('card.source'),
            onChange: event => { setDraft(event.target.value) },
          }) : createElement('div', {
            ref: diagramRef,
            className: 'dsh-diagram-view-diagram',
            role: 'img',
            'aria-label': t('diagram.label'),
            onDoubleClick: diagramDoubleClick(openGallery),
            dangerouslySetInnerHTML: { __html: state.svg },
          }),
        }),
      )
    }

    /**
     * One PlantUML fence: UML sources cannot run in the browser, so the code
     * is deflate-raw compressed with the platform's CompressionStream,
     * encoded in PlantUML's alphabet, and rendered as an <img> from the
     * official rendering server. Missing CompressionStream or a load error
     * falls back to the source block with a note.
     */
    function PlantUmlFenceLayer({ code, streaming, children, sessionId, t = fallbackT }) {
      const [state, setState] = useState({ status: 'pending' })
      // Network rendering is opt-in: show the source until the user asks
      // for the preview, so no request leaves the machine by default.
      const [sourceView, setSourceView] = useState(true)
      const [copyNote, copySource] = useCopyNote()
      const slot = useDiagramSlot()

      useEffect(() => {
        if (streaming === true) {
          setState({ status: 'pending' })
          return undefined
        }
        if (typeof TextEncoder === 'undefined' || typeof CompressionStream === 'undefined') {
          setState({ status: 'failed' })
          return undefined
        }
        let cancelled = false
        setState({ status: 'pending' })
        let stream
        try {
          stream = new Blob([new TextEncoder().encode(code)]).stream()
            .pipeThrough(new CompressionStream('deflate-raw'))
        } catch (error) {
          setState({ status: 'failed' })
          return undefined
        }
        new Response(stream).arrayBuffer().then(buffer => {
          if (cancelled) return
          setState({ status: 'img', src: PLANTUML_BASE + plantumlEncode64(new Uint8Array(buffer)) })
        }, () => { if (!cancelled) setState({ status: 'failed' }) })
        return () => { cancelled = true }
      }, [code, streaming])

      const gallerySvg = state.status === 'img' ? '<img alt="plantuml" loading="lazy" src="' + state.src + '">' : null
      useGalleryItem(sessionId, slot.id, gallerySvg, code, titleFromCode(code, 'plantuml') ?? t('gallery.kind.plantuml'), 'plantuml')

      const openGallery = () => {
        if (state.status === 'img' && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (streaming === true || state.status === 'pending') return children
      if (state.status === 'failed') {
        return createElement(ErrorCard, { t, text: t('plantuml.failed') }, children)
      }
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'plantuml',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('img', {
            className: 'dsh-diagram-view-plantuml',
            src: state.src,
            alt: t('diagram.label'),
            onError: () => { setState({ status: 'failed' }) },
            onDoubleClick: diagramDoubleClick(openGallery),
          }),
        }),
      )
    }

    /**
     * One Graphviz DOT fence: viz.js boots a WASM Graphviz once, then every
     * fence renders synchronously from it. DOT colors are the author's own,
     * so no scheme following; the gallery gets the rendered SVG.
     */
    function GraphvizFenceLayer({ code, streaming, children, sessionId, t = fallbackT }) {
      const [state, setState] = useState({ status: 'pending' })
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const slot = useDiagramSlot()

      useEffect(() => {
        if (streaming === true) {
          setState({ status: 'pending' })
          return undefined
        }
        let cancelled = false
        setState({ status: 'pending' })
        void (async () => {
          try {
            const viz = await vizFor()
            if (cancelled) return
            const svg = viz.renderSVGElement(code)
            setState({ status: 'ok', svg: svg.outerHTML })
          } catch (error) {
            if (!cancelled) setState({ status: 'error', message: describeError(error) })
          }
        })()
        return () => { cancelled = true }
      }, [code, streaming])

      const renderedSvg = state.status === 'ok' ? state.svg : null
      useGalleryItem(sessionId, slot.id, renderedSvg, code, titleFromCode(code, 'dot') ?? t('gallery.kind.dot'), 'dot')

      const openGallery = () => {
        if (state.status === 'ok' && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'error') {
        return createElement(ErrorCard, { t, text: t('dot.renderFailed'), message: state.message }, children)
      }
      if (streaming === true || state.status === 'pending') return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'dot',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('div', {
            className: 'dsh-diagram-view-dot',
            role: 'img',
            'aria-label': t('dot.label'),
            onDoubleClick: diagramDoubleClick(openGallery),
            dangerouslySetInnerHTML: { __html: state.svg },
          }),
        }),
      )
    }

    /**
     * One markmap fence: the code is plain markdown, transformed into a tree
     * and rendered as an interactive mind map (fold, pan, zoom) in a
     * fixed-height container. The gallery receives a settled snapshot.
     */
    function MarkmapFenceLayer({ code, streaming, children, sessionId, t = fallbackT }) {
      const [state, setState] = useState({ status: 'pending' })
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const hostRef = useRef(null)
      const slot = useDiagramSlot()

      useEffect(() => {
        if (streaming === true) {
          setState({ status: 'pending' })
          return undefined
        }
        if (sourceView === true) return undefined
        const host = hostRef.current
        if (host === null) return undefined
        let cancelled = false
        setState({ status: 'pending' })
        void (async () => {
          try {
            const [lib, view] = await Promise.all([loadMarkmapLib(), loadMarkmapView()])
            if (cancelled || hostRef.current !== host) return
            host.replaceChildren()
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
            svg.setAttribute('style', 'width:100%;height:100%')
            host.appendChild(svg)
            const { root } = new lib.Transformer().transform(code)
            view.Markmap.create(svg, { autoFit: true }, root)
            setState({ status: 'ok' })
          } catch (error) {
            if (!cancelled) setState({ status: 'error', message: describeError(error) })
          }
        })()
        return () => { cancelled = true }
      }, [code, streaming, sourceView])

      // Snapshot the d3-built svg once it settles, for the gallery.
      const [snapshot, setSnapshot] = useState(null)
      useEffect(() => {
        if (state.status !== 'ok') return undefined
        const timer = setTimeout(() => {
          const svg = hostRef.current !== null ? hostRef.current.querySelector('svg') : null
          if (svg !== null) setSnapshot(svg.outerHTML)
        }, 350)
        return () => { clearTimeout(timer) }
      }, [state])

      useGalleryItem(sessionId, slot.id, snapshot, code, titleFromCode(code, 'markmap') ?? t('gallery.kind.markmap'), 'markmap')

      const openGallery = () => {
        if (snapshot !== null && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'error') {
        return createElement(ErrorCard, { t, text: t('markmap.renderFailed'), message: state.message }, children)
      }
      if (streaming === true) return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'markmap',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('div', {
            ref: hostRef,
            className: 'dsh-diagram-view-markmap',
            role: 'img',
            'aria-label': t('markmap.label'),
            onDoubleClick: diagramDoubleClick(openGallery),
          }),
        }),
      )
    }

    /**
     * One ABC notation fence: abcjs renders staff notation synchronously;
     * the gallery snapshot is the rendered SVG.
     */
    function AbcFenceLayer({ code, streaming, children, sessionId, t = fallbackT }) {
      const [state, setState] = useState({ status: 'pending' })
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const hostRef = useRef(null)
      const slot = useDiagramSlot()

      useEffect(() => {
        if (streaming === true) {
          setState({ status: 'pending' })
          return undefined
        }
        if (sourceView === true) return undefined
        const host = hostRef.current
        if (host === null) return undefined
        let cancelled = false
        setState({ status: 'pending' })
        void (async () => {
          try {
            const abc = loadAbc()
            if (cancelled || hostRef.current !== host) return
            host.replaceChildren()
            const target = document.createElement('div')
            host.appendChild(target)
            abc.renderAbc(target, code, { responsive: 'resize', add_classes: true })
            setState({ status: 'ok' })
          } catch (error) {
            if (!cancelled) setState({ status: 'error', message: describeError(error) })
          }
        })()
        return () => { cancelled = true }
      }, [code, streaming, sourceView])

      const [snapshot, setSnapshot] = useState(null)
      useEffect(() => {
        if (state.status !== 'ok') return undefined
        const timer = setTimeout(() => {
          const svg = hostRef.current !== null ? hostRef.current.querySelector('svg') : null
          if (svg !== null) setSnapshot(svg.outerHTML)
        }, 120)
        return () => { clearTimeout(timer) }
      }, [state])

      useGalleryItem(sessionId, slot.id, snapshot, code, titleFromCode(code, 'abc') ?? t('gallery.kind.abc'), 'abc')

      const openGallery = () => {
        if (snapshot !== null && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'error') {
        return createElement(ErrorCard, { t, text: t('abc.renderFailed'), message: state.message }, children)
      }
      if (streaming === true) return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'abc',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('div', {
            ref: hostRef,
            className: 'dsh-diagram-view-abc',
            'aria-label': t('abc.label'),
            onDoubleClick: diagramDoubleClick(openGallery),
          }),
        }),
      )
    }

    /**
     * One SMILES fence: smiles-drawer parses the molecule and draws it as
     * SVG, themed light or dark to follow the scheme.
     */
    function SmilesFenceLayer({ code, streaming, children, sessionId, t = fallbackT, schemeSource }) {
      const scheme = useScheme(schemeSource)
      const [state, setState] = useState({ status: 'pending' })
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const hostRef = useRef(null)
      const slot = useDiagramSlot()

      useEffect(() => {
        if (streaming === true) {
          setState({ status: 'pending' })
          return undefined
        }
        if (sourceView === true) return undefined
        const host = hostRef.current
        if (host === null) return undefined
        let cancelled = false
        setState({ status: 'pending' })
        void (async () => {
          try {
            const SmilesDrawer = loadSmiles()
            if (cancelled || hostRef.current !== host) return
            host.replaceChildren()
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
            svg.setAttribute('style', 'width:100%;height:auto')
            host.appendChild(svg)
            const drawer = new SmilesDrawer.SvgDrawer({ width: 640, height: 480 })
            SmilesDrawer.parse(code.trim().split('\n')[0], tree => {
              if (cancelled) return
              try {
                drawer.draw(tree, svg, scheme === 'dark' ? 'dark' : 'light')
                setState({ status: 'ok' })
              } catch (error) {
                if (!cancelled) setState({ status: 'error', message: describeError(error) })
              }
            }, () => {
              if (!cancelled) setState({ status: 'error', message: t('smiles.invalid') })
            })
          } catch (error) {
            if (!cancelled) setState({ status: 'error', message: describeError(error) })
          }
        })()
        return () => { cancelled = true }
      }, [code, streaming, scheme, sourceView])

      const [snapshot, setSnapshot] = useState(null)
      useEffect(() => {
        if (state.status !== 'ok') return undefined
        const timer = setTimeout(() => {
          const svg = hostRef.current !== null ? hostRef.current.querySelector('svg') : null
          if (svg !== null) setSnapshot(svg.outerHTML)
        }, 120)
        return () => { clearTimeout(timer) }
      }, [state])

      useGalleryItem(sessionId, slot.id, snapshot, code, code.trim().split('\n')[0], 'smiles')

      const openGallery = () => {
        if (snapshot !== null && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'error') {
        return createElement(ErrorCard, { t, text: t('smiles.renderFailed'), message: state.message }, children)
      }
      if (streaming === true) return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'smiles',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('div', {
            ref: hostRef,
            className: 'dsh-diagram-view-smiles',
            role: 'img',
            'aria-label': t('smiles.label'),
            onDoubleClick: diagramDoubleClick(openGallery),
          }),
        }),
      )
    }

    /**
     * One echarts fence: parse the settled option (tolerantly), render it with
     * the SVG renderer into a fixed-height container that follows resizes, and
     * re-init when the theme flips. The gallery receives a scalable snapshot.
     * Tooltips stay interactive, so the body never opens the gallery; the
     * header carries that action.
     */
    function EchartsFenceLayer({ code, streaming, children, sessionId, t = fallbackT, schemeSource }) {
      const scheme = useScheme(schemeSource)
      const [state, setState] = useState({ status: 'pending' })
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const chartRef = useRef(null)
      const chartInstance = useRef(null)
      const slot = useDiagramSlot()
      const gallerySvg = state.status === 'ok' ? state.svg : null

      useEffect(() => {
        if (streaming) {
          setState({ status: 'pending' })
          return undefined
        }
        const option = parseEchartsOption(code)
        setState(option === null ? { status: 'invalid' } : { status: 'ok', option })
        return undefined
      }, [code, streaming])

      useEffect(() => {
        if (state.status !== 'ok' || sourceView === true) return undefined
        const container = chartRef.current
        if (container === null) return undefined
        let disposed = false
        try {
          if (chartInstance.current !== null) {
            chartInstance.current.dispose()
            chartInstance.current = null
          }
          const echarts = loadEcharts()
          const instance = echarts.init(container, scheme === 'dark' ? 'dark' : undefined, { renderer: 'svg' })
          instance.on('finished', () => {
            if (disposed) return
            const svg = container.querySelector('svg')
            if (svg === null) return
            setState(prev => (prev.status === 'ok' ? { ...prev, svg: echartsSvgForGallery(svg.outerHTML, scheme === 'dark') } : prev))
          })
          instance.setOption({ backgroundColor: 'transparent', ...normalizeEchartsOption(state.option) }, true)
          chartInstance.current = instance
        } catch (error) {
          setState({ status: 'error', message: describeError(error) })
        }
        let observer = null
        if (typeof ResizeObserver === 'function') {
          let lastWidth = container.clientWidth
          // Resize echarts only when the width actually moved, so a resize
          // cannot feed back into the observer and loop.
          observer = new ResizeObserver(() => {
            const width = container.clientWidth
            if (width === lastWidth) return
            lastWidth = width
            if (chartInstance.current !== null) chartInstance.current.resize()
          })
          observer.observe(container)
        }
        return () => {
          disposed = true
          if (observer !== null) observer.disconnect()
          if (chartInstance.current !== null) {
            chartInstance.current.dispose()
            chartInstance.current = null
          }
        }
      }, [state.status, state.option, scheme, sourceView])

      useGalleryItem(sessionId, slot.id, gallerySvg, code, titleFromEchartsOption(state.status === 'ok' ? state.option : null) ?? t('gallery.kind.echarts'), 'echarts')

      const openGallery = () => {
        if (state.status === 'ok' && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'invalid' || state.status === 'error') {
        return createElement(ErrorCard, { t, text: t('echarts.renderFailed'), message: state.status === 'invalid' ? t('echarts.invalid') : state.message }, children)
      }
      if (streaming || state.status === 'pending') return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'echarts',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('div', { className: 'dsh-diagram-view-diagram' },
            createElement('div', { ref: chartRef, className: 'dsh-diagram-view-echarts', role: 'img', 'aria-label': t('echarts.label') }),
          ),
        }),
      )
    }

    /**
     * One WaveDrom fence: render the settled WaveJSON synchronously with the
     * light skin on a light panel (the skin's dark variant has contrast
     * problems), and register the SVG into the session gallery.
     */
    function WavedromFenceLayer({ code, streaming, children, sessionId, t = fallbackT, documentBody }) {
      const [state, setState] = useState({ status: 'pending' })
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const slot = useDiagramSlot()

      useEffect(() => {
        if (streaming) {
          setState({ status: 'pending' })
          return undefined
        }
        try {
          const svg = renderWavedromSvg(code, slot.index)
          // Bake the light panel into the SVG itself so the gallery snapshot
          // stays legible on any backdrop (black strokes need the light fill).
          setState(svg === null ? { status: 'invalid' } : { status: 'ok', svg: withBakedBackdrop(svg, '#f9fafb') })
        } catch (error) {
          setState({ status: 'error', message: describeError(error) })
        }
        return undefined
      }, [code, streaming, slot.index])

      useGalleryItem(sessionId, slot.id, state.status === 'ok' ? state.svg : null, code, titleFromCode(code, 'wavedrom') ?? t('gallery.kind.wavedrom'), 'wavedrom')

      const openGallery = () => {
        if (state.status === 'ok' && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (state.status === 'invalid' || state.status === 'error') {
        return createElement(ErrorCard, { t, text: t('wavedrom.renderFailed'), message: state.status === 'invalid' ? t('wavedrom.invalid') : state.message }, children)
      }
      if (streaming || state.status === 'pending') return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'wavedrom',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(code) },
          content: sourceView === true ? children : createElement('div', {
            className: 'dsh-diagram-view-diagram dsh-diagram-view-wave',
            role: 'img',
            'aria-label': t('wavedrom.label'),
            onDoubleClick: diagramDoubleClick(openGallery),
            dangerouslySetInnerHTML: { __html: state.svg },
          }),
        }),
      )
    }

    /**
     * One callout fence: a GitHub-alert-style colored note. The type comes
     * from the info string's meta word or a leading `[!TYPE]` line; a first
     * line followed by a blank line is the title. The body stays plain text
     * (pre-wrapped) — inline markdown inside the body is not rendered.
     */
    function CalloutFenceLayer({ code, streaming, meta, children, t = fallbackT }) {
      const parsed = useMemo(() => parseCallout(code, meta), [code, meta])
      if (streaming) return children
      return createElement('div', {
        className: 'dsh-diagram-view-callout',
        'data-type': parsed.type,
        role: 'note',
        'aria-label': t('callout.type.' + parsed.type),
      },
        createElement('div', { className: 'dsh-diagram-view-callout-head' },
          createElement('span', { className: 'dsh-diagram-view-callout-icon', 'aria-hidden': 'true' }, CALLOUT_ICONS[parsed.type]),
          createElement('span', { className: 'dsh-diagram-view-callout-label' }, t('callout.type.' + parsed.type)),
        ),
        parsed.title === undefined ? null : createElement('div', { className: 'dsh-diagram-view-callout-title' }, parsed.title),
        parsed.body === '' ? null : createElement('div', { className: 'dsh-diagram-view-callout-body' }, parsed.body),
      )
    }

    /**
     * Math fence: the platform's FenceMathBlock (KaTeX) renders the LaTeX.
     * Once painted, a foreignObject snapshot — same document, so KaTeX's own
     * stylesheet keeps styling the wrapped markup — registers the formula
     * into the session gallery like any other diagram, measured to its
     * natural size with generous padding for glyph overhangs.
     */
    function MathFenceLayer({ code, streaming, children, sessionId, t = fallbackT, documentBody }) {
      const slot = useDiagramSlot()
      const wrapRef = useRef(null)
      const [snapshot, setSnapshot] = useState(null)
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const openGallery = () => {
        if (sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }
      useGalleryItem(sessionId, slot.id, snapshot === null ? null : snapshot.svg, code, t('gallery.kind.math'), 'math')

      useEffect(() => {
        if (streaming) {
          setSnapshot(null)
          return undefined
        }
        let cancelled = false
        const capture = () => {
          if (cancelled || wrapRef.current === null) return
          const target = wrapRef.current.querySelector('.katex-display') ?? wrapRef.current.querySelector('.katex')
          if (target === null) return
          const rect = target.getBoundingClientRect()
          if (rect.width <= 0 || rect.height <= 0) return
          const style = getComputedStyle(target)
          // KaTeX sizes itself in em units; pin the measured font size so the
          // snapshot never reflows to a different base inside the gallery.
          const pad = 16
          const w = Math.ceil(rect.width) + pad * 2
          const h = Math.ceil(rect.height) + pad * 2
          let html = target.outerHTML
          // The page stylesheet gives the display wrapper a 1em vertical
          // margin; the snapshot box already carries its own spacing.
          html = html.replace('<span class="katex-display"', '<span class="katex-display" style="margin:0"')
          const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">'
            + '<foreignObject x="0" y="0" width="' + w + '" height="' + h + '">'
            + '<div xmlns="http://www.w3.org/1999/xhtml" style="color:' + style.color + ';font-size:' + style.fontSize
            + ';width:' + w + 'px;height:' + h + 'px;display:flex;align-items:center;justify-content:center;overflow:hidden">'
            + html
            + '</div></foreignObject></svg>'
          setSnapshot({ svg })
        }
        const timer = window.setTimeout(capture, 80)
        return () => { cancelled = true; window.clearTimeout(timer) }
      }, [code, streaming])

      if (streaming) return children
      const primitivesModule = loadPrimitives()
      const FenceMathBlock = primitivesModule === null ? undefined : primitivesModule.FenceMathBlock
      // A memo-wrapped export is an object, a plain one a function; accept both.
      const usable = typeof FenceMathBlock === 'function'
        || (typeof FenceMathBlock === 'object' && FenceMathBlock !== null)
      if (!usable) return children
      return createElement(DiagramCard, {
        t,
        lang: 'math',
        openGallery,
        galleryId: slot.id,
        sourceView,
        onToggleSource: setSourceView,
        copyNote,
        onCopySource: () => { copySource(code) },
        content: sourceView === true ? children : createElement('div', {
          ref: wrapRef,
          className: 'dsh-diagram-view-math',
          role: 'math',
          'aria-label': t('gallery.kind.math'),
          onDoubleClick: diagramDoubleClick(openGallery),
        },
          createElement(FenceMathBlock, { code })),
      })
    }

    /**
     * One deferred network image: the preview rewrites remote markdown
     * images into dsh-image fences, and this layer keeps the request opt-in
     * - a placeholder card until the user clicks load, then the real img.
     * Load failures fall back to a retry card.
     */
    function ImageFenceLayer({ code, streaming, children, sessionId, t = fallbackT }) {
      const parsed = useMemo(() => {
        const lines = (code ?? '').replace(/\r\n/g, '\n').split('\n')
        const url = (lines[0] ?? '').trim()
        const alt = lines.slice(1).join('\n').trim()
        return url.startsWith('http') ? { url, alt } : null
      }, [code])
      // Trusted badge/GitHub hosts load on sight — README badges should not
      // demand a click per pixel; everything else stays opt-in.
      const trusted = parsed !== null && isTrustedImageUrl(parsed.url)
      const [loaded, setLoaded] = useState(trusted)
      const [failed, setFailed] = useState(false)
      const [sourceView, setSourceView] = useState(false)
      const [copyNote, copySource] = useCopyNote()
      const slot = useDiagramSlot()

      useEffect(() => { setLoaded(isTrustedImageUrl(parsed?.url)); setFailed(false) }, [parsed])

      const gallerySvg = parsed !== null && loaded === true && failed !== true
        ? '<img alt="" loading="lazy" src="' + escapeHtml(parsed.url) + '">'
        : null
      useGalleryItem(sessionId, slot.id, gallerySvg, parsed === null ? (code ?? '') : parsed.url,
        parsed !== null && parsed.alt !== '' ? parsed.alt : t('gallery.kind.image'), 'image')

      const openGallery = () => {
        if (gallerySvg !== null && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }

      if (parsed === null) {
        return createElement(ErrorCard, { t, text: t('image.invalid') }, children)
      }
      if (streaming === true) return children
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement(DiagramCard, {
          t,
          lang: 'image',
          openGallery,
          galleryId: slot.id,
          sourceView,
          onToggleSource: setSourceView,
          copyNote,
          onCopySource: () => { copySource(parsed.url) },
          content: sourceView === true ? children : failed === true
            ? createElement('div', { className: 'dsh-diagram-view-image-ph' },
                createElement('span', { className: 'dsh-diagram-view-image-note' }, t('image.failed')),
                createElement('button', {
                  type: 'button',
                  className: 'dsh-diagram-view-image-load',
                  onClick: () => { setFailed(false); setLoaded(true) },
                }, t('image.retry')))
            : loaded === true
              ? createElement('img', {
                  className: 'dsh-diagram-view-image',
                  src: parsed.url,
                  alt: parsed.alt === '' ? parsed.url : parsed.alt,
                  onError: () => { setFailed(true) },
                  onDoubleClick: diagramDoubleClick(openGallery),
                })
              : createElement('div', { className: 'dsh-diagram-view-image-ph' },
                  createElement('span', { className: 'dsh-diagram-view-image-glyph' }, '🖼'),
                  createElement('span', { className: 'dsh-diagram-view-image-alt' },
                    parsed.alt === '' ? parsed.url : parsed.alt),
                  createElement('span', { className: 'dsh-diagram-view-image-note' }, t('image.load')),
                  createElement('button', {
                    type: 'button',
                    className: 'dsh-diagram-view-image-load',
                    onClick: () => { setLoaded(true) },
                  }, t('image.load'))),
        }),
      )
    }

    return {
      MermaidFenceLayer, PlantUmlFenceLayer, GraphvizFenceLayer, MarkmapFenceLayer, AbcFenceLayer,
      SmilesFenceLayer, EchartsFenceLayer, WavedromFenceLayer, CalloutFenceLayer, MathFenceLayer,
      ImageFenceLayer, FENCE_RENDERERS,
    }
}
