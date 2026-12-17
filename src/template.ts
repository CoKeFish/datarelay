import { isFreight, keys, sources, type Key } from './sources'

// Limits are integers in the source's scale. The CLI derives the URL, unit and
// category from the reviewed source rather than accepting them from a file.
export const units: Record<Key, string> = {
  xlm: 'USD',
  container: 'percent',
  ltl: 'percent',
  diesel: 'usd_gal',
  gas: 'usd_gal',
  temp: 'celsius',
  eur: 'USD',
}
export const precision = (key: Key) => (key === 'xlm' ? 6 : sources[key].digits)
export type DeploymentField = {
  name: string
  source: Key
  min: number
  max: number
  maxDelta: number
  maxAgeSeconds: number
}
export type Template = {
  schema: 1
  network: 'testnet'
  project: string
  freight: boolean
  feeds: DeploymentField[]
}

// [minimum, maximum, largest change] in the unit of the source. A minimum of null
// accepts any positive value.
const ranges: Record<Key, [number | null, number, number]> = {
  container: [0, 100, 10],
  ltl: [0, 100, 10],
  diesel: [null, 100, 1],
  gas: [null, 100, 1],
  temp: [-100, 70, 20],
  xlm: [null, 100, 0.05],
  eur: [null, 100, 0.05],
}

export function defaultField(source: Key): DeploymentField {
  const scale = 10 ** precision(source)
  const [min, max, maxDelta] = ranges[source]
  return {
    source,
    name: source,
    min: min === null ? 1 : min * scale,
    max: max * scale,
    maxDelta: Math.round(maxDelta * scale),
    maxAgeSeconds: 10800,
  }
}
export function makeTemplate(project: string, fields: Key[]): Template {
  return {
    schema: 1,
    network: 'testnet',
    project,
    freight: fields.some(isFreight),
    feeds: fields.map(defaultField),
  }
}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error('Invalid template. ' + message)
}
function exact(input: unknown, fields: string[]): asserts input is Record<string, unknown> {
  check(
    input &&
      typeof input === 'object' &&
      !Array.isArray(input) &&
      Object.keys(input).length === fields.length &&
      fields.every((key) => Object.hasOwn(input, key)),
    'Expected only ' + fields.join(', ') + '.',
  )
}
export function parseTemplate(input: unknown): Template {
  exact(input, ['schema', 'network', 'project', 'freight', 'feeds'])
  check(input.schema === 1 && input.network === 'testnet', 'Only Testnet schema 1 is supported.')
  check(
    typeof input.project === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(input.project),
    'Use a short lowercase project slug.',
  )
  check(typeof input.freight === 'boolean', 'Choose whether to deploy the freight consumer.')
  check(
    Array.isArray(input.feeds) && input.feeds.length > 0 && input.feeds.length <= 8,
    'Choose one to eight fields.',
  )
  const names = new Set<string>()
  const feeds = input.feeds.map((entry: unknown) => {
    exact(entry, ['name', 'source', 'min', 'max', 'maxDelta', 'maxAgeSeconds'])
    const { name, source, min, max, maxDelta, maxAgeSeconds } = entry
    check(
      typeof name === 'string' && /^[a-z][a-z0-9_]{0,31}$/.test(name) && !names.has(name),
      'Names must be unique lowercase symbols.',
    )
    names.add(name)
    check(typeof source === 'string' && keys.includes(source as Key), 'Choose a reviewed source.')
    for (const n of [min, max, maxDelta, maxAgeSeconds])
      check(Number.isSafeInteger(n), 'Limits must be safe integers.')
    const field = entry as DeploymentField
    check(
      field.min <= field.max &&
        field.maxDelta >= 0 &&
        field.maxAgeSeconds >= 60 &&
        field.maxAgeSeconds <= 604800,
      'Check bounds, change limit and maximum age (60–604800 seconds).',
    )
    if (isFreight(field.source))
      check(
        field.min >= 0 && field.max <= 10000,
        'Freight percentages must be within 0–10000 basis points.',
      )
    return field
  })
  check(
    !input.freight || feeds.some((f) => isFreight(f.source)),
    'Freight requires a container or LTL rate.',
  )
  return { schema: 1, network: 'testnet', project: input.project, freight: input.freight, feeds }
}
