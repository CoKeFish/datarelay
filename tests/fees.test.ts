import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { fallbackFee, publicationFees } from '../server/fees'
import { send } from '../src/chain'
import { monthlyFees } from '../src/rule'

test('confirmed fees use stroops, normalize batches and expire after a day', async (t) => {
  const at = 1_800_000_000_000
  t.mock.timers.enable({ apis: ['Date'], now: at })
  const { fee } = await send(
    Promise.resolve({
      result: 1,
      signAndSend: async () => ({
        result: 1,
        sendTransactionResponse: { hash: 'local' },
        getTransactionResponse: { resultXdr: { feeCharged: 3_360_000n } },
      }),
    }),
  )
  const fees = publicationFees(fallbackFee('0.15'))
  assert.deepEqual(fees.estimate(), { feePerReading: 0.15 })
  fees.record(fee, 3)
  assert.deepEqual(fees.estimate(), { feePerReading: 0.112, feeUpdatedAt: at })
  fees.record(0.1, 1)
  assert.equal(fees.estimate().feePerReading, 0.106)
  assert.equal(monthlyFees(60, 2, fees.estimate().feePerReading).toFixed(2), '152.64')
  t.mock.timers.setTime(at + 86_400_000)
  assert.deepEqual(fees.estimate(), { feePerReading: 0.15 })
})

test('only the last twenty valid batches count, rounded up to four decimals', () => {
  const fees = publicationFees(0.112)
  fees.record(0.8, 1)
  for (let i = 0; i < 20; i++) fees.record(0.10001, 1)
  for (const bad of [undefined, NaN, Infinity, -1, 0]) fees.record(bad, 1)
  fees.record(1, 0)
  assert.equal(fees.estimate().feePerReading, 0.1001)
  assert.equal(fallbackFee(''), 0.112)
  for (const bad of ['0', 'abc', '-1', 'Infinity']) assert.throws(() => fallbackFee(bad))
})
