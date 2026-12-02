/**
 * Build the @heartacker/dsh-diagram-view browser bundle.
 *
 * Inlines every vendor into one self-contained IIFE that registers its
 * factory through window.__ModuleLoader__.load. React is not bundled: the
 * factory resolves it from the page's module table through its
 * `loaderRequire` parameter. The nested vendor requires stay lazy, so the
 * library bodies run at the first rendered diagram of each kind, not at
 * script evaluation.
 *
 * Run from the repository root:  pnpm install && pnpm run build
 */
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const pkgDir = path.resolve(here, '..')
const vendorDir = path.join(here, 'node_modules')

await build({
  entryPoints: [path.join(pkgDir, 'src', 'client.src.cjs')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  outfile: path.join(pkgDir, 'client.js'),
  alias: {
    mermaid: path.join(vendorDir, 'mermaid'),
    echarts: path.join(vendorDir, 'echarts'),
    json5: path.join(vendorDir, 'json5'),
    wavedrom: path.join(vendorDir, 'wavedrom'),
    'wavedrom/skins/default.js': path.join(vendorDir, 'wavedrom', 'skins', 'default.js'),
    '@viz-js/viz': path.join(vendorDir, '@viz-js', 'viz'),
    'markmap-lib': path.join(vendorDir, 'markmap-lib'),
    'markmap-view': path.join(vendorDir, 'markmap-view'),
    abcjs: path.join(vendorDir, 'abcjs'),
    'smiles-drawer': path.join(vendorDir, 'smiles-drawer'),
  },
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
})
