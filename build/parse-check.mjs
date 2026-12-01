/**
 * Parse every mermaid fence in README.md with the real mermaid library, so a
 * syntax slip in the docs fails the build instead of shipping a broken
 * diagram. Run: node build/parse-check.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { JSDOM } from 'jsdom'

const here = path.dirname(fileURLToPath(import.meta.url))
const pkgDir = path.resolve(here, '..')

const dom = new JSDOM('<!DOCTYPE html><body></body>', { pretendToBeVisual: true })
global.window = dom.window
global.document = dom.window.document
Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true })
global.DOMPurify = { sanitize: x => x }

const { default: mermaid } = await import('mermaid')
mermaid.initialize({ startOnLoad: false, securityLevel: 'loose' })

const readme = readFileSync(path.join(pkgDir, 'README.md'), 'utf8')
const fences = []
const fencePattern = /```mermaid\n([\s\S]*?)```/g
let match
while ((match = fencePattern.exec(readme)) !== null) fences.push(match[1])
console.log('mermaid fences found in README:', fences.length)

let failed = 0
for (let i = 0; i < fences.length; i++) {
  try {
    await mermaid.parse(fences[i])
    console.log('OK   | fence', i + 1)
  } catch (error) {
    failed++
    console.log('FAIL | fence', i + 1, '=>', String(error?.message ?? error).split('\n').slice(0, 2).join(' ~ '))
  }
}
if (fences.length === 0 || failed > 0) process.exit(1)
console.log('all README mermaid fences parse')
