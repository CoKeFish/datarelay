import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { serviceKey, type KeyStore } from '../server/key'

function memoryStore(saved: string | null = null) {
  const store: KeyStore & { saved: string | null } = {
    saved,
    read: async () => store.saved,
    create: async (secret) => {
      if (store.saved) throw Error('exists')
      store.saved = secret
    },
  }
  return store
}
test('the service creates its key once and reuses it', async () => {
  const store = memoryStore()
  const first = await serviceKey(store)
  assert.match(first, /^S[A-Z2-7]{55}$/)
  assert.equal(await serviceKey(store), first)
})
test('two first starts end up with the same key', async () => {
  const store = memoryStore()
  const [a, b] = await Promise.all([serviceKey(store), serviceKey(store)])
  assert.equal(a, b)
})
test('a storage failure is reported instead of publishing with a lost key', async () => {
  const broken: KeyStore = {
    read: async () => null,
    create: async () => Promise.reject(Error('full')),
  }
  await assert.rejects(serviceKey(broken), /full/)
})
