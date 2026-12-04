/**
 * Markdown source processing, all pure text-in/text-out: PlantUML URL
 * encoding, YAML frontmatter split, workspace-relative image resolution,
 * callout-fence parsing, and the render-time rewrites (GitHub alerts,
 * remote images to opt-in fences, badge-row joining, $$ display math).
 */
/**
 * PlantUML's URL alphabet: raw-deflate bytes mapped 6 bits at a time onto
 * 0-9A-Za-z-_ with zero padding for the final group. Byte-for-byte the
 * encoding plantuml.com documents for /svg/{encoded} URLs.
 */
const PLANTUML_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_'
function plantumlEncode64(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i]
    const b2 = i + 1 < bytes.length ? bytes[i + 1] : 0
    const b3 = i + 2 < bytes.length ? bytes[i + 2] : 0
    out += PLANTUML_ALPHABET[b1 >> 2]
      + PLANTUML_ALPHABET[((b1 & 0x3) << 4) | (b2 >> 4)]
      + PLANTUML_ALPHABET[((b2 & 0xF) << 2) | (b3 >> 6)]
      + PLANTUML_ALPHABET[b3 & 0x3F]
  }
  return out
}

/**
 * Split a leading YAML frontmatter block from Markdown text, reimplemented
 * after the shipped document preview's helper (same regex, same semantics:
 * only an opening `---` on the first line counts, closed by `---` or `...`).
 */
