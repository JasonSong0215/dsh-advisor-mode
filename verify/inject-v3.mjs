// Guard the client bundle's service list.
//
// A client `inject` is a hard requirement, not a hint: when one named service is
// absent, the bundle's `apply` never runs. Nothing logs, the Host still reports
// the plugin `active`, the row still appears in Plugins — and the chip and the
// settings card are simply not there. That is exactly how this shipped twice.
//
// So: every injected name must be one the code actually calls, and every service
// the code calls must be injected. Two independent lists drifting apart is the
// bug; this checks them against each other.
import fs from 'node:fs'

const DIR = 'C:/Song/dsh-lab/advisor-mode'
let bad = 0
function ok(name, condition, detail) {
  if (condition) console.log('  ok   ' + name)
  else { bad += 1; console.log('  FAIL ' + name + (detail === undefined ? '' : '  -> ' + detail)) }
}

const client = fs.readFileSync(DIR + '/client.js', 'utf8')
const pkg = JSON.parse(fs.readFileSync(DIR + '/package.json', 'utf8'))

console.log('[1] the client module\'s own inject list')
const m = /inject:\s*\[([^\]]*)\]/.exec(client)
if (m === null) { console.log('  FAIL no inject list found'); process.exit(1) }
const injected = m[1].split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')).filter(s => s !== '')
console.log('  ' + JSON.stringify(injected))

// Services the code actually reaches for. `ctx.remote.commands` counts as the
// pair `remote` + `remote.commands`, because both have to be present.
const used = new Set()
for (const hit of client.matchAll(/\bctx\.(slots|locale|remote|configForms|sessions|theme|layout|connection|uiConversation|uiSession|uiWorkspace)\b/g)) {
  used.add(hit[1])
}
for (const hit of client.matchAll(/\bctx\.remote\.(\w+)/g)) {
  used.add('remote')
  used.add('remote.' + hit[1])
}
console.log('  used: ' + JSON.stringify([...used].sort()))

console.log('\n[2] the two lists agree')
for (const name of injected) {
  ok('injected "' + name + '" is actually used', used.has(name))
}
for (const name of used) {
  ok('used "' + name + '" is injected', injected.includes(name))
}

console.log('\n[3] no dependency on a disable-able settings surface')
// configForms is provided by dsh-client-ui-settings. A profile may disable that
// row (`ui-settings: enabled: false`), so requiring it makes the whole plugin,
// chip included, hostage to an unrelated preference.
ok('configForms is not injected', !injected.includes('configForms'))
ok('configForms is not used', !used.has('configForms'))

console.log('\n[4] the package manifest names only packages that ship with DSH')
const decl = pkg.dsh?.client?.inject
ok('manifest declares a client inject list', Array.isArray(decl), JSON.stringify(decl))
if (Array.isArray(decl)) {
  console.log('  ' + JSON.stringify(decl))
  // Every name here must be a package this plugin truly needs at load time: the
  // slot owner for the chip, the slot owner for the settings card, the locale
  // service and the session controller. ui-settings is deliberately absent.
  ok('ui-settings is not required', !decl.includes('@deepseek-ai/dsh-client-ui-settings'))
  ok('conversation is required (owns conversation.input.left)',
    decl.includes('@deepseek-ai/dsh-client-ui-conversation'))
  ok('plugin-manager is required (owns plugins.row.config)',
    decl.includes('@deepseek-ai/dsh-client-ui-plugin-manager'))
  for (const name of decl) {
    ok('"' + name + '" looks like a package, not a service', name.startsWith('@deepseek-ai/'), name)
  }
}

console.log('\n[5] every slot this plugin registers into has an owner in the manifest')
const slots = [...client.matchAll(/slots\.inject\(\s*'([^']+)'/g)].map(h => h[1])
console.log('  slots: ' + JSON.stringify(slots))
const OWNER = {
  'conversation.input.left': '@deepseek-ai/dsh-client-ui-conversation',
  'plugins.row.config': '@deepseek-ai/dsh-client-ui-plugin-manager',
}
for (const slot of slots) {
  const owner = OWNER[slot]
  ok('slot "' + slot + '" has a known owner', owner !== undefined)
  if (owner !== undefined && Array.isArray(decl)) {
    ok('  ...and its owner is in the manifest inject', decl.includes(owner), owner)
  }
}

console.log('\nproblems: ' + bad)
process.exit(bad === 0 ? 0 : 1)