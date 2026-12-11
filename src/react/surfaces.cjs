/**
 * Host surfaces beyond the fence stack: chat message image groups, the
 * chat-side GitHub alert adaptor, the diagram library (sidebar icon +
 * main panel + session view tab), and the diagram-aware workspace
 * Markdown document preview.
 */
module.exports = function initSurfaces(deps) {
    const { React, core, fences, markdown, store, render, download, exportdoc, i18n } = deps
    const { createElement, useEffect, useMemo, useRef, useState } = React
    const {
      useStoreValue, useDiagramSlot, useGalleryItem, useCopyNote, usePreviewImageGallery,
      diagramDoubleClick, loadPrimitives, getPrimitivesError,
    } = core
    const { FENCE_RENDERERS } = fences
    const { splitFrontmatter, markdownImageUrl, githubAlertsToFences, remoteImagesToFences, joinBadgeRows, displayMathToFences } = markdown
    const { galleryActions, galleryStore } = store
    const { describeError } = render
    const { triggerDownload, fileNameFor, escapeHtml } = download
    const { documentStemFor, buildStandaloneHtml, printStandaloneHtml } = exportdoc
    const { fallbackT } = i18n

    /**
     * Panel-list icon: a 2x2 diagram grid; the fourth cell carries a small
     * wave to read as "diagrams", not "apps". currentColor follows the
     * sidebar's own icon tinting, active adds weight.
     */
    function PanelLibraryIcon({ size = 24, active }) {
      return createElement('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: active === true ? 2 : 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
        createElement('rect', { x: 3, y: 3, width: 7.5, height: 7.5, rx: 1.6 }),
        createElement('rect', { x: 13.5, y: 3, width: 7.5, height: 7.5, rx: 1.6 }),
        createElement('rect', { x: 3, y: 13.5, width: 7.5, height: 7.5, rx: 1.6 }),
        createElement('path', { d: 'M14 19.5c1-2.6 2.2-2.6 3 0 .8 2.4 2.2 2.4 3-1.5' }),
      )
    }

    /**
     * Message image groups in the chat flow. The host hands durable
     * references (resolved through its authorized loader) plus local echo
     * previews; we render the grid and register every image into the
     * gallery, so a double-click pages through a conversation's pictures
     * like any other diagram.
     */
    function ChatMessageImages({ images, loadImage, align, compact, thumbnail, sessionId, t = fallbackT }) {
      const list = Array.isArray(images) ? images : []
      const listKey = list.map(source => {
        if (typeof source === 'string') return source
        if (source !== null && typeof source === 'object') {
          return [previewUrlOf(source) ?? '', source.url ?? '', source.id ?? '', source.path ?? '', source.fileId ?? '', source.name ?? ''].join('\0')
        }
        return ''
      }).join('\n')
      const [urls, setUrls] = useState(() => list.map(() => null))
      useEffect(() => {
        let cancelled = false
        setUrls(list.map(() => null))
        list.forEach((source, index) => {
          const preview = previewUrlOf(source)
          if (preview !== null) {
            setUrls(prev => { const next = [...prev]; next[index] = preview; return next })
            return
          }
          if (typeof loadImage !== 'function') return
          Promise.resolve().then(() => loadImage(source)).then(result => {
            if (cancelled) return
            const url = typeof result === 'string' ? result
              : result !== null && typeof result === 'object' && typeof result.url === 'string' ? result.url
              : null
            if (url !== null) setUrls(prev => { const next = [...prev]; next[index] = url; return next })
          }).catch(() => { /* one dead image never blocks the group */ })
        })
        return () => { cancelled = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [listKey, loadImage])
      return createElement('div', {
        className: 'dsh-diagram-view-chat-images',
        'data-align': align === 'start' ? 'start' : 'end',
        'data-compact': compact === true ? 'true' : 'false',
        'data-thumbnail': thumbnail === true ? 'true' : 'false',
      },
        list.map((source, index) => createElement(ChatMessageImage, {
          key: index,
          url: urls[index],
          source,
          sessionId,
          t,
        })))
    }

    /** The preview arm of a message image source, when it has one. */
    function previewUrlOf(source) {
      if (source === null || typeof source !== 'object') return null
      const preview = source.preview ?? source.echo ?? source.localUrl
      if (typeof preview === 'string') return preview
      if (preview !== null && typeof preview === 'object' && typeof preview.url === 'string') return preview.url
      return null
    }

    /** One message image: loads, registers into the gallery, opens on dblclick. */
    function ChatMessageImage({ url, source, sessionId, t }) {
      const slot = useDiagramSlot()
      const gallerySvg = typeof url === 'string' && url !== '' ? '<img alt="" loading="lazy" src="' + escapeHtml(url) + '">' : null
      const name = typeof source === 'object' && source !== null
        ? (source.name ?? source.alt ?? source.fileName ?? '')
        : ''
      useGalleryItem(sessionId, slot.id, gallerySvg, url ?? '', name === '' ? t('gallery.kind.image') : name, 'image')
      const openGallery = () => {
        if (gallerySvg !== null && sessionId !== undefined) galleryActions.open(sessionId, slot.id)
      }
      if (url === null) {
        return createElement('div', { className: 'dsh-diagram-view-chat-image dsh-diagram-view-chat-image-pending', 'aria-hidden': 'true' })
      }
      return createElement('img', {
        className: 'dsh-diagram-view-chat-image',
        src: url,
        alt: name,
        loading: 'lazy',
        onDoubleClick: diagramDoubleClick(openGallery),
      })
    }

    /** Defensive session-title extraction from the workspace snapshot. */
    function sessionTitlesFrom(snapshot) {
      const map = new Map()
      const push = entry => {
        if (entry === null || typeof entry !== 'object') return
        const id = entry.id ?? entry.sessionId ?? entry.session?.id
        const title = entry.title ?? entry.name ?? entry.label ?? entry.header?.title
        if (typeof id === 'string' && typeof title === 'string' && title !== '') map.set(id, title)
      }
      let list = null
      if (Array.isArray(snapshot)) list = snapshot
      else if (snapshot !== null && typeof snapshot === 'object') {
        const raw = snapshot.sessions ?? snapshot.items ?? snapshot.sessionList
        if (Array.isArray(raw)) list = raw
        else if (raw !== null && typeof raw === 'object') {
          list = typeof raw.values === 'function' && raw instanceof Map ? [...raw.values()] : Object.values(raw)
        }
      }
      if (list !== null) for (const entry of list) push(entry)
      return map
    }

    /**
     * The diagram library main panel: every diagram the running page has
     * registered, grouped by session (real titles when the workspace
     * snapshot offers them), searchable, filterable by kind, and each card
     * carries copy/download actions. One click opens the gallery overlay
     * straight onto that diagram.
     */
    function DiagramLibraryPanel(props) {
      const t = props.t ?? fallbackT
      const state = useStoreValue(galleryStore)
      const [query, setQuery] = useState('')
      const [kindFilter, setKindFilter] = useState(null)
      const [copyNote, copySource] = useCopyNote()
      // The standard sessions hook, called defensively: any shape we do not
      // recognize simply falls back to short ids.
      let sessionsSnapshot
      try {
        sessionsSnapshot = typeof props.useSessions === 'function' ? props.useSessions(s => s) : undefined
      } catch { sessionsSnapshot = undefined }
      const sessionTitles = useMemo(() => sessionTitlesFrom(sessionsSnapshot), [sessionsSnapshot])
      const kinds = useMemo(() => {
        const set = new Set()
        for (const item of state.items) {
          if (item.stale !== true) set.add(item.kind ?? 'mermaid')
        }
        return [...set].sort()
      }, [state.items])
      const groups = useMemo(() => {
        const needle = query.trim().toLowerCase()
        const live = state.items.filter(item => item.stale !== true)
        const filtered = live.filter(item => {
          if (kindFilter !== null && (item.kind ?? 'mermaid') !== kindFilter) return false
          if (needle === '') return true
          return ((item.title ?? '') + '\n' + (item.code ?? '')).toLowerCase().includes(needle)
        })
        const bySession = new Map()
        for (const item of filtered) {
          const list = bySession.get(item.sessionId)
          if (list === undefined) bySession.set(item.sessionId, [item])
          else list.push(item)
        }
        return [...bySession.entries()]
      }, [state.items, query, kindFilter])
      const total = groups.reduce((sum, [, items]) => sum + items.length, 0)

      return createElement('div', { className: 'dsh-diagram-view-library' },
        createElement('div', { className: 'dsh-diagram-view-library-head' },
          createElement('h1', { className: 'dsh-diagram-view-library-title' }, t('panel.title')),
          createElement('input', {
            type: 'search',
            className: 'dsh-diagram-view-library-search',
            placeholder: t('panel.search'),
            value: query,
            'aria-label': t('panel.search'),
            onChange: event => { setQuery(event.target.value) },
          }),
        ),
        kinds.length <= 1 ? null : createElement('div', { className: 'dsh-diagram-view-library-filters', role: 'tablist' },
          createElement('button', {
            type: 'button',
            className: 'dsh-diagram-view-library-chip',
            'data-active': kindFilter === null ? 'true' : 'false',
            onClick: () => { setKindFilter(null) },
          }, t('library.all') + ' (' + String(state.items.filter(item => item.stale !== true).length) + ')'),
          kinds.map(kind => createElement('button', {
            key: kind,
            type: 'button',
            className: 'dsh-diagram-view-library-chip',
            'data-active': kindFilter === kind ? 'true' : 'false',
            onClick: () => { setKindFilter(kind) },
          }, t('gallery.kind.' + kind))),
        ),
        copyNote === null ? null : createElement('div', { className: 'dsh-diagram-view-library-note' },
          t(copyNote === 'copied' ? 'gallery.copied' : 'gallery.copyFailed')),
        total === 0
          ? createElement('div', { className: 'dsh-diagram-view-library-empty' }, t('panel.empty'))
          : groups.map(([sessionId, items]) => createElement('section', {
              key: sessionId,
              className: 'dsh-diagram-view-library-group',
            },
              createElement('h2', { className: 'dsh-diagram-view-library-group-title' },
                sessionTitles.get(sessionId) ?? (t('panel.session') + ' ' + sessionId.replace(/^session-/, '').slice(0, 8)),
                createElement('span', { className: 'dsh-diagram-view-library-group-count' }, String(items.length))),
              createElement('div', { className: 'dsh-diagram-view-library-grid' },
                items.map(item => createElement('div', {
                  key: item.id,
                  className: 'dsh-diagram-view-library-card',
                  role: 'button',
                  tabIndex: 0,
                  title: item.title ?? t('diagram.label'),
                  onClick: () => { galleryActions.open(item.sessionId, item.id) },
                  onKeyDown: event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      galleryActions.open(item.sessionId, item.id)
                    }
                  },
                },
                  createElement('div', {
                    className: 'dsh-diagram-view-library-thumb',
                    'aria-hidden': 'true',
                    dangerouslySetInnerHTML: { __html: item.svg },
                  }),
                  createElement('div', { className: 'dsh-diagram-view-library-meta' },
                    createElement('span', { className: 'dsh-diagram-view-library-kind' },
                      t('gallery.kind.' + (item.kind ?? 'mermaid'))),
                    createElement('span', { className: 'dsh-diagram-view-library-card-title' },
                      item.title ?? t('diagram.label')),
                  ),
                  createElement('div', { className: 'dsh-diagram-view-library-actions' },
                    createElement('button', {
                      type: 'button',
                      className: 'dsh-diagram-view-library-action',
                      title: t('gallery.copySource'),
                      onClick: event => { event.stopPropagation(); copySource(item.code ?? '') },
                    }, '⧉'),
                    typeof item.svg === 'string' && item.svg.startsWith('<svg')
                      ? createElement('button', {
                          type: 'button',
                          className: 'dsh-diagram-view-library-action',
                          title: t('gallery.download'),
                          onClick: event => {
                            event.stopPropagation()
                            triggerDownload(fileNameFor(item, 0) + '.svg', 'image/svg+xml', item.svg)
                          },
                        }, '⤓')
                      : null,
                  ),
                )),
              ),
            )),
      )
    }

    /**
     * Chat-side GitHub alert adaptor. The host owns the chat markdown
     * pipeline (plugins only see fences), so alerts typed as "> [!NOTE]"
     * blockquotes reach the DOM as plain blockquotes. This always-mounted
     * overlay renders nothing itself: a MutationObserver restyles those
     * blockquotes in place - attributes, class and marker text only, never
     * node structure, so React reconciliation stays intact and streaming
     * re-renders simply get re-processed.
     */
    function ChatAlertAdaptor(props) {
      const t = props.t ?? fallbackT
      useEffect(() => {
        if (typeof MutationObserver !== 'function' || typeof document === 'undefined' || document.body === null) return undefined
        const MARKER = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*\r?\n?/
        const processQuote = quote => {
          const first = quote.querySelector('p')
          if (first === null || first.firstChild === null || typeof first.firstChild.data !== 'string') return
          const match = MARKER.exec(first.firstChild.data)
          if (match === null) return
          const type = match[1].toLowerCase()
          quote.setAttribute('data-dsh-alert', type)
          quote.setAttribute('data-dsh-alert-label', t('callout.type.' + type))
          quote.classList.add('dsh-diagram-view-alert')
          first.firstChild.data = first.firstChild.data.slice(match[0].length)
        }
        const processRoot = root => {
          if (root.tagName === 'BLOCKQUOTE') processQuote(root)
          if (typeof root.querySelectorAll !== 'function') return
          for (const quote of root.querySelectorAll('blockquote')) processQuote(quote)
        }
        processRoot(document.body)
        const quoteOf = node => {
          for (let el = node.parentElement; el !== null; el = el.parentElement) {
            if (el.tagName === 'BLOCKQUOTE') return el
          }
          return null
        }
        const observer = new MutationObserver(records => {
          for (const record of records) {
            if (record.type === 'characterData') {
              const quote = quoteOf(record.target)
              if (quote !== null) processQuote(quote)
              continue
            }
            for (const node of record.addedNodes) {
              if (node.nodeType === 1) processRoot(node)
            }
          }
        })
        observer.observe(document.body, { childList: true, subtree: true, characterData: true })
        return () => { observer.disconnect() }
      }, [t])
      return null
    }

    /** The never-blank fallback: an error note plus the raw file text. */
    function documentFallback(text, note, t) {
      return createElement('div', { className: 'dsh-diagram-view-document', 'data-diagram-view-fallback': 'true' },
        createElement('div', { className: 'dsh-diagram-view-error', role: 'note' },
          createElement('span', { className: 'dsh-diagram-view-error-text' }, t('document.fallback')),
          createElement('span', { className: 'dsh-diagram-view-error-detail' }, note)),
        createElement('pre', { className: 'dsh-diagram-view-raw' }, text))
    }

    /**
     * Catches render failures in the document body: whatever breaks, the
     * preview degrades to the note plus readable raw text instead of blank.
     * Built only when the platform's React exposes Component; otherwise the
     * boundary is a pass-through, never a crash at materialization.
     */
    const DocumentBodyBoundary = typeof React.Component === 'function'
      ? class extends React.Component {
          constructor(props) {
            super(props)
            this.state = { error: null }
          }

          static getDerivedStateFromError(error) {
            return { error }
          }

          componentDidCatch(error) {
            if (typeof console !== 'undefined' && typeof console.error === 'function') {
              console.error('diagram-view: document body failed:', error)
            }
          }

          render() {
            if (this.state.error !== null) {
              return documentFallback(this.props.text, describeError(this.state.error), this.props.t ?? fallbackT)
            }
            return this.props.children
          }
        }
      : ({ children }) => children

    /**
     * The document export bar: a sticky strip at the top of the .md
     * preview offering the two take-home formats. HTML downloads the
     * single-file snapshot; PDF loads the same snapshot into a hidden
     * iframe and hands it to the print dialog ("Save as PDF"). Both stay
     * disabled while the file is still streaming in, and the transient
     * note (busy / done / failed) clears itself.
     */
    function DocumentExportBar({ t, streaming, note, busy, onExport }) {
      return createElement('div', {
        className: 'dsh-diagram-view-docexport',
        role: 'toolbar',
        'aria-label': t('document.export.bar'),
      },
        note === null ? null : createElement('span', {
          className: note === 'failed'
            ? 'dsh-diagram-view-docexport-note dsh-diagram-view-docexport-note-error'
            : 'dsh-diagram-view-docexport-note',
        }, t(note === 'busy' ? 'document.export.busy' : note === 'done' ? 'document.export.done' : 'document.export.failed')),
        createElement('button', {
          type: 'button',
          className: 'dsh-diagram-view-docexport-button',
          disabled: busy === true || streaming === true,
          title: streaming === true ? t('document.export.waiting') : t('document.export.htmlHint'),
          onClick: () => { onExport('html') },
        }, '⤓ HTML'),
        createElement('button', {
          type: 'button',
          className: 'dsh-diagram-view-docexport-button',
          disabled: busy === true || streaming === true,
          title: streaming === true ? t('document.export.waiting') : t('document.export.pdfHint'),
          onClick: () => { onExport('pdf') },
        }, '⎙ PDF'),
      )
    }

    /**
     * The diagram-aware Markdown document body for the workspace file
     * preview: the shipped preview's rendering (frontmatter split, relative
     * image resolution beside the file, streamed text pages) with this
     * plugin's fence layers dispatched through the shared Markdown delegate,
     * so mermaid/echarts/wavedrom/callout fences render in the preview like
     * they do in chat. Reimplemented after the shipped MarkdownBody
     * (Apache-2.0); the frontmatter field list degrades to its verbatim
     * source, and fences without a layer keep the plain code block.
     */
    function MarkdownDiagramBodyInner({ content, resourceAddress, useResource, sessionId, t = fallbackT, schemeSource }) {
      const primitives = loadPrimitives()
      const fileSnapshot = useResource(resourceAddress)
      const absolutePath = fileSnapshot !== null && typeof fileSnapshot === 'object'
        && fileSnapshot.value !== null && typeof fileSnapshot.value === 'object'
        && typeof fileSnapshot.value.absolutePath === 'string' ? fileSnapshot.value.absolutePath : undefined
      // Host-rendered <img> elements never pass a fence; this sync files them
      // into the session gallery so preview pictures browse like diagrams.
      const documentRootRef = useRef(null)
      usePreviewImageGallery(documentRootRef, sessionId, primitives !== null)
      // The export takes: one stem for the filename and print title, one
      // transient note, and an in-flight guard so a double click cannot
      // race two snapshots of a huge document.
      const stem = useMemo(() => documentStemFor(absolutePath), [absolutePath])
      const [exportNote, setExportNote] = useState(null)
      const exportingRef = useRef(false)
      const streaming = content === null || typeof content !== 'object' || content.kind !== 'text' || content.eof !== true
      useEffect(() => {
        if (exportNote === null || exportNote === 'busy') return undefined
        const timer = window.setTimeout(() => { setExportNote(null) }, 2200)
        return () => { window.clearTimeout(timer) }
      }, [exportNote])
      const runExport = kind => {
        if (exportingRef.current === true || documentRootRef.current === null) return
        exportingRef.current = true
        setExportNote('busy')
        void (async () => {
          try {
            const html = await buildStandaloneHtml(documentRootRef.current, {
              title: stem,
              lang: t('document.export.lang'),
            })
            if (kind === 'html') triggerDownload(stem + '.html', 'text/html', html)
            else await printStandaloneHtml(html)
            setExportNote('done')
          } catch (error) {
            if (typeof console !== 'undefined' && typeof console.error === 'function') {
              console.error('diagram-view: document export failed:', error)
            }
            setExportNote('failed')
          } finally {
            exportingRef.current = false
          }
        })()
      }
      const pathImages = useMemo(() => ({
        resolve: value => markdownImageUrl(document.baseURI, absolutePath, value),
      }), [absolutePath])
      const labels = useMemo(() => ({
        code: {
          copyLabel: t('document.code.copy'),
          copiedLabel: t('document.code.copied'),
          toolbarLabels: {
            codeLabel: t('document.codeBlock'),
            wrapLabel: t('document.codeWrap'),
            unwrapLabel: t('document.codeUnwrap'),
          },
        },
        footnotes: t('document.footnotes'),
      }), [t])
      // The chat hands every fence to the layer stack with the plain code
      // block as its content; this delegate mirrors that contract exactly.
      const renderCode = useMemo(() => fence => {
        const Layer = FENCE_RENDERERS[fence.lang]
        const block = createElement(primitives.FenceCodeBlock, {
          lang: fence.lang, code: fence.code, streaming: fence.streaming, labels: labels.code, diff: false,
        })
        if (Layer === undefined) return block
        return createElement(Layer, { ...fence, children: block, sessionId, t, schemeSource, documentBody: true })
      }, [primitives, labels, sessionId, t, schemeSource])
      const text = content !== null && typeof content === 'object' && content.kind === 'text' ? content.text : ''
      const split = useMemo(() => splitFrontmatter(text), [text])
      const body = useMemo(() => displayMathToFences(githubAlertsToFences(remoteImagesToFences(joinBadgeRows(split === undefined ? text : split.body)))), [split, text])
      if (primitives === null) {
        return documentFallback(text, t('document.unavailable') + (getPrimitivesError() === undefined ? '' : ' — ' + getPrimitivesError()), t)
      }
      if (content === null || typeof content !== 'object' || content.kind !== 'text') {
        return documentFallback('', t('document.fallback') + ' — unexpected content', t)
      }
      return createElement('div', { className: 'dsh-diagram-view-document', ref: documentRootRef },
        createElement(DocumentExportBar, {
          t,
          streaming,
          note: exportNote,
          busy: exportingRef.current === true || exportNote === 'busy',
          onExport: runExport,
        }),
        split === undefined ? null : createElement('div', { className: 'dsh-diagram-view-frontmatter' },
          createElement('pre', { className: 'dsh-diagram-view-frontmatter-source' }, split.source)),
        createElement(primitives.MarkdownDelegateProvider, { renderCode },
          createElement(primitives.MarkdownText, {
            text: body,
            streaming: content.eof !== true,
            labels,
            pathImages,
          }),
        ),
      )
    }

    /**
     * The document body's outer shell: the error boundary above the real
     * renderer, so a render failure never blanks the preview tab.
     */
    function MarkdownDiagramBody(props) {
      const text = props.content !== null && typeof props.content === 'object' && props.content.kind === 'text'
        ? props.content.text : ''
      return createElement(DocumentBodyBoundary, { text, t: props.t },
        createElement(MarkdownDiagramBodyInner, props))
    }

    return { ChatMessageImages, ChatAlertAdaptor, PanelLibraryIcon, DiagramLibraryPanel, MarkdownDiagramBody }
}
