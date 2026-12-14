/**
 * Layer styles: host theme tokens only, so light and dark both hold.
 * One stylesheet for every fence, the gallery overlay, and the library.
 */
const { ECHARTS_HEIGHT } = require('./constants.cjs')

/**
 * Layer styles: host theme tokens only, so light and dark both hold. A wide
 * diagram keeps its natural width and the card scrolls horizontally; a narrow
 * one centers through the flex item's auto margins, which never hide overflow.
 * The gallery overlay opts back into pointer events because the shell layer
 * itself is click-through. The WaveDrom panel is the one literal color: its
 * light skin pairs with a light backdrop on any theme (artwork pairing, the
 * same conclusion AionUi reached after its dark-skin contrast problems).
 */
const LAYER_CSS = `
.dsh-diagram-view{margin:2px 0}
.dsh-diagram-view-frame{position:relative;display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.dsh-diagram-view-card-head{display:flex;align-items:center;gap:8px;flex:0 0 auto;padding:4px 8px 4px 10px;background:var(--dsw-alias-bg-layer-2);border-bottom:1px solid var(--dsw-alias-border-l1)}
.dsh-diagram-view-card-lang{color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:20px}
.dsh-diagram-view-card-modes{display:flex;align-items:center;gap:2px}
.dsh-diagram-view-card-mode{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px;padding:1px 7px;border-radius:5px;cursor:pointer}
.dsh-diagram-view-card-mode[data-active="true"]{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}
.dsh-diagram-view-card-actions{margin-left:auto;display:flex;align-items:center;gap:4px}
.dsh-diagram-view-card-action{display:flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1;cursor:pointer}
.dsh-diagram-view-card-action:hover{border-color:var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.dsh-diagram-view-card-note{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px}
.dsh-diagram-view-card-body{padding:12px 14px;overflow-x:auto}
.dsh-diagram-view-diagram{display:flex;cursor:zoom-in}
.dsh-diagram-view-math{cursor:zoom-in}
.dsh-diagram-view-plantuml{display:block;max-width:100%;height:auto;cursor:zoom-in}
.dsh-diagram-view-image{display:block;max-width:100%;height:auto}
.dsh-diagram-view-image-ph{display:flex;flex-direction:column;align-items:center;gap:8px;padding:26px 16px;border:1px dashed var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2)}
.dsh-diagram-view-image-glyph{font-size:22px;line-height:1}
.dsh-diagram-view-image-alt{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--dsw-alias-label-primary)}
.dsh-diagram-view-image-note{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsh-diagram-view-image-load{padding:6px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:12.5px;cursor:pointer}
.dsh-diagram-view-image-load:hover{border-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-dot svg{max-width:100%;height:auto}
.dsh-diagram-view-markmap{height:420px;overflow:hidden;border:1px solid var(--dsw-alias-border-l1);border-radius:8px}
.dsh-diagram-view-abc{overflow-x:auto;padding:8px 0}
.dsh-diagram-view-abc svg{max-width:100%;height:auto}
.dsh-diagram-view-smiles{display:flex;justify-content:center}
.dsh-diagram-view-smiles svg{max-width:100%;height:auto}
.dsh-diagram-view-gallery-canvas img,.dsh-diagram-view-gallery-thumb img,.dsh-diagram-view-library-thumb img{max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;display:block;position:static!important}
.dsh-diagram-view-diagram svg{margin:0 auto;flex:0 0 auto;height:auto}
.dsh-diagram-view-echarts{flex:1 1 auto;min-width:0;height:${ECHARTS_HEIGHT}px;cursor:default}
.dsh-diagram-view-echarts svg{margin:0;flex:none}
.dsh-diagram-view-wave{background:#f9fafb;border-radius:6px;padding:10px;box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2)}
.dsh-diagram-view-error{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;margin:2px 0 6px;padding:6px 12px;border:1px solid var(--dsw-alias-border-l1);border-left:3px solid var(--dsw-alias-state-error-primary);border-radius:8px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
.dsh-diagram-view-error-text{color:var(--dsw-alias-state-error-primary);font-weight:600}
.dsh-diagram-view-error-detail{word-break:break-all}
.dsh-diagram-view-callout{margin:2px 0;padding:10px 14px;border:1px solid var(--dsw-alias-border-l1);border-left-width:3px;border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.dsh-diagram-view-callout-head{display:flex;align-items:center;gap:7px;font-weight:600;font-size:13px}
.dsh-diagram-view-callout-icon{font-size:14px;line-height:1}
.dsh-diagram-view-callout-title{margin-top:4px;font-weight:600}
.dsh-diagram-view-callout-body{margin-top:4px;white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:1.6;color:var(--dsw-alias-label-primary)}
.dsh-diagram-view-callout[data-type="note"]{border-left-color:var(--dsw-alias-state-idle-primary)}
.dsh-diagram-view-alert{margin:2px 0;padding:10px 14px;border:1px solid var(--dsw-alias-border-l1);border-left-width:3px;border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.dsh-diagram-view-alert::before{display:block;font-weight:600;font-size:13px;margin-bottom:4px}
.dsh-diagram-view-alert[data-dsh-alert="note"]{border-left-color:var(--dsw-alias-state-idle-primary)}
.dsh-diagram-view-alert[data-dsh-alert="note"]::before{content:"ℹ " attr(data-dsh-alert-label);color:var(--dsw-alias-state-idle-primary)}
.dsh-diagram-view-alert[data-dsh-alert="tip"]{border-left-color:var(--dsw-alias-state-success-primary)}
.dsh-diagram-view-alert[data-dsh-alert="tip"]::before{content:"✔ " attr(data-dsh-alert-label);color:var(--dsw-alias-state-success-primary)}
.dsh-diagram-view-alert[data-dsh-alert="important"]{border-left-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-alert[data-dsh-alert="important"]::before{content:"❗ " attr(data-dsh-alert-label);color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-alert[data-dsh-alert="warning"]{border-left-color:var(--dsw-alias-state-warn-primary)}
.dsh-diagram-view-alert[data-dsh-alert="warning"]::before{content:"⚠ " attr(data-dsh-alert-label);color:var(--dsw-alias-state-warn-primary)}
.dsh-diagram-view-alert[data-dsh-alert="caution"]{border-left-color:var(--dsw-alias-state-error-primary)}
.dsh-diagram-view-alert[data-dsh-alert="caution"]::before{content:"⛔ " attr(data-dsh-alert-label);color:var(--dsw-alias-state-error-primary)}
.dsh-diagram-view-callout[data-type="note"] .dsh-diagram-view-callout-icon,.dsh-diagram-view-callout[data-type="note"] .dsh-diagram-view-callout-label{color:var(--dsw-alias-state-idle-primary)}
.dsh-diagram-view-callout[data-type="tip"]{border-left-color:var(--dsw-alias-state-success-primary)}
.dsh-diagram-view-callout[data-type="tip"] .dsh-diagram-view-callout-icon,.dsh-diagram-view-callout[data-type="tip"] .dsh-diagram-view-callout-label{color:var(--dsw-alias-state-success-primary)}
.dsh-diagram-view-callout[data-type="important"]{border-left-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-callout[data-type="important"] .dsh-diagram-view-callout-icon,.dsh-diagram-view-callout[data-type="important"] .dsh-diagram-view-callout-label{color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-callout[data-type="warning"]{border-left-color:var(--dsw-alias-state-warn-primary)}
.dsh-diagram-view-callout[data-type="warning"] .dsh-diagram-view-callout-icon,.dsh-diagram-view-callout[data-type="warning"] .dsh-diagram-view-callout-label{color:var(--dsw-alias-state-warn-primary)}
.dsh-diagram-view-callout[data-type="caution"]{border-left-color:var(--dsw-alias-state-error-primary)}
.dsh-diagram-view-callout[data-type="caution"] .dsh-diagram-view-callout-icon,.dsh-diagram-view-callout[data-type="caution"] .dsh-diagram-view-callout-label{color:var(--dsw-alias-state-error-primary)}
.dsh-diagram-view-document{min-width:0;padding:10px 12px;font-family:var(--dsw-font,inherit);white-space:normal}
.dsh-diagram-view-docexport-header{position:relative;display:inline-flex}
.dsh-diagram-view-docexport-header .dsh-diagram-view-docexport-note{position:absolute;top:calc(100% + 6px);right:0;z-index:8;white-space:nowrap;padding:4px 8px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:7px;box-shadow:0 6px 18px rgba(0,0,0,.16)}
.dsh-diagram-view-docexport-note{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsh-diagram-view-docexport-note-error{color:var(--dsw-alias-state-error-primary)}
.dsh-diagram-view-docexport-button{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:26px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:12px;line-height:1;cursor:pointer}
.dsh-diagram-view-docexport-button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-docexport-button:disabled{opacity:.45;cursor:default}
.dsh-diagram-view-frontmatter{margin:0 0 16px;padding:10px 12px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);font:var(--dsw-font-markdown-small);color:var(--dsw-alias-label-primary);white-space:pre-wrap;overflow-wrap:anywhere}
.dsh-diagram-view-frontmatter:empty{display:none}
.dsh-diagram-view-frontmatter-source{margin:0;font-family:var(--ds-font-family-code);white-space:inherit}
.dsh-diagram-view-raw{margin:0;padding:4px 0;white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:1.6;color:var(--dsw-alias-label-primary)}
.dsh-diagram-view-gallery{position:fixed;top:var(--dsh-windows-titlebar-height,0px);right:0;bottom:0;left:0;z-index:calc(var(--dsh-dockkit-float-layer, 60) + 40);display:flex;flex-direction:column;pointer-events:auto;background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);font-size:13px}
.dsh-diagram-view-gallery-top{display:flex;align-items:center;gap:10px;padding:10px 14px;transition:opacity .18s ease,transform .18s ease}
.dsh-diagram-view-gallery[data-immersive="true"] .dsh-diagram-view-gallery-top{opacity:0;transform:translateY(-10px);pointer-events:none}
.dsh-diagram-view-gallery-footer{transition:opacity .18s ease,transform .18s ease}
.dsh-diagram-view-gallery[data-immersive="true"] .dsh-diagram-view-gallery-footer{opacity:0;transform:translateY(10px);pointer-events:none}
.dsh-diagram-view-gallery-head{display:flex;align-items:center;gap:8px;flex:0 1 auto;min-width:0;max-width:52%;padding:5px 12px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-secondary,var(--dsw-alias-bg-layer-3));border-radius:8px;overflow:hidden}
.dsh-diagram-view-gallery-kind{flex:0 0 auto;color:var(--dsw-alias-label-secondary);font-size:12.5px;white-space:nowrap}
.dsh-diagram-view-gallery-title{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.dsh-diagram-view-gallery-counter{flex:0 0 auto;color:var(--dsw-alias-label-secondary)}
.dsh-diagram-view-gallery-spacer{flex:1 1 auto}
.dsh-diagram-view-gallery-stage{flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative;touch-action:none}
.dsh-diagram-view-gallery-edge{position:absolute;top:50%;transform:translateY(-50%);z-index:2;width:44px;height:76px;display:flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:26px;line-height:1;cursor:pointer;opacity:0;transition:opacity .15s,background .15s}
.dsh-diagram-view-gallery-edge[data-near="true"]:not(:disabled){opacity:.85}
.dsh-diagram-view-gallery-edge[data-near="true"]:hover{opacity:1;background:var(--dsw-alias-bg-layer-2)}
.dsh-diagram-view-gallery-edge:disabled{opacity:0;pointer-events:none}
@media (hover:none){.dsh-diagram-view-gallery-edge:not(:disabled){opacity:.85;width:40px;height:64px;font-size:22px}}
@media (max-width:640px){
.dsh-diagram-view-gallery-top{flex-wrap:wrap;row-gap:6px;padding:8px 10px}
.dsh-diagram-view-gallery-button{padding:4px 8px;font-size:12px}
.dsh-diagram-view-gallery-head{max-width:100%}
.dsh-diagram-view-gallery-title{max-width:38vw}
.dsh-diagram-view-gallery-nav{gap:6px}
}
.dsh-diagram-view-gallery-edge-prev{left:14px}
.dsh-diagram-view-gallery-edge-next{right:14px}
.dsh-diagram-view-gallery-canvas{width:max-content;transform-origin:center center;cursor:grab}
.dsh-diagram-view-gallery-canvas svg{display:block}
.dsh-diagram-view-gallery-canvas[data-panning="true"]{cursor:grabbing}
.dsh-diagram-view-gallery-footer{display:flex;flex-direction:column;align-items:center;gap:8px;padding:8px 14px 16px}
.dsh-diagram-view-gallery-nav{display:flex;align-items:center;gap:14px}
.dsh-diagram-view-gallery-thumbs{display:flex;gap:8px;max-width:92vw;overflow-x:auto;padding:4px}
.dsh-diagram-view-gallery-thumb{flex:0 0 auto;width:72px;height:48px;padding:2px;border:2px solid transparent;border-radius:7px;background:var(--dsw-alias-bg-layer-2);overflow:hidden;cursor:pointer}
.dsh-diagram-view-gallery-thumb[data-active="true"]{border-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-gallery-thumb svg{width:100%;height:100%;display:block}
.dsh-diagram-view-gallery-thumb svg,.dsh-diagram-view-gallery-canvas svg,.dsh-diagram-view-library-thumb svg{position:static!important;left:auto!important;top:auto!important;right:auto!important;bottom:auto!important}
.dsh-diagram-view-library{flex:1 1 auto;min-width:0;overflow-y:auto;padding:20px 24px;color:var(--dsw-alias-label-primary)}
.dsh-diagram-view-library-head{display:flex;align-items:center;gap:14px;margin:0 0 18px}
.dsh-diagram-view-library-title{margin:0;font-size:17px;font-weight:700}
.dsh-diagram-view-library-search{flex:0 1 320px;min-width:120px;margin-left:auto;padding:7px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px}
.dsh-diagram-view-library-empty{margin:48px auto;max-width:420px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:13.5px;line-height:1.7}
.dsh-diagram-view-library-group{margin:0 0 22px}
.dsh-diagram-view-library-group-title{display:flex;align-items:baseline;gap:8px;margin:0 0 10px;font-size:13px;color:var(--dsw-alias-label-secondary)}
.dsh-diagram-view-library-group-count{padding:1px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:99px;font-size:11.5px}
.dsh-diagram-view-library-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px}
.dsh-diagram-view-library-card{display:flex;flex-direction:column;padding:0;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);overflow:hidden;cursor:pointer;text-align:start}
.dsh-diagram-view-library-card:hover{border-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-library-thumb{display:flex;align-items:center;justify-content:center;height:118px;padding:8px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}
.dsh-diagram-view-library-thumb svg{width:100%;height:100%;display:block}
.dsh-diagram-view-library-meta{display:flex;flex-direction:column;gap:2px;padding:8px 10px 10px}
.dsh-diagram-view-library-kind{color:var(--dsw-alias-label-secondary);font-size:11.5px}
.dsh-diagram-view-library-card-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;color:var(--dsw-alias-label-primary)}
.dsh-diagram-view-library-filters{display:flex;flex-wrap:wrap;gap:6px;margin:-8px 0 14px}
.dsh-diagram-view-library-chip{padding:4px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:99px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer}
.dsh-diagram-view-library-chip[data-active="true"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-library-note{margin:-6px 0 10px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsh-diagram-view-library-card{position:relative;cursor:pointer}
.dsh-diagram-view-library-actions{position:absolute;top:6px;right:6px;display:flex;gap:4px;opacity:0;transition:opacity .15s}
.dsh-diagram-view-library-card:hover .dsh-diagram-view-library-actions,.dsh-diagram-view-library-actions:focus-within{opacity:1}
.dsh-diagram-view-library-action{width:26px;height:26px;display:flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px;cursor:pointer}
.dsh-diagram-view-library-action:hover{border-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-source-edit{display:block;width:100%;min-height:140px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:12.5px/1.55 ui-monospace,Consolas,monospace;resize:vertical}
.dsh-diagram-view-source-edit:focus{outline:none;border-color:var(--dsw-alias-brand-primary)}
.dsh-diagram-view-chat-images{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;margin:6px 0}
.dsh-diagram-view-chat-images[data-align="start"]{justify-content:flex-start}
.dsh-diagram-view-chat-image{max-width:100%;width:240px;height:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;cursor:zoom-in}
.dsh-diagram-view-chat-images[data-compact="true"] .dsh-diagram-view-chat-image{width:120px}
.dsh-diagram-view-chat-images[data-thumbnail="true"] .dsh-diagram-view-chat-image{width:56px;height:56px;object-fit:cover}
.dsh-diagram-view-chat-image-pending{width:240px;height:150px;background:var(--dsw-alias-bg-layer-2)}
.dsh-diagram-view-gallery-button{display:inline-flex;align-items:center;justify-content:center;min-width:30px;height:30px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1;cursor:pointer}
.dsh-diagram-view-gallery-export{position:relative;display:inline-flex}
.dsh-diagram-view-gallery-export-menu{position:absolute;top:calc(100% + 6px);right:0;z-index:20;display:flex;flex-direction:column;gap:2px;min-width:160px;padding:6px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:9px;box-shadow:0 10px 28px rgba(0,0,0,.18)}
.dsh-diagram-view-gallery-export-menu button{display:block;width:100%;border:none;border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;text-align:left;padding:7px 10px;cursor:pointer;white-space:nowrap}
.dsh-diagram-view-gallery-export-menu button:hover{background:var(--dsw-alias-bg-layer-3,rgba(128,128,128,.16))}
.dsh-diagram-view-gallery-button:hover{background:var(--dsw-alias-bg-layer-2)}
.dsh-diagram-view-gallery-button[disabled]{opacity:.45;cursor:default}
.dsh-diagram-view-gallery-copied{color:var(--dsw-alias-state-success-primary)}
.dsh-diagram-view-gallery-failed{color:var(--dsw-alias-state-error-primary)}
`

module.exports = { LAYER_CSS }
