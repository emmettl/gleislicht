import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { normalizeRoute } from './enrich-geneva-shapes.mjs'

const VEHICLES = { tram: 'TRAM', bus: 'BUS' }

/**
 * Rebuild TPG's line layer from a Geneva day that was already aligned to it.
 * Every path runs from stop to stop, so consecutive paths of a line join up
 * and the usual alignment can still follow the line past a changed stop.
 */
export function tpgLinesFromDay(manifest, chunks) {
  const lines = new Map()
  for (const { trains } of chunks) {
    for (const { category, route, pathSegments } of trains) {
      const vehicle = VEHICLES[category]
      if (!vehicle || !pathSegments) continue
      const key = `${vehicle} ${normalizeRoute(route)}`
      const line = lines.get(key) ?? { VEHICULE: vehicle, LIGNE: normalizeRoute(route), paths: new Set() }
      for (const index of pathSegments) if (index !== null) line.paths.add(index)
      lines.set(key, line)
    }
  }
  if (!lines.size) throw new Error('The committed Geneva day has no TPG line geometry')
  const features = [...lines.values()].map(({ paths, ...properties }) => ({
    type: 'Feature',
    properties,
    geometry: {
      type: 'MultiLineString',
      coordinates: [...paths].sort((a, b) => a - b).map(index => {
        if (!manifest.paths[index]) throw new Error(`The committed Geneva day has no path ${index}`)
        return manifest.paths[index]
      }),
    },
  }))
  return { type: 'FeatureCollection', retainedFrom: manifest.metadata.serviceDate, features }
}

export async function committedTpgLines(directory = 'public/data') {
  const json = async path => JSON.parse(await readFile(join(directory, path), 'utf8'))
  const manifest = await json('geneva-tpg-day-manifest.json')
  return tpgLinesFromDay(manifest, await Promise.all(manifest.chunks.map(({ path }) => json(path))))
}
