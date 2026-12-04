/** Syntax-check the host entry plus every CJS module under src/. */
import { readdirSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const files = [path.join(root, 'index.js')]
const walk = dir => {
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) walk(full)
    else if (name.endsWith('.cjs')) files.push(full)
  }
}
walk(path.join(root, 'src'))
let failed = 0
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  const label = path.relative(root, file).replaceAll('\\', '/')
  if (result.status === 0) console.log('OK  ', label)
  else { failed += 1; console.error('FAIL', label, '\n' + result.stderr) }
}
process.exit(failed > 0 ? 1 : 0)
