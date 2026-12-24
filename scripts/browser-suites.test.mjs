import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { passed, SUITES, suiteName, suitesToRun } from './browser-suites.mjs'

const mac = SUITES.find(suite => suite.project === 'iphone-webkit')
const source = { repository: 'emmettl/gleislicht', commit: 'a'.repeat(40), token: 'token' }
const run = { name: suiteName(mac), app: { slug: 'github-actions' }, head_sha: source.commit, conclusion: 'success' }
const checks = (...runs) => async () => Response.json({ check_runs: runs })

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

describe('browser suites for a timetable build', () => {
  it('runs everything for new code, even if a pass is on record', async () => {
    for (const event of ['push', 'workflow_dispatch', undefined]) expect(await suitesToRun(event, async () => true)).toEqual(SUITES)
  })

  it('spares a scheduled refresh only the Mac suite, and only after a pass', async () => {
    expect(await suitesToRun('schedule', async () => true)).toEqual(SUITES.filter(suite => suite !== mac))
    expect(await suitesToRun('schedule', async () => false)).toEqual(SUITES)
    expect(await suitesToRun('schedule', async () => { throw new Error('offline') })).toEqual(SUITES)
  })

  it('accepts only a GitHub Actions success for the same suite and commit', async () => {
    expect(await passed(mac, source, checks({ ...run, conclusion: 'cancelled' }, run))).toBe(true)
    for (const change of [{ conclusion: 'cancelled' }, { conclusion: null }, { head_sha: 'b'.repeat(40) }, { app: { slug: 'other' } }, { name: 'Browser tests' }]) {
      expect(await passed(mac, source, checks({ ...run, ...change }))).toBe(false)
    }
    await expect(passed(mac, source, async () => new Response('', { status: 403 }))).rejects.toThrow('HTTP 403')
  })

  it('matches the job names and pull request suites in the workflows', async () => {
    const [pages, pulls] = await Promise.all(['pages', 'checks'].map(name => readFile(new URL(`../.github/workflows/${name}.yml`, import.meta.url), 'utf8')))
    const name = 'name: Browser tests (${{ matrix.project }}, ${{ matrix.shard }}/${{ matrix.shards }})'
    expect(pages).toContain(name)
    expect(pages).toContain('include: ${{ fromJSON(needs.check.outputs.browser_suites) }}')
    for (const { project, browser, shard, shards, runner } of SUITES) expect(pulls).toContain(`{ project: ${project}, browser: ${browser}, shard: ${shard}, shards: ${shards}, runner: ${runner} }`)
  })
})
