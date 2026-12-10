// Assert the serializer's contract on the three shapes that broke it.
//
// The rule under test: every image that travels must be named by exactly one
// line of the transcript, the numbering must be 1..N over the images actually
// sent, and no image may travel whose line was budgeted away.
import fs from 'node:fs'

const SRC = 'C:/Song/dsh-lab/advisor-mode/index.js'
const text = fs.readFileSync(SRC, 'utf8')
function extract(from, to) {
  const a = text.indexOf(from)
  const b = text.indexOf(to, a)
  if (a === -1 || b === -1) throw new Error('cannot extract ' + from)
  return text.slice(a, b)
}
const code = [
  extract('function messageText', '/** A tool call rendered'),
  extract('function describeToolCall', '/**\n * Render one message'),
  extract('function renderMessage', '/**\n * Serialize the conversation'),
  extract('function serializeTranscript', '/** Read the conversation'),
].join('\n')
const { serializeTranscript } = new Function(code + '\nreturn { serializeTranscript }')()

let bad = 0
function ok(name, condition, detail) {
  if (condition) console.log('  ok   ' + name)
  else { bad += 1; console.log('  FAIL ' + name + (detail === undefined ? '' : '  -> ' + detail)) }
}

function build(imageCount, filler) {
  const m = [{ role: 'user', content: [{ type: 'text', text: 'REQUEST: draw a pelican riding a bicycle' }] }]
  for (let i = 0; i < imageCount; i += 1) {
    m.push({
      role: 'tool',
      toolName: 'read_image',
      content: [
        { type: 'text', text: 'read pelican' + i + '.png ' + 'filler '.repeat(filler) },
        { type: 'image', attachment: { attachmentId: 'img' + i, mediaType: 'image/png', bytes: 1000, width: 900, height: 700, name: 'pelican' + i + '.png' } },
      ],
    })
    m.push({ role: 'assistant', content: [{ type: 'text', text: 'step ' + i + ' ' + 'x'.repeat(filler) }] })
  }
  return m
}

