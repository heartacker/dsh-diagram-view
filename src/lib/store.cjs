/**
 * Window-shared state and the session gallery store: cross-generation
 * singletons (hot upgrades keep several bundle copies alive on one
 * page), the bounded SVG cache, the observable store, gallery actions
 * with the remount grace window, and DOM-order sorting.
 */
const { PLUGIN_VERSION } = require('./constants.cjs')
/** Bounded memoization of rendered SVG markup: color scheme + source → markup. */
const SVG_CACHE_LIMIT = 48

/**
 * Cross-generation shared state. A hot upgrade can leave more than one
 * materialized copy of this bundle alive on the same page; every copy must
 * agree on one gallery store, one id sequence, and one render cache, or
 * their diagram ids collide and the visible overlay reads another copy's
 * items. The window object is the only identity shared across copies, so
 * the singletons live there.
 */
const shared = typeof window === 'object' && window !== null
  ? (window.__DSH_DIAGRAM_VIEW__ ??= {})
  : {}
shared.generations ??= []
shared.generations.push({ version: PLUGIN_VERSION, at: new Date().toISOString() })
shared.svgCache ??= new Map()
shared.diagramSeq ??= 0
const svgCache = shared.svgCache

/** Monotonic source of unique diagram ids for one page, across copies. */
const nextDiagramSeq = () => ++shared.diagramSeq

const cacheKey = (scheme, code) => scheme + '\u0000' + code

function cacheRead(key) {
  if (!svgCache.has(key)) return undefined
  const value = svgCache.get(key)
  svgCache.delete(key)
  svgCache.set(key, value)
  return value
}

function cacheWrite(key, value) {
  svgCache.delete(key)
  svgCache.set(key, value)
  if (svgCache.size > SVG_CACHE_LIMIT) svgCache.delete(svgCache.keys().next().value)
}

/** Minimal observable store; the gallery state is plugin-wide and plain. */
function createStore(initial) {
  let state = initial
  const listeners = new Set()
  return {
    get: () => state,
    subscribe: listener => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: next => {
      state = typeof next === 'function' ? next(state) : next
      for (const listener of listeners) listener()
    },
  }
}

/**
 * Gallery state: registered items (id → latest render) plus the open overlay
 * ({ sessionId, activeId } or null). One store shared by every materialized
 * copy of this bundle through the window singleton.
 */
shared.galleryStore ??= createStore({ items: [], open: null })
const galleryStore = shared.galleryStore

/**
 * Export-time scheme override. While forced, every scheme-following fence
 * renders the forced scheme regardless of the host theme — the document
 * export snapshots light pages even from a dark session. Window-shared so
 * every materialized bundle copy flips the same switch.
 */
shared.exportSchemeStore ??= createStore({ forced: null })
const exportSchemeStore = shared.exportSchemeStore

/** Force the export scheme; the returned function restores the previous one. */
const forceExportScheme = scheme => {
  const previous = exportSchemeStore.get().forced
  exportSchemeStore.set({ forced: scheme })
  return () => { exportSchemeStore.set({ forced: previous }) }
}

/** Cross-copy handle: diagnostics and tests reach the export-scheme
 *  controls through the window singleton like every other shared bit. */
shared.exportSchemeApi ??= { forceExportScheme, waitForExportRerender }

/**
 * Wait for the forced scheme's re-renders to settle: scheme-following fences
 * re-file their SVGs into the gallery as they land, so gallery-log activity
 * is the signal. A floor keeps the first render's dispatch from counting as
 * quiet, a quiet window confirms the last one landed, and a ceiling returns
 * on pathological documents instead of hanging the export.
 */
async function waitForExportRerender() {
  const startedAt = Date.now()
  let lastActivity = startedAt
  let lastStamp = galleryLog.length === 0 ? '' : String(galleryLog[galleryLog.length - 1].at)
  while (Date.now() - startedAt < 4000) {
    await new Promise(resolve => setTimeout(resolve, 130))
    const stamp = galleryLog.length === 0 ? '' : String(galleryLog[galleryLog.length - 1].at)
    if (stamp !== lastStamp) {
      lastStamp = stamp
      lastActivity = Date.now()
    }
    if (Date.now() - startedAt >= 450 && Date.now() - lastActivity >= 260) return
  }
}

/**
 * Ring log of gallery actions for live inspection: which diagrams register
 * and unregister, what opens and what closes the overlay, with session ids.
 * Shared across copies with the store.
 */
shared.galleryLog ??= []
const galleryLog = shared.galleryLog
const noteGallery = (type, detail) => {
  galleryLog.push({ type, ...detail, at: new Date().toISOString() })
  if (galleryLog.length > 48) galleryLog.splice(0, galleryLog.length - 48)
}

/**
 * Delayed overlay close: when the viewed session loses its last live item,
 * wait through a remount grace window before dismissing the gallery, and
 * cancel whenever a live diagram, an open, or a navigation lands again.
 */
