/**
 * The PNG pipeline: SVG rasterization at export scale, image-tag
 * snapshots through fetch + createImageBitmap, the three-tier clipboard
 * copy ladder, and the theme-surface color probe. applyCopyImageResult
 * lives beside triggerDownload (lib/download.cjs) so the final
 * degradation step — auto-downloading the PNG — actually resolves.
 */
const { convertForeignObjectToSvgText, ensureSvgNamespaces, sizedSvgForRaster, colorReadsDark } = require('./render.cjs')
const { fileStemFor, triggerDownload } = require('./download.cjs')

/**
 * Export rasterization, learned from AionUi's diagramExport: size the SVG to
 * a fixed multiple of its natural box, load it through a blob URL, and paint
 * it on a canvas so PNG exports stay crisp on HiDPI screens.
 */
const PNG_EXPORT_SCALE = 2

/** Rasterize one diagram SVG into a PNG blob; transparent or filled bg. */
function rasterizeSvgToPng(svg, options) {
  const scale = (options && options.scale) || PNG_EXPORT_SCALE
  const background = options === undefined || options.background === undefined ? null : options.background
  return new Promise((resolve, reject) => {
    // foreignObject labels become plain text first, or the canvas taints.
    const textColor = colorReadsDark(background) ? '#e5e6eb' : '#1d2129'
    const prepared = convertForeignObjectToSvgText(ensureSvgNamespaces(svg), textColor)
    const markup = sizedSvgForRaster(prepared, scale)
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const image = new Image()
    let settled = false
    const cleanup = () => {
      window.clearTimeout(timer)
      URL.revokeObjectURL(url)
    }
    const timer = window.setTimeout(() => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error('rasterization timed out'))
    }, 4000)
    image.onload = () => {
      if (settled) return
      try {
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth || 1
        canvas.height = image.naturalHeight || 1
        const context = canvas.getContext('2d')
        if (context === null) throw new Error('canvas 2d context unavailable')
        if (background !== null && background !== 'transparent') {
          context.fillStyle = background
          context.fillRect(0, 0, canvas.width, canvas.height)
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        canvas.toBlob(result => {
          if (settled) return
          settled = true
          cleanup()
          if (result !== null) resolve(result)
          else reject(new Error('canvas toBlob failed'))
        }, 'image/png')
      } catch (error) {
        settled = true
        cleanup()
        reject(error)
      }
    }
    image.onerror = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error('svg rasterization failed'))
    }
    image.src = url
  })
}

/**
 * Copy a PNG blob through the legacy execCommand path — the fallback for
 * pages whose permission policy rejects navigator.clipboard.write, learned
 * from AionUi (Apache-2.0, reimplemented): an offscreen contentEditable
 * area holding the decoded image, selected, then copied.
 */
async function copyPngViaExecCommand(pngBlob) {
  const url = URL.createObjectURL(pngBlob)
  const container = document.createElement('div')
  container.contentEditable = 'true'
  container.style.position = 'fixed'
  container.style.left = '-9999px'
  const image = document.createElement('img')
  image.src = url
  container.appendChild(image)
  document.body.appendChild(container)
  try {
    await image.decode()
    const selection = window.getSelection()
    const range = document.createRange()
    range.selectNodeContents(container)
    if (selection !== null) {
      selection.removeAllRanges()
      selection.addRange(range)
    }
    if (document.execCommand('copy') !== true) throw new Error('execCommand copy returned false')
  } finally {
    if (window.getSelection() !== null) window.getSelection().removeAllRanges()
    document.body.removeChild(container)
    URL.revokeObjectURL(url)
  }
}

/**
 * Rasterize one image-kind gallery snapshot — an <img> wrapper, not SVG —
 * into a PNG blob. The bytes are fetched first (data:, blob:, same-origin
 * and CORS-enabled remotes all pass), then decoded through
 * createImageBitmap, so the canvas never taints. Non-CORS remote pictures
 * cannot be copied from a page at all; those degrade to the download path.
 */
