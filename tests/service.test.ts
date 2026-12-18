import assert from 'node:assert/strict'
import test from 'node:test'
import { following, oneAtATime } from '../server/service'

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

test('the service remembers its feeds, however many others are registered after them', () => {
  const followed = following(3)
  // The first look covers a bounded part of the registry.
  assert.deepEqual(followed.next(5n, 2), [1n, 2n])
  followed.looked(2n, [2n])
  assert.deepEqual(followed.next(5n, 2), [3n, 4n])
  followed.looked(4n, [3n])
  assert.deepEqual(followed.next(5n, 2), [5n])
  followed.looked(5n, [])
  // Nothing new: nothing to look at, and the old feeds keep their turn.
  assert.deepEqual(followed.next(5n), [])
  assert.deepEqual(followed.ids(), [2n, 3n])
  // Hundreds of feeds of strangers do not push them out.
  followed.looked(900n, [])
  assert.deepEqual(followed.ids(), [2n, 3n])
  // Past the limit, the oldest followed feed gives up its place.
  followed.looked(902n, [901n, 902n])
  assert.deepEqual(followed.ids().sort(), [3n, 901n, 902n])
  // A part that did not answer is not counted as seen.
  const again = following()
  again.looked(0n, [])
  assert.deepEqual(again.next(3n), [1n, 2n, 3n])
  // Looking again from the start keeps what is followed.
  followed.restart()
  assert.deepEqual(followed.next(2n), [1n, 2n])
  assert.deepEqual(followed.ids().sort(), [3n, 901n, 902n])
})
