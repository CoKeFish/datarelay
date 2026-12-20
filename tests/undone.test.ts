import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { xdr } from '@stellar/stellar-sdk'
import { note } from '../server/log'
import { send } from '../src/chain'
import { numbered, Refused, undone, Undone } from '../src/undone'

/**
 * What Testnet left in transaction 09134b4c…: two accounts registered an oracle in ledger
 * 6345093. This one had named oracle 221, the other one took it, and 222 was not in its list.
 */
const taken =
  'AAAAAAAAAAAAAAABlkorakg3vMnJEIZqg41IJP1sYWCDRVnK1tkBvikEligAAAACAAAAAAAAAAIAAAAPAAAABWVycm9yAAAAAAAAAgAAAAMAAAAFAAAAEAAAAAEAAAADAAAADgAAADt0cnlpbmcgdG8gYWNjZXNzIGNvbnRyYWN0IGRhdGEga2V5IG91dHNpZGUgb2YgdGhlIGZvb3RwcmludAAAAAASAAAAAZZKK2pIN7zJyRCGaoONSCT9bGFgg0VZytbZAb4pBJYoAAAAEAAAAAEAAAACAAAADwAAAARGZWVkAAAABQAAAAAAAADe'
const hash = '09134b4c1df34b1f7c2a85ba59fc1bc89bc81311b505106c251c69d4d3ee496f'
const event = (text: string) => xdr.DiagnosticEvent.fromXDR(text, 'base64')
const numberTaken = () => undone(hash, { diagnosticEventsXdr: [event(taken)] })
/** The same record with a contract error in place of the missing entry. */
const refused = (code: number) => {
  const bytes = Buffer.from(taken, 'base64')
  const at = bytes.indexOf(Buffer.from([0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 5]))
  assert.notEqual(at, -1, 'the sample holds a storage error')
  // Type 0 is a contract error, followed by its number.
  bytes.set([0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, code], at)
  return undone(hash, { diagnosticEventsXdr: [event(bytes.toString('base64'))] })
}

test('a rejection says why, with the transaction, as the network recorded it', () => {
  const lost = numberTaken()
  assert.equal(lost.code, 'storage exceeded_limit')
  assert.equal(lost.hash, hash)
  assert.equal(lost.late, true)
  assert.match(lost.message, /registered at the same moment/)
  assert.match((lost.cause as Error).message, /outside of the footprint/)

  const own = refused(101)
  assert.equal(own.code, 'contract 101')
  assert.equal(own.late, false)
  const silent = undone(hash, {})
  assert.equal(silent.late, false)
  assert.match(
    silent.message,
    /^Testnet rejected the transaction\. no reason given · 09134b4c1df3$/,
  )
})

test('a registration is built again once, and only when its number was taken', async () => {
  const noted: Undone[] = []
  const run = async (failures: Error[]) => {
    let tries = 0
    const work = numbered(
      async () => {
        const failure = failures[tries++]
        if (failure) throw failure
        return 222
      },
      (lost) => noted.push(lost),
    )
    const outcome = await work.catch((error: Error) => error.message)
    return { outcome, tries }
  }
  assert.deepEqual(await run([]), { outcome: 222, tries: 1 })
  assert.equal(noted.length, 0)
  assert.deepEqual(await run([numberTaken()]), { outcome: 222, tries: 2 })
  assert.equal(noted[0].hash, hash)
  // Twice in a row is told to the visitor. It is never tried a third time.
  const twice = await run([numberTaken(), numberTaken(), numberTaken()])
  assert.equal(twice.tries, 2)
  assert.match(String(twice.outcome), /Try again/)
  // Anything else fails at the first try, so no other problem stays hidden.
  for (const other of [refused(101), undone(hash, {}), Error('fetch failed')])
    assert.equal((await run([other])).tries, 1)
})

test('a problem is one line with its cause and its transaction, and nothing about who asked', (t) => {
  const lines = t.mock.method(console, 'error', () => {})
  const cause = Error('connect failed at https://shop.example.com/cart?user=ana&key=s3cret', {
    cause: numberTaken(),
  })
  note('create', Error('Could not\nread it.', { cause }), { status: 502, site: 'shop.example.com' })
  const [text] = lines.mock.calls[0].arguments as unknown as [string]
  assert.equal(text.includes('\n'), false)
  const line = JSON.parse(text)
  assert.equal(line.step, 'create')
  assert.equal(line.status, 502)
  assert.equal(line.tx, hash)
  assert.match(line.why, /connect failed at shop\.example\.com/)
  assert.match(line.why, /outside of the footprint/)
  assert.doesNotMatch(text, /s3cret|ana|cart/)
  assert.ok(Math.abs(Date.parse(line.at) - Date.now()) < 5000)
})

test('only a refusal in the simulation says that nothing was sent', async () => {
  const simulated = Promise.reject(Error('HostError: Error(Contract, #101)'))
  // The page shows the recorded refusal of a duplicate only for that error.
  await assert.rejects(send(simulated), (error) => error instanceof Refused && error.code === 101)
  const late = Promise.reject(Error('HostError: Error(Contract, #110)'))
  await assert.rejects(send(late), (error) => error instanceof Refused && error.code === 110)
  // The network received this one, so it has a transaction to show.
  const received = Promise.resolve({
    result: 0,
    signAndSend: async () => ({
      result: 0,
      sendTransactionResponse: { hash: 'ab'.repeat(32) },
      getTransactionResponse: { status: 'FAILED' },
    }),
  })
  await assert.rejects(send(received), (error) => error instanceof Undone)
  // A connection that drops says nothing about what the contract decided.
  await assert.rejects(send(Promise.reject(Error('fetch failed'))), (error) => {
    return !(error instanceof Refused)
  })
})
