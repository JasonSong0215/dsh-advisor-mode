/**
 * Verify the rewritten advisor index.js against fake DSH services.
 *
 * The four DSH imports are stubbed, then the module is imported for real, so the
 * assertions run against the shipped code rather than a copy of its logic.
 * No DSH runtime and no model call is involved.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const SRC = 'C:\\Song\\dsh-lab\\advisor-mode\\index.js'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advisor-verify-'))

// ── stubs for the four DSH imports ────────────────────────────────────────
const stubs = {
  'schemastery.js': `
    const make = () => {
      const api = {
        _default: undefined, _volatile: false,
        default(v) { api._default = v; return api },
        volatile() { api._volatile = true; return api },
        description() { return api },
        optional() { return api },
        required() { return api },
      }
      const proxy = new Proxy(api, {
        get(t, k) {
          if (k in t) return t[k]
          if (typeof k === 'string' && !k.startsWith('_')) return () => proxy
          return undefined
        },
      })
      return proxy
    }
    const z = () => make()
    z.object = () => make()
    z.string = () => make()
    z.number = () => make()
    z.boolean = () => make()
    export default z
  `,
  'zod.js': `
    const chain = () => {
      const api = {
        _default: undefined,
        default(v) { api._default = v; return api },
        nullable() { return api },
        min() { return api },
        max() { return api },
      }
      const proxy = new Proxy(api, {
        get(t, k) {
          if (k in t) return t[k]
          if (typeof k === 'string' && !k.startsWith('_')) return () => proxy
          return undefined
        },
      })
      return proxy
    }
    export const z = new Proxy({}, { get: () => () => chain() })
  `,
  'llm.js': `
    export function createUserMessage(input) {
      return { id: 'msg-' + Math.random().toString(36).slice(2), role: 'user', ...input }
    }
  `,
  'tools.js': `
    export function defineTool(definition) { return definition }
  `,
}

const rewritten = fs
  .readFileSync(SRC, 'utf8')
  .replace("from '@deepseek-ai/schemastery'", "from './schemastery.js'")
  .replace("from 'zod'", "from './zod.js'")
  .replace("from '@deepseek-ai/dsh-llm'", "from './llm.js'")
  .replace("from '@deepseek-ai/dsh-tools'", "from './tools.js'")

for (const [name, body] of Object.entries(stubs)) {
  fs.writeFileSync(path.join(dir, name), body)
}
const entry = path.join(dir, 'index.mjs')
fs.writeFileSync(entry, rewritten)
fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}')

// ── assertions ─────────────────────────────────────────────────────────────
let pass = 0
let fail = 0
function ok(name, condition, detail) {
  if (condition) { pass += 1; console.log('  ok   ' + name) }
  else { fail += 1; console.log('  FAIL ' + name + (detail === undefined ? '' : '  -> ' + detail)) }
}

const mod = await import(pathToFileURL(entry).href)
console.log('\n[1] module shape')
ok('exports name', mod.name === 'advisor-mode', mod.name)
ok('exports inject', Array.isArray(mod.inject) && mod.inject.includes('subagents'), JSON.stringify(mod.inject))
ok('exports Config', mod.Config !== undefined)
ok('exports apply', typeof mod.apply === 'function')
ok('default export', mod.default !== undefined && mod.default.name === 'advisor-mode')

// Build a fake ctx that records everything the plugin registers.
const registrations = { sections: [], commands: [], tools: [], hooks: [], projections: [] }
const DEFAULTS_CFG = {
  enabledByDefault: true,
  autoConsult: true,
  provider: '',
  model: '',
  reasoningEffort: '',
  persona: 'PERSONA',
  timeoutSeconds: 300,
  maxInputChars: 60000,
  maxImages: 4,
}

const activations = []
function fakeCtx(cfg) {
  const state = { enabled: true }
  return {
    logger: { warn: (...args) => console.log('    [warn]', args.join(' ')) },
    effect: (fn) => fn(),
    systemPrompt: {
      section: (def) => { registrations.sections.push(def); return { dispose() { } } },
    },
    inject: (names, fn) => {
      fn({
        commands: {
          register: (def) => { registrations.commands.push(def) },
        },
      })
    },
    tools: {
      register: (def, options) => { registrations.tools.push({ def, options }) },
    },
    on: (name, handler) => { registrations.hooks.push({ name, handler }) },
    sessionProjections: {
      register: async (def) => {
        registrations.projections.push(def)
        return { stateOf: () => state }
      },
    },
    subagents: {
      startActivation: async (spec) => {
        activations.push(spec)
        return {
          result: Promise.resolve({
            output: [{ type: 'text', text: 'ADVICE TEXT' }],
          }),
        }
      },
    },
    _state: state,
  }
}

console.log('\n[2] apply registers the six surfaces')
const ctx = fakeCtx(DEFAULTS_CFG)
await mod.apply(ctx, DEFAULTS_CFG)
ok('projection registered', registrations.projections.length === 1 && registrations.projections[0].key === 'advisor')
ok('guidance section registered', registrations.sections.length === 1 && registrations.sections[0].name === 'advisor-mode:guidance')
ok('command registered', registrations.commands.length === 1 && registrations.commands[0].name === 'advisor')
ok('tool registered', registrations.tools.length === 1 && registrations.tools[0].def.name === 'advisor')
ok('pre-step hook registered', registrations.hooks.some(h => h.name === 'agent/pre-step'))

console.log('\n[3] projection folds the command lifecycle')
const projection = registrations.projections[0]
let state = projection.init({ origin: 'user' })
ok('init honours enabledByDefault', state.enabled === true)
let subState = projection.init({ origin: 'subagent' })
ok('a subagent never starts on', subState.enabled === false)
state = projection.apply(state, { type: 'command/run', data: { name: 'advisor', commandId: 'c1', args: 'off' } })
ok('run off sets wanted', state.wanted === false)
state = projection.apply(state, { type: 'command/done', data: { commandId: 'c1', kind: 'success' } })
ok('done commits enabled=false', state.enabled === false)
state = projection.apply(state, { type: 'command/run', data: { name: 'advisor', commandId: 'c2', args: 'model minimax-cn MiniMax-M4' } })
ok('model route parsed (space form)', state.wantedProvider === 'minimax-cn' && state.wantedModel === 'MiniMax-M4', JSON.stringify(state))
state = projection.apply(state, { type: 'command/done', data: { commandId: 'c2', kind: 'success' } })
ok('route committed', state.provider === 'minimax-cn' && state.model === 'MiniMax-M4')
ok('route does not flip enabled', state.enabled === false)

console.log('\n[4] the tool description/tool sees the whole conversation')
// A fake agent exposing deriveMessages with a system prompt, a user turn, an
// assistant tool call, a tool result carrying an image, and a follow-up "b".
const attachment = { attachmentId: 'sha256:abc', mediaType: 'image/png', bytes: 100, width: 800, height: 600, name: 'out.png' }
const agent = {
  session: {
    header: { origin: 'user' },
    deriveMessages: () => ([
      { role: 'system', content: [{ type: 'text', text: 'SYSTEM PROMPT HERE' }] },
      { role: 'user', content: [{ type: 'text', text: '画一只骑自行车的鹈鹕' }] },
      { role: 'assistant', content: [{ type: 'text', text: '我来画。' }, { type: 'tool-call', name: 'write', arguments: '{"file_path":"p.svg"}' }] },
      { role: 'tool', toolName: 'read_image', content: [{ type: 'text', text: 'read the png' }, { type: 'image', attachment }] },
      { role: 'assistant', content: [{ type: 'text', text: '画好了' }] },
      { role: 'user', content: [{ type: 'text', text: 'b' }] },
    ]),
    requestHeader: () => ({ config: { systemPrompt: 'SYSTEM PROMPT HERE' } }),
  },
}
const tool = registrations.tools[0].def
const toolResult = await tool.execute({ question: '这图对吗' }, { agent, signal: undefined })
ok('tool returns advice', toolResult.advice === 'ADVICE TEXT', JSON.stringify(toolResult))

const call = activations[activations.length - 1]
ok('prompt is a ContentBlock[]', Array.isArray(call.prompt))
ok('first block is text', call.prompt[0] && call.prompt[0].type === 'text')
const promptText = call.prompt[0].text
ok('the original request is in the prompt', promptText.includes('画一只骑自行车的鹈鹕'))
ok('the follow-up is in the prompt', /\n### USER\nb/.test(promptText), promptText.slice(-200))
ok('tool calls are in the prompt', promptText.includes('CALL write'))
ok('tool results are labelled', promptText.includes('TOOL RESULT (read_image)'))
ok('the image marker is in the prompt', /\[image #1(?:: [^\]]*)?\]/.test(promptText))
ok('the marker names the file it refers to', promptText.includes('[image #1: out.png]'), promptText.slice(-260))
ok('the image rule block is present', promptText.includes('Images of the result are attached'))
ok('the persona is present', promptText.includes('PERSONA'))
ok('a question block is present', promptText.includes('<question>\n这图对吗\n</question>'))
ok('images are attached as image blocks', call.prompt.some(b => b.type === 'image' && b.attachment === attachment), JSON.stringify(call.prompt.map(b => b.type)))
ok('exactly one image block', call.prompt.filter(b => b.type === 'image').length === 1)
ok('read-only preset pinned', call.agentPreset === 'advisor')
ok('delivery is caller', call.delivery === 'caller')

console.log('\n[5] offloaded images are marked and not attached')
activations.length = 0
const agentOffloaded = {
  session: {
    header: { origin: 'user' },
    deriveMessages: () => ([
      { role: 'user', content: [{ type: 'text', text: 'look' }] },
      { role: 'tool', toolName: 'read_image', content: [{ type: 'image', attachment, offloaded: true }] },
    ]),
    requestHeader: () => undefined,
  },
}
await tool.execute({ question: 'q' }, { agent: agentOffloaded, signal: undefined })
const offCall = activations[activations.length - 1]
ok('offloaded image is not attached', !offCall.prompt.some(b => b.type === 'image'))
ok('offloaded image is marked in text', offCall.prompt[0].text.includes('dropped from the request to save context'))

console.log('\n[6] only the most recent images are attached')
activations.length = 0
const many = []
for (let i = 1; i <= 7; i += 1) {
  many.push({ role: 'tool', toolName: 'read_image', content: [{ type: 'image', attachment: { ...attachment, attachmentId: 'a' + i } }] })
}
const agentMany = {
  session: {
    header: { origin: 'user' },
    deriveMessages: () => ([{ role: 'user', content: [{ type: 'text', text: 'many' }] }, ...many]),
    requestHeader: () => undefined,
  },
}
await tool.execute({ question: 'q' }, { agent: agentMany, signal: undefined })
const manyCall = activations[activations.length - 1]
const attached = manyCall.prompt.filter(b => b.type === 'image').map(b => b.attachment.attachmentId)
ok('maxImages caps the attachment count', attached.length === 4, JSON.stringify(attached))
ok('the newest images win', JSON.stringify(attached) === JSON.stringify(['a4', 'a5', 'a6', 'a7']), JSON.stringify(attached))

console.log('\n[7] the budget keeps the head and the tail, and marks the gap')
activations.length = 0
const long = [{ role: 'user', content: [{ type: 'text', text: 'ORIGINAL REQUEST KEEP ME' }] }]
for (let i = 0; i < 400; i += 1) {
  long.push({ role: 'assistant', content: [{ type: 'text', text: 'filler line ' + i + ' ' + 'x'.repeat(200) }] })
}
long.push({ role: 'user', content: [{ type: 'text', text: 'LATEST MESSAGE KEEP ME' }] })
const agentLong = {
  session: {
    header: { origin: 'user' },
    deriveMessages: () => long,
    requestHeader: () => ({ config: { systemPrompt: 'SYS' } }),
  },
}
await mod.apply(fakeCtx({ ...DEFAULTS_CFG, maxInputChars: 8000 }), { ...DEFAULTS_CFG, maxInputChars: 8000 })
const tool2 = registrations.tools[registrations.tools.length - 1].def
await tool2.execute({ question: 'q' }, { agent: agentLong, signal: undefined })
const longCall = activations[activations.length - 1]
const longText = longCall.prompt[0].text
ok('transcript is within the budget', longText.length < 12000, String(longText.length))
ok('the head survives', longText.includes('ORIGINAL REQUEST KEEP ME'))
ok('the tail survives', longText.includes('LATEST MESSAGE KEEP ME'))
ok('the gap is marked', /earlier message\(s\) omitted/.test(longText))

console.log('\n[8] the pre-step hook consults on step 1 only')
activations.length = 0
const hook = registrations.hooks.find(h => h.name === 'agent/pre-step').handler
const userMsg = { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'b' }] }
const decision = { messages: [] }
const nextStep2 = async () => { }
let r = await hook({ agent, messages: [userMsg], step: 2, signal: undefined }, async () => decision)
ok('step 2 does not consult', activations.length === 0)
r = await hook({ agent, messages: [userMsg], step: 1, signal: undefined }, async () => decision)
ok('step 1 consults', activations.length === 1)
const injected = (r.messages || []).filter(m => m.source && m.source.kind === 'advisor-mode')
ok('advice is injected as a notice', injected.length === 1 && injected[0].content[0].text.includes('<advisor_consult>'), JSON.stringify(r.messages && r.messages.map(m => m.source)))
ok('the injected advice is the advisor text', injected[0].content[0].text.includes('ADVICE TEXT'))
const preStepCall = activations[activations.length - 1]
ok('the automatic consult also carries the whole conversation', preStepCall.prompt[0].text.includes('画一只骑自行车的鹈鹕'))
ok('and the follow-up "b" in context', preStepCall.prompt[0].text.includes('\n### USER\nb'))

console.log('\n[9] a subagent never consults itself')
activations.length = 0
ctx._state.enabled = true
const subAgent = { session: { header: { origin: 'subagent' }, deriveMessages: () => [], requestHeader: () => undefined } }
await hook({ agent: subAgent, messages: [userMsg], step: 1, signal: undefined }, async () => decision)
ok('a subagent turn is skipped', activations.length === 0)

console.log('\n[10] an aborted signal skips the consultation')
activations.length = 0
ctx._state.enabled = true
const aborter = new AbortController()
aborter.abort()
await hook({ agent, messages: [userMsg], step: 1, signal: aborter.signal }, async () => decision)
ok('aborted turn is skipped', activations.length === 0)

console.log('\n[11] a failing consultation surfaces advisor_unavailable')
activations.length = 0
const throwingCtx = fakeCtx(DEFAULTS_CFG)
throwingCtx.subagents.startActivation = async () => { throw new Error('route down') }
await mod.apply(throwingCtx, DEFAULTS_CFG)
const hook2 = registrations.hooks[registrations.hooks.length - 1].handler
const r2 = await hook2({ agent, messages: [userMsg], step: 1, signal: undefined }, async () => decision)
const unavailable = (r2.messages || []).filter(m => m.source && m.source.summary === 'Advisor consultation failed')
ok('failure is reported, not silent', unavailable.length === 1, JSON.stringify((r2.messages || []).map(m => m.source && m.source.summary)))
ok('the reason is carried', unavailable[0].content[0].text.includes('route down'))

console.log('\n[12] a text-only advisor model degrades instead of failing')
{
  // The runtime refuses image blocks for a text-only child with this code.
  const imageRejection = Object.assign(
    new Error('Model "MiniMax-M4" does not support image input.'),
    { code: 'MODEL_DOES_NOT_SUPPORT_IMAGES' },
  )
  const attempts = []
  const degradeCtx = fakeCtx(DEFAULTS_CFG)
  degradeCtx.subagents.startActivation = async (spec) => {
    attempts.push(spec.prompt)
    const hasImage = spec.prompt.some(b => b.type === 'image')
    if (hasImage) throw imageRejection
    return { result: Promise.resolve({ output: [{ type: 'text', text: 'TEXT ONLY ADVICE' }] }) }
  }
  await mod.apply(degradeCtx, DEFAULTS_CFG)
  const degradeTool = registrations.tools[registrations.tools.length - 1].def
  const result = await degradeTool.execute({ question: 'q' }, { agent, signal: undefined })
  ok('it retries without images', attempts.length === 2, String(attempts.length))
  ok('the first attempt carried the image', attempts[0].some(b => b.type === 'image'))
  ok('the retry carries no image', !attempts[1].some(b => b.type === 'image'))
  ok('the retry tells the advisor it saw no images', attempts[1][0].text.includes('Images do not reach you in this session'))
  ok('the image rules are dropped on the retry', !attempts[1][0].text.includes('Images of the result are attached'))
  ok('advice still comes back', result.advice === 'TEXT ONLY ADVICE', JSON.stringify(result))
}

console.log('\n[13] an unrelated failure is not masked by the retry')
{
  const attempts = []
  const failCtx = fakeCtx(DEFAULTS_CFG)
  failCtx.subagents.startActivation = async (spec) => {
    attempts.push(spec.prompt)
    throw new Error('authentication failed')
  }
  await mod.apply(failCtx, DEFAULTS_CFG)
  const failTool = registrations.tools[registrations.tools.length - 1].def
  let threw = false
  try {
    await failTool.execute({ question: 'q' }, { agent, signal: undefined })
  } catch {
    threw = true
  }
  ok('a real error is raised, not retried', threw)
  ok('only one attempt was made', attempts.length === 1, String(attempts.length))
}

console.log('\n[14] reasoning effort defaults to the model\'s own ceiling')
{
  // The runtime REJECTS an unsupported effort rather than ignoring it, so the
  // plugin must ask the model what it supports instead of hardcoding xhigh.
  // A route is required for the capability probe: with no provider/model there is
  // nothing to resolve an effort against, and the plugin correctly inherits.
  const ROUTED = { ...DEFAULTS_CFG, provider: 'codex', model: 'deepseek-v4.1-flash' }

  const mkCtx = (efforts) => {
    const c = fakeCtx(ROUTED)
    c.get = (name) => name === 'llm'
      ? {
        resolveModelInfo: async () => ({
          reasoning: efforts === undefined ? undefined : { efforts: efforts.map(id => ({ id })) },
        }),
      }
      : undefined
    return c
  }

  const captured = async (c, cfg = ROUTED) => {
    activations.length = 0
    await mod.apply(c, cfg)
    const t = registrations.tools[registrations.tools.length - 1].def
    await t.execute({ question: 'q' }, { agent, signal: undefined })
    const call = activations[activations.length - 1]
    return call.agentOptions
  }

  const full = await captured(mkCtx(['low', 'medium', 'high', 'xhigh']))
  ok('picks xhigh when the model offers it', full && full.reasoningEffort === 'xhigh', JSON.stringify(full))

  const small = await captured(mkCtx(['low', 'medium']))
  ok('picks medium when that is the ceiling', small && small.reasoningEffort === 'medium', JSON.stringify(small))

  const minimal = await captured(mkCtx(['minimal', 'low']))
  ok('picks low over minimal', minimal && minimal.reasoningEffort === 'low', JSON.stringify(minimal))

  const unknown = await captured(mkCtx(['standard', 'turbo']))
  ok('an unknown effort id still resolves (last advertised wins)', unknown && unknown.reasoningEffort === 'turbo', JSON.stringify(unknown))

  const none = await captured(mkCtx(undefined))
  ok('a model with no reasoning section gets no effort', none !== undefined && none.reasoningEffort === undefined, JSON.stringify(none))

  const empty = await captured(mkCtx([]))
  ok('an empty effort list gets no effort', empty !== undefined && empty.reasoningEffort === undefined, JSON.stringify(empty))

  // An unreadable capability must not cost the consultation.
  const broken = fakeCtx(ROUTED)
  broken.get = (name) => name === 'llm'
    ? { resolveModelInfo: async () => { throw new Error('registry down') } }
    : undefined
  const survived = await captured(broken)
  ok('an unreadable capability falls back instead of throwing', survived !== undefined && survived.reasoningEffort === undefined, JSON.stringify(survived))

  // An explicit setting must win over the ceiling.
  const pinned = fakeCtx({ ...ROUTED, reasoningEffort: 'low' })
  pinned.get = (name) => name === 'llm'
    ? { resolveModelInfo: async () => ({ reasoning: { efforts: [{ id: 'low' }, { id: 'xhigh' }] } }) }
    : undefined
  const pinnedOptions = await captured(pinned, { ...ROUTED, reasoningEffort: 'low' })
  ok('an explicit effort is respected, not upgraded', pinnedOptions && pinnedOptions.reasoningEffort === 'low', JSON.stringify(pinnedOptions))

  // No route pinned at all: nothing to probe, so no effort is forced and no
  // agentOptions is attached at all (the spec omits an empty route object).
  const routeLess = fakeCtx(DEFAULTS_CFG)
  routeLess.get = (name) => name === 'llm'
    ? { resolveModelInfo: async () => ({ reasoning: { efforts: [{ id: 'low' }, { id: 'xhigh' }] } }) }
    : undefined
  const routeLessOptions = await captured(routeLess, DEFAULTS_CFG)
  ok('with no advisor route no effort is forced',
    routeLessOptions === undefined || routeLessOptions.reasoningEffort === undefined,
    JSON.stringify(routeLessOptions))
}

console.log('\n' + pass + ' passed, ' + fail + ' failed')
fs.rmSync(dir, { recursive: true, force: true })
process.exit(fail === 0 ? 0 : 1)