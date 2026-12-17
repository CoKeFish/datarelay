import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { simulationResult, unusedOrder } from '../src/simulation'

test('reopening the demo uses the first free ID without clearing paid orders', () => {
  assert.equal(unusedOrder([]), 'DR-1001')
  const paid = ['DR-1003', 'custom', 'DR-1001']
  assert.equal(unusedOrder(paid), 'DR-1002')
  assert.deepEqual(paid, ['DR-1003', 'custom', 'DR-1001'])
})

test('an empty ID overrides a valid quote and hides the amount', () => {
  const result = simulationResult('', { code: 0, amount: 623n })
  assert.equal(result.blocked, true)
  assert.match(result.status, /order ID/)
  assert.equal(result.amount, undefined)
})

test('the first payment shows its receipt and the second shows the rejection', () => {
  const id = 'DR-1001'
  const paid = { code: 101, amount: 0n } as const
  assert.equal(simulationResult(id, { code: 0, amount: 623n }).title, 'Eligible surcharge')
  const receipt = simulationResult(id, paid, { code: 0, amount: 623n })
  assert.equal(receipt.title, 'Simulated surcharge')
  assert.equal(receipt.amount, 623n)
  assert.match(simulationResult(id, paid, paid).status, /Duplicate payment blocked/)
})

test('a duplicate, wrong category or expired rate never displays an eligible surcharge', () => {
  for (const code of [101, 105, 110]) {
    const quote = { code, amount: 0n } as const
    const result = simulationResult('DR-1001', quote)
    assert.equal(result.blocked, true)
    assert.equal(result.title, 'Payment blocked')
    assert.equal(result.amount, 0n)
    const rejection = simulationResult('DR-1001', quote, quote)
    assert.equal(rejection.title, 'Simulation blocked')
    assert.match(rejection.status, /DR-1001/)
  }
})
