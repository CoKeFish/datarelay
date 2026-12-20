// Whether two builds of a contract are the same program.
//
// Cargo names the functions of a build after the folder it runs in, and the compiler lays
// them out by those names. The same source therefore gives files whose functions come in
// another order, and whose hashes differ. This compares what the hash cannot: that both
// files hold the same functions, calling the same functions, with everything else equal
// byte for byte.
import { createHash } from 'node:crypto'

const digest = (...parts: (string | Uint8Array)[]) => {
  const hash = createHash('sha256')
  for (const part of parts) hash.update(part).update('\n')
  return hash.digest('hex')
}
const sectionNames: Record<number, string> = {
  1: 'types',
  2: 'imports',
  3: 'functions',
  4: 'tables',
  5: 'memory',
  6: 'globals',
  7: 'exports',
  8: 'start',
  9: 'elements',
  10: 'code',
  11: 'data',
  12: 'data count',
}
/** Reads numbers the way WebAssembly writes them: seven bits a byte, the lowest first. */
function reader(bytes: Uint8Array) {
  let at = 0
  return {
    get at() {
      return at
    },
    more: () => at < bytes.length,
    byte: () => bytes[at++],
    number() {
      let value = 0
      for (let shift = 0; ; shift += 7) {
        const byte = bytes[at++]
        value += (byte & 127) * 2 ** shift
        if (!(byte & 128)) return value
      }
    },
    /** A signed number is only stepped over: its value is part of the bytes that are compared. */
    skipNumber() {
      while (bytes[at++] & 128);
    },
    take: (size: number) => bytes.subarray(at, (at += size)),
  }
}

type Section = { id: number; body: Uint8Array }
function sectionsOf(bytes: Uint8Array) {
  if (digest(bytes.subarray(0, 8)) !== digest(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0)))
    throw Error('This is not a WebAssembly 1.0 file.')
  const read = reader(bytes.subarray(8))
  const sections: Section[] = []
  while (read.more()) {
    const id = read.byte()
    sections.push({ id, body: read.take(read.number()) })
  }
  return sections
}
const only = (sections: Section[], id: number) =>
  sections.find((section) => section.id === id)?.body

/** The functions a module takes from its host. They come first in its numbering. */
function importedFunctions(body?: Uint8Array) {
  if (!body) return 0
  const read = reader(body)
  let functions = 0
  for (let left = read.number(); left > 0; left--) {
    read.take(read.number())
    read.take(read.number())
    const kind = read.byte()
    if (kind === 0) {
      functions++
      read.number()
    } else if (kind === 3) read.take(2)
    else {
      // A table says what it holds first. Both it and a memory then give their limits.
      if (kind === 1) read.byte()
      const hasMost = read.byte() & 1
      read.number()
      if (hasMost) read.number()
    }
  }
  return functions
}
/** The numbers of the functions a module offers to the outside. */
function exportedFunctions(body?: Uint8Array) {
  if (!body) return []
  const read = reader(body)
  const functions: number[] = []
  for (let left = read.number(); left > 0; left--) {
    read.take(read.number())
    const kind = read.byte()
    const index = read.number()
    if (kind === 0) functions.push(index)
  }
  return functions
}
function typesOf(body: Uint8Array) {
  const read = reader(body)
  const types: Uint8Array[] = []
  for (let left = read.number(); left > 0; left--) {
    const from = read.at
    read.byte()
    read.take(read.number())
    read.take(read.number())
    types.push(body.subarray(from, read.at))
  }
  return types
}
const plain = new Set([0x00, 0x01, 0x05, 0x0b, 0x0f, 0x1a, 0x1b])
/**
 * One function: its bytes with the number of every function it calls left out, and those
 * numbers apart. Two builds give the same bytes and call the same functions in the same order.
 */
function functionOf(body: Uint8Array) {
  const read = reader(body)
  for (let groups = read.number(); groups > 0; groups--) {
    read.number()
    read.byte()
  }
  const pieces: Uint8Array[] = []
  const calls: number[] = []
  let from = 0
  while (read.more()) {
    const op = read.byte()
    if (op === 0x10) {
      pieces.push(body.subarray(from, read.at))
      calls.push(read.number())
      from = read.at
    } else if (op === 0x02 || op === 0x03 || op === 0x04 || op === 0x41 || op === 0x42)
      read.skipNumber()
    else if (op === 0x0c || op === 0x0d || (op >= 0x20 && op <= 0x24)) read.number()
    else if (op === 0x0e) for (let labels = read.number() + 1; labels > 0; labels--) read.number()
    else if (op === 0x11 || (op >= 0x28 && op <= 0x3e)) {
      read.number()
      read.number()
    } else if (op === 0x3f || op === 0x40) read.byte()
    else if (op === 0x43) read.take(4)
    else if (op === 0x44) read.take(8)
    else if (!plain.has(op) && !(op >= 0x45 && op <= 0xc4))
      throw Error('This build uses an instruction that the comparison does not know.')
  }
  pieces.push(body.subarray(from))
  return { text: digest(...pieces), calls }
}

