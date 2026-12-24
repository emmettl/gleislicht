import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

export const SUITES = [
  { project: 'desktop-chromium', browser: 'chromium', shard: 1, shards: 2, runner: 'ubuntu-latest' },
  { project: 'desktop-chromium', browser: 'chromium', shard: 2, shards: 2, runner: 'ubuntu-latest' },
  { project: 'iphone-webkit', browser: 'webkit', shard: 1, shards: 1, runner: 'macos-26' },
]
export const suiteName = ({ project, shard, shards }) => `Browser tests (${project}, ${shard}/${shards})`

/** Has GitHub Actions already passed this suite for exactly this commit? */
export async function passed(suite, { repository, commit, token }, fetchData = fetch) {
  const query = new URLSearchParams({ check_name: suiteName(suite), filter: 'all', per_page: '100' })
  const response = await fetchData(`https://api.github.com/repos/${repository}/commits/${commit}/check-runs?${query}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`GitHub checks returned HTTP ${response.status}`)
  const { check_runs: runs } = await response.json()
  return runs.some(run => run.name === suiteName(suite) && run.app?.slug === 'github-actions' && run.head_sha === commit && run.conclusion === 'success')
}

/**
 * GitHub often has no Mac free within its 15-minute limit, which used to hold back the daily timetables.
 * The suites read committed fixtures, so a scheduled refresh need not repeat a Mac suite this commit has passed.
 * Anything uncertain runs the suite.
 */
export async function suitesToRun(event, hasPassed) {
  if (event !== 'schedule') return SUITES
  const suites = []
  for (const suite of SUITES) {
    const reusable = suite.runner.startsWith('macos') && await hasPassed(suite).catch(error => {
      console.error(`Running ${suiteName(suite)}: ${error.message}`)
      return false
    })
    if (reusable) console.error(`${suiteName(suite)} already passed for this commit`)
    else suites.push(suite)
  }
  return suites
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { GITHUB_EVENT_NAME, GITHUB_REPOSITORY: repository, GITHUB_SHA: commit, GITHUB_TOKEN: token } = process.env
  console.log(`browser_suites=${JSON.stringify(await suitesToRun(GITHUB_EVENT_NAME, suite => passed(suite, { repository, commit, token })))}`)
}
