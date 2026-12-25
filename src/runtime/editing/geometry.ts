import type { Geometry, LineString, Polygon, Position } from 'geojson'

import type { FeatureGeometryClassV1 } from '../types'
import type { Coordinates } from './featureData'

/** Lines and areas, the geometries edited vertex by vertex. */
export type ShapeKind = Exclude<FeatureGeometryClassV1, 'Point'>
export type Bounds = readonly [west: number, south: number, east: number, north: number]

const EARTH_RADIUS = 6371008.8
const RADIANS = Math.PI / 180

/** The kind of style rule that draws a geometry. Multi-part geometries use the rules of their single kind. */
export function geometryKind(geometry: Geometry | null | undefined): FeatureGeometryClassV1 | undefined {
  switch (geometry?.type) {
    case 'Point':
    case 'MultiPoint':
      return 'Point'
    case 'LineString':
    case 'MultiLineString':
      return 'LineString'
    case 'Polygon':
    case 'MultiPolygon':
      return 'Polygon'
    default:
      return undefined
  }
}

/** The fewest vertices a line or an area can have. */
export function minimumVertices(kind: ShapeKind): number {
  return kind === 'Polygon' ? 3 : 2
}

/** True for a geometry whose shape the editor can change: a single line, or an area with one ring and no holes. */
export function isShapeEditable(geometry: Geometry | null | undefined): geometry is LineString | Polygon {
  return geometry?.type === 'LineString' || geometry?.type === 'Polygon' && geometry.coordinates.length === 1
}

/** The vertices a person edits. An area's ring is listed without repeating its first vertex at the end. */
export function shapeVertices(geometry: LineString | Polygon): Coordinates[] {
  const positions = geometry.type === 'LineString' ? geometry.coordinates : geometry.coordinates[0] ?? []
  const vertices = positions.map(([lng, lat]) => [lng!, lat!] as Coordinates)
  if (geometry.type === 'Polygon' && vertices.length > 1 && samePosition(vertices[0]!, vertices[vertices.length - 1]!)) {
    vertices.pop()
  }
  return vertices
}

/** Builds the geometry for a list of vertices, closing an area's ring. */
export function shapeGeometry(kind: ShapeKind, vertices: readonly Coordinates[]): LineString | Polygon {
  const positions = vertices.map(([lng, lat]) => [lng, lat])
  if (kind === 'LineString') return { type: 'LineString', coordinates: positions }
  return { type: 'Polygon', coordinates: [[...positions, [...positions[0] ?? []]]] }
}

export function samePosition(left: Position | Coordinates, right: Position | Coordinates): boolean {
  return left[0] === right[0] && left[1] === right[1]
}

export function sameVertices(left: readonly Coordinates[], right: readonly Coordinates[]): boolean {
  return left.length === right.length && left.every((vertex, index) => samePosition(vertex, right[index]!))
}

export function distanceInMeters([lng1, lat1]: Coordinates, [lng2, lat2]: Coordinates): number {
  const a = Math.sin((lat2 - lat1) * RADIANS / 2) ** 2 +
    Math.cos(lat1 * RADIANS) * Math.cos(lat2 * RADIANS) * Math.sin((lng2 - lng1) * RADIANS / 2) ** 2
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(a)))
}

/**
 * The shortest path on the sphere between two places, as a line the map can draw. The number of steps is even, so
 * the middle item is the middle of the path. Longitudes continue past 180 degrees instead of jumping back.
 */
export function greatCircle(from: Readonly<Coordinates>, to: Readonly<Coordinates>): Coordinates[] {
  const start: Coordinates = [from[0], from[1]]
  const end: Coordinates = [to[0], to[1]]
  const angle = distanceInMeters(start, end) / EARTH_RADIUS
  // Opposite places have no single shortest path.
  if (angle < 1e-9 || Math.PI - angle < 1e-6) {
    return [start, [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2], end]
  }
  const vector = ([lng, lat]: Coordinates) => [
    Math.cos(lat * RADIANS) * Math.cos(lng * RADIANS), Math.cos(lat * RADIANS) * Math.sin(lng * RADIANS), Math.sin(lat * RADIANS),
  ] as const
  const a = vector(start)
  const b = vector(end)
  // A quarter of a degree keeps the drawn line within about 15 meters of the curve.
  const steps = Math.max(2, 2 * Math.ceil(angle / RADIANS * 2))
  const path: Coordinates[] = [start]
  for (let step = 1; step < steps; step += 1) {
    const left = Math.sin(angle * (1 - step / steps)) / Math.sin(angle)
    const right = Math.sin(angle * step / steps) / Math.sin(angle)
    const [x, y, z] = [0, 1, 2].map((axis) => a[axis]! * left + b[axis]! * right) as [number, number, number]
    const previous = path[path.length - 1]![0]
    const lng = Math.atan2(y, x) / RADIANS
    path.push([lng + 360 * Math.round((previous - lng) / 360), Math.atan2(z, Math.hypot(x, y)) / RADIANS])
  }
  path.push(end)
  return path
}

