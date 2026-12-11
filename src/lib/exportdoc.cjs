/**
 * The document-preview export pipeline: snapshot the rendered .md preview
 * into a single-file offline HTML, then download it or print it to PDF.
 *
 * The snapshot is DOM-driven, never source-driven — the preview is cloned
 * exactly as rendered (diagrams inline as SVG, KaTeX as its own spans),
 * every stylesheet rule that shapes the subtree is harvested from the live
 * page with its var() tokens resolved against the current theme, and
 * images are re-fetched into data: URLs so the file browses offline. What
 * the preview shows is what the export contains; there is no second
 * renderer to drift out of sync.
 *
 * PDF rides the browser's own print pipeline: the same standalone HTML
 * loads in a hidden same-origin iframe and print() opens the system
 * dialog, where "Save as PDF" writes a faithful copy — page margins and
 * unbroken figures included, app chrome excluded.
 */
const { escapeHtml } = require('./download.cjs')

/** One image's inline budget; past it the original URL stays in the file. */
const IMAGE_INLINE_LIMIT_BYTES = 24 * 1024 * 1024

/** Per-image fetch budget before the original URL stays in the file. */
const IMAGE_FETCH_TIMEOUT_MS = 6000

/** var(--name) and var(--name, fallback), fallback nesting tolerated. */
const CSS_VAR_PATTERN = /var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*?)\s*)?\)/g

/** Pseudo-elements select nothing through querySelector; strip to match. */
const PSEUDO_ELEMENT_PATTERN = /::[a-zA-Z-]+/g

/** Transient pseudo-classes never match a static snapshot; strip to match. */
const TRANSIENT_PSEUDO_CLASS_PATTERN = /:(?:hover|active|focus|focus-visible|focus-within)\b/g

/** Ancestor classes worth carrying into the export wrapper (combinator
 * context like `html.dark`/`.theme-x .katex` keeps matching). */
function ancestorClassesOf(root) {
  const tokens = []
  const seen = new Set()
  for (let node = root.parentElement; node !== null && node.nodeType === 1; node = node.parentElement) {
    for (const token of Array.from(node.classList ?? [])) {
      if (token === '' || seen.has(token)) continue
      seen.add(token)
      tokens.push(token)
    }
  }
  return tokens
}

/** The resolver chain for one rule: its matched element up to <html>. */
function ancestorChainOf(element) {
  const chain = []
  for (let node = element; node !== null && node.nodeType === 1; node = node.parentElement) chain.push(node)
  return chain
}

/** Read one custom property from the first chain element that defines it. */
function readCustomProperty(chain, name) {
  for (const element of chain) {
    try {
      const value = getComputedStyle(element).getPropertyValue(name)
      if (typeof value === 'string' && value.trim() !== '') return value.trim()
    } catch { /* keep walking the chain */ }
  }
  return null
}

/**
 * Resolve every var() token in one CSS text against a resolver chain.
 * Nested var() (a fallback that is itself a var) settles over repeated
 * passes; unresolvable tokens without a fallback stay verbatim — a dead
 * variable is a styling nick, never a broken file.
 */
function resolveCssVars(css, chain, cache) {
  if (css.includes('var(') !== true) return css
  for (let pass = 0; pass < 4 && css.includes('var(') === true; pass += 1) {
    css = css.replace(CSS_VAR_PATTERN, (token, name, fallback) => {
      let value = cache.get(name)
      if (value === undefined) {
        value = readCustomProperty(chain, name)
        cache.set(name, value)
      }
      if (value !== null && value !== undefined) return value
      if (fallback !== undefined && fallback.trim() !== '') return fallback
      return token
    })
  }
  return css
}

/** The match-ready form of one selector: pseudo fluff stripped. */
function matchableSelector(selector) {
  return selector.replace(PSEUDO_ELEMENT_PATTERN, '').replace(TRANSIENT_PSEUDO_CLASS_PATTERN, '')
}

