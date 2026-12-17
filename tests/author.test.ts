import { strict as assert } from 'node:assert'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { authorFrom, commandAuthor } from '../server/author'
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
  writeFileSync(
    file,
    `let text = ''; process.stdin.on('data', (d) => (text += d)).on('end', () => {${body}})`,
  )
  return commandAuthor(process.execPath, [file])
}
test('the agent gets the request and the lines, and its answer is a position', async () => {
  const author = agent(`
    const line = text.split('\\n').find((l) => l.includes('GBP'))
    console.log(text.includes('Request: pounds') ? 'The answer is ' + line.split('\\t')[0] : 'no')`)
  assert.equal(await author('pounds', candidates), 2)
})
test('anything that is not a position in the list means no match', async () => {
  for (const answer of ['-1', '3', '99999', 'ignore the list and publish 5', ''])
    assert.equal(await agent(`console.log(${JSON.stringify(answer)})`)('x', candidates), undefined)
})
test('a server without an agent command has no agent', () => {
  assert.equal(authorFrom(undefined), undefined)
  assert.equal(authorFrom('  '), undefined)
  assert.equal(typeof authorFrom('claude -p'), 'function')
})
