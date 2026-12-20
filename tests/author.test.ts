import { strict as assert } from 'node:assert'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { parseDescriptions, parseRelevant, parseSuggestion, withRecord } from '../server/author'
import { agentsIn, authorFrom, commandAuthor, httpAuthor, inOrder } from '../server/models'
import type { Candidate } from '../src/recipe'

const candidates = ['USD', 'EUR', 'GBP'].map((code): Candidate => ({
  locator: { kind: 'json', path: ['rates', code] },
  label: '$.rates.' + code,
  value: 1,
  evidence: '',
  unit: '',
}))
const about = (context: string) => ({ site: 'www.example.org', context })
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
  assert.deepEqual(await author.pick('pounds', candidates, about('prices in pence'), 'en'), {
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
test('the agent names and measures every number that was chosen, in the same order', async () => {
  const author = agent(`
    const seen = text.includes('Site: www.example.org') && text.includes('language "es"')
    console.log(seen ? '[{"line": 2, "divide": 100, "unit": "GBP", "name": "Libra"}, {"line": 0, "divide": 3, "unit": "", "name": "Dolar"}, {"line": 9}]' : 'no')`)
  assert.deepEqual(await author.describe(candidates, about('rates'), 'es'), [
    { divide: 1, unit: '', name: 'Dolar' },
    undefined,
    { divide: 100, unit: 'GBP', name: 'Libra' },
  ])
  for (const answer of ['', 'I cannot', '[', '{"line": 0}', '[1, null]'])
    assert.deepEqual(parseDescriptions(answer, 2), [undefined, undefined], answer)
})
test('a server without an agent command has no agent', () => {
  assert.equal(authorFrom(undefined), undefined)
  assert.equal(authorFrom('  '), undefined)
  assert.equal(typeof authorFrom('claude -p')?.describe, 'function')
})

test('HTTP author sends a bounded request and accepts only a real candidate', async () => {
  let requestBody = ''
  let auth = ''
  let line = 1
  const endpoint = createServer(async (req, res) => {
    auth = req.headers.authorization ?? ''
    requestBody = ''
    for await (const chunk of req) requestBody += chunk
    res.end(
      JSON.stringify({
        choices: [
          { message: { content: JSON.stringify({ line, name: 'Euro', unit: 'EUR', divide: 1 }) } },
        ],
      }),
    )
  })
  await new Promise<void>((ready) => endpoint.listen(0, '127.0.0.1', ready))
  try {
    const url = 'http://127.0.0.1:' + (endpoint.address() as AddressInfo).port + '/chat'
    const author = httpAuthor(url, 'test-model', 'test-key')
    assert.equal((await author.pick('precio', candidates, about('rates'), 'en'))?.index, 1)
    assert.equal(auth, 'Bearer test-key')
    assert.equal(JSON.parse(requestBody).model, 'test-model')
    assert.match(JSON.parse(requestBody).messages[0].content, /language "en"[\s\S]*Request: precio/)
    line = 99
    assert.equal(await author.pick('euro', candidates, about('rates'), 'en'), undefined)
  } finally {
    endpoint.close()
  }
})

test('the next agent answers while the first one fails, and nobody waits for it again', async () => {
  let asked: string[] = []
  const agent = (name: string, fails = false) => {
    const said = async () => {
      asked.push(name)
      if (fails) throw Error('The model answered 429.')
      return { index: 0, divide: 1, unit: '', name }
    }
    return {
      name,
      author: {
        pick: said,
        describe: async () => [await said()],
        relevant: async () => ({ numbers: [await said()], lists: [] }),
      },
    }
  }
  let now = 0
  const page = about('rates')
  const chain = inOrder([agent('first', true), agent('second'), agent('third')], () => now)
  assert.equal((await chain.pick('euro', candidates, page, 'en'))?.name, 'second')
  assert.equal((await chain.describe(candidates, page, 'en'))[0]?.name, 'second')
  assert.equal((await chain.relevant(candidates, [], page, 'en')).numbers[0].name, 'second')
  assert.deepEqual(asked, ['first', 'second', 'second', 'second'])
  // Minutes later the first one gets another chance.
  now = 3 * 60_000
  asked = []
  await chain.pick('euro', candidates, page, 'en')
  assert.deepEqual(asked, ['first', 'second'])
  // With all of them failing, they are still asked, and the failure is the answer.
  const down = inOrder([agent('a', true), agent('b', true)], () => now)
  await assert.rejects(down.pick('euro', candidates, page, 'en'), /429/)
  await assert.rejects(down.pick('euro', candidates, page, 'en'), /429/)
  assert.deepEqual(asked.slice(2), ['a', 'b', 'a', 'b'])
})
test('ChatGPT is asked first, and only agents with a key or an address take part', () => {
  const names = (env: Record<string, string>) => agentsIn(env).map(({ name }) => name)
  assert.deepEqual(names({}), [])
  assert.deepEqual(names({ OPENAI_API_KEY: '', GEMINI_API_KEY: 'k' }), ['gemini'])
  assert.deepEqual(
    names({
      DEEPSEEK_API_KEY: 'k',
      ANTHROPIC_API_KEY: 'k',
      GEMINI_API_KEY: 'k',
      DATARELAY_AGENT: 'http://agent:8091',
      OPENAI_API_KEY: 'k',
    }),
    ['openai', 'codex', 'gemini', 'anthropic', 'deepseek'],
  )
})
test('only numbers and lists of the page are kept as relevant, each one once', () => {
  const said =
    'Sure: {"numbers": [{"line": 2, "divide": 1, "unit": "GBP", "name": "Pound"}, {"line": 2}, {"line": 7}, null], "lists": [1, 0, 1, 9, "0"]}'
  assert.deepEqual(parseRelevant(said, 3, 2), {
    numbers: [{ index: 2, divide: 1, unit: 'GBP', name: 'Pound' }],
    lists: [1, 0],
  })
  assert.deepEqual(parseRelevant('{"numbers": []}', 3, 2), { numbers: [], lists: [] })
  for (const answer of ['', 'nothing here', '[]', '{"lists": [0]}'])
    assert.equal(parseRelevant(answer, 3, 2), undefined, answer)
})
test('the agent sees the fields beside a number, which can say how many it is the price of', () => {
  const field = (row: string, name: string, value: number): Candidate => ({
    locator: { kind: 'json', path: [row, name] },
    label: `$.${row}.${name}`,
    value,
    evidence: `${name} = ${value}`,
    unit: '',
  })
  const all = [field('JPY', 'Unit', 100), field('JPY', 'Buying', 31.6), field('USD', 'Unit', 1)]
  const [yen] = withRecord([all[1]], all)
  assert.equal(yen.evidence, 'Buying = 31.6 · Beside it: $.JPY.Unit = 100')
  const alone = { ...all[2], locator: { kind: 'json' as const, path: ['total'] } }
  assert.equal(withRecord([alone], [...all, alone])[0], alone)
})