/**
 * Whether one selector matches anything the preview renders: the root
 * itself or any descendant. Combinators may lean on ancestors outside the
 * subtree (`.pane .katex`), which is exactly what the export wrapper's
 * carried classes reproduce.
 */
function matchesWithin(root, selector) {
  const clean = matchableSelector(selector)
  if (clean === '') return false
  try {
    if (typeof root.matches === 'function' && root.matches(clean)) return true
    return root.querySelector(clean) !== null
  } catch { /* invalid or exotic selector: skip the rule */ }
  return false
}

/** The element a matched rule styles, for that rule's var() resolution. */
function resolveElementFor(root, selector) {
  const clean = matchableSelector(selector)
  try {
    const hit = root.querySelector(clean)
    if (hit !== null) return hit
  } catch { /* fall back to the root */ }
  return root
}

/** Rewrite relative url() targets in one rule against its sheet's origin. */
const CSS_URL_PATTERN = /url\(\s*(['"]?)([^'")]*)\1\s*\)/g
function rewriteCssUrls(cssText, base) {
  if (typeof base !== 'string' || base === '') return cssText
  return cssText.replace(CSS_URL_PATTERN, (all, quote, url) => {
    if (url === '' || url.startsWith('#') || /^(?:data:|blob:|https?:|[a-z][a-z\d+.-]*:\/\/)/i.test(url) === true) return all
    try { return 'url("' + new URL(url, base).href + '")' } catch { return all }
  })
}

/**
 * Harvest the stylesheet rules that shape the preview subtree: style rules
 * matching within it (their var() tokens resolved against the live theme),
 * @font-face rules with url() targets made absolute, and grouping rules
 * (@media/@supports/@layer) re-wrapped around whatever survived inside.
 * @keyframes frames drop — a static snapshot has nothing to animate, and
 * echarts' own animation CSS travels inside its SVG markup anyway.
 */
function harvestStyles(root) {
  if (typeof document !== 'object' || document === null) return ''
  let sheets = []
  try { sheets = Array.from(document.styleSheets) } catch { sheets = [] }
  const chunks = []
  for (const sheet of sheets) {
    let rules
    try { rules = Array.from(sheet.cssRules) } catch { continue } // cross-origin sheet
    const base = typeof sheet.href === 'string' && sheet.href !== '' ? sheet.href : document.baseURI
    chunks.push(walkRules(rules, root, base))
  }
  return chunks.filter(chunk => chunk !== '').join('\n')
}

function walkRules(rules, root, base) {
  const kept = []
  for (const rule of rules) {
    const cssText = typeof rule.cssText === 'string' ? rule.cssText : ''
    if (cssText === '') continue
    const brace = cssText.indexOf('{')
    const head = (brace === -1 ? cssText : cssText.slice(0, brace)).trim()
    // At-rules branch by their head; a plain selector is a style rule —
    // CSSStyleRule carries a (usually empty) cssRules of its own since
    // CSS nesting, so cssRules alone cannot tell the two apart.
    if (head.startsWith('@') === true) {
      if (/^@font-face\b/i.test(head) === true) {
        kept.push(rewriteCssUrls(cssText, base))
        continue
      }
      if (/^@(?:-webkit-)?keyframes\b/i.test(head) === true) continue
      if (/^@import\b/i.test(head) === true) {
        // @import carries its sheet out-of-band; fold the rules in.
        if (typeof rule.styleSheet === 'object' && rule.styleSheet !== null) {
          let imported
          try { imported = Array.from(rule.styleSheet.cssRules) } catch { imported = null }
          if (imported !== null) {
            const inner = walkRules(imported, root, typeof rule.href === 'string' ? rule.href : base)
            if (inner !== '') kept.push(inner)
          }
        }
        continue
      }
      // Grouping at-rules (@media/@supports/@layer/@container) recurse;
      // only surviving children re-wrap. Others (@page/@namespace/…)
      // never style the subtree.
      if (typeof rule.cssRules === 'object' && rule.cssRules !== null && rule.cssRules.length > 0) {
        const inner = walkRules(Array.from(rule.cssRules), root, base)
        if (inner !== '') kept.push(head + '{' + inner + '}')
      }
      continue
    }
    if (typeof rule.selectorText === 'string' && rule.selectorText !== '') {
      if (matchesWithin(root, rule.selectorText) !== true) continue
      const chain = ancestorChainOf(resolveElementFor(root, rule.selectorText))
      kept.push(resolveCssVars(cssText, chain, new Map()))
    }
  }
  return kept.join('\n')
}

/**
 * Clone the preview root for serialization: the export bar and every
 * button leave (dead chrome in a static file), React-controlled
 * textareas become pre elements carrying their live text (a controlled
 * value never serializes), canvas bitmaps — blank in any clone — are
 * painted into imgs from the live originals, and fixed-pixel SVG boxes
 * gain viewBox scaling so wide diagrams fit the exported page.
 */
function sanitizeClone(root) {
  const clone = root.cloneNode(true)
  for (const node of Array.from(clone.querySelectorAll('.dsh-diagram-view-docexport, button'))) node.remove()
  const textareas = Array.from(root.querySelectorAll('textarea'))
  const clonedTextareas = Array.from(clone.querySelectorAll('textarea'))
  textareas.forEach((original, index) => {
    const twin = clonedTextareas[index]
    if (twin === undefined) return
    const pre = document.createElement('pre')
    pre.className = twin.className
    pre.textContent = typeof original.value === 'string' ? original.value : ''
    twin.replaceWith(pre)
  })
  const canvases = Array.from(root.querySelectorAll('canvas'))
  const clonedCanvases = Array.from(clone.querySelectorAll('canvas'))
  canvases.forEach((original, index) => {
    const twin = clonedCanvases[index]
    if (twin === undefined) return
    try {
      const url = original.toDataURL('image/png')
      if (url !== 'data:,' && url !== '') {
        const image = document.createElement('img')
        image.src = url
        image.alt = ''
        twin.replaceWith(image)
      }
    } catch { /* a tainted canvas stays as an empty box */ }
  })
  for (const image of Array.from(clone.querySelectorAll('img'))) {
    // The gallery sync stamps a zoom cursor on preview images; a static
    // file has nothing to zoom.
    if (image.style.cursor !== '') image.style.cursor = ''
  }
  for (const svg of Array.from(clone.querySelectorAll('svg'))) {
    // Styled boxes (echarts fills its container, markmap is 100%) render
    // exactly as live; only attribute-sized boxes become scalable.
    const style = svg.getAttribute('style') ?? ''
    if (/(?:^|[-;])\s*(?:max-)?width\s*:/i.test(style) === true) continue
    const width = parseFloat(svg.getAttribute('width'))
    const height = parseFloat(svg.getAttribute('height'))
    if (!(width > 0) || !(height > 0)) continue
    if (svg.getAttribute('viewBox') === null) svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height)
    svg.setAttribute('style', (style === '' ? '' : style.replace(/;\s*$/, '') + ';') + 'max-width:100%;height:auto')
  }
  return clone
}

/** Read one fetched blob as a data: URL; null never rejects. */
function readBlobAsDataUrl(blob) {
  return new Promise(resolve => {
    try {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    } catch { resolve(null) }
  })
}

/** Fetch one image URL into a data: URL, or null when it cannot be read. */
async function fetchAsDataUrl(src) {
  try {
    if (typeof fetch !== 'function') return null
    const response = await Promise.race([
      fetch(src),
      new Promise((_, reject) => window.setTimeout(() => reject(new Error('image fetch timed out')), IMAGE_FETCH_TIMEOUT_MS)),
    ])
    if (response.ok !== true) return null
    const blob = await response.blob()
    if (blob.size > IMAGE_INLINE_LIMIT_BYTES) return null
    return await readBlobAsDataUrl(blob)
  } catch { return null }
}

/**
 * Inline every fetchable image in the clone — HTML <img> srcs and SVG
 * <image> hrefs alike — as data: URLs so the exported file browses
 * offline. data: sources are already portable; anything the page cannot
 * re-fetch (a dead remote, a non-CORS picture) keeps its URL and simply
 * needs the network, like the album export before it.
 */
async function inlineImages(clone) {
  const targets = []
  for (const image of Array.from(clone.querySelectorAll('img'))) {
    const src = image.getAttribute('src')
    if (typeof src !== 'string' || src === '' || src.startsWith('data:') === true) continue
    targets.push({ element: image, attribute: 'src', src })
  }
  const XLINK = 'http://www.w3.org/1999/xlink'
  for (const image of Array.from(clone.querySelectorAll('image'))) {
    const href = image.getAttribute('href') ?? image.getAttributeNS(XLINK, 'href')
    if (typeof href !== 'string' || href === '' || href.startsWith('data:') === true || href.startsWith('#') === true) continue
    targets.push({ element: image, attribute: 'href', src: href, xlink: true })
  }
  if (targets.length === 0) return
  const cache = new Map()
  await Promise.all(targets.map(async target => {
    let dataUrl = cache.get(target.src)
    if (dataUrl === undefined) {
      dataUrl = await fetchAsDataUrl(target.src)
      cache.set(target.src, dataUrl)
    }
    if (dataUrl === null) return
    target.element.setAttribute(target.attribute, dataUrl)
    if (target.xlink === true) {
      // SVG2 href wins over a stale xlink in every modern reader; drop
      // the legacy attribute so neither points at a dead URL.
      try { target.element.removeAttributeNS(XLINK, 'href') } catch { /* already absent */ }
    }
  }))
}

/** The exported page's surface: the live preview's own colors and type. */
function computedSurface(root) {
  const surface = {
    background: '#ffffff', color: '#1f2328',
    fontFamily: 'system-ui, sans-serif', fontSize: '14px', lineHeight: '1.6',
  }
  try {
    const style = getComputedStyle(root)
    if (typeof style.fontFamily === 'string' && style.fontFamily !== '') surface.fontFamily = style.fontFamily
    if (typeof style.fontSize === 'string' && style.fontSize !== '') surface.fontSize = style.fontSize
    if (typeof style.lineHeight === 'string' && style.lineHeight !== '' && style.lineHeight !== 'normal') surface.lineHeight = style.lineHeight
    if (typeof style.color === 'string' && style.color !== '') surface.color = style.color
  } catch { /* defaults hold */ }
  try {
    const themed = getComputedStyle(document.body).getPropertyValue('--dsw-alias-bg-layer-1').trim()
    if (themed !== '') surface.background = themed
    else {
      const painted = getComputedStyle(document.body).backgroundColor
      if (typeof painted === 'string' && painted !== '' && painted !== 'rgba(0, 0, 0, 0)' && painted !== 'transparent') surface.background = painted
    }
  } catch { /* defaults hold */ }
  return surface
}

/** The export's own stylesheet: page furniture plus print rules. */
function baseStyles(surface) {
  return 'html{-webkit-text-size-adjust:100%}'
    + 'body{margin:0;padding:26px 18px 60px;box-sizing:border-box;background:' + surface.background
    + ';color:' + surface.color + ';font-family:' + surface.fontFamily + ';font-size:' + surface.fontSize
    + ';line-height:' + surface.lineHeight + '}'
    + '.dsh-diagram-view-docexport-wrap{max-width:960px;margin:0 auto}'
    + 'img,video{max-width:100%;height:auto}'
    + '@media print{'
    + '@page{margin:12mm}'
    + 'body{padding:0;background:' + surface.background + ';color:' + surface.color + '}'
    + '.dsh-diagram-view-docexport-wrap{max-width:none}'
    + '*{-webkit-print-color-adjust:exact;print-color-adjust:exact}'
    + '.dsh-diagram-view-frame,.dsh-diagram-view-callout,.dsh-diagram-view-frontmatter,.dsh-diagram-view-markmap,blockquote,table,figure,pre{break-inside:avoid;page-break-inside:avoid}'
    + '}'
}

/** A file-stem for the exported document, from its absolute path. */
function documentStemFor(absolutePath) {
  if (typeof absolutePath !== 'string' || absolutePath === '') return 'document'
  const name = absolutePath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
  const stem = name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return stem === '' ? 'document' : stem
}

/**
 * Build the single-file standalone HTML of one rendered preview root:
 * sanitized clone, inlined images, harvested styles, and a shell whose
 * html/body/wrapper carry the live ancestor classes so theme-scoped
 * descendant selectors keep matching.
 */
async function buildStandaloneHtml(root, options) {
  const title = typeof options?.title === 'string' && options.title !== '' ? options.title : 'document'
  const lang = typeof options?.lang === 'string' && options.lang !== '' ? options.lang : 'zh'
  const clone = sanitizeClone(root)
  await inlineImages(clone)
  const styles = harvestStyles(root)
  const surface = computedSurface(root)
  const wrapperClasses = ['dsh-diagram-view-docexport-wrap', ...ancestorClassesOf(root)].join(' ')
  const htmlClasses = typeof document === 'object' && document.documentElement !== null ? document.documentElement.className : ''
  const bodyClasses = typeof document === 'object' && document.body !== null ? document.body.className : ''
  return '<!doctype html>\n'
    + '<html lang="' + escapeHtml(lang) + '"' + (htmlClasses === '' ? '' : ' class="' + escapeHtml(htmlClasses) + '"') + '>\n'
    + '<head>\n<meta charset="utf-8">\n'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">\n'
    + '<title>' + escapeHtml(title) + '</title>\n'
    + '<style>' + baseStyles(surface) + '</style>\n'
    + '<style>' + styles + '</style>\n'
    + '</head>\n'
    + '<body' + (bodyClasses === '' ? '' : ' class="' + escapeHtml(bodyClasses) + '"') + '>\n'
    + '<div class="' + escapeHtml(wrapperClasses) + '">\n'
    + clone.outerHTML + '\n</div>\n'
    + '</body>\n</html>\n'
}

/**
 * Print one standalone HTML through a hidden same-origin iframe: the
 * document's own print CSS applies and the dialog's "Save as PDF" writes
 * the file. Chromium's print() returns after the dialog settles; browsers
 * that return at once still fire afterprint, which retires the frame.
 */
function printStandaloneHtml(html) {
  return new Promise((resolve, reject) => {
    if (typeof document !== 'object' || document === null || document.body === null) {
      reject(new Error('document unavailable for printing'))
      return
    }
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.title = 'print'
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none'
    let settled = false
    const settle = error => {
      if (settled) return
      settled = true
      window.clearTimeout(loadTimer)
      if (error === undefined) resolve()
      else reject(error)
    }
    const removeFrame = () => {
      window.setTimeout(() => { try { frame.remove() } catch { /* already gone */ } }, 300)
    }
    const loadTimer = window.setTimeout(() => settle(new Error('print frame did not load')), 20000)
    frame.addEventListener('load', () => {
      const view = frame.contentWindow
      if (view === null) {
        settle(new Error('print frame window unavailable'))
        removeFrame()
        return
      }
      if (typeof view.print !== 'function') {
        settle(new Error('print unavailable in frame'))
        removeFrame()
        return
      }
      try { view.addEventListener('afterprint', removeFrame) } catch { /* older engines */ }
      window.setTimeout(() => {
        try {
          view.focus()
          view.print()
        } catch (error) {
          settle(error)
          removeFrame()
          return
        }
        settle()
        // afterprint retires the frame; this timer is its fallback.
        window.setTimeout(removeFrame, 8000)
      }, 250)
    })
    document.body.appendChild(frame)
    frame.srcdoc = html
  })
}

module.exports = {
  IMAGE_INLINE_LIMIT_BYTES, IMAGE_FETCH_TIMEOUT_MS,
  resolveCssVars, readCustomProperty, matchableSelector, matchesWithin, ancestorClassesOf,
  harvestStyles, sanitizeClone, inlineImages, computedSurface, baseStyles,
  documentStemFor, buildStandaloneHtml, printStandaloneHtml,
}