const marksOf = transcript => [...transcript.matchAll(/\[image #(\d+)(?:: ([^\]]*))?\]/g)].map(m => ({ n: Number(m[1]), name: (m[2] ?? '').trim() }))

console.log('[1] short conversation, everything fits')
{
  const r = serializeTranscript(build(4, 20), { budget: 60000, maxImages: 4 })
  const marks = marksOf(r.transcript)
  ok('4 images attached', r.images.length === 4, String(r.images.length))
  ok('4 markers in the text', marks.length === 4, JSON.stringify(marks))
  ok('numbering is 1..4', JSON.stringify(marks.map(m => m.n)) === '[1,2,3,4]', JSON.stringify(marks.map(m => m.n)))
  ok('each marker names its own file',
    marks.every((m, i) => m.name === 'pelican' + i + '.png'),
    JSON.stringify(marks.map(m => m.name)))
}

console.log('\n[2] long conversation, budget forces a cut')
{
  const r = serializeTranscript(build(40, 900), { budget: 60000, maxImages: 4 })
  const marks = marksOf(r.transcript)
  ok('4 images attached', r.images.length === 4, String(r.images.length))
  ok('exactly 4 markers, not 8', marks.length === 4, JSON.stringify(marks.map(m => m.n)))
  ok('numbering is 1..4 over what was sent',
    JSON.stringify(marks.map(m => m.n)) === '[1,2,3,4]', JSON.stringify(marks.map(m => m.n)))
  ok('the marker names match the attachments sent',
    JSON.stringify(marks.map(m => m.name)) === JSON.stringify(r.images.map(b => b.attachment.name)),
    JSON.stringify(marks.map(m => m.name)) + ' vs ' + JSON.stringify(r.images.map(b => b.attachment.name)))
  ok('the newest four are the ones sent',
    r.images.map(b => b.attachment.name).join(',') === 'pelican36.png,pelican37.png,pelican38.png,pelican39.png',
    r.images.map(b => b.attachment.name).join(','))
  ok('an omission marker survives', /earlier message\(s\) omitted/.test(r.transcript))
}

console.log('\n[3] a huge message must not orphan the images')
{
  const conv = build(3, 30)
  conv.push({ role: 'assistant', content: [{ type: 'text', text: 'HUGE ' + 'y'.repeat(90000) }] })
  conv.push({ role: 'user', content: [{ type: 'text', text: 'b' }] })
  const r = serializeTranscript(conv, { budget: 60000, maxImages: 4 })
  const marks = marksOf(r.transcript)
  ok('images still attached', r.images.length === 3, String(r.images.length))
  ok('every attached image still has its line', marks.length === r.images.length,
    r.images.length + ' images vs ' + marks.length + ' markers')
  ok('the pinned image lines were kept over the budget filler',
    marks.map(m => m.name).join(',') === r.images.map(b => b.attachment.name).join(','),
    marks.map(m => m.name).join(','))
}

console.log('\n[4] maxImages 0 disables images and says so')
{
  const r = serializeTranscript(build(3, 20), { budget: 60000, maxImages: 0 })
  ok('no images attached', r.images.length === 0, String(r.images.length))
  ok('the text does not claim an attachment',
    !/\[image #\d/.test(r.transcript), r.transcript.slice(0, 200))
  ok('it marks them as not attached', /not attached/.test(r.transcript))
}

console.log('\n[5] offloaded images are labelled, not numbered')
{
  const conv = build(2, 20)
  conv[1].content[1] = { ...conv[1].content[1], offloaded: true }
  const r = serializeTranscript(conv, { budget: 60000, maxImages: 4 })
  ok('the offloaded one is not sent', r.images.length === 1, String(r.images.length))
  ok('it is labelled as dropped', /dropped from the request/.test(r.transcript))
  ok('the surviving marker is #1 with the right name',
    marksOf(r.transcript).map(m => m.name).join(',') === 'pelican1.png',
    JSON.stringify(marksOf(r.transcript)))
}

console.log('\n[6] the tail must survive an oversized message near the end')
{
  // Regression: the tail-fill loop used `break` instead of `continue`, so one
  // message that did not fit ended the walk. Observed live on 2026-12-09: a
  // 175k-char conversation produced keep=[0,1] and used 18,731 of a 60,000
  // budget - the advisor saw the system prompt and the FIRST user message only,
  // while every later message (including the user's newest request) was cut.
  const conv = [{ role: 'system', content: [{ type: 'text', text: 'S'.repeat(8400) }] }]
  for (let i = 0; i < 5; i += 1) conv.push({ role: 'system', content: [{ type: 'text', text: 'MCP' + i + ' ' + 'M'.repeat(10300) }] })
  conv.push({ role: 'user', content: [{ type: 'text', text: 'the first user request' }] })
  for (let i = 0; i < 109; i += 1) conv.push({ role: 'assistant', content: [{ type: 'text', text: 'step' + i + ' ' + 'A'.repeat(400) }] })
  conv.push({ role: 'user', content: [{ type: 'text', text: 'THE NEWEST USER MESSAGE' }] })
  conv.push({ role: 'assistant', content: [{ type: 'text', text: 'HUGE ' + 'H'.repeat(120000) }] })

  const r = serializeTranscript(conv, { budget: 60000, maxImages: 4 })
  const heads = [...r.transcript.matchAll(/^### /gm)].length
  ok('the newest user message reaches the advisor', r.transcript.includes('THE NEWEST USER MESSAGE'))
  ok('more than the two head messages survive', heads > 2, heads + ' messages')
  ok('the budget is actually used, not abandoned', r.transcript.length > 50000, r.transcript.length + ' chars')
  ok('the oversized message itself was dropped', !r.transcript.includes('H'.repeat(500)))
}

console.log('\nproblems: ' + bad)
process.exit(bad === 0 ? 0 : 1)