import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

export const SUITES = [
  { project: 'desktop-chromium', browser: 'chromium', shard: 1, shards: 2, runner: 'ubuntu-latest' },
  { project: 'desktop-chromium', browser: 'chromium', shard: 2, shards: 2, runner: 'ubuntu-latest' },
  { project: 'iphone-webkit', browser: 'webkit', shard: 1, shards: 1, runner: 'macos-26' },
]
export const suiteName = ({ project, shard, shards }) => `Browser tests (${project}, ${shard}/${shards})`

function github({ repository, token }, fetchData) {
  return async path => {
    const response = await fetchData(`https://api.github.com/repos/${repository}/${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for ${path}`)
    return response.json()
  }
}

/** This commit, and the pull request it came from if that ended on exactly the same files. */
async function identicalCommits(get, commit) {
  const tree = async sha => (await get(`git/commits/${sha}`)).tree.sha
  const heads = (await get(`commits/${commit}/pulls`))
    .filter(pull => pull.merge_commit_sha === commit && pull.merged_at)
    .map(pull => pull.head.sha)
  if (!heads.length) return [commit]
  const files = await tree(commit)
  const same = await Promise.all(heads.map(async sha => await tree(sha) === files))
  return [commit, ...heads.filter((_, index) => same[index])]
}

/** Has GitHub Actions already passed this suite for exactly these files? */
export async function passed(suite, source, fetchData = fetch) {
  const get = github(source, fetchData)
  const query = new URLSearchParams({ check_name: suiteName(suite), filter: 'all', per_page: '100' })
  for (const commit of await identicalCommits(get, source.commit)) {
    const { check_runs: runs } = await get(`commits/${commit}/check-runs?${query}`)
    if (runs.some(run => run.name === suiteName(suite) && run.app?.slug === 'github-actions' && run.head_sha === commit && run.conclusion === 'success')) return true
  }
  return false
}

/**
 * GitHub often has no Mac free within its 15-minute limit, which used to hold back the daily timetables.
 * The suites read committed fixtures, so there is no need to repeat a Mac suite that these exact files have passed.
 * Anything uncertain, and any run started by hand, runs the suite.
 */
export async function suitesToRun(event, hasPassed) {
  if (!['schedule', 'push'].includes(event)) return SUITES
  const suites = []
  for (const suite of SUITES) {
    const reusable = suite.runner.startsWith('macos') && await hasPassed(suite).catch(error => {
      console.error(`Running ${suiteName(suite)}: ${error.message}`)
      return false
    })
    if (reusable) console.error(`${suiteName(suite)} already passed for these files`)
    else suites.push(suite)
  }
  return suites
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { GITHUB_EVENT_NAME, GITHUB_REPOSITORY: repository, GITHUB_SHA: commit, GITHUB_TOKEN: token } = process.env
  console.log(`browser_suites=${JSON.stringify(await suitesToRun(GITHUB_EVENT_NAME, suite => passed(suite, { repository, commit, token })))}`)
}
