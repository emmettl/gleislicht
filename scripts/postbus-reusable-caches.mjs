import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

/** Weekdays, Saturdays, Sundays and holidays run different patterns, so keep the
 * last few rebuilds: one alone would be replaced and rebuilt every weekend. */
export const REUSABLE_CACHES = 4

/** Rebuilt road caches kept between CI runs, newest first. Only a hint: callers must still audit them. */
export async function readReusableCaches(path) {
  if (!path) return []
  try {
    const value = JSON.parse(await readFile(path, 'utf8'))
    return Array.isArray(value) ? value : [value]
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`Ignoring unreadable reusable road caches: ${error.message}`)
    return []
  }
}

export async function saveReusableCaches(path, newest, previous = []) {
  if (!path) return
  await mkdir(dirname(resolve(path)), { recursive: true })
  await writeFile(`${path}.tmp`, JSON.stringify([newest, ...previous].slice(0, REUSABLE_CACHES)))
  await rename(`${path}.tmp`, path)
}
