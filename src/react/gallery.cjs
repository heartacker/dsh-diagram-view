/**
 * The full-screen gallery: one frame-wide overlay paging through the
 * session's diagrams like a photo album — keyboard/mouse/touch paging,
 * zoom and pan, immersive mode, copy-image, the export menu, batch SVG
 * download, and the single-file HTML album.
 */
module.exports = function initGallery(deps) {
    const { React, core, store, constants, render, raster, download, i18n } = deps
    const { createElement, useEffect, useRef, useState } = React
    const { useStoreValue } = core
    const { galleryStore, galleryActions, itemsInDomOrder } = store
    const { svgNaturalSize } = render
    const { clampScale, fitScaleFor, GALLERY_MIN_SCALE, GALLERY_MAX_SCALE, GALLERY_ZOOM_STEP, GALLERY_PAN_STEP } = constants
    const { copySvgImageToClipboard, themeSurfaceColor, applyCopyImageResult, rasterizeSnapshotToPng, copyNoteKeyFor } = raster
    const { fileStemFor, fileNameFor, triggerDownload, buildHtmlAlbum } = download
    const { fallbackT } = i18n

    /**
     * The open gallery overlay: one full-frame viewer for the session's
     * diagrams, like a photo album. Mounted only while the gallery is open.
     */
    function GalleryOverlayActive({ state, t = fallbackT }) {
      const open = state.open
      const items = itemsInDomOrder(state.items.filter(item => item.sessionId === open.sessionId))
      // The opened id can vanish between click and render (a remounted card
      // gets a fresh id); fall back to the first item instead of an empty
      // stage, so the overlay never opens onto nothing.
      const activeIndex = Math.max(0, items.findIndex(item => item.id === open.activeId))
      const active = items.length > 0 ? items[activeIndex] : null
      const rootRef = useRef(null)
      const stageRef = useRef(null)
      const canvasRef = useRef(null)
      const naturalRef = useRef({ width: 800, height: 600 })
      const [view, setView] = useState({ base: 1, zoom: 1, x: 0, y: 0 })
      const [panning, setPanning] = useState(false)
      const [immersive, setImmersive] = useState(false)
      const [edgeZone, setEdgeZone] = useState(null)
      const suppressClickRef = useRef(false)
      const [copyNote, setCopyNote] = useState(null)
      // The export popover: a small format menu (SVG / PNG light / dark /
      // transparent) that closes on outside mousedown, like AionUi's save menu.
      const [exportMenuOpen, setExportMenuOpen] = useState(false)
      const exportMenuRef = useRef(null)
      useEffect(() => {
        if (exportMenuOpen !== true) return undefined
        const closeMenus = event => {
          if (exportMenuRef.current === null || exportMenuRef.current.contains(event.target) === false) {
            setExportMenuOpen(false)
          }
        }
        document.addEventListener('mousedown', closeMenus)
        return () => { document.removeEventListener('mousedown', closeMenus) }
      }, [exportMenuOpen])
      const dragRef = useRef(null)
      // Touch gesture state: every finger on the stage, and the active pinch.
      const pointersRef = useRef(null)
      if (pointersRef.current === null) pointersRef.current = new Map()
      const pinchRef = useRef(null)
      const rightDragRef = useRef(false)
      const single = items.length <= 1
      const effectiveScale = view.base * view.zoom

      // Focus the dialog, trap the page scroll, and restore both — plus the
      // trigger's focus — on close.
      useEffect(() => {
        const root = rootRef.current
        const trigger = document.activeElement
        if (root !== null) root.focus()
        const body = document.body
        const previousOverflow = body.style.overflow
        body.style.overflow = 'hidden'
        return () => {
          body.style.overflow = previousOverflow
          if (trigger !== null && trigger !== root && typeof trigger.focus === 'function' && document.contains(trigger)) trigger.focus()
        }
      }, [])

      // Pin each diagram to its natural pixel size, then fit it inside the
      // stage through the transform alone: the fit is a computed base scale
      // (never above natural), zoom multiplies it, and 1:1 means exactly the
      // natural size. CSS never resizes the SVG, so nothing is ever stretched
      // or rasterized at the wrong resolution.
      useEffect(() => {
        const canvas = canvasRef.current
        const stage = stageRef.current
        if (canvas === null || stage === null) return undefined
        const svg = canvas.querySelector('svg')
        if (svg !== null) {
          const { width, height } = svgNaturalSize(svg)
          svg.setAttribute('width', String(width))
          svg.setAttribute('height', String(height))
          // Library-injected caps (mermaid's inline max-width) would fight the
          // natural-size base; the transform owns all scaling here.
          svg.style.maxWidth = 'none'
          naturalRef.current = { width, height }
          setView({ base: fitScaleFor(width, height, stage), zoom: 1, x: 0, y: 0 })
          return undefined
        }
        const img = canvas.querySelector('img')
        if (img === null) {
          setView({ base: 1, zoom: 1, x: 0, y: 0 })
          return undefined
        }
        const fitImg = () => {
          const width = img.naturalWidth || 800
          const height = img.naturalHeight || 600
          img.style.maxWidth = 'none'
          naturalRef.current = { width, height }
          setView({ base: fitScaleFor(width, height, stage), zoom: 1, x: 0, y: 0 })
        }
        if (img.complete && img.naturalWidth > 0) {
          fitImg()
          return undefined
        }
        setView({ base: 1, zoom: 1, x: 0, y: 0 })
        img.addEventListener('load', fitImg)
        return () => { img.removeEventListener('load', fitImg) }
      }, [active === null ? '' : active.id])

      // A resized window refits the current diagram.
      useEffect(() => {
        const onResize = () => {
          const stage = stageRef.current
          if (stage === null) return
          const { width, height } = naturalRef.current
          setView(prev => ({ ...prev, base: fitScaleFor(width, height, stage) }))
        }
        window.addEventListener('resize', onResize)
        return () => { window.removeEventListener('resize', onResize) }
      }, [])

      // Wheel zoom needs a non-passive native listener.
      useEffect(() => {
        const stage = stageRef.current
        if (stage === null) return undefined
        const onWheel = event => {
          event.preventDefault()
          const direction = event.deltaY > 0 ? -1 : 1
          setView(prev => ({ ...prev, zoom: clampScale(prev.zoom + direction * GALLERY_ZOOM_STEP) }))
        }
        stage.addEventListener('wheel', onWheel, { passive: false })
        return () => { stage.removeEventListener('wheel', onWheel) }
      }, [])

      // Clear the transient copy note.
      useEffect(() => {
        if (copyNote === null) return undefined
        const timer = window.setTimeout(() => { setCopyNote(null) }, 1500)
        return () => { window.clearTimeout(timer) }
      }, [copyNote])

      if (active === null) return null
      const goTo = index => {
        const next = items[index]
        if (next !== undefined && next.id !== active.id) galleryActions.navigate(next.id)
      }
      const zoomBy = delta => {
        setView(prev => ({ ...prev, zoom: clampScale(prev.zoom + delta) }))
      }
      // WASD pans the viewport, camera-style: W looks up, so the picture
      // slides down and content above enters view — matching mouse dragging
      // and document scrolling, not flicking the picture.
      const panBy = (dx, dy) => {
        setView(prev => ({ ...prev, x: prev.x + dx, y: prev.y + dy }))
      }
      // Whether the scaled diagram overflows the stage, and panning is due.
      const contentOverflows = () => {
        const stage = stageRef.current
        if (stage === null) return false
        return naturalRef.current.width * effectiveScale > stage.clientWidth + 4
          || naturalRef.current.height * effectiveScale > stage.clientHeight + 4
      }
      const onStagePointerDown = event => {
        if (event.button !== 0 && event.button !== 2) return
        // Every stage finger joins the pinch map first.
        pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (pointersRef.current.size === 2) {
          // A second finger ends any pan or swipe and starts a pinch.
          dragRef.current = null
          setPanning(false)
          const points = [...pointersRef.current.values()]
          pinchRef.current = {
            startDist: Math.max(1, Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)),
            startZoom: view.zoom,
          }
          suppressClickRef.current = true
          return
        }
        // Both buttons pan at any zoom — dragging moves the picture even
        // while it fits, matching what a hand expects; a plain right-click
        // without movement keeps the native context menu. Only a touch
        // finger on a fitting diagram still tracks a paging swipe.
        const touchSwipe = event.pointerType === 'touch' && contentOverflows() !== true
        if (touchSwipe !== true) {
          event.preventDefault()
          try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* ignore */ }
          setPanning(true)
          dragRef.current = {
            mode: 'pan',
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            originX: view.x,
            originY: view.y,
            right: event.button === 2,
            moved: false,
          }
          return
        }
        dragRef.current = {
          mode: 'swipe',
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          moved: false,
        }
      }
      const onStagePointerMove = event => {
        // Proximity reveal: only the edge the pointer actually approaches
        // shows its chevron, not both on any stage hover.
        {
          const stage = stageRef.current
          if (stage !== null) {
            const rect = stage.getBoundingClientRect()
            const near = Math.min(110, Math.max(64, rect.width * 0.22))
            const zone = event.clientX - rect.left < near ? 'prev'
              : rect.right - event.clientX < near ? 'next'
              : null
            setEdgeZone(prev => (prev === zone ? prev : zone))
          }
        }
        if (pointersRef.current.has(event.pointerId)) {
          pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
        }
        if (pinchRef.current !== null && pointersRef.current.size >= 2) {
          const points = [...pointersRef.current.values()]
          const dist = Math.max(1, Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y))
          const zoom = Math.min(GALLERY_MAX_SCALE, Math.max(GALLERY_MIN_SCALE,
            pinchRef.current.startZoom * dist / pinchRef.current.startDist))
          setView(prev => ({ ...prev, zoom, x: 0, y: 0 }))
          return
        }
        const drag = dragRef.current
        if (drag === null || drag.pointerId !== event.pointerId) return
        if (drag.moved !== true
          && Math.abs(event.clientX - drag.startX) + Math.abs(event.clientY - drag.startY) > 4) {
          drag.moved = true
          // The click a browser fires after this drag must not toggle chrome.
          suppressClickRef.current = true
        }
        if (drag.mode === 'swipe') return
        setView(prev => ({ ...prev, x: drag.originX + event.clientX - drag.startX, y: drag.originY + event.clientY - drag.startY }))
      }
      const endPan = event => {
        if (event !== undefined) pointersRef.current.delete(event.pointerId)
        if (pointersRef.current.size < 2) pinchRef.current = null
        const drag = dragRef.current
        if (drag === null || (event !== undefined && drag.pointerId !== event.pointerId)) return
        dragRef.current = null
        setPanning(false)
        if (drag.moved === true) {
          // Swallow the click that follows this drag, then clear the flag:
          // the browser dispatches click before any timer runs, but a drag
          // that ends without a click (a right-drag, say) must not leave the
          // flag stuck and eat the NEXT real click.
          window.setTimeout(() => { suppressClickRef.current = false }, 0)
        }
        if (drag.mode === 'swipe') {
          const endX = event !== undefined ? event.clientX : drag.startX
          const endY = event !== undefined ? event.clientY : drag.startY
          const dx = endX - drag.startX
          const dy = endY - drag.startY
          if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            goTo(dx < 0 ? activeIndex + 1 : activeIndex - 1)
          }
          return
        }
        // Windows fires contextmenu after the right button lifts; remember a
        // genuine right-drag so the stage can swallow that menu.
        if (drag.right === true && drag.moved === true) rightDragRef.current = true
      }
      const onStageContextMenu = event => {
        if (rightDragRef.current !== true) return
        rightDragRef.current = false
        event.preventDefault()
      }
      // Mouse back/forward side buttons page the gallery from anywhere in
      // it, and swallow the browser's history navigation while open.
      const onRootPointerDown = event => {
        if (event.button === 3) { event.preventDefault(); goTo(activeIndex - 1) }
        else if (event.button === 4) { event.preventDefault(); goTo(activeIndex + 1) }
      }
      // The browser's side-button history navigation is the default action
      // of the release, not the press: a preventDefault on pointerdown alone
      // does not stop Chromium from leaving the page. Swallow the release
      // and the auxclick as well, so paging never navigates history.
      const onRootSideButtonRelease = event => {
        if (event.button === 3 || event.button === 4) event.preventDefault()
      }
      // Windows Chromium moves keyboard focus to the app menu bar when a
      // bare Alt lifts — a keydown preventDefault cannot stop it. Swallowing
      // the Alt keyup keeps the gallery holding the keyboard after Alt+C.
      const onRootKeyUp = event => {
        if (event.key === 'Alt') event.preventDefault()
      }
      const onRootKeyDown = event => {
        if (event.defaultPrevented === true) return
        // Clipboard and export shortcuts come first, matched on physical
        // key codes so IMEs and AltGr layouts cannot mangle them: Ctrl+C
        // copies the picture, Alt+C the source, Ctrl+D pops the export menu.
        if (event.ctrlKey === true && event.code === 'KeyC') {
          event.preventDefault()
          event.stopPropagation()
          copyImageActive()
          return
        }
        if (event.altKey === true && event.code === 'KeyC') {
          event.preventDefault()
          event.stopPropagation()
          copySource()
          return
        }
        if (event.ctrlKey === true && event.code === 'KeyD') {
          event.preventDefault()
          event.stopPropagation()
          setExportMenuOpen(prev => !prev)
          return
        }
        if (event.key === 'Escape') { event.stopPropagation(); galleryActions.close() }
        else if (event.key === 'ArrowLeft') goTo(activeIndex - 1)
        else if (event.key === 'ArrowRight') goTo(activeIndex + 1)
        else if (event.key === 'ArrowUp') { event.preventDefault(); zoomBy(GALLERY_ZOOM_STEP) }
        else if (event.key === 'ArrowDown') { event.preventDefault(); zoomBy(-GALLERY_ZOOM_STEP) }
        // WASD pans the viewport on physical key codes, IME-proof: W looks
        // up (picture slides down), D looks right (picture slides left) —
        // the same direction a drag would go.
        else if (event.code === 'KeyW') panBy(0, GALLERY_PAN_STEP)
        else if (event.code === 'KeyS') panBy(0, -GALLERY_PAN_STEP)
        else if (event.code === 'KeyA') panBy(GALLERY_PAN_STEP, 0)
        else if (event.code === 'KeyD') panBy(-GALLERY_PAN_STEP, 0)
        else if (event.key === ' ') {
          // Space toggles immersive, mirroring a stage click; preventDefault
          // keeps any focused button from double-firing.
          event.preventDefault()
          setImmersive(prev => !prev)
        }
        else if (event.key === '1') {
          setView(prev => ({ ...prev, zoom: prev.base > 0 ? 1 / prev.base : 1, x: 0, y: 0 }))
        }
      }
      const onStageDoubleClick = () => {
        setView(prev => {
          if (prev.zoom > 1.001) return { ...prev, zoom: 1, x: 0, y: 0 }
          const natural = prev.base > 0 ? 1 / prev.base : 1
          return { ...prev, zoom: clampScale(Math.max(natural, 2)), x: 0, y: 0 }
        })
      }
      // A clean single click on the stage toggles the chrome (immersive
      // viewing); a click that ends a pan gesture never counts. Esc and the
      // header's close button remain the ways out.
      const onStageClick = event => {
        if (event.target !== event.currentTarget) return
        if (suppressClickRef.current === true) {
          suppressClickRef.current = false
          return
        }
        setImmersive(prev => !prev)
      }
      const copySource = () => {
        const text = active.code ?? ''
        if (navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(() => { setCopyNote('copied') }, () => { setCopyNote('failed') })
        } else {
          setCopyNote('failed')
        }
      }
      // Ctrl+C / 🖼: the active diagram onto the clipboard as a PNG bitmap,
      // theme backdrop baked in so pasted images stay readable anywhere.
      const copyImageActive = () => {
        copySvgImageToClipboard(svgForDownload(), themeSurfaceColor('#ffffff'))
          .then(result => { applyCopyImageResult(result, setCopyNote, active) }, () => { setCopyNote('failed') })
      }
      // The export menu: SVG keeps the vector path; PNG rasterizes at 2x with
      // the chosen backdrop painted under the picture.
      const exportActive = format => {
        setExportMenuOpen(false)
        if (format === 'svg') { downloadSvg(); return }
        const background = format === 'transparent' ? 'transparent' : format === 'dark' ? '#1d2129' : '#ffffff'
        rasterizeSnapshotToPng(svgForDownload(), { background })
          .then(blob => {
            const url = URL.createObjectURL(blob)
            const anchor = document.createElement('a')
            anchor.href = url
            anchor.download = fileStemFor(active) + '.png'
            anchor.click()
            window.setTimeout(() => { URL.revokeObjectURL(url) }, 1000)
          })
          .catch(() => { setCopyNote('failed') })
      }
      // A math snapshot wraps KaTeX HTML; the page stylesheet styles it here
      // but a standalone file needs the rules embedded to keep the layout.
      const svgForDownload = () => {
        if (active.kind !== 'math') return active.svg
        let css = ''
        try {
          const chunks = []
          for (const sheet of document.styleSheets) {
            let rules
            try { rules = [...sheet.cssRules] } catch { continue }
            for (const rule of rules) {
              if (rule.cssText.toLowerCase().includes('katex')) chunks.push(rule.cssText)
            }
          }
          css = chunks.join('\n')
        } catch { /* download the raw snapshot */ }
        if (css === '') return active.svg
        return active.svg.replace(/<svg\b([^>]*)>/i, (match, attrs) =>
          '<svg' + attrs + '><style><![CDATA[' + css + ']]></style>')
      }
      const downloadSvg = () => {
        const blob = new Blob([svgForDownload()], { type: 'image/svg+xml' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = fileStemFor(active) + '.svg'
        anchor.click()
        window.setTimeout(() => { URL.revokeObjectURL(url) }, 1000)
      }

      return createElement('div', {
        ref: rootRef,
        className: 'dsh-diagram-view-gallery',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('gallery.label'),
        tabIndex: -1,
        'data-immersive': immersive === true ? 'true' : 'false',
        onPointerDown: onRootPointerDown,
        onPointerUp: onRootSideButtonRelease,
        onAuxClick: onRootSideButtonRelease,
        onKeyDown: onRootKeyDown,
        onKeyUp: onRootKeyUp,
      },
        createElement('div', { className: 'dsh-diagram-view-gallery-top' },
          createElement('div', { className: 'dsh-diagram-view-gallery-head' },
            createElement('span', { className: 'dsh-diagram-view-gallery-kind' }, t('gallery.kind.' + (active.kind ?? 'mermaid'))),
            createElement('span', { className: 'dsh-diagram-view-gallery-title', title: active.title ?? undefined }, active.title ?? t('diagram.label')),
          ),
          single ? null : createElement('span', { className: 'dsh-diagram-view-gallery-counter' }, t('gallery.counter', { index: activeIndex + 1, total: items.length })),
          createElement('span', { className: 'dsh-diagram-view-gallery-spacer' }),
          copyNote === null ? null : createElement('span', { className: copyNote === 'copied' ? 'dsh-diagram-view-gallery-copied' : 'dsh-diagram-view-gallery-failed' }, t(copyNoteKeyFor(copyNote))),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.help'), title: t('gallery.helpTooltip') }, 'ⓘ'),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.zoomOut'), title: t('gallery.zoomOut'), disabled: view.zoom <= GALLERY_MIN_SCALE + 0.001, onClick: () => { zoomBy(-GALLERY_ZOOM_STEP) } }, '−'),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.zoomIn'), title: t('gallery.zoomIn'), disabled: view.zoom >= GALLERY_MAX_SCALE - 0.001, onClick: () => { zoomBy(GALLERY_ZOOM_STEP) } }, '+'),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.zoomReset'), title: t('gallery.zoomReset'), onClick: () => { setView(prev => ({ ...prev, zoom: prev.base > 0 ? 1 / prev.base : 1, x: 0, y: 0 })) } }, '1:1'),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', disabled: active.kind === 'image', onClick: copySource, title: t('gallery.copySource') + ' (Alt+C)' }, t('gallery.copySource')),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.copyImage'), title: t('gallery.copyImage') + ' (Ctrl+C)', onClick: copyImageActive }, '🖼'),
          createElement('span', { className: 'dsh-diagram-view-gallery-export', ref: exportMenuRef },
            createElement('button', {
              type: 'button',
              className: 'dsh-diagram-view-gallery-button',
              'aria-label': t('gallery.export.menu'),
              title: t('gallery.export.menu') + ' (Ctrl+D)',
              'data-open': exportMenuOpen === true ? 'true' : 'false',
              onClick: () => { setExportMenuOpen(prev => !prev) },
            }, '⤓ ' + t('gallery.export.menu')),
            exportMenuOpen === true ? createElement('div', { className: 'dsh-diagram-view-gallery-export-menu', role: 'menu' },
              createElement('button', { type: 'button', role: 'menuitem', disabled: active.kind === 'image', onClick: () => { exportActive('svg') } }, t('gallery.export.svg')),
              createElement('button', { type: 'button', role: 'menuitem', onClick: () => { exportActive('light') } }, t('gallery.export.pngLight')),
              createElement('button', { type: 'button', role: 'menuitem', onClick: () => { exportActive('dark') } }, t('gallery.export.pngDark')),
              createElement('button', { type: 'button', role: 'menuitem', onClick: () => { exportActive('transparent') } }, t('gallery.export.pngTransparent')),
            ) : null,
          ),
          single ? null : createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.downloadAll'), title: t('gallery.downloadAll'), onClick: () => {
            items.forEach((item, index) => {
              if (typeof item.svg === 'string' && item.svg.startsWith('<svg')) {
                triggerDownload(fileNameFor(item, index) + '.svg', 'image/svg+xml', item.svg)
              }
            })
          } }, '⤓*'),
          single ? null : createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.exportAlbum'), title: t('gallery.exportAlbum'), onClick: () => {
            triggerDownload('diagrams-album.html', 'text/html', buildHtmlAlbum(items, t))
          } }, '▤'),
          createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.close'), title: t('gallery.close'), onClick: () => { galleryActions.close() } }, '✕'),
        ),
        createElement('div', {
          ref: stageRef,
          className: 'dsh-diagram-view-gallery-stage',
          onPointerDown: onStagePointerDown,
          onPointerMove: onStagePointerMove,
          onPointerUp: endPan,
          onPointerCancel: endPan,
          onPointerLeave: () => { setEdgeZone(null) },
          onClick: onStageClick,
          onDoubleClick: onStageDoubleClick,
          onContextMenu: onStageContextMenu,
        },
          createElement('div', {
            ref: canvasRef,
            className: 'dsh-diagram-view-gallery-canvas',
            'data-panning': panning ? 'true' : 'false',
            style: { transform: 'translate(' + view.x + 'px, ' + view.y + 'px) scale(' + effectiveScale + ')' },
            dangerouslySetInnerHTML: { __html: active.svg },
          }),
          // Edge paging zones: quick mouse flipping without leaving the
          // stage; they answer to hover even while immersive hides chrome.
          single ? null : createElement('button', {
            type: 'button',
            className: 'dsh-diagram-view-gallery-edge dsh-diagram-view-gallery-edge-prev',
            'data-near': edgeZone === 'prev' ? 'true' : 'false',
            'aria-label': t('gallery.prev'),
            title: t('gallery.prev'),
            disabled: activeIndex <= 0,
            onClick: () => { goTo(activeIndex - 1) },
          }, '‹'),
          single ? null : createElement('button', {
            type: 'button',
            className: 'dsh-diagram-view-gallery-edge dsh-diagram-view-gallery-edge-next',
            'data-near': edgeZone === 'next' ? 'true' : 'false',
            'aria-label': t('gallery.next'),
            title: t('gallery.next'),
            disabled: activeIndex >= items.length - 1,
            onClick: () => { goTo(activeIndex + 1) },
          }, '›'),
        ),
        single ? null : createElement('div', { className: 'dsh-diagram-view-gallery-footer' },
          createElement('div', { className: 'dsh-diagram-view-gallery-nav' },
            createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.prev'), title: t('gallery.prev'), disabled: activeIndex <= 0, onClick: () => { goTo(activeIndex - 1) } }, '‹'),
            createElement('span', { className: 'dsh-diagram-view-gallery-counter' }, t('gallery.counter', { index: activeIndex + 1, total: items.length })),
            createElement('button', { type: 'button', className: 'dsh-diagram-view-gallery-button', 'aria-label': t('gallery.next'), title: t('gallery.next'), disabled: activeIndex >= items.length - 1, onClick: () => { goTo(activeIndex + 1) } }, '›'),
          ),
          createElement('div', { className: 'dsh-diagram-view-gallery-thumbs' },
            items.map(item => createElement('button', {
              key: item.id,
              type: 'button',
              className: 'dsh-diagram-view-gallery-thumb',
              'data-active': item.id === active.id ? 'true' : 'false',
              'aria-label': item.title ?? t('diagram.label'),
              title: item.title ?? t('diagram.label'),
              onClick: () => { galleryActions.navigate(item.id) },
              dangerouslySetInnerHTML: { __html: item.svg },
            })),
          ),
        ),
      )
    }

    /** Gallery overlay entry: renders nothing while the gallery is closed. */
    function GalleryOverlay(props) {
      const state = useStoreValue(galleryStore)
      if (state.open === null) return null
      return createElement(GalleryOverlayActive, { ...props, state })
    }

    return { GalleryOverlay }
}
