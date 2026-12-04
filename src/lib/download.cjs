/**
 * Download and export naming: file-system-safe stems, the browser
 * download trigger, HTML escaping, and the single-file offline album.
 * Module-level on purpose: both the card copy-image degradation and the
 * gallery/library export paths reach for these.
 */
/** A download-safe file stem for one diagram. */
function fileStemFor(item) {
  const raw = item.title ?? 'diagram'
  const stem = raw.replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^-+|-+$/g, '')
  return stem === '' ? 'diagram' : 'diagram-' + stem
}

/** Trigger one browser download of a text blob. */
function triggerDownload(name, mime, content) {
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  setTimeout(() => { URL.revokeObjectURL(url) }, 5000)
}

/** File-system-safe name piece for one gallery item. */
function fileNameFor(item, index) {
  const base = (item.title ?? 'diagram').replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return (base === '' ? 'diagram' : base) + '-' + String(index + 1).padStart(2, '0') + '-' + (item.kind ?? 'svg')
}

/** Minimal HTML text escaping for the album export. */
function escapeHtml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** A single-file, offline-browsable album of every gallery item. */
function buildHtmlAlbum(items, t) {
  const figures = items.map((item, index) =>
    '<figure class="fig" data-i="' + index + '">' +
    '<figcaption>' + escapeHtml((index + 1) + '. ' + (item.title ?? t('diagram.label'))) +
    ' <span class="kind">' + escapeHtml(t('gallery.kind.' + (item.kind ?? 'mermaid'))) + '</span></figcaption>' +
    '<div class="art">' + item.svg + '</div></figure>')
  const pager = 'var figs=document.querySelectorAll(".fig");var i=0;function show(n){i=(n+figs.length)%figs.length;' +
    'figs.forEach(function(f,j){f.style.display=j===i?"":"none"});' +
    'document.getElementById("c").textContent=(i+1)+" / "+figs.length;}' +
    'document.getElementById("p").onclick=function(){show(i-1)};' +
    'document.getElementById("n").onclick=function(){show(i+1)};' +
    'document.addEventListener("keydown",function(e){if(e.key==="ArrowLeft")show(i-1);if(e.key==="ArrowRight")show(i+1)});show(0);'
  return '<!doctype html>\n<html lang="zh">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>' +
    escapeHtml(t('gallery.label')) + '</title>\n<style>' +
    'body{margin:0;background:#17181c;color:#e6e6e9;font:14px/1.6 system-ui,sans-serif;display:flex;flex-direction:column;min-height:100vh}' +
    'main{flex:1;display:flex;align-items:center;justify-content:center;padding:24px}' +
    '.fig{margin:0;max-width:min(92vw,1100px);text-align:center}.fig .art svg{max-width:100%;height:auto}.fig .art img{max-width:100%;height:auto}' +
    'figcaption{color:#9aa0ab;margin-bottom:14px}.kind{border:1px solid #3a3d45;border-radius:99px;padding:1px 8px;font-size:12px;margin-left:6px}' +
    'header{display:flex;align-items:center;gap:10px;padding:12px 18px;border-bottom:1px solid #2a2c33}' +
    'button{background:#232530;color:#e6e6e9;border:1px solid #3a3d45;border-radius:8px;padding:6px 16px;font-size:15px;cursor:pointer}' +
    '</style>\n</head>\n<body>\n<header><button id="p" aria-label="prev">&#8249;</button><span id="c"></span>' +
    '<button id="n" aria-label="next">&#8250;</button><span style="flex:1"></span><span>' +
    escapeHtml(t('gallery.label')) + '</span></header>\n<main>\n' + figures.join('\n') +
    '\n</main>\n<script>' + pager + '</script>\n</body>\n</html>'
}

module.exports = { fileStemFor, triggerDownload, fileNameFor, escapeHtml, buildHtmlAlbum }
