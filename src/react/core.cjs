/**
 * Shared React plumbing: store/scheme hooks, gallery membership, the
 * bordered diagram card with its error fallback, the platform
 * primitives loader, and the double-click-to-gallery gesture. Every
 * other react group builds on these.
 */
module.exports = function initCore(deps) {
    const { React, loaderRequire, store, render, raster, i18n } = deps
    const { createElement, useCallback, useEffect, useRef, useState } = React
    const { nextDiagramSeq, galleryActions, galleryStore, exportSchemeStore } = store
    const { describeError } = render
    const { copySvgImageToClipboard, themeSurfaceColor, applyCopyImageResult, copyNoteKeyFor } = raster
    const { fallbackT } = i18n

    /** Subscribe a component to one observable store. */
    function useStoreValue(store) {
      const [value, setValue] = useState(store.get)
      useEffect(() => {
        setValue(store.get())
        return store.subscribe(() => { setValue(store.get()) })
      }, [store])
      return value
    }

    /** Follow the host color scheme through the injected source. */
    function useScheme(schemeSource) {
      const [scheme, setScheme] = useState(() => (schemeSource === undefined ? 'light' : schemeSource.getSnapshot()))
      useEffect(() => {
        if (schemeSource === undefined) return undefined
        let mounted = true
        const update = () => { if (mounted) setScheme(schemeSource.getSnapshot()) }
        update()
        // The export-time scheme override rides beside the host source: a
        // forced scheme re-renders every fence without touching the theme.
        const stops = []
        const add = stop => { if (typeof stop === 'function') stops.push(stop) }
        add(schemeSource.subscribe(update))
        if (exportSchemeStore !== undefined) add(exportSchemeStore.subscribe(update))
        return () => {
          mounted = false
          for (const stop of stops) stop()
        }
      }, [schemeSource])
      return scheme
    }

    /** Reserve a unique diagram identity: gallery id plus numeric index. */
    function useDiagramSlot() {
      const ref = useRef(null)
      if (ref.current === null) {
        const seq = nextDiagramSeq()
        ref.current = { id: 'dsh-diagram-view-' + seq, index: seq }
      }
      return ref.current
    }

    /**
     * Session gallery membership for one card: register the settled diagram,
     * refresh it in place on re-renders, and drop it when the card unmounts
     * (message scrolled out of the virtualized range).
     */
    function useGalleryItem(sessionId, galleryId, svg, code, title, kind) {
      useEffect(() => {
        if (svg === null || sessionId === undefined) return undefined
        galleryActions.register(sessionId, { id: galleryId, sessionId, svg, code, title, kind })
        return undefined
      }, [svg, code, sessionId, galleryId, title, kind])
      useEffect(() => () => { galleryActions.unregister(galleryId) }, [galleryId])
    }

    /**
     * Host-rendered preview images — relative screenshots, trusted inline
     * pictures — never pass a fence, so they would miss the gallery. This DOM
     * sync (the chat-alert adaptor's philosophy: attributes and listeners
     * only, never structure) watches the preview container and files every
     * content <img> into the session gallery; double-click opens the viewer.
     * Badge rows (several images in one paragraph) stay out — they are
     * chrome, not content — and so do images inside this plugin's own cards.
     */
    function usePreviewImageGallery(rootRef, sessionId, active) {
      useEffect(() => {
        const root = rootRef.current
        if (active !== true || root === null || sessionId === undefined) return undefined
        const managed = new Map()
        let seq = 0
        const isContent = img => {
          if (img.closest('.dsh-diagram-view') !== null) return false
          const paragraph = img.closest('p')
          if (paragraph !== null && paragraph.querySelectorAll('img').length > 1) return false
          return true
        }
        const sync = () => {
          const seen = new Set()
          for (const img of root.querySelectorAll('img')) {
            const src = img.getAttribute('src') ?? ''
            if (src === '' || isContent(img) === false) continue
            let entry = managed.get(img)
            if (entry === undefined) {
              seq += 1
              const id = 'dsh-diagram-view-img-' + seq
              entry = { id, open: () => { galleryActions.open(sessionId, id) } }
              managed.set(img, entry)
              img.setAttribute('data-dsh-diagram-view-diagram', id)
              img.addEventListener('dblclick', entry.open)
              img.style.cursor = 'zoom-in'
            }
            seen.add(img)
            const alt = img.getAttribute('alt') ?? ''
            const title = alt !== '' ? alt : decodeURIComponent(src.split('/').pop() ?? src).slice(0, 48)
            const attr = src.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
            galleryActions.register(sessionId, {
              id: entry.id, sessionId,
              svg: '<img alt="" loading="lazy" src="' + attr + '">',
              code: src, title, kind: 'image',
            })
          }
          for (const [img, entry] of managed) {
            if (seen.has(img) === true) continue
            img.removeEventListener('dblclick', entry.open)
            img.removeAttribute('data-dsh-diagram-view-diagram')
            img.style.cursor = ''
            managed.delete(img)
            galleryActions.unregister(entry.id)
          }
        }
        const observer = new MutationObserver(sync)
        observer.observe(root, { childList: true, subtree: true })
        sync()
        return () => {
          observer.disconnect()
          for (const [img, entry] of managed) {
            img.removeEventListener('dblclick', entry.open)
            img.removeAttribute('data-dsh-diagram-view-diagram')
            galleryActions.unregister(entry.id)
          }
          managed.clear()
        }
      }, [sessionId])
    }

    /**
     * Card-header copy feedback: a transient note ("copied"/"failed") that
     * clears itself after 1.5s, shared by every fence layer.
     */
    function useCopyNote() {
      const [copyNote, setCopyNote] = useState(null)
      const copySource = useCallback(text => {
        if (typeof navigator === 'object' && navigator !== null && navigator.clipboard !== undefined
          && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(() => { setCopyNote('copied') }, () => { setCopyNote('failed') })
        } else {
          setCopyNote('failed')
        }
      }, [])
      useEffect(() => {
        if (copyNote === null) return undefined
        const timer = window.setTimeout(() => { setCopyNote(null) }, 1500)
        return () => { window.clearTimeout(timer) }
      }, [copyNote])
      return [copyNote, copySource]
    }

    /**
     * The bordered card. Its header bar carries the interaction set learned
     * from AionUi's inline block header: a language badge, a preview/source
     * view toggle, a copy-source action and the gallery button; double-
     * clicking the header opens the gallery. The body is the caller's
     * diagram content (or the host's raw code block in source mode).
     */
    function DiagramCard({ t, lang, openGallery, galleryId, content, sourceView, onToggleSource, copyNote, onCopySource }) {
      // Copy-image lives inside the card: the settled SVG is already filed in
      // the gallery store under this card's id, so no layer needs to wire a
      // callback. The note clears itself like the copy-source one.
      const [imageNote, setImageNote] = useState(null)
      useEffect(() => {
        if (imageNote === null) return undefined
        const timer = window.setTimeout(() => { setImageNote(null) }, 1500)
        return () => { window.clearTimeout(timer) }
      }, [imageNote])
      const onCopyImage = () => {
        const items = galleryStore.get().items
        const filed = items.find(item => item.id === galleryId)
        const svg = filed !== undefined && typeof filed.svg === 'string' && filed.svg.startsWith('<svg') ? filed.svg : null
        if (svg === null) { setImageNote('failed'); return }
        copySvgImageToClipboard(svg, themeSurfaceColor('#ffffff'))
          .then(result => { applyCopyImageResult(result, setImageNote, filed) }, () => { setImageNote('failed') })
      }
      return createElement('div', {
        className: 'dsh-diagram-view-frame',
        'data-dsh-diagram-view-diagram': galleryId,
        'data-source-view': sourceView === true ? 'true' : 'false',
      },
        createElement('div', {
          className: 'dsh-diagram-view-card-head',
          title: t('gallery.openHint'),
          onDoubleClick: openGallery,
        },
          createElement('span', { className: 'dsh-diagram-view-card-lang' }, '<' + lang + '>'),
          createElement('span', { className: 'dsh-diagram-view-card-modes' },
            createElement('button', {
              type: 'button',
              className: 'dsh-diagram-view-card-mode',
              'data-active': sourceView === true ? 'false' : 'true',
              onClick: () => { onToggleSource(false) },
            }, t('card.preview')),
            createElement('button', {
              type: 'button',
              className: 'dsh-diagram-view-card-mode',
              'data-active': sourceView === true ? 'true' : 'false',
              onClick: () => { onToggleSource(true) },
            }, t('card.source')),
          ),
          createElement('span', { className: 'dsh-diagram-view-card-actions' },
            (copyNote === null && imageNote === null) ? null : createElement('span', { className: 'dsh-diagram-view-card-note' },
              t(copyNoteKeyFor(imageNote ?? copyNote))),
            createElement('button', {
              type: 'button',
              className: 'dsh-diagram-view-card-action',
              'aria-label': t('card.copyImage'),
              title: t('card.copyImage'),
              onClick: onCopyImage,
            }, '🖼'),
            createElement('button', {
              type: 'button',
              className: 'dsh-diagram-view-card-action',
              'aria-label': t('gallery.copySource'),
              title: t('gallery.copySource'),
              onClick: onCopySource,
            }, '⧉'),
            createElement('button', {
              type: 'button',
              className: 'dsh-diagram-view-card-action',
              'aria-label': t('gallery.open'),
              title: t('gallery.open'),
              onClick: openGallery,
            }, '⤢'),
          ),
        ),
        createElement('div', { className: 'dsh-diagram-view-card-body' }, content),
      )
    }

    /** The error fallback: a localized note plus the raw source block. */
    function ErrorCard({ t, text, message, children }) {
      return createElement('div', { className: 'dsh-diagram-view' },
        createElement('div', { className: 'dsh-diagram-view-error', role: 'note' },
          createElement('span', { className: 'dsh-diagram-view-error-text' }, text),
          message === undefined ? null : createElement('span', { className: 'dsh-diagram-view-error-detail' }, message),
        ),
        children,
      )
    }

    /**
     * The shared Markdown building blocks live in the platform's seed module
     * (the same module the shipped packages require): MarkdownText, its
     * delegate provider, and the plain fence code block. Loaded lazily and
     * shape-checked so a missing or changed export degrades instead of
     * crashing the preview.
     */
    let primitivesModule
    let primitivesError
    const loadPrimitives = () => {
      if (primitivesModule === undefined) {
        try {
          const module = loaderRequire('@deepseek-ai/dsh-client-ui-primitives')
          // React.memo and forwardRef wrap components into objects, so a
          // usable export is a function or a non-null object.
          const isComponent = value => typeof value === 'function' || (typeof value === 'object' && value !== null)
          primitivesModule = module !== null && typeof module === 'object'
            && isComponent(module.MarkdownText)
            && typeof module.MarkdownDelegateProvider === 'function'
            && typeof module.FenceCodeBlock === 'function' ? module : null
          if (primitivesModule === null) {
            primitivesError = 'unexpected module shape: '
              + (module !== null && typeof module === 'object' ? Object.keys(module).slice(0, 16).join(',') : String(module))
          }
        } catch (error) { primitivesModule = null; primitivesError = describeError(error) }
      }
      return primitivesModule
    }
    // The platform's shared Markdown module: the official UI bundles request
    // it at factory time, so match that timing. Wrapped above, so a failure
    // degrades the document preview instead of killing materialization.
    loadPrimitives()

    /**
     * Double-clicking a diagram opens the gallery. The gesture inherently
     * word-selects when it lands on text, so clear that selection instead of
     * treating it as a text-selection attempt (the single-click era rule).
     */
    function diagramDoubleClick(open) {
      return () => {
        try {
          const selection = window.getSelection()
          if (selection !== null && typeof selection.removeAllRanges === 'function') {
            selection.removeAllRanges()
          }
        } catch { /* ignore */ }
        open()
      }
    }

    const getPrimitivesError = () => primitivesError

    return {
      useStoreValue, useScheme, useDiagramSlot, useGalleryItem, usePreviewImageGallery, useCopyNote,
      DiagramCard, ErrorCard, diagramDoubleClick, loadPrimitives, getPrimitivesError,
    }
}