const scheduleGalleryClose = () => {
  if (shared.pendingClose !== null && shared.pendingClose !== undefined) return
  shared.pendingClose = setTimeout(() => {
    shared.pendingClose = null
    galleryStore.set(state => {
      if (state.open === null) return state
      const remains = state.items.some(item => item.stale !== true && item.sessionId === state.open.sessionId)
      if (remains) return state
      return { items: state.items.filter(item => item.stale !== true), open: null }
    })
    noteGallery('delayed-close', {})
  }, 400)
}
const cancelScheduledGalleryClose = () => {
  if (shared.pendingClose === null || shared.pendingClose === undefined) return
  clearTimeout(shared.pendingClose)
  shared.pendingClose = null
}

const galleryActions = {
  /** Register or refresh one diagram in place, without changing its position. */
  register(sessionId, item) {
    cancelScheduledGalleryClose()
    galleryStore.set(state => {
      // A remounted card (hot upgrade, reparsing) re-registers the same
      // source under a fresh id; drop the stale snapshot it replaces so the
      // gallery never lists one diagram twice, and retarget the overlay when
      // it was viewing the stale twin.
      const duplicate = state.items.find(existing =>
        existing.stale === true && existing.code === item.code && existing.sessionId === sessionId)
      const items = state.items.filter(existing => existing !== duplicate)
      const index = items.findIndex(existing => existing.id === item.id)
      const nextItems = index < 0 ? [...items, item] : items.map((existing, i) => (i === index ? item : existing))
      const open = duplicate !== undefined && state.open !== null && state.open.activeId === duplicate.id
        ? { ...state.open, activeId: item.id }
        : state.open
      return { ...state, items: nextItems, open }
    })
    noteGallery('register', { id: item.id, sessionId })
  },
  /**
   * Drop a diagram. The viewed one only goes stale while another live diagram
   * of the same session remains: its card may have unmounted transiently
   * (virtualization re-measure, streaming text reparsing), so its snapshot
   * stays for browsing and is purged when the overlay moves on or closes.
   * When nothing live remains — the session switched away, or every card is
   * remounting — the overlay closes after a grace period instead of
   * flashing shut, so a transient remount never dismisses the gallery.
   */
  unregister(id) {
    let outcome
    galleryStore.set(state => {
      if (state.open === null || state.open.activeId !== id) {
        outcome = 'removed'
        return { ...state, items: state.items.filter(item => item.id !== id) }
      }
      const remains = state.items.some(item => item.id !== id && item.stale !== true && item.sessionId === state.open.sessionId)
      if (!remains) {
        outcome = 'scheduled-close'
        return { ...state, items: state.items.map(item => (item.id === id ? { ...item, stale: true } : item)) }
      }
      outcome = 'went-stale'
      return { ...state, items: state.items.map(item => (item.id === id ? { ...item, stale: true } : item)) }
    })
    if (outcome === 'scheduled-close') scheduleGalleryClose()
    noteGallery('unregister', { id, outcome })
  },
  /** Open the overlay on one diagram of one session. */
  open(sessionId, id) {
    cancelScheduledGalleryClose()
    galleryStore.set(state => ({ ...state, open: { sessionId, activeId: id } }))
    const items = galleryStore.get().items
    noteGallery('open', {
      id,
      sessionId,
      found: items.some(item => item.id === id),
      itemCount: items.length,
      itemIds: items.map(item => item.id).join(','),
    })
  },
  /** Move the overlay highlight, dropping the stale diagram it leaves. */
  navigate(id) {
    cancelScheduledGalleryClose()
    galleryStore.set(state => {
      if (state.open === null || state.open.activeId === id) return state
      const leaving = state.open.activeId
      return {
        items: state.items.filter(item => !(item.stale === true && item.id === leaving)),
        open: { ...state.open, activeId: id },
      }
    })
    noteGallery('navigate', { id })
  },
  /** Close the overlay and purge stale snapshots. */
  close() {
    cancelScheduledGalleryClose()
    galleryStore.set(state => (state.open === null
      ? state
      : { items: state.items.filter(item => item.stale !== true), open: null }))
    noteGallery('close', {})
  },
}

/**
 * Order gallery items by the DOM position of this plugin's own diagram cards
 * (stamped with data-dsh-diagram-view-diagram), so the stream follows the
 * visible top-to-bottom order regardless of mounting order. Only elements
 * owned by this plugin are read.
 */
function itemsInDomOrder(items) {
  if (items.length <= 1) return items
  const positions = new Map()
  document.querySelectorAll('[data-dsh-diagram-view-diagram]').forEach((node, index) => {
    const id = node.getAttribute('data-dsh-diagram-view-diagram')
    if (id !== null && !positions.has(id)) positions.set(id, index)
  })
  return [...items].sort((left, right) =>
    (positions.get(left.id) ?? Number.MAX_SAFE_INTEGER) - (positions.get(right.id) ?? Number.MAX_SAFE_INTEGER))
}

/** Seed a mount from the cache so a virtualized remount paints the diagram. */
function seedState(scheme, streaming, code) {
  if (streaming) return { status: 'pending' }
  const cached = cacheRead(cacheKey(scheme, code))
  return cached === undefined ? { status: 'pending' } : { status: 'ok', svg: cached, code }
}

module.exports = {
  shared, svgCache, nextDiagramSeq, cacheKey, cacheRead, cacheWrite, seedState,
  createStore, galleryStore, galleryLog, noteGallery, galleryActions, itemsInDomOrder,
  exportSchemeStore, forceExportScheme, waitForExportRerender,
}
