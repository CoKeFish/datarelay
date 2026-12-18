import assert from 'node:assert/strict'
import test from 'node:test'
import { oneAtATime } from '../server/service'

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

test('work asked at once runs one piece at a time, in order', async () => {
  const inTurn = oneAtATime()
  const seen: string[] = []
  const work = (name: string, ms: number) => async () => {
    seen.push(name + ' starts')
    await pause(ms)
    seen.push(name + ' ends')
    return name
  }
  const results = await Promise.all([inTurn(work('round', 30)), inTurn(work('request', 1))])
  assert.deepEqual(results, ['round', 'request'])
  assert.deepEqual(seen, ['round starts', 'round ends', 'request starts', 'request ends'])
})

test('a failure reaches whoever asked and the next in line still runs', async () => {
  const inTurn = oneAtATime()
  const failed = inTurn(async () => {
    throw Error('refused')
  })
  const next = inTurn(async () => 'published')
  await assert.rejects(failed, /refused/)
  assert.equal(await next, 'published')
})