/** The length of a line, or the perimeter of an area when closed is true, in meters. */
export function pathLength(vertices: readonly Coordinates[], closed = false): number {
  let total = 0
  for (let index = 1; index < vertices.length; index += 1) total += distanceInMeters(vertices[index - 1]!, vertices[index]!)
  if (closed && vertices.length > 2) total += distanceInMeters(vertices[vertices.length - 1]!, vertices[0]!)
  return total
}

/** The area enclosed by a ring on the sphere, in square meters. */
export function ringArea(vertices: readonly Coordinates[]): number {
  if (vertices.length < 3) return 0
  let total = 0
  for (let index = 0; index < vertices.length; index += 1) {
    const [lng1, lat1] = vertices[index]!
    const [lng2, lat2] = vertices[(index + 1) % vertices.length]!
    total += (lng2 - lng1) * RADIANS * (2 + Math.sin(lat1 * RADIANS) + Math.sin(lat2 * RADIANS))
  }
  return Math.abs(total * EARTH_RADIUS * EARTH_RADIUS / 2)
}

/** True when two edges of the closed ring cross or overlap, which makes the area invalid. */
export function ringCrossesItself(vertices: readonly Coordinates[]): boolean {
  const count = vertices.length
  if (count < 4) return count === 3 && collinear(vertices[0]!, vertices[1]!, vertices[2]!)
  for (let first = 0; first < count; first += 1) {
    const a = vertices[first]!
    const b = vertices[(first + 1) % count]!
    for (let second = first + 1; second < count; second += 1) {
      const c = vertices[second]!
      const d = vertices[(second + 1) % count]!
      const neighbours = second === first + 1 || (first === 0 && second === count - 1)
      if (neighbours) {
        // Two edges that share a vertex are only invalid when one folds back over the other.
        const shared = second === first + 1 ? b : a
        const [other1, other2] = second === first + 1 ? [a, d] : [b, c]
        if (collinear(other1, shared, other2) && sameDirection(shared, other1, other2)) return true
        continue
      }
      if (segmentsTouch(a, b, c, d)) return true
    }
  }
  return false
}

/** Where to put a card or a label for a geometry: the point itself, the middle vertex of a line, or an area's center. */
export function anchorOf(geometry: Geometry): Coordinates | undefined {
  if (geometry.type === 'Point') return [geometry.coordinates[0]!, geometry.coordinates[1]!]
  if (geometry.type === 'LineString') {
    const middle = geometry.coordinates[Math.floor((geometry.coordinates.length - 1) / 2)]
    return middle && [middle[0]!, middle[1]!]
  }
  const bounds = boundsOf(geometry)
  return bounds && [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]
}

export function boundsOf(geometry: Geometry): Bounds | undefined {
  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  const visit = (value: unknown): void => {
    if (!Array.isArray(value)) return
    if (typeof value[0] === 'number' && typeof value[1] === 'number') {
      west = Math.min(west, value[0])
      east = Math.max(east, value[0])
      south = Math.min(south, value[1])
      north = Math.max(north, value[1])
      return
    }
    for (const item of value) visit(item)
  }
  if (geometry.type === 'GeometryCollection') geometry.geometries.forEach((item) => visit('coordinates' in item ? item.coordinates : []))
  else visit(geometry.coordinates)
  return Number.isFinite(west) ? [west, south, east, north] : undefined
}

function cross(origin: Coordinates, a: Coordinates, b: Coordinates): number {
  return (a[0] - origin[0]) * (b[1] - origin[1]) - (a[1] - origin[1]) * (b[0] - origin[0])
}

