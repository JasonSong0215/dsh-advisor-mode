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

console.log('\n[3] the settings surface is required, and only where it is needed')
// v3.0.4 reverses an earlier rule. `configForms` used to be forbidden because
// requiring it made the whole plugin hostage to `ui-settings` being disabled.
// But the settings card cannot read its own form any other way: the card used to
// rely on the `form` prop from `plugins.row.config`, which the host never
// populates for a plugin's own row (`formFor(openRow.rowId)` looks up a plain
// namespace while the slot key must be `${pkg}#${rowId}`). So the dependency is
// now deliberate: configForms IS injected, and `dsh-client-ui-settings` IS named
// in the manifest. The chip must still work if that surface is missing, so the
// card mounts behind `whileServed` and the chip is registered unconditionally.
ok('configForms is injected', injected.includes('configForms'))
ok('configForms is used', used.has('configForms'))
ok('the card is gated by whileServed, not mounted blind',
  /configForms\.whileServed\(/.test(client))

console.log('\n[3b] the chip does not sit inside the settings gate')
// `whileServed` only wraps the settings card. If it wrapped the chip too, a
// profile without the settings surface would lose the on/off control as well.
{
  const gate = client.indexOf('configForms.whileServed(')
  const chip = client.indexOf("slots.inject('conversation.input.left'")
  ok('both registrations exist', gate !== -1 && chip !== -1, gate + ' / ' + chip)
  ok('the chip is registered OUTSIDE the whileServed gate', chip !== -1 && chip < gate,
    'chip at ' + chip + ', gate at ' + gate)
}

console.log('\n[4] the package manifest names every package this plugin needs at load time')
const decl = pkg.dsh?.client?.inject
ok('manifest declares a client inject list', Array.isArray(decl), JSON.stringify(decl))
if (Array.isArray(decl)) {
  console.log('  ' + JSON.stringify(decl))
  ok('ui-settings is required (serves configForms for the settings card)',
    decl.includes('@deepseek-ai/dsh-client-ui-settings'))
  ok('conversation is required (owns conversation.input.left)',
    decl.includes('@deepseek-ai/dsh-client-ui-conversation'))
  ok('plugin-manager is required (owns plugins.bundle.config)',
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
  'plugins.bundle.config': '@deepseek-ai/dsh-client-ui-plugin-manager',
}
for (const slot of slots) {
  const owner = OWNER[slot]
  ok('slot "' + slot + '" has a known owner', owner !== undefined)
  if (owner !== undefined && Array.isArray(decl)) {
    ok('  ...and its owner is in the manifest inject', decl.includes(owner), owner)
  }
}

console.log('\n[6] the card targets the bundle-config slot, keyed by the package name')
// Three wrong slots shipped before this one; keep every one of them from
// creeping back, and pin the key to the package name because that is what
// `ledger.bundles` / `PackageDetail`'s `configured` flag compares against.
ok('plugins.row.config is NOT used (RowDetail cannot serve our form)',
  !slots.includes('plugins.row.config'))
ok('plugins.item is NOT used (that slot is the built-in item list)',
  !slots.includes('plugins.item'))
ok('plugins.bundle.config is used', slots.includes('plugins.bundle.config'))
ok('the slot key is the package name, not a composite',
  /key:\s*BUNDLE_KEY\b/.test(client))
ok('the composite row key is gone from executable code', !/key:\s*\\\$\{BUNDLE_KEY\}#/.test(client))

console.log('\nproblems: ' + bad)
process.exit(bad === 0 ? 0 : 1)
