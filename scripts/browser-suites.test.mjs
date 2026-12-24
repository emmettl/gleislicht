import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { passed, SUITES, suiteName, suitesToRun } from './browser-suites.mjs'

const mac = SUITES.find(suite => suite.project === 'iphone-webkit')
const source = { repository: 'emmettl/gleislicht', commit: 'a'.repeat(40), token: 'token' }
const run = { name: suiteName(mac), app: { slug: 'github-actions' }, head_sha: source.commit, conclusion: 'success' }
const head = 'c'.repeat(40)
const pull = { merged_at: '2026-12-24T16:02:50Z', merge_commit_sha: source.commit, head: { sha: head } }
// Answers for one repository: its checks by commit, the commit's pull requests, and each commit's files.
const github = ({ checks = {}, pulls = [], trees = {} }) => async url => {
  const path = new URL(url).pathname.replace('/repos/emmettl/gleislicht/', '')
  if (path.endsWith('/pulls')) return Response.json(pulls)
  if (path.startsWith('git/commits/')) return Response.json({ tree: { sha: trees[path.split('/')[2]] } })
  return Response.json({ check_runs: checks[path.split('/')[1]] ?? [] })
}
const checks = (...runs) => github({ checks: { [source.commit]: runs } })

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

describe('browser suites for a timetable build', () => {
  it('runs everything when started by hand, even if a pass is on record', async () => {
    for (const event of ['workflow_dispatch', undefined]) expect(await suitesToRun(event, async () => true)).toEqual(SUITES)
  })

  it.each(['schedule', 'push'])('spares a %s only the Mac suite, and only after a pass', async event => {
    expect(await suitesToRun(event, async () => true)).toEqual(SUITES.filter(suite => suite !== mac))
    expect(await suitesToRun(event, async () => false)).toEqual(SUITES)
    expect(await suitesToRun(event, async () => { throw new Error('offline') })).toEqual(SUITES)
  })

  it('accepts the merged pull request only if it ended on exactly the same files', async () => {
    const checks = { [head]: [{ ...run, head_sha: head }] }
    const same = { [source.commit]: 'files', [head]: 'files' }
    expect(await passed(mac, source, github({ checks, pulls: [pull], trees: same }))).toBe(true)
    expect(await passed(mac, source, github({ checks, pulls: [pull], trees: { ...same, [head]: 'other files' } }))).toBe(false)
    expect(await passed(mac, source, github({ checks, pulls: [{ ...pull, merged_at: null }], trees: same }))).toBe(false)
    expect(await passed(mac, source, github({ checks, pulls: [{ ...pull, merge_commit_sha: 'd'.repeat(40) }], trees: same }))).toBe(false)
    expect(await passed(mac, source, github({ pulls: [pull], trees: same }))).toBe(false)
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