function moduleOf(bytes: Uint8Array) {
  const sections = sectionsOf(bytes)
  for (const id of [4, 8, 9])
    if (only(sections, id))
      throw Error(`A build with ${sectionNames[id]} cannot be compared this way.`)
  const imported = importedFunctions(only(sections, 2))
  const types = typesOf(only(sections, 1) ?? Uint8Array.of(0))
  const read = reader(only(sections, 3) ?? Uint8Array.of(0))
  const typeOf = Array.from({ length: read.number() }, () => read.number())
  const code = reader(only(sections, 10) ?? Uint8Array.of(0))
  const functions = Array.from({ length: code.number() }, (_, i) => {
    const { text, calls } = functionOf(code.take(code.number()))
    return { own: digest(types[typeOf[i]], text), calls }
  })
  // Everything but the order of the functions and their code must be equal as it is.
  const rest = sections.filter(({ id }) => id !== 3 && id !== 10)
  return { imported, functions, rest, exported: exportedFunctions(only(sections, 7)) }
}

/** Give each function a name made of its last name and of the names of what it calls. */
type Module = ReturnType<typeof moduleOf>
function named(module: Module, names: string[]) {
  return module.functions.map(({ calls }, i) =>
    digest(names[module.imported + i], ...calls.map((target) => names[target])),
  )
}
const withImports = (module: Module, names: string[]) => [
  // An imported function keeps its number: the list of imports is the same in both.
  ...Array.from({ length: module.imported }, (_, i) => 'import ' + i),
  ...names,
]
const kinds = (names: string[]) => new Set(names).size

/**
 * Compare two builds. `same` means the same program: equal types, imports, exports, data
 * and interface, and the same functions calling the same functions. `moved` counts the
 * functions that sit at another place in the file.
 */
export type Compared =
  { same: true; moved: number; functions: number } | { same: false; why: string }
export function sameProgram(first: Uint8Array, second: Uint8Array): Compared {
  for (const bytes of [first, second])
    if (!WebAssembly.validate(Uint8Array.from(bytes))) throw Error('Invalid WebAssembly module.')
  const a = moduleOf(first)
  const b = moduleOf(second)
  if (a.rest.length !== b.rest.length) return { same: false, why: 'They have other parts.' }
  for (const [i, part] of a.rest.entries()) {
    const other = b.rest[i]
    if (part.id !== other.id || Buffer.compare(part.body, other.body))
      return { same: false, why: `Their ${sectionNames[part.id] ?? 'notes'} differ.` }
  }
  if (a.functions.length !== b.functions.length)
    return { same: false, why: 'They have another number of functions.' }
  // Name the functions over and over, each time from the names of what they call, until
  // no round tells more functions apart. Both builds get the same number of rounds.
  // A function starts out named after its own code alone.
  let namesA = withImports(
    a,
    a.functions.map(({ own }) => own),
  )
  let namesB = withImports(
    b,
    b.functions.map(({ own }) => own),
  )
  for (let round = 0; round <= a.functions.length + 1; round++) {
    const nextA = withImports(a, named(a, namesA))
    const nextB = withImports(b, named(b, namesB))
    const settled = kinds(nextA) === kinds(namesA) && kinds(nextB) === kinds(namesB)
    namesA = nextA
    namesB = nextB
    if (settled && round > 0) break
  }
  const sorted = (names: string[]) => [...names].sort().join()
  if (sorted(namesA) !== sorted(namesB))
    return { same: false, why: 'Their functions differ in more than their order.' }
  // The outside reaches a function by its number, so those numbers must name the same one.
  if (a.exported.some((index) => namesA[index] !== namesB[index]))
    return { same: false, why: 'A function they offer to the outside is another one.' }
  const moved = namesA.filter((name, i) => name !== namesB[i]).length
  return { same: true, moved, functions: a.functions.length }
}
