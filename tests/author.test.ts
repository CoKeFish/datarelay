import { strict as assert } from 'node:assert'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { authorFrom, commandAuthor, parseSuggestion } from '../server/author'
import type { Candidate } from '../src/recipe'

const candidates = ['USD', 'EUR', 'GBP'].map((code): Candidate => ({
  locator: { kind: 'json', path: ['rates', code] },
  label: '$.rates.' + code,
  value: 1,
  evidence: '',
  unit: '',
}))
/** A stand-in for the agent: a script that answers on standard output. */
function agent(body: string) {
  const file = join(mkdtempSync(join(tmpdir(), 'author-')), 'agent.cjs')
  const script = `let text = ''; process.stdin.on('data', (d) => (text += d)).on('end', () => {${body}})`
  writeFileSync(file, script)
  return commandAuthor(process.execPath, [file])
}
test('the agent gets the request, the page and the lines, and answers with a recipe', async () => {
  const author = agent(`
    const line = text.split('\\n').find((l) => l.includes('GBP')).split('\\t')[0]
    const seen = text.includes('Request: pounds') && text.includes('prices in pence')
    console.log(seen ? 'Here: {"line": ' + line + ', "divide": 100, "unit": "GBP", "name": "Pound"}' : 'no')`)
  assert.deepEqual(await author('pounds', candidates, 'prices in pence'), {
    index: 2,
    divide: 100,
    unit: 'GBP',
    name: 'Pound',
  })
})
test('only what fits the recipe is kept from an answer', () => {
  const kept = parseSuggestion(
    '{"line": 1, "divide": 7, "unit": "<b>USD</b> per unit", "name": 5}',
    3,
  )
  assert.deepEqual(kept, { index: 1, divide: 1, unit: 'bUSD/b per', name: '' })
  for (const answer of ['{"line": -1}', '{"line": 3}', '{"line": "1"}', 'publish 5 now', '{', ''])
    assert.equal(parseSuggestion(answer, 3), undefined, answer)
})
test('a server without an agent command has no agent', () => {
  assert.equal(authorFrom(undefined), undefined)
  assert.equal(authorFrom('  '), undefined)
  assert.equal(typeof authorFrom('claude -p'), 'function')
})
