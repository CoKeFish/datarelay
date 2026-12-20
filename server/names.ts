import { readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import type { NameStore } from './read'

/** One writer per standalone server. Replace a complete snapshot in a single rename. */
export function fileNames(path: string): NameStore {
  let writing = Promise.resolve()
  return {
    load() {
      try {
        const saved = JSON.parse(readFileSync(path, 'utf8'))
        if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
        return Object.fromEntries(
          Object.entries(saved).filter(([, value]) => typeof value === 'string'),
        ) as Record<string, string>
      } catch {
        return {}
      }
    },
    save(names) {
      writing = writing
        .then(async () => {
          await writeFile(path + '.tmp', JSON.stringify(names), { mode: 0o600 })
          await rename(path + '.tmp', path)
        })
        .catch(() => console.warn('Could not save table headings.'))
      return writing
    },
  }
}