async function rasterizeImageTagToPng(imgHtml, background) {
  const src = (/<img\b[^>]*\ssrc="([^"]*)"/i.exec(imgHtml)?.[1] ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
  if (src === '') throw new Error('image snapshot has no src')
  const response = await fetch(src)
  if (response.ok !== true) throw new Error('image fetch failed: ' + response.status)
  const blob = await response.blob()
  if ((blob.type ?? '') === 'image/png' && (background === null || background === 'transparent')) {
    return blob
  }
  if (typeof createImageBitmap !== 'function') throw new Error('createImageBitmap unavailable')
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('canvas 2d context unavailable')
  if (background !== null && background !== 'transparent') {
    context.fillStyle = background
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.drawImage(bitmap, 0, 0)
  if (typeof bitmap.close === 'function') bitmap.close()
  return await new Promise((resolve, reject) => {
    canvas.toBlob(result => {
      if (result !== null) resolve(result)
      else reject(new Error('canvas toBlob failed'))
    }, 'image/png')
  })
}

/** Rasterize any gallery snapshot — SVG diagrams and image wrappers alike. */
function rasterizeSnapshotToPng(svg, options) {
  return svg.startsWith('<img')
    ? rasterizeImageTagToPng(svg, options === undefined ? null : options.background)
    : rasterizeSvgToPng(svg, options)
}

/**
 * Copy one diagram SVG to the clipboard as a PNG image, AionUi's three-tier
 * ladder: the async clipboard API (blob Promise inside the ClipboardItem so
 * write() fires inside the click's activation window), then the settled
 * blob again, then the legacy execCommand copy. The result carries the
 * settled blob so a total refusal can still degrade to a download.
 */
async function copySvgImageToClipboard(svg, background) {
  const warn = message => {
    if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      console.warn('diagram-view: copy image:', message)
    }
  }
  const canWrite = typeof ClipboardItem === 'function'
    && typeof navigator === 'object' && navigator !== null && navigator.clipboard !== undefined
    && typeof navigator.clipboard.write === 'function'
  const raster = rasterizeSnapshotToPng(svg, { background })
  if (canWrite) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': raster })])
      return { ok: true }
    } catch (error) { warn('async clipboard rejected: ' + String(error && error.name)) }
  }
  let blob = null
  try { blob = await raster } catch (error) { warn('rasterization failed: ' + String(error && error.message)) }
  if (blob !== null) {
    if (canWrite) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
        return { ok: true }
      } catch (error) { warn('settled clipboard write rejected: ' + String(error && error.name)) }
    }
    try {
      await copyPngViaExecCommand(blob)
      return { ok: true }
    } catch (error) { warn('execCommand copy failed: ' + String(error && error.message)) }
  }
  return { ok: false, reason: 'all-tiers-failed', blob }
}

/** Turn a copy-image failure into the best available user outcome. */
function applyCopyImageResult(result, note, item) {
  if (result.ok === true) { note('copied'); return }
  if (typeof console !== 'undefined' && typeof console.warn === 'function') {
    console.warn('diagram-view: copy image failed:', result.reason)
  }
  if (result.blob !== null && item !== undefined) {
    // The clipboard said no; a downloaded PNG beats an empty hand.
    triggerDownload(fileStemFor(item) + '.png', 'image/png', result.blob)
    note('downloaded')
    return
  }
  note('failed')
}

/** The page's current surface color, for theme-matched PNG backgrounds. */
function themeSurfaceColor(fallback) {
  try {
    const value = getComputedStyle(document.body).getPropertyValue('--dsw-alias-bg-layer-1').trim()
    return value === '' ? fallback : value
  } catch {
    return fallback
  }
}

/** Locale key for one transient copy note state. */
function copyNoteKeyFor(state) {
  if (state === 'copied') return 'gallery.copied'
  if (state === 'downloaded') return 'gallery.copyImageDownloaded'
  return 'gallery.copyFailed'
}

module.exports = {
  PNG_EXPORT_SCALE, rasterizeSvgToPng, copyPngViaExecCommand, rasterizeImageTagToPng,
  rasterizeSnapshotToPng, copySvgImageToClipboard, applyCopyImageResult, themeSurfaceColor, copyNoteKeyFor,
}
