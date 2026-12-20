import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { sameProgram } from '../src/same-program'

const number = (n: number) => {
  const out: number[] = []
  do {
    const low = n & 127
    n >>>= 7
    out.push(n ? low | 128 : low)
  } while (n)
  return out
}
const list = (items: number[][]) => [...number(items.length), ...items.flat()]
const section = (id: number, body: number[]) => [id, ...number(body.length), ...body]
const call = (target: number) => [0x10, ...number(target)]
const constant = (value: number) => [0x41, value]
const add = 0x6a
/** A small module: functions that return a number, and one of them offered as "run". */
function build(functions: number[][], run = 0, table = false) {
  const bodies = functions.map((code) => {
    const body = [0x00, ...code, 0x0b]
    return [...number(body.length), ...body]
  })
  return Uint8Array.from([
    ...[0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00],
    ...section(1, list([[0x60, 0x00, 0x01, 0x7f]])),
    ...section(3, list(functions.map(() => [0]))),
    ...(table ? section(4, [1, 0x70, 0x00, 0x00]) : []),
    ...section(7, list([[3, 0x72, 0x75, 0x6e, 0x00, ...number(run)]])),
    ...section(10, list(bodies)),
  ])
}
const sum = [...call(1), ...call(2), add]
const original = build([sum, constant(7), constant(9)])

test('two builds whose functions come in another order are the same program', () => {
  assert.deepEqual(sameProgram(original, original), { same: true, moved: 0, functions: 3 })
  // The two numbers changed places, and the sum still calls seven first and nine second.
  const moved = build([[...call(2), ...call(1), add], constant(9), constant(7)])
  assert.deepEqual(sameProgram(original, moved), { same: true, moved: 2, functions: 3 })
  // A chain of calls is followed to its end: only the last function differs here.
  const chain = (last: number) => build([call(1), call(2), call(3), constant(last)])
  assert.equal(sameProgram(chain(5), chain(5)).same, true)
  assert.equal(sameProgram(chain(5), chain(6)).same, false)
})

test('a build that does something else is told apart', () => {
  const why = (other: Uint8Array) => {
    const result = sameProgram(original, other)
    return result.same ? 'same' : result.why
  }
  // Another number.
  assert.match(why(build([sum, constant(7), constant(8)])), /more than their order/)
  // The same functions, called in another order.
  assert.match(why(build([[...call(2), ...call(1), add], constant(7), constant(9)])), /order/)
  // One function more.
  assert.match(why(build([sum, constant(7), constant(9), constant(1)])), /number of functions/)
  // Another function offered to the outside, said openly or hidden behind the same number.
  assert.match(why(build([sum, constant(7), constant(9)], 1)), /exports differ/)
  const swapped = sameProgram(build([constant(7), constant(9)]), build([constant(9), constant(7)]))
  assert.deepEqual(swapped, {
    same: false,
    why: 'A function they offer to the outside is another one.',
  })
})

test('what cannot be compared is refused, never passed', () => {
  assert.throws(() => sameProgram(original, Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8)), /WebAssembly/)
  // An instruction from a later version of the language.
  assert.throws(() => sameProgram(original, build([[0xfd, 0x00], constant(7), constant(9)])))
  // A table lets a program call a function by a number kept as data.
  const withTable = build([sum, constant(7), constant(9)], 0, true)
  assert.throws(() => sameProgram(original, withTable), /tables/)
  assert.throws(() => sameProgram(original, original.subarray(0, -1)), /WebAssembly/)
})
