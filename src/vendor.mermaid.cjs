/**
 * Normalize the inlined mermaid library for the client bundle.
 *
 * The build inlines mermaid (MIT) here; its CommonJS namespace carries the
 * API on `default` (mirroring the package's ESM default export), while an
 * ESM-resolved copy exposes the same shape through esbuild's interop. This
 * shim hands out the API object itself either way.
 */
const mermaidModule = require('mermaid')

module.exports = mermaidModule !== null && typeof mermaidModule === 'object' && typeof mermaidModule.default === 'object' && mermaidModule.default !== null
  ? mermaidModule.default
  : mermaidModule
