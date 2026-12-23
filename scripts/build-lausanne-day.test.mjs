import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { auditWithRoadRefresh } from './build-lausanne-day.mjs'
import { lausanneRailGroup } from './lausanne-rail-geometry.mjs'

const roots = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })

const report = coverage => {
  const groups = Object.entries({ 'tl-bus': 1, 'mbc-bus': 1, m2: 1, ...coverage }).map(([id, value]) => ({ id, trips: 10, coverage: value }))
  const failures = groups.filter(group => group.coverage < 0.95).map(group => `${group.id} geometry ${group.coverage}`)
  return { groups, gate: { passed: !failures.length, failures } }
}
const day = { trains: [{ id: 'bus' }] }, rebuilt = { patterns: { fresh: [0] } }

async function fixture({ before, after = {}, cached }) {
  const root = await mkdtemp(join(tmpdir(), 'lausanne-refresh-test-')); roots.push(root)
  const reusableCachePath = join(root, 'cache.json')
  if (cached !== undefined) await writeFile(reusableCachePath, cached)
  const audit = vi.fn(async ({ extraBusCaches, onBusDay }) => {
    onBusDay(day)
    if (extraBusCaches.some(cache => cache.invalid)) throw new Error('invalid cache')
    return report(extraBusCaches.some(cache => cache.patterns?.fresh) ? after : before)
  })
  const build = vi.fn(async () => rebuilt)
  return { root, reusableCachePath, audit, build, run: () => auditWithRoadRefresh({ audit, build, reusableCachePath, workDirectory: root }) }
}

describe('Lausanne road refresh', () => {
  it('uses reviewed geometry without a rebuild when it is sufficient', async () => {
    const f = await fixture({ before: {} })
    expect((await f.run()).gate.passed).toBe(true)
    expect(f.build).not.toHaveBeenCalled()
    expect(await readdir(f.root)).toEqual([])
  })
  it('rebuilds the exact day when only bus geometry is short, repeats the audit and keeps the result', async () => {
    const f = await fixture({ before: { 'tl-bus': 0, 'mbc-bus': 0.8 } })
    expect((await f.run()).gate.passed).toBe(true)
    expect(f.build).toHaveBeenCalledWith(day, f.root)
    expect(f.audit).toHaveBeenCalledTimes(2)
    expect(JSON.parse(await readFile(f.reusableCachePath))).toEqual([rebuilt])
    f.build.mockClear()
    expect((await f.run()).gate.passed).toBe(true)
    expect(f.build).not.toHaveBeenCalled()
  })
  it('does not rebuild roads when any other gate fails', async () => {
    const f = await fixture({ before: { 'tl-bus': 0, m2: 0 } })
    expect((await f.run()).gate.passed).toBe(false)
    expect(f.build).not.toHaveBeenCalled()
  })
  it('still fails, and keeps nothing, when rebuilt geometry stays below the floor', async () => {
    const f = await fixture({ before: { 'tl-bus': 0 }, after: { 'tl-bus': 0.9 } })
    expect((await f.run()).gate.passed).toBe(false)
    expect(await readdir(f.root)).toEqual([])
  })
  it('discards an unreadable or invalid restored cache', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const cached of ['{', '{"invalid":true}']) expect((await (await fixture({ before: {}, cached })).run()).gate.passed).toBe(true)
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })
})

it('recognises the métro lines in both timetable spellings', () => {
  const routes = new Map([['metro', { agencyId: '151' }]])
  for (const [route, group] of [['m1', 'm1'], ['M1', 'm1'], ['M2', 'm2'], ['M3', undefined]]) {
    expect(lausanneRailGroup({ routeId: 'metro', category: 'metro', route }, routes)).toBe(group)
  }
})