const FRONTMATTER_PATTERN = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)??(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/u
function splitFrontmatter(text) {
  const match = FRONTMATTER_PATTERN.exec(text)
  if (match === null) return undefined
  return { source: match[1] ?? '', body: text.slice(match[0].length) }
}

/** Whether a path is absolute in either spelling the Host accepts. */
function isAbsoluteWorkspacePath(value) {
  return value.startsWith('/') || /^[A-Za-z]:[/\\]/.test(value) || value.startsWith('\\\\')
}

/** Split a path into its directory prefix and final segment. */
function pathPartsOf(value) {
  const trimmed = value.replace(/[/\\]+$/, '')
  if (trimmed === '') return { directory: '', name: value }
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1
  return { directory: trimmed.slice(0, cut), name: trimmed.slice(cut) }
}

/** Address a decoded absolute file path through the authenticated file route. */
function fileMediaUrl(base, path) {
  if ((!/^https?:/u.test(base) && !base.startsWith('dsh-app://app/')) || !isAbsoluteWorkspacePath(path)
    || /^[/\\]{2}/u.test(path) || /[\u0000-\u001f\u007f]/u.test(path)) return undefined
  return new URL('api/file?path=' + encodeURIComponent(path), base).href
}

/**
 * Resolve one Markdown image destination beside the previewed file, through
 * the same rules as the shipped preview: strip query/fragment, decode once,
 * reject other protocols, join relative paths against the document's
 * directory, and address absolute paths through the file route.
 */
function markdownImageUrl(base, documentPath, destination) {
  const suffix = destination.search(/[?#]/u)
  let path
  try {
    path = decodeURIComponent(suffix === -1 ? destination : destination.slice(0, suffix))
  } catch {
    return undefined
  }
  if (path.length === 0) return undefined
  const windowsDrive = /^[a-z]:[/\\]/iu.test(path)
  if (!windowsDrive && /^[a-z][a-z\d+.-]*:/iu.test(path)) return undefined
  if (!isAbsoluteWorkspacePath(path)) {
    if (documentPath === undefined) return undefined
    path = pathPartsOf(documentPath).directory + path
  }
  return fileMediaUrl(base, path)
}

/** GitHub-alert callout types, in canonical form. */
const CALLOUT_TYPES = ['note', 'tip', 'important', 'warning', 'caution']

/** Accepted spellings beyond the canonical five (resolved to canonical). */
const CALLOUT_ALIASES = { info: 'note', hint: 'tip', success: 'tip', warn: 'warning', danger: 'caution', error: 'caution' }

/** Icon glyph per callout type (text glyphs, no icon assets bundled). */
const CALLOUT_ICONS = { note: 'ℹ', tip: '✓', important: '❗', warning: '⚠', caution: '⛔' }

/**
 * Read one callout type word: `important`, `IMPORTANT`, or `[!IMPORTANT]`.
 * Anything else (multi-word, empty) is not a type marker.
 */
function normalizeCalloutType(value) {
  if (typeof value !== 'string') return undefined
  const match = /^\[?\s*!?\s*([a-z]+)\s*\]?$/i.exec(value.trim())
  if (match === null) return undefined
  const word = match[1].toLowerCase()
  return CALLOUT_TYPES.includes(word) ? word : CALLOUT_ALIASES[word]
}

/**
 * Parse a callout fence: the type comes from the info string's meta word
 * (` ```callout important `) or, failing that, from a leading `[!TYPE]`
 * marker line in the body. A first line followed by a blank line is the
 * title; the rest is the plain-text body.
 */
function parseCallout(code, meta) {
  let type = normalizeCalloutType(meta)
  let body = code.replace(/\r\n/g, '\n')
  if (type === undefined) {
    const lines = body.split('\n')
    const first = normalizeCalloutType(lines[0])
    if (first !== undefined) {
      type = first
      body = lines.slice(1).join('\n')
    }
  }
  body = body.replace(/^\n+/, '')
  const lines = body.split('\n')
  const title = lines.length >= 2 && lines[1].trim() === '' && lines[0].trim() !== '' ? lines[0] : undefined
  if (title !== undefined) body = lines.slice(1).join('\n').replace(/^\n+/, '')
  return { type: type ?? 'note', title, body: body.trim() }
}

/**
 * Rewrite GitHub-style alert blockquotes ("> [!NOTE] ...") into callout
 * fences before the markdown renders, so the preview shows the same
 * colored notes as github.com. Only blockquote runs whose first line is a
 * bare [!TYPE] marker are converted; everything else passes untouched.
 */
function githubAlertsToFences(source) {
  if (typeof source !== 'string' || !source.includes('[!')) return source
  const lines = source.split('\n')
  const out = []
  let inCodeFence = false
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (/^[ \t]*(```|~~~)/.test(line)) {
      inCodeFence = !inCodeFence
      out.push(line)
      i++
      continue
    }
    if (inCodeFence === true || !/^[ \t]*>/.test(line)) {
      out.push(line)
      i++
      continue
    }
    const block = []
    while (i < lines.length && /^[ \t]*>/.test(lines[i])) {
      block.push(lines[i])
      i++
    }
    const first = (block[0] ?? '').replace(/^[ \t]*>[ \t]?/, '').trim()
    const marker = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i.exec(first)
    if (marker === null) {
      out.push(...block)
      continue
    }
    const type = marker[1].toLowerCase()
    const rest = block.slice(1).map(l => l.replace(/^[ \t]*>[ \t]?/, ''))
    while (rest.length > 0 && rest[rest.length - 1].trim() === '') rest.pop()
    out.push('```callout ' + type, ...rest, '```')
  }
  return out.join('\n')
}

/**
 * Rewrite remote markdown images (![alt](https://...)) into dsh-image
 * fences before the markdown renders, so network pictures load only on
 * request. Trusted read-only badge and GitHub image hosts stay inline —
 * README badges should look the same as on GitHub, with no click per
 * badge. A fence state machine skips image syntax inside code fences;
 * relative and resource-path images are untouched.
 */
const TRUSTED_IMAGE_HOST = /(?:^|\.)(?:shields\.io|badge\.fury\.io|badges\.gitter\.im|githubusercontent\.com|github\.io|github\.com|gitlab\.com)$/i
function isTrustedImageUrl(url) {
  try {
    return TRUSTED_IMAGE_HOST.test(new URL(url, 'https://localhost').hostname)
  } catch {
    return false
  }
}
function remoteImagesToFences(source) {
  if (typeof source !== 'string' || !/!\[[^\]]*\]\(https?:/.test(source)) return source
  const lines = source.split('\n')
  const out = []
  let inCodeFence = false
  for (const line of lines) {
    if (/^[ \t]*(```|~~~)/.test(line)) {
      inCodeFence = !inCodeFence
      out.push(line)
      continue
    }
    if (inCodeFence === true) {
      out.push(line)
      continue
    }
    out.push(line.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\)/g,
      (all, alt, url) => isTrustedImageUrl(url) === true
        ? all
        : '```dsh-image\n' + url + '\n' + alt.replace(/\n/g, ' ') + '\n```'))
  }
  return out.join('\n')
}