function collinear(a: Coordinates, b: Coordinates, c: Coordinates): boolean {
  return cross(a, b, c) === 0
}

/** True when other1 and other2 lie on the same side of shared, so the two edges overlap. */
function sameDirection(shared: Coordinates, other1: Coordinates, other2: Coordinates): boolean {
  return (other1[0] - shared[0]) * (other2[0] - shared[0]) + (other1[1] - shared[1]) * (other2[1] - shared[1]) > 0
}

function onSegment(a: Coordinates, b: Coordinates, point: Coordinates): boolean {
  return Math.min(a[0], b[0]) <= point[0] && point[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= point[1] && point[1] <= Math.max(a[1], b[1])
}

function segmentsTouch(a: Coordinates, b: Coordinates, c: Coordinates, d: Coordinates): boolean {
  if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) ||
      Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) return false
  const d1 = cross(c, d, a)
  const d2 = cross(c, d, b)
  const d3 = cross(a, b, c)
  const d4 = cross(a, b, d)
  if ((d1 > 0 && d2 < 0 || d1 < 0 && d2 > 0) && (d3 > 0 && d4 < 0 || d3 < 0 && d4 > 0)) return true
  return d1 === 0 && onSegment(c, d, a) || d2 === 0 && onSegment(c, d, b) ||
    d3 === 0 && onSegment(a, b, c) || d4 === 0 && onSegment(a, b, d)
}

/**
 * The place on a geometry closest to the given one: the point itself, a place on a line, or on the edge of an area.
 * A place inside an area is returned as it is. The result stays in the same copy of the world as the given place.
 */
export function nearestPosition(geometry: Geometry, [lng, lat]: Readonly<Coordinates>): Coordinates | undefined {
  const world = 360 * Math.round(lng / 360)
  // A degree of longitude is shorter away from the equator.
  const scale = Math.max(0.01, Math.cos(lat * RADIANS))
  let best: Coordinates | undefined
  let bestDistance = Infinity
  const consider = (position: Coordinates, offset: number) => {
    const distance = Math.hypot((position[0] + offset - lng) * scale, position[1] - lat)
    // An empty geometry has no distance at all.
    if (!(distance < bestDistance)) return
    bestDistance = distance
    best = [position[0] + offset, position[1]]
  }
  const path = (positions: readonly Position[], offset: number) => {
    const local = lng - offset
    positions.forEach(([x, y], index) => {
      const [nextX, nextY] = positions[index + 1] ?? [x, y]
      const dx = (nextX! - x!) * scale
      const dy = nextY! - y!
      const length = dx * dx + dy * dy
      const along = length ? Math.min(1, Math.max(0, ((local - x!) * scale * dx + (lat - y!) * dy) / length)) : 0
      consider([x! + (nextX! - x!) * along, y! + dy * along], offset)
    })
  }
  const visit = (part: Geometry, offset: number): void => {
    switch (part.type) {
      case 'Point': return path([part.coordinates], offset)
      case 'MultiPoint': return part.coordinates.forEach((position) => path([position], offset))
      case 'LineString': return path(part.coordinates, offset)
      case 'MultiLineString': return part.coordinates.forEach((line) => path(line, offset))
      case 'Polygon':
        if (insideRings(part.coordinates, lng - offset, lat)) consider([lng - offset, lat], offset)
        return part.coordinates.forEach((ring) => path(ring, offset))
      case 'MultiPolygon':
        return part.coordinates.forEach((coordinates) => visit({ type: 'Polygon', coordinates }, offset))
      case 'GeometryCollection': return part.geometries.forEach((item) => visit(item, offset))
    }
  }
  // Longitudes just past the antimeridian can belong to the neighbouring copy.
  for (const offset of [world, world - 360, world + 360]) visit(geometry, offset)
  return best
}

/** Even-odd test, so a place in a hole is outside. */
function insideRings(rings: readonly Position[][], lng: number, lat: number): boolean {
  let inside = false
  for (const ring of rings) {
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
      const [x1, y1] = ring[index]!
      const [x2, y2] = ring[previous]!
      if (y1! > lat !== y2! > lat && lng < (x2! - x1!) * (lat - y1!) / (y2! - y1!) + x1!) inside = !inside
    }
  }
  return inside
}
