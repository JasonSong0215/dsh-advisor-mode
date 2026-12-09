// Guard against a rename that misses a place.
//
// The package was renamed from @local/dsh-advisor-mode to dsh-advisor-mode when
// it went public. The client bundle's module id and its BUNDLE_KEY both have to
// equal package.json's name — the runtime registers the browser factory under
// the package name and looks it up by it. A stale id there produces no error
// anywhere: the Host stays "active", the plugin is listed, and the chip simply
// never appears. So this checks the three names against each other.
import fs from 'node:fs'

const DIR = 'C:/Song/dsh-lab/advisor-mode'
let bad = 0
function ok(name, condition, detail) {
  if (condition) console.log('  ok   ' + name)
  else { bad += 1; console.log('  FAIL ' + name + (detail === undefined ? '' : '  -> ' + detail)) }
}

const pkg = JSON.parse(fs.readFileSync(DIR + '/package.json', 'utf8'))
const client = fs.readFileSync(DIR + '/client.js', 'utf8')
const patch = fs.readFileSync(DIR + '/cordis.patch.yml', 'utf8')
const host = fs.readFileSync(DIR + '/index.js', 'utf8')

console.log('[1] package name')
console.log('  ' + pkg.name)
ok('name has no @local scope', !pkg.name.startsWith('@local/'), pkg.name)

console.log('\n[2] the three places that must agree')
const idMatch = /__ModuleLoader__\.load\(\{\s*\n\s*id:\s*'([^']+)'/.exec(client)
const bundleKey = /const BUNDLE_KEY = '([^']+)'/.exec(client)
console.log('  client module id : ' + (idMatch ? idMatch[1] : '(not found)'))
console.log('  client BUNDLE_KEY: ' + (bundleKey ? bundleKey[1] : '(not found)'))
ok('client module id equals package name', idMatch !== null && idMatch[1] === pkg.name, idMatch && idMatch[1])
ok('BUNDLE_KEY equals package name', bundleKey !== null && bundleKey[1] === pkg.name, bundleKey && bundleKey[1])

console.log('\n[3] the patch row points at the package')
const rowName = /- id: advisor-mode\s*\n\s*name: '([^']+)'/.exec(patch)
console.log('  patch row name: ' + (rowName ? rowName[1] : '(not found)'))
ok('patch row name equals package name', rowName !== null && rowName[1] === pkg.name, rowName && rowName[1])

console.log('\n[4] no stale @local anywhere')
for (const [label, text] of [['client.js', client], ['index.js', host], ['cordis.patch.yml', patch], ['package.json', JSON.stringify(pkg)]]) {
  ok('no @local in ' + label, !text.includes('@local'), label)
}

console.log('\n[5] the settings namespace is still the row id')
// The card addresses the Host config row by its id, which must equal the Host
// plugin's `export const name`. That is a different string from the package name.
const hostName = /export const name = '([^']+)'/.exec(host)
const settingsNs = /const SETTINGS_NS = '([^']+)'/.exec(client)
console.log('  Host export const name: ' + (hostName ? hostName[1] : '(not found)'))
console.log('  client SETTINGS_NS     : ' + (settingsNs ? settingsNs[1] : '(not found)'))
ok('Host name is advisor-mode', hostName !== null && hostName[1] === 'advisor-mode')
ok('SETTINGS_NS equals Host name', settingsNs !== null && hostName !== null && settingsNs[1] === hostName[1])
ok('patch row id equals Host name', /- id: advisor-mode\b/.test(patch))

console.log('\nproblems: ' + bad)
process.exit(bad === 0 ? 0 : 1)