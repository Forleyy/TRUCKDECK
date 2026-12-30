// Packs the extracted game map (JSON) into one compact binary file for the plugin.
//   node --max-old-space-size=8192 scripts/pack-map.mjs <parsed dir> <europe|usa> <out file>
//
// File = gzip( uint32 headerLength | JSON header | padding | typed arrays ), read by src/map/data.ts
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [dir, map, outFile] = process.argv.slice(2);
const read = name => JSON.parse(fs.readFileSync(path.join(dir, `${map}-${name}.json`), 'utf8'));

const nodes = new Map(read('nodes').map(n => [n.uid, n]));
const roads = read('roads');
const prefabs = read('prefabs').filter(p => p.nodeUids.every(u => nodes.has(u)));
const descriptions = new Map(read('prefabDescriptions').map(d => [d.token, d]));
const looks = new Map(read('roadLooks').map(l => [l.token, l]));
const { graph } = read('graph');

const LANE = 4.5;
const CLASS = { local: 0, expressway: 1, motorway: 2, service: 3 };

// ---------------------------------------------------------------- geometry

const segmentDistance = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  let worst = 0, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = segmentDistance(points[i], points[0], points.at(-1));
    if (d > worst) { worst = d; index = i; }
  }
  if (worst <= tolerance) return [points[0], points.at(-1)];
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}
// Roads are cubic Hermite curves whose tangents are the node headings.
function hermite(a, ra, b, rb, tolerance = 1) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ta = [Math.cos(ra) * length, Math.sin(ra) * length], tb = [Math.cos(rb) * length, Math.sin(rb) * length];
  const steps = Math.max(2, Math.min(24, Math.ceil(length / 8)));
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, t2 = t * t, t3 = t2 * t;
    const h1 = 2 * t3 - 3 * t2 + 1, h2 = t3 - 2 * t2 + t, h3 = -2 * t3 + 3 * t2, h4 = t3 - t2;
    points.push([h1 * a[0] + h2 * ta[0] + h3 * b[0] + h4 * tb[0], h1 * a[1] + h2 * ta[1] + h3 * b[1] + h4 * tb[1]]);
  }
  return simplify(points, tolerance);
}
function prefabTransform(prefab, description) {
  const origin = nodes.get(prefab.nodeUids[0]), local = description.nodes[prefab.originNodeIndex];
  const angle = origin.rotation - local.rotation, c = Math.cos(angle), s = Math.sin(angle);
  return q => [origin.x + (q.x - local.x) * c - (q.y - local.y) * s, origin.y + (q.x - local.x) * s + (q.y - local.y) * c];
}

// ---------------------------------------------------------------- lines and areas to draw

const lineOffsets = [0], lineCoords = [], lineClass = [], lineWidth = [];
function addLine(points, cls, width) {
  for (const p of points) lineCoords.push(p[0], p[1]);
  lineOffsets.push(lineCoords.length / 2);
  lineClass.push(cls);
  lineWidth.push(Math.min(255, Math.round(width)));
}
const areaOffsets = [0], areaCoords = [], areaColor = [];
function addArea(points, color) {
  for (const p of points) areaCoords.push(p[0], p[1]);
  areaOffsets.push(areaCoords.length / 2);
  areaColor.push(color);
}

const roadStyles = new Map();
for (const [token, look] of looks) {
  const lanes = [...look.lanesLeft, ...look.lanesRight].filter(l => !l.includes('rail') && !l.includes('no_vehicles'));
  const cls = lanes.some(l => /motorway|freeway/.test(l)) ? CLASS.motorway
    : lanes.some(l => /expressway|divided/.test(l)) ? CLASS.expressway : CLASS.local;
  roadStyles.set(token, { drivable: lanes.length > 0, cls, width: lanes.length * LANE + Math.min(12, look.offset ?? 0) });
}

const nodeStyle = new Map(); // style of the road touching a node, used by the junctions it meets
const roadGeometry = new Map(); // "a|b" -> points
for (const road of roads) {
  const a = nodes.get(road.startNodeUid), b = nodes.get(road.endNodeUid);
  const style = roadStyles.get(road.roadLookToken);
  if (!a || !b || !style?.drivable) continue;
  const points = hermite([a.x, a.y], a.rotation, [b.x, b.y], b.rotation);
  roadGeometry.set(road.startNodeUid + '|' + road.endNodeUid, points);
  if (road.hidden || road.secret) continue;
  addLine(points, style.cls, style.width);
  for (const uid of [road.startNodeUid, road.endNodeUid]) {
    const known = nodeStyle.get(uid);
    if (!known || known.width < style.width) nodeStyle.set(uid, style);
  }
}

