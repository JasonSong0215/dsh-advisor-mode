/**
 * Load the INSTALLED advisor package against the real DSH dependency tree.
 *
 * The host-v3.mjs verify script stubs the four DSH imports to test logic; this
 * one does the opposite: it resolves the real @deepseek-ai packages the profile
 * actually ships, imports the installed index.js, and asserts the module shape
 * and the six registration points really connect. Any API drift (a renamed
 * export, a package that is not installed) surfaces here rather than at the
 * first consultation.
 */
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const PROFILE = 'C:/Users/admin/.dsh/profiles/desktop/package.json'
const requireFromProfile = createRequire(PROFILE)

let pass = 0
let fail = 0
function ok(name, condition, detail) {
  if (condition) { pass += 1; console.log('  ok   ' + name) }
  else { fail += 1; console.log('  FAIL ' + name + (detail === undefined ? '' : '  -> ' + detail)) }
}

console.log('[1] the packages the plugin imports are installed')
const needed = [
  '@deepseek-ai/schemastery',
  'zod',
  '@deepseek-ai/dsh-llm',
  '@deepseek-ai/dsh-tools',
]
const resolved = {}
for (const id of needed) {
  try {
    resolved[id] = requireFromProfile.resolve(id)
    ok(id + ' resolves', true)
  } catch (error) {
    ok(id + ' resolves', false, error.message)
  }
}

console.log('\n[2] createUserMessage really exists in dsh-llm')
try {
  const llm = await import(pathToFileURL(resolved['@deepseek-ai/dsh-llm']).href)
  ok('createUserMessage is exported', typeof llm.createUserMessage === 'function')
  const msg = llm.createUserMessage({
    content: [{ type: 'text', text: 'x' }],
    source: { kind: 'advisor-mode', form: 'notice', summary: 't' },
  })
  ok('createUserMessage returns a user message', msg && msg.role === 'user', JSON.stringify(msg && msg.role))
  ok('it keeps the custom source kind', msg.source && msg.source.kind === 'advisor-mode')
} catch (error) {
  ok('dsh-llm import', false, error.message)
}

console.log('\n[3] defineTool really exists in dsh-tools')
try {
  const tools = await import(pathToFileURL(resolved['@deepseek-ai/dsh-tools']).href)
  ok('defineTool is exported', typeof tools.defineTool === 'function')
} catch (error) {
  ok('dsh-tools import', false, error.message)
}

console.log('\n[4] the installed plugin imports against real dependencies')
const installed = requireFromProfile.resolve('dsh-advisor-mode')
ok('installed index.js resolves', installed.endsWith('index.js'), installed)
let mod
try {
  mod = await import(pathToFileURL(installed).href)
  ok('the module loads', true)
} catch (error) {
  ok('the module loads', false, error.message)
}

if (mod !== undefined) {
  ok('name is advisor-mode', mod.name === 'advisor-mode', mod.name)
  ok('inject lists subagents', Array.isArray(mod.inject) && mod.inject.includes('subagents'), JSON.stringify(mod.inject))
  ok('inject lists sessionProjections', mod.inject.includes('sessionProjections'))
  ok('apply is a function', typeof mod.apply === 'function')
  ok('Config parses an empty object', (() => {
    try { mod.Config({}); return true } catch (error) { console.log('      ' + error.message); return false }
  })())
  ok('the SettingsForms entry condition holds (a volatile field exists)', (() => {
    // Each volatile field is a live reference with get(); the card shows this row
    // only when at least one exists.
    const parsed = mod.Config({})
    return Object.values(parsed).some(value => value !== null && typeof value === 'object' && typeof value.get === 'function')
  })())
  ok('maxImages is a configurable field', 'maxImages' in mod.Config({}), JSON.stringify(Object.keys(mod.Config({}))))
  ok('default export matches', mod.default && mod.default.name === 'advisor-mode' && mod.default.apply === mod.apply)
}

console.log('\n[5] the installed patch declares all three rows')
import fs from 'node:fs'
const patchPath = installed.replace(/index\.js$/, 'cordis.patch.yml')
const patch = fs.readFileSync(patchPath, 'utf8')
ok('row advisor-mode present', /-\s*id:\s*advisor-mode\b/.test(patch))
ok('row preset-advisor present', /id:\s*preset-advisor\b/.test(patch))
ok('row preset-advisor-mode present', /id:\s*preset-advisor-mode\b/.test(patch))
ok('preset advisor is read-only (write false)', /write:\s*false/.test(patch))
ok('preset advisor can read images', /readImage:\s*true/.test(patch))
ok('maxImages defaults in the row', /maxImages:\s*4/.test(patch))
ok('no row still pins the old 4000-char budget alone', !/maxInputChars:\s*4000\b/.test(patch))

console.log('\n' + pass + ' passed, ' + fail + ' failed')
process.exit(fail === 0 ? 0 : 1)