// Lists interface phrases that have no English form yet. `node tools/i18n-missing.mjs` (also run by the tests).
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const PUBLIC = new URL('../public/', import.meta.url)
const FA = /[\u0600-\u06FF]/

// A small tokenizer: string and template literals of a script; `${…}` becomes {}.
function literals(src) {
  const out = []
  let i = 0, last = ''
  const template = () => {
    let s = ''
    i++
    while (i < src.length && src[i] !== '`') {
      if (src[i] === '\\') { s += src[i + 1] === 'n' ? '\n' : src[i + 1]; i += 2; continue }
      if (src[i] === '$' && src[i + 1] === '{') { i += 2; code('}'); s += '{}'; continue }
      s += src[i++]
    }
    i++
    out.push(s)
  }
  const code = end => {
    let depth = 0
    while (i < src.length) {
      const c = src[i]
      if (end && c === end && depth === 0) { i++; return }
      if (c === '{') depth++
      if (c === '}') depth--
      if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue }
      if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 2; continue }
      if (c === '/' && /[=(,:;!&|?{}[+\-*%<>~^]|^$|return$/.test(last)) {
        i++
        let cls = false
        while (i < src.length && (cls || src[i] !== '/')) { if (src[i] === '\\') i++; else if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; i++ }
        i++
        last = 'r'
        continue
      }
      if (c === "'" || c === '"') {
        let s = ''
        i++
        while (i < src.length && src[i] !== c) { if (src[i] === '\\') { s += src[i + 1] === 'n' ? '\n' : src[i + 1]; i += 2 } else s += src[i++] }
        i++
        out.push(s)
        last = 's'
        continue
      }
      if (c === '`') { template(); last = 's'; continue }
      if (!/\s/.test(c)) {
        const word = /^[A-Za-z_$][\w$]*/.exec(src.slice(i, i + 40))
        if (word) { last = word[0]; i += word[0].length; continue }
        last = c
      }
      i++
    }
  }
  code(null)
  return out
}

// What a literal puts on screen: text between tags, and human-readable attributes.
function pieces(s) {
  if (!/<[a-zA-Z/!]/.test(s)) return [s]
  const out = [...s.matchAll(/\b(?:title|placeholder|aria-label|alt|data-tip|label)="([^"]*)"/g)].map(m => m[1])
  return out.concat(s.replace(/<(?:"[^"]*"|'[^']*'|[^<>"'])*>/g, '\u0001').split('\u0001'))
}

/** The translator of public/lang.js, loaded without a browser. */
export function translator() {
  const nothing = () => {}
  const sandbox = {
    localStorage: { getItem: () => 'en', setItem: nothing }, navigator: { language: 'en' }, location: {},
    document: { cookie: '', documentElement: {} }, addEventListener: nothing,
    MutationObserver: class { observe() {} }, confirm: nothing, alert: nothing, prompt: nothing,
  }
  sandbox.window = sandbox
  vm.createContext(sandbox)
  for (const f of ['en.js', 'lang.js']) vm.runInContext(fs.readFileSync(new URL(f, PUBLIC), 'utf8'), sandbox)
  return sandbox.T
}

// Not shown as text: letter and digit normalisation, search synonyms, sample rows of the signals mock-up.
const IGNORE = /^(ی|ک|ه|ا|[۰-۹٠-٩]+)$/

export function missing() {
  const T = translator()
  const found = new Set()
  for (const file of fs.readdirSync(PUBLIC)) {
    if (file === 'en.js' || file === 'lang.js') continue
    const src = fs.readFileSync(new URL(file, PUBLIC), 'utf8')
    let chunks = []
    if (file.endsWith('.js')) chunks = literals(src).flatMap(pieces)
    else if (file.endsWith('.html')) chunks = pieces(src.replace(/<!--[\s\S]*?-->|<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ''))
    for (const raw of chunks) {
      const s = raw.replace(/\s+/g, ' ').trim()
      if (FA.test(s) && !IGNORE.test(s) && FA.test(T(s).replace(/«[^»]*»/g, ''))) found.add(`${file}: ${s}`)
    }
  }
  return [...found]
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(missing().join('\n') || 'nothing missing')