// Junctions: "map points" are either a small road network or closed polygons.
const prefabsByNode = new Map();
for (const prefab of prefabs) {
  const description = descriptions.get(prefab.token);
  if (!description) continue;
  for (const uid of prefab.nodeUids) (prefabsByNode.get(uid) ?? prefabsByNode.set(uid, []).get(uid)).push(prefab);
  if (prefab.hidden || prefab.secret) continue;
  const toWorld = prefabTransform(prefab, description);
  const styles = prefab.nodeUids.map(u => nodeStyle.get(u)).filter(Boolean);
  const cls = styles.length ? Math.max(...styles.map(s => s.cls)) : CLASS.service;
  const autoWidth = styles.length ? Math.max(...styles.map(s => s.width)) : 2 * LANE;
  const points = description.mapPoints;
  const seen = new Set();
  points.forEach((point, i) => {
    if (point.type === 'road') {
      for (const j of point.neighbors) {
        const other = points[j];
        if (!other || other.type !== 'road' || seen.has(j + '|' + i)) continue;
        seen.add(i + '|' + j);
        const lanes = p => p.lanesLeft === 'auto' || p.lanesRight === 'auto' ? undefined : p.lanesLeft + p.lanesRight;
        const count = Math.max(lanes(point) ?? 0, lanes(other) ?? 0);
        addLine([toWorld(point), toWorld(other)], cls, count ? count * LANE : autoWidth);
      }
    } else if (!seen.has(i)) {
      const ring = [];
      for (let k = i, previous = -1; k !== undefined && !seen.has(k); ) {
        seen.add(k);
        ring.push(toWorld(points[k]));
        const next = points[k].neighbors.find(n => n !== previous && points[n]?.type === 'polygon' && !seen.has(n));
        previous = k;
        k = next;
      }
      if (ring.length > 2) addArea(ring, point.color);
    }
  });
}
for (const area of read('mapAreas')) {
  if (area.secret) continue;
  const ring = area.nodeUids.map(u => nodes.get(u)).filter(Boolean).map(n => [n.x, n.y]);
  if (ring.length > 2) addArea(ring, area.color);
}

// ---------------------------------------------------------------- routing graph

// Path actually driven through a junction, following its AI lanes.
const junctionPaths = new Map();
function junctionPath(description, from, to) {
  const key = description.token + '|' + from + '|' + to;
  if (junctionPaths.has(key)) return junctionPaths.get(key);
  const curves = description.navCurves, goals = new Set(description.nodes[to].outputLanes);
  const previous = new Map(description.nodes[from].inputLanes.map(i => [i, -1]));
  const queue = [...previous.keys()];
  let end;
  for (let k = 0; k < queue.length; k++) {
    if (goals.has(queue[k])) { end = queue[k]; break; }
    for (const next of curves[queue[k]].nextLines) if (!previous.has(next)) { previous.set(next, queue[k]); queue.push(next); }
  }
  let points;
  if (end !== undefined) {
    const chain = [];
    for (let k = end; k !== -1; k = previous.get(k)) chain.unshift(curves[k]);
    points = chain.flatMap(c => hermite([c.start.x, c.start.y], c.start.rotation, [c.end.x, c.end.y], c.end.rotation).map(([x, y]) => ({ x, y })));
  }
  junctionPaths.set(key, points);
  return points;
}

const graphIndex = new Map();
const graphNode = uid => {
  let i = graphIndex.get(uid);
  if (i === undefined) graphIndex.set(uid, (i = graphIndex.size));
  return i;
};
for (const [uid] of graph) if (nodes.has(uid)) graphNode(uid);
const edgeLists = [];
for (const [uid, sides] of graph) {
  if (!nodes.has(uid)) continue;
  for (const [side, list] of [[0, sides.forward], [1, sides.backward]]) {
    const edges = (edgeLists[graphNode(uid) * 2 + side] = []);
    for (const n of list) {
      if (!nodes.has(n.nodeUid)) continue;
      const a = nodes.get(uid), b = nodes.get(n.nodeUid);
      let points = roadGeometry.get(uid + '|' + n.nodeUid) ?? roadGeometry.get(n.nodeUid + '|' + uid)?.toReversed();
      if (!points && !n.isFerry) {
        for (const prefab of prefabsByNode.get(uid) ?? []) {
          const i = prefab.nodeUids.indexOf(uid), j = prefab.nodeUids.indexOf(n.nodeUid);
          if (j < 0 || i === j) continue;
          const description = descriptions.get(prefab.token), count = description.nodes.length;
          const path = junctionPath(description, (i + prefab.originNodeIndex) % count, (j + prefab.originNodeIndex) % count);
          if (path) { points = simplify(path.map(prefabTransform(prefab, description)), 1); break; }
        }
      }
      // Only the inner points are stored: both ends are the graph nodes themselves.
      edges.push({ to: graphNode(n.nodeUid) * 2 + (n.direction === 'forward' ? 0 : 1), distance: n.distance, duration: n.duration,
        ferry: !!n.isFerry, inner: points ? points.slice(1, -1) : [], a, b });
    }
  }
}
const stateCount = graphIndex.size * 2;
const edgeStart = [0], edgeTo = [], edgeDistance = [], edgeDuration = [], edgeFerry = [], edgeShape = [0], shapeCoords = [];
for (let state = 0; state < stateCount; state++) {
  for (const e of edgeLists[state] ?? []) {
    edgeTo.push(e.to); edgeDistance.push(e.distance); edgeDuration.push(e.duration); edgeFerry.push(e.ferry ? 1 : 0);
    for (const p of e.inner) shapeCoords.push(p[0], p[1]);
    edgeShape.push(shapeCoords.length / 2);
  }
  edgeStart.push(edgeTo.length);
}
const graphCoords = [...graphIndex.keys()].flatMap(uid => { const n = nodes.get(uid); return [n.x, n.y]; });

