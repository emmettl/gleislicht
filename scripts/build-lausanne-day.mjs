import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { auditLausanneStudy, extractLausanneSnapshots, LAUSANNE_AGENCY } from './audit-lausanne-study.mjs'
import { readRegionalDirectory } from './regional-artifacts.mjs'
import { buildRoadCache } from './refresh-postbus-roads.mjs'

const BUS_GROUPS = ['tl-bus', 'mbc-bus']

async function buildLausanneRoadCache(day, directory) {
  // tl and MBC stay inside Switzerland, so no border extracts are needed.
  return buildRoadCache({ ...day, agency: { ...LAUSANNE_AGENCY, name: 'tl and MBC bus patterns' } }, directory, ['switzerland'])
}

async function readReusableCache(path) {
  if (!path) return []
  try { return [JSON.parse(await readFile(path, 'utf8'))] }
  catch (error) {
    if (error.code !== 'ENOENT') console.warn(`Ignoring unreadable Lausanne road cache: ${error.message}`)
    return []
  }
}

/** Audit with the reviewed caches first. Route IDs and platforms change with each
 * timetable, so when only bus geometry falls below the unchanged floor, match the
 * day's exact patterns again and repeat the complete audit before publishing.
 */
export async function auditWithRoadRefresh({ audit, reusableCachePath, workDirectory, build = buildLausanneRoadCache }) {
  let day
  const run = extraBusCaches => audit({ extraBusCaches, onBusDay: value => { day = value } })
  const reusable = await readReusableCache(reusableCachePath)
  let report
  try { report = await run(reusable) }
  catch (error) {
    // A restored CI cache is only an optimisation, never trusted evidence.
    if (!reusable.length) throw error
    console.warn(`Discarding invalid Lausanne road cache: ${error.message}`)
    report = await run([])
  }
  const short = report.groups.filter(group => BUS_GROUPS.includes(group.id) && group.trips && group.coverage < 0.95)
  if (report.gate.passed || !short.length || short.length !== report.gate.failures.length) return report
  console.log(`Rebuilding Lausanne bus roads: ${report.gate.failures.join('; ')}`)
  const rebuilt = await build(day, workDirectory)
  report = await run([rebuilt])
  if (report.gate.passed && reusableCachePath) {
    await mkdir(dirname(resolve(reusableCachePath)), { recursive: true })
    await writeFile(`${reusableCachePath}.tmp`, JSON.stringify(rebuilt))
    await rename(`${reusableCachePath}.tmp`, reusableCachePath)
  }
  return report
}

export async function buildLausanneDay({ archive, railPath, date, output, snapshotPath, mbcSnapshotPath, busCachePath = 'data/lausanne-road-cache.json', busCachePaths = ['data/lausanne-weekly-road-cache.json', 'data/lausanne-2026-10-road-cache.json'], reusableCachePath, build }) {
  const staged = await mkdtemp(join(tmpdir(), 'lausanne-publish-'))
  const workDirectory = await mkdtemp(join(tmpdir(), 'lausanne-roads-'))
  try {
    // Extract once: a road rebuild repeats the audit, not the timetable read.
    const snapshots = extractLausanneSnapshots({ archive, date, directory: workDirectory, snapshotPath, mbcSnapshotPath })
    const report = await auditWithRoadRefresh({ reusableCachePath, workDirectory, build,
      audit: options => auditLausanneStudy({ archive, railPath, date, output: staged, busCachePath, busCachePaths, includeMbc: true, ...snapshots, ...options }) })
    assert(report.gate.passed, `Lausanne failed validation: ${report.gate.failures.join('; ')}`)
    for (const name of ['lausanne-region-day-manifest.json', 'lausanne-region-morning.json']) {
      const value = JSON.parse(await readFile(join(staged, name), 'utf8'))
      assert.equal(value.metadata.dayModel, 'civil day with preceding service-day spillover', 'Lausanne requires civil-day coverage')
      value.metadata.note = 'Scheduled Lausanne-region transport plus complete MBC rail and bus journeys through Morges, Bière and Cossonay, including preceding service-day spillover. Includes the Cossonay funicular on separately audited OSM tracks; lake services excluded. Rail follows matched FOT corridors with short platform connectors. OSM bus paths are inferred, not operator-verified routes. Unmatched segments retain stop interpolation; frequency services are representative, not exact departures. No live GPS positions.'
      value.metadata.lausanneGeometry = report.groups.map(({ id, totalSegments, acceptedSegments }) => ({ id, totalSegments, acceptedSegments }))
      value.metadata.geometry.coverageWindow = 'full day'
      value.metadata.railGeometry.coverageWindow = 'full day'
      await writeFile(join(staged, name), JSON.stringify(value))
    }
    const { files } = await readRegionalDirectory(staged, ['lausanne-region'], date)
    for (const [name, bytes] of files) {
      const path = join(output, name)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, bytes)
    }
    return report
  } finally {
    await rm(staged, { recursive: true, force: true })
    await rm(workDirectory, { recursive: true, force: true })
  }
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = name => process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : undefined
  for (const name of ['archive', 'rail', 'date']) assert(arg(name), `Missing --${name}`)
  const report = await buildLausanneDay({ archive: arg('archive'), railPath: arg('rail'), date: arg('date'), output: resolve(arg('output-directory') ?? 'public/data'), snapshotPath: arg('snapshot'), mbcSnapshotPath: arg('mbc-snapshot'), reusableCachePath: arg('road-cache') })
  if (arg('report')) await writeFile(resolve(arg('report')), JSON.stringify(report, null, 2) + '\n')
  console.log(`Lausanne: ${report.scope.candidateTrips} trips; geometry and payload gates passed`)
}
