import { describe, expect, it } from 'vitest'
import { committedTpgLines, tpgLinesFromDay } from './tpg-lines-from-committed-day.mjs'

const a = [6.1, 46.2], b = [6.11, 46.21], c = [6.12, 46.2]
const manifest = { metadata: { serviceDate: '2026-09-04' }, paths: [[a, b], [b, c], [a, c]] }

describe('TPG lines from the committed Geneva day', () => {
  it('collects each line once, by vehicle, without rail or unmatched segments', () => {
    const lines = tpgLinesFromDay(manifest, [
      { trains: [{ category: 'tram', route: '12', pathSegments: [1, 0, null] }, { category: 'intercity', route: 'IC1', pathSegments: [2] }] },
      { trains: [{ category: 'tram', route: '12', pathSegments: [0] }, { category: 'bus', route: 'E+', pathSegments: [2] }, { category: 'bus', route: '1' }] },
    ])
    expect(lines.retainedFrom).toBe('2026-09-04')
    expect(lines.features.map(({ properties, geometry }) => [properties, geometry.coordinates])).toEqual([
      [{ VEHICULE: 'TRAM', LIGNE: '12' }, [[a, b], [b, c]]],
      [{ VEHICULE: 'BUS', LIGNE: 'E+' }, [[a, c]]],
    ])
  })

  it('refuses a day without line geometry or with a missing path', () => {
    expect(() => tpgLinesFromDay(manifest, [{ trains: [] }])).toThrow('no TPG line geometry')
    expect(() => tpgLinesFromDay(manifest, [{ trains: [{ category: 'bus', route: '1', pathSegments: [9] }] }])).toThrow('no path 9')
  })

  it('finds the whole network in the repository', async () => {
    const { features } = await committedTpgLines()
    expect(features.length).toBeGreaterThan(70)
    expect(features.filter(({ properties }) => properties.VEHICULE === 'TRAM').map(({ properties }) => properties.LIGNE).sort()).toEqual(['12', '14', '15', '17', '18'])
  })
})