// ---------------------------------------------------------------- places

const companyNames = new Map(read('companyDefs').map(c => [c.token, c.name]));
const companies = read('companies').map(c => ({ c: c.token, city: c.cityToken, name: companyNames.get(c.token) ?? c.token,
  x: Math.round(c.x), y: Math.round(c.y), n: graphIndex.get(c.nodeUid) ?? -1 }));
const cities = read('cities').map(c => ({ id: c.token, name: c.name, x: Math.round(c.x), y: Math.round(c.y), p: c.population ?? 0 }));

const KIND = { gas_ico: 'gas', service_ico: 'service', parking_ico: 'parking', garage_large_ico: 'garage', dealer_ico: 'dealer',
  recruitment_ico: 'recruitment', weigh_station_ico: 'weigh', weigh_ico: 'weigh', toll_ico: 'toll', border_ico: 'border', port_overlay: 'ferry', train_ico: 'train' };
const iconDir = path.join(dir, 'icons');
const icons = {};
const places = [];
const taken = new Map();
for (const poi of read('pois')) {
  let kind = KIND[poi.icon];
  if (!kind && poi.type === 'road') kind = 'road';
  if (!kind || poi.type === 'company') continue;
  // The game lists every pump and parking slot; one marker per site is enough.
  const key = poi.icon, near = kind === 'road' ? 25 : 120;
  const list = taken.get(key) ?? taken.set(key, []).get(key);
  if (list.some(p => Math.abs(p[0] - poi.x) < near && Math.abs(p[1] - poi.y) < near)) continue;
  list.push([poi.x, poi.y]);
  places.push([Math.round(poi.x), Math.round(poi.y), kind, poi.icon]);
  const file = path.join(iconDir, poi.icon + '.png');
  if (!icons[poi.icon] && fs.existsSync(file)) {
    const png = fs.readFileSync(file);
    icons[poi.icon] = { w: png.readUInt32BE(16), h: png.readUInt32BE(20), png: png.toString('base64') };
  }
}

// ---------------------------------------------------------------- write

const arrays = {
  lineOffsets: Uint32Array.from(lineOffsets), lineCoords: Float32Array.from(lineCoords), lineClass: Uint8Array.from(lineClass), lineWidth: Uint8Array.from(lineWidth),
  areaOffsets: Uint32Array.from(areaOffsets), areaCoords: Float32Array.from(areaCoords), areaColor: Uint8Array.from(areaColor),
  graphCoords: Float32Array.from(graphCoords), edgeStart: Uint32Array.from(edgeStart), edgeTo: Uint32Array.from(edgeTo),
  edgeDistance: Float32Array.from(edgeDistance), edgeDuration: Float32Array.from(edgeDuration), edgeFerry: Uint8Array.from(edgeFerry),
  edgeShape: Uint32Array.from(edgeShape), shapeCoords: Float32Array.from(shapeCoords),
};
const header = { format: 1, map, version: fs.readFileSync(path.join(dir, `${map}-version.txt`), 'utf8').trim(), cities, companies, places, icons, arrays: {} };
let offset = 0;
for (const [name, a] of Object.entries(arrays)) {
  header.arrays[name] = [a.constructor.name, offset, a.length];
  offset += Math.ceil(a.byteLength / 8) * 8;
}
const json = Buffer.from(JSON.stringify(header));
const base = Math.ceil((4 + json.length) / 8) * 8;
const file = Buffer.alloc(base + offset);
file.writeUInt32LE(json.length, 0);
json.copy(file, 4);
for (const [name, a] of Object.entries(arrays)) Buffer.from(a.buffer).copy(file, base + header.arrays[name][1]);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
const packed = zlib.gzipSync(file, { level: 9 });
fs.writeFileSync(outFile, packed);
console.log(`${outFile}: v${header.version}, ${lineClass.length} lines, ${areaColor.length} areas, ${graphIndex.size} graph nodes, ${edgeTo.length} edges, `
  + `${companies.length} companies (${companies.filter(c => c.n < 0).length} unlinked), ${places.length} places, ${Object.keys(icons).length} icons, `
  + `${(json.length / 1e6).toFixed(1)} MB header, ${(file.length / 1e6).toFixed(1)} MB raw, ${(packed.length / 1e6).toFixed(1)} MB packed`);