/**
 * Rewrite $$ display-math blocks into math fences before the markdown
 * renders, so block formulas get the same FenceMathBlock pipeline as
 * ```math fences. A line-based fence state machine skips $$ inside code
 * fences, single-dollar inline math is untouched, and an unterminated $$
 * block (still streaming) is flushed back unchanged.
 */
/**
 * Whether one line is nothing but trusted-host markdown images (bare or
 * link-wrapped) — a README badge row member.
 */
function isBadgeRowLine(line) {
  const stripped = line.trim()
  if (stripped === '') return false
  const image = /(?:\[!\[[^\]]*\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\)\]\([^)]*\)|!\[[^\]]*\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\))/g
  let consumed = 0
  let match
  while ((match = image.exec(stripped)) !== null) {
    if (isTrustedImageUrl(match[1] ?? match[2]) !== true) return false
    consumed += match[0].length
  }
  return consumed > 0 && consumed === stripped.length
}

/**
 * GitHub renders consecutive badge-image lines as one flowing row; chat
 * markdown turns every soft break into a hard break, so the same README
 * shows one badge per line. Runs of trusted-image lines are joined back
 * into a single line before the markdown renders. Untrusted lines are
 * left alone — each still becomes its own opt-in placeholder card.
 */
function joinBadgeRows(source) {
  if (typeof source !== 'string' || !/!\[[^\]]*\]\(https?:/.test(source)) return source
  const lines = source.split('\n')
  const out = []
  let run = []
  let inCodeFence = false
  const flush = () => {
    if (run.length >= 2) out.push(run.join(' '))
    else out.push(...run)
    run = []
  }
  for (const line of lines) {
    if (/^[ \t]*(```|~~~)/.test(line)) {
      flush()
      inCodeFence = !inCodeFence
      out.push(line)
      continue
    }
    if (inCodeFence === true || isBadgeRowLine(line) === false) {
      flush()
      out.push(line)
      continue
    }
    run.push(line.trim())
  }
  flush()
  return out.join('\n')
}

function displayMathToFences(source) {
  if (typeof source !== 'string' || !source.includes('$$')) return source
  const lines = source.split('\n')
  const out = []
  let inCodeFence = false
  let math = null
  for (const line of lines) {
    if (math === null && /^[ \t]*(```|~~~)/.test(line)) {
      inCodeFence = !inCodeFence
      out.push(line)
      continue
    }
    if (math === null) {
      if (!inCodeFence) {
        const trimmed = line.trim()
        if (trimmed.startsWith('$$')) {
          const rest = trimmed.slice(2)
          if (rest.endsWith('$$') && rest.length >= 2) {
            out.push('```math', rest.slice(0, -2).trim(), '```')
            continue
          }
          math = { buffer: [], original: [line] }
          if (rest.trim() !== '') math.buffer.push(rest.trim())
          continue
        }
      }
      out.push(line)
      continue
    }
    math.original.push(line)
    const trimmed = line.trim()
    if (trimmed.endsWith('$$') && trimmed !== '') {
      const last = trimmed.slice(0, -2).trim()
      if (last !== '') math.buffer.push(last)
      out.push('```math', math.buffer.join('\n'), '```')
      math = null
      continue
    }
    math.buffer.push(line)
  }
  if (math !== null) out.push(...math.original)
  return out.join('\n')
}

module.exports = {
  PLANTUML_ALPHABET, plantumlEncode64,
  FRONTMATTER_PATTERN, splitFrontmatter, isAbsoluteWorkspacePath, pathPartsOf, fileMediaUrl, markdownImageUrl,
  CALLOUT_TYPES, CALLOUT_ALIASES, CALLOUT_ICONS, normalizeCalloutType, parseCallout,
  TRUSTED_IMAGE_HOST, isTrustedImageUrl, githubAlertsToFences, remoteImagesToFences,
  isBadgeRowLine, joinBadgeRows, displayMathToFences,
}
