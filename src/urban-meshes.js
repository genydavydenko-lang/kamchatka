const EMPTY_COLLECTION = { type: 'FeatureCollection', features: [] };

const TREE_LANDCOVER = new Set([
  'forest', 'wood', 'park', 'garden', 'orchard',
  'recreation_ground', 'shrubbery', 'plant_nursery'
]);

const WALKWAY_SUBCLASSES = new Set([
  'pedestrian', 'footway', 'path', 'cycleway', 'steps',
  'bridleway', 'corridor', 'platform'
]);

const ROAD_WIDTHS = {
  motorway: 12.5,
  trunk: 11.5,
  primary: 10.2,
  secondary: 8.2,
  tertiary: 7.0,
  minor: 5.8,
  service: 3.6,
  track: 3.2
};

const SHORE_WIDTHS = {
  pier: 4.2,
  quay: 5.5,
  breakwater: 6.2,
  groyne: 3.8
};

const SHORE_HEIGHTS = {
  pier: 1.35,
  quay: 1.15,
  breakwater: 2.2,
  groyne: 1.45
};

const MISHENNAYA_TOWER = {
  lon: 158.6383333,
  lat: 53.0430556,
  height: 80
};

function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function randomFrom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6D2B79F5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function featureCollection(features = []) {
  return { type: 'FeatureCollection', features };
}

function makeCircle(lon, lat, radiusMeters, segments = 8) {
  const latitudeScale = 110540;
  const longitudeScale = Math.max(1000, 111320 * Math.cos(lat * Math.PI / 180));
  const ring = [];

  for (let index = 0; index < segments; index += 1) {
    const angle = (index / segments) * Math.PI * 2;
    ring.push([
      lon + Math.cos(angle) * radiusMeters / longitudeScale,
      lat + Math.sin(angle) * radiusMeters / latitudeScale
    ]);
  }

  ring.push(ring[0]);
  return {
    type: 'Polygon',
    coordinates: [ring]
  };
}

function makeRectangle(lon, lat, widthMeters, depthMeters, rotation = 0) {
  const longitudeScale = Math.max(1000, 111320 * Math.cos(lat * Math.PI / 180));
  const latitudeScale = 110540;
  const halfWidth = widthMeters / 2;
  const halfDepth = depthMeters / 2;
  const corners = [
    [-halfWidth, -halfDepth],
    [halfWidth, -halfDepth],
    [halfWidth, halfDepth],
    [-halfWidth, halfDepth]
  ];
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  const ring = corners.map(([x, y]) => {
    const rotatedX = x * cosine - y * sine;
    const rotatedY = x * sine + y * cosine;
    return [
      lon + rotatedX / longitudeScale,
      lat + rotatedY / latitudeScale
    ];
  });
  ring.push(ring[0]);
  return { type: 'Polygon', coordinates: [ring] };
}

function bufferLine(coordinates, widthMeters) {
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;

  const averageLatitude = coordinates.reduce((sum, point) => sum + point[1], 0) / coordinates.length;
  const xScale = Math.max(1000, 111320 * Math.cos(averageLatitude * Math.PI / 180));
  const yScale = 110540;
  const points = coordinates.map(([lon, lat]) => [lon * xScale, lat * yScale]);
  const halfWidth = widthMeters / 2;
  const left = [];
  const right = [];

  for (let index = 0; index < points.length; index += 1) {
    const previous = points[Math.max(0, index - 1)];
    const current = points[index];
    const next = points[Math.min(points.length - 1, index + 1)];

    let dx = next[0] - previous[0];
    let dy = next[1] - previous[1];
    let length = Math.hypot(dx, dy);

    if (length < 0.001) {
      dx = next[0] - current[0];
      dy = next[1] - current[1];
      length = Math.hypot(dx, dy) || 1;
    }

    dx /= length;
    dy /= length;

    let nx = -dy;
    let ny = dx;

    if (index > 0 && index < points.length - 1) {
      const previousLength = Math.hypot(
        current[0] - previous[0],
        current[1] - previous[1]
      ) || 1;
      const nextLength = Math.hypot(
        next[0] - current[0],
        next[1] - current[1]
      ) || 1;

      const pnx = -(current[1] - previous[1]) / previousLength;
      const pny = (current[0] - previous[0]) / previousLength;
      const nnx = -(next[1] - current[1]) / nextLength;
      const nny = (next[0] - current[0]) / nextLength;
      const sumX = pnx + nnx;
      const sumY = pny + nny;
      const sumLength = Math.hypot(sumX, sumY);

      if (sumLength > 0.001) {
        nx = sumX / sumLength;
        ny = sumY / sumLength;
        const denominator = Math.max(0.35, Math.abs(nx * nnx + ny * nny));
        const miter = Math.min(halfWidth * 2.2, halfWidth / denominator);
        left.push([current[0] + nx * miter, current[1] + ny * miter]);
        right.push([current[0] - nx * miter, current[1] - ny * miter]);
        continue;
      }
    }

    left.push([current[0] + nx * halfWidth, current[1] + ny * halfWidth]);
    right.push([current[0] - nx * halfWidth, current[1] - ny * halfWidth]);
  }

  const ring = left.concat(right.reverse()).map(([x, y]) => [
    x / xScale,
    y / yScale
  ]);

  if (ring.length < 4) return null;
  ring.push(ring[0]);
  return { type: 'Polygon', coordinates: [ring] };
}

function geometryParts(geometry) {
  if (!geometry) return [];

  if (geometry.type === 'LineString') {
    return [{ type: 'line', coordinates: geometry.coordinates }];
  }
  if (geometry.type === 'MultiLineString') {
    return geometry.coordinates.map((coordinates) => ({ type: 'line', coordinates }));
  }
  if (geometry.type === 'Polygon') {
    return [{ type: 'polygon', coordinates: geometry.coordinates }];
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates.map((coordinates) => ({ type: 'polygon', coordinates }));
  }

  return [];
}

function polygonFeature(geometry, properties) {
  return {
    type: 'Feature',
    properties,
    geometry
  };
}

function parseMeters(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replace(',', '.').replace(/\s*(m|meter|meters|метр|метра|метров)$/i, '');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed > 0 && parsed < 80 ? parsed : null;
}

function isVerifiedPavedCityStreet(properties) {
  const names = [
    properties.name,
    properties['name:ru'],
    properties['name:en'],
    properties['name:latin']
  ].filter(Boolean).join(' ').toLowerCase();

  return names.includes('ленинская') || names.includes('советская') ||
    names.includes('leninskaya') || names.includes('sovetskaya');
}

function getRoadSurface(properties) {
  const roadClass = properties.class || '';
  const subclass = properties.subclass || '';
  const isFootway = roadClass === 'path' || WALKWAY_SUBCLASSES.has(subclass);

  if (isFootway) {
    return { kind: 'walkway', surface: 'walkway', width: walkwayWidth(subclass) };
  }

  const verifiedPaved = isVerifiedPavedCityStreet(properties);
  const explicitUnpaved = properties.surface === 'unpaved';
  const trackWithoutSurface = roadClass === 'track' && properties.surface !== 'paved';
  const lanes = Number.parseInt(properties.lanes, 10);
  const taggedWidth = parseMeters(properties.width);
  const laneWidth = Number.isFinite(lanes) && lanes >= 1 && lanes <= 8
    ? lanes * 3.25 + 1.0
    : null;

  return {
    kind: 'road',
    surface: verifiedPaved
      ? 'paved'
      : explicitUnpaved || trackWithoutSurface ? 'unpaved' : 'paved',
    width: taggedWidth || laneWidth || ROAD_WIDTHS[roadClass] || 4.2
  };
}

function walkwayWidth(subclass) {
  if (subclass === 'pedestrian') return 3.8;
  if (subclass === 'cycleway') return 2.2;
  if (subclass === 'platform') return 2.5;
  if (subclass === 'steps') return 1.5;
  if (subclass === 'bridleway') return 1.8;
  return 1.65;
}

function geometryKey(feature, extra = '') {
  const geometry = feature.geometry;
  if (!geometry) return extra;

  const coordinates = geometry.coordinates;
  const sample = [];

  function collect(value) {
    if (!Array.isArray(value)) return;
    if (typeof value[0] === 'number' && typeof value[1] === 'number') {
      sample.push(value[0].toFixed(5), value[1].toFixed(5));
      return;
    }
    const length = value.length;
    if (length) {
      collect(value[0]);
      if (length > 2) collect(value[Math.floor(length / 2)]);
      if (length > 1) collect(value[length - 1]);
    }
  }

  collect(coordinates);
  return hashString(`${extra}|${geometry.type}|${sample.join(',')}`).toString(36);
}

function pointInRing(point, ring) {
  let inside = false;
  const x = point[0];
  const y = point[1];

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects = ((yi > y) !== (yj > y)) &&
      (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersects) inside = !inside;
  }

  return inside;
}

function pointInPolygon(point, rings) {
  if (!rings.length || !pointInRing(point, rings[0])) return false;

  for (let index = 1; index < rings.length; index += 1) {
    if (pointInRing(point, rings[index])) return false;
  }

  return true;
}

function polygonBounds(ring) {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  for (const point of ring) {
    minLon = Math.min(minLon, point[0]);
    minLat = Math.min(minLat, point[1]);
    maxLon = Math.max(maxLon, point[0]);
    maxLat = Math.max(maxLat, point[1]);
  }

  return { minLon, minLat, maxLon, maxLat };
}

function makeTreeParts(lon, lat, seed, meshFeatures, pointFeatures) {
  const random = randomFrom(seed);
  const conifer = random() < 0.68;
  const scale = 0.78 + random() * 0.48;
  const tint = Math.floor(random() * 3);
  const colors = conifer
    ? ['#405c43', '#4b684a', '#587650']
    : ['#5b754d', '#668456', '#718f5e'];
  const crownColor = colors[tint];

  pointFeatures.push({
    type: 'Feature',
    properties: { kind: conifer ? 'conifer' : 'broadleaf' },
    geometry: { type: 'Point', coordinates: [lon, lat] }
  });

  meshFeatures.push(polygonFeature(
    makeCircle(lon, lat, 0.16 * scale, 6),
    { kind: 'trunk', base: 0, height: conifer ? 2.7 : 3.0, color: '#62513e' }
  ));

  if (conifer) {
    meshFeatures.push(polygonFeature(makeCircle(lon, lat, 2.15 * scale, 7), {
      kind: 'canopy-low', base: 1.7, height: 6.3, color: crownColor
    }));
    meshFeatures.push(polygonFeature(makeCircle(lon, lat, 1.48 * scale, 7), {
      kind: 'canopy-mid', base: 4.2, height: 9.0, color: crownColor
    }));
    meshFeatures.push(polygonFeature(makeCircle(lon, lat, 0.78 * scale, 7), {
      kind: 'canopy-top', base: 7.1, height: 11.8, color: crownColor
    }));
  } else {
    meshFeatures.push(polygonFeature(makeCircle(lon, lat, 2.55 * scale, 8), {
      kind: 'canopy-low', base: 2.1, height: 6.5, color: crownColor
    }));
    meshFeatures.push(polygonFeature(makeCircle(lon, lat, 1.88 * scale, 8), {
      kind: 'canopy-mid', base: 4.5, height: 8.4, color: crownColor
    }));
  }
}

function collectTrees(features, zoom) {
  const treeMeshes = [];
  const treePoints = [];
  const seen = new Set();
  const spacingMeters = zoom < 10.5 ? 58 : zoom < 12 ? 36 : 22;
  const maxTrees = zoom < 10.5 ? 350 : zoom < 12 ? 520 : 900;
  const maxTreesPerPolygon = zoom < 10.5 ? 28 : zoom < 12 ? 44 : 72;

  for (let featureIndex = 0; featureIndex < features.length; featureIndex += 1) {
    const feature = features[featureIndex];
    const properties = feature.properties || {};
    const subclass = properties.subclass || '';
    const landClass = properties.class || '';

    if (!TREE_LANDCOVER.has(subclass) && !TREE_LANDCOVER.has(landClass) && landClass !== 'wood') continue;

    const key = geometryKey(feature, `tree:${subclass}`);
    if (seen.has(key)) continue;
    seen.add(key);

    for (const part of geometryParts(feature.geometry)) {
      if (part.type !== 'polygon' || !part.coordinates[0] || part.coordinates[0].length < 4) continue;

      const rings = part.coordinates;
      const bounds = polygonBounds(rings[0]);
      const meanLat = (bounds.minLat + bounds.maxLat) / 2;
      const metersPerLon = Math.max(1000, 111320 * Math.cos(meanLat * Math.PI / 180));
      const metersPerLat = 110540;
      const polygonWidth = (bounds.maxLon - bounds.minLon) * metersPerLon;
      const polygonHeight = (bounds.maxLat - bounds.minLat) * metersPerLat;

      if (polygonWidth < 12 || polygonHeight < 12) continue;

      const densityFactor = subclass === 'park' || subclass === 'garden' ? 0.72 : 0.88;
      const spacing = spacingMeters / densityFactor;
      const stepLon = spacing / metersPerLon;
      const stepLat = spacing / metersPerLat;
      const columns = Math.max(1, Math.ceil((bounds.maxLon - bounds.minLon) / stepLon));
      const rows = Math.max(1, Math.ceil((bounds.maxLat - bounds.minLat) / stepLat));
      const stride = Math.max(1, Math.ceil(Math.sqrt((columns * rows) / 130)));
      let treesInPolygon = 0;

      rowLoop: for (let row = 0; row < rows; row += stride) {
        for (let column = 0; column < columns; column += stride) {
          if (treePoints.length >= maxTrees) return { treeMeshes, treePoints };
          if (treesInPolygon >= maxTreesPerPolygon) break rowLoop;

          const seed = hashString(`${key}:${row}:${column}`);
          const random = randomFrom(seed);
          const lon = bounds.minLon + (column + 0.25 + random() * 0.5) * stepLon * stride;
          const lat = bounds.minLat + (row + 0.25 + random() * 0.5) * stepLat * stride;

          if (lon >= bounds.maxLon || lat >= bounds.maxLat) continue;
          if (!pointInPolygon([lon, lat], rings)) continue;

          makeTreeParts(lon, lat, seed, treeMeshes, treePoints);
          treesInPolygon += 1;
        }
      }
    }
  }

  return { treeMeshes, treePoints };
}

function makeTowerFeatures() {
  const features = [];
  const { lon, lat, height } = MISHENNAYA_TOWER;

  function addMast(mastLon, mastLat, mastHeight, radius, color, supports = 3) {
    features.push(polygonFeature(makeCircle(mastLon, mastLat, radius, 8), {
      kind: 'mast',
      base: 0,
      height: mastHeight,
      color
    }));

    const longitudeScale = Math.max(1000, 111320 * Math.cos(mastLat * Math.PI / 180));
    const supportOffset = radius * 2.8;

    for (let index = 0; index < supports; index += 1) {
      const angle = (index / supports) * Math.PI * 2;
      const supportLon = mastLon + Math.cos(angle) * supportOffset / longitudeScale;
      const supportLat = mastLat + Math.sin(angle) * supportOffset / 110540;
      features.push(polygonFeature(makeCircle(supportLon, supportLat, Math.max(0.08, radius * 0.28), 6), {
        kind: 'mast-support',
        base: 0,
        height: mastHeight * 0.94,
        color: '#737e79'
      }));
    }

    for (const fraction of [0.28, 0.54, 0.78]) {
      const level = mastHeight * fraction;
      const span = Math.max(1.0, radius * 7.5);
      features.push(polygonFeature(makeRectangle(mastLon, mastLat, span, Math.max(0.22, radius * 0.8)), {
        kind: 'mast-crossbar',
        base: level,
        height: level + Math.max(0.28, radius * 0.7),
        color: '#8b9690'
      }));
    }
  }

  // The main summit transmitter is documented at approximately 80 metres.
  addMast(lon, lat, height, 0.42, '#9aa39c', 4);

  // The summit photo shows several smaller radio/communication masts around
  // the primary tower. Their exact individual heights are not published, so
  // these are visual scale estimates rather than surveyed values.
  const secondaryMasts = [
    { east: -11.5, north: 5.5, height: 28, radius: 0.19 },
    { east: 9.0, north: 7.0, height: 21, radius: 0.16 },
    { east: 14.0, north: -4.5, height: 16, radius: 0.13 }
  ];

  const longitudeScale = Math.max(1000, 111320 * Math.cos(lat * Math.PI / 180));
  for (const mast of secondaryMasts) {
    const mastLon = lon + mast.east / longitudeScale;
    const mastLat = lat + mast.north / 110540;
    addMast(mastLon, mastLat, mast.height, mast.radius, '#9ba49d', 3);
  }

  return features;
}

function addPattern(map, id, svg, addLayers) {
  const image = new Image();
  image.onload = () => {
    if (!map.hasImage(id)) map.addImage(id, image, { pixelRatio: 2 });
    for (const layer of addLayers) {
      if (!map.getLayer(layer.id)) map.addLayer(layer);
    }
  };
  image.onerror = () => console.warn(`[Kamchatka pattern] Failed to load ${id}`);
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function installUrbanMeshes(map, sourceId) {
  const roadSourceId = 'generated-road-surface-meshes';
  const shoreSourceId = 'generated-shore-structure-meshes';
  const treeSourceId = 'generated-tree-meshes';
  const treePointSourceId = 'generated-tree-lod-points';
  const towerSourceId = 'mishennaya-tower-mesh';
  const towerPointSourceId = 'mishennaya-tower-lod';

  if (map.getSource(roadSourceId)) return;

  map.addSource(roadSourceId, { type: 'geojson', data: EMPTY_COLLECTION });
  map.addSource(shoreSourceId, { type: 'geojson', data: EMPTY_COLLECTION });
  map.addSource(treeSourceId, { type: 'geojson', data: EMPTY_COLLECTION });
  map.addSource(treePointSourceId, { type: 'geojson', data: EMPTY_COLLECTION });
  map.addSource(towerSourceId, { type: 'geojson', data: featureCollection(makeTowerFeatures()) });
  map.addSource(towerPointSourceId, {
    type: 'geojson',
    data: featureCollection([{
      type: 'Feature',
      properties: { name: 'Mishennaya Hill television tower', height: 80 },
      geometry: { type: 'Point', coordinates: [MISHENNAYA_TOWER.lon, MISHENNAYA_TOWER.lat] }
    }])
  });

  const beforeBuildings = map.getLayer('building-footprints')
    ? 'building-footprints'
    : undefined;

  map.addLayer({
    id: 'generated-road-surface-meshes',
    type: 'fill',
    source: roadSourceId,
    minzoom: 10.5,
    paint: {
      'fill-color': [
        'match', ['get', 'surface_type'],
        'unpaved', '#786a55',
        'walkway', '#a69e8d',
        'plaza', '#b7ad98',
        '#303735'
      ],
      'fill-opacity': 0.98,
      'fill-antialias': true
    }
  }, beforeBuildings);

  map.addLayer({
    id: 'generated-plaza-paving',
    type: 'fill',
    source: roadSourceId,
    filter: ['==', ['get', 'kind'], 'plaza'],
    minzoom: 12,
    paint: {
      'fill-color': '#b8af9b',
      'fill-opacity': 0.7,
      'fill-outline-color': '#d0c8b7'
    }
  }, beforeBuildings);

  map.addLayer({
    id: 'generated-shore-structure-meshes',
    type: 'fill-extrusion',
    source: shoreSourceId,
    minzoom: 11,
    paint: {
      'fill-extrusion-color': ['get', 'color'],
      'fill-extrusion-height': ['get', 'height'],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-opacity': 1,
      'fill-extrusion-vertical-gradient': true
    }
  });

  map.addLayer({
    id: 'generated-tree-lod',
    type: 'circle',
    source: treePointSourceId,
    minzoom: 8.5,
    maxzoom: 12.2,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8.5, 1.2, 11, 2.2, 12.5, 3.2],
      'circle-color': [
        'match', ['get', 'kind'],
        'conifer', '#496a4a',
        '#6d8756'
      ],
      'circle-opacity': 0.95,
      'circle-stroke-color': '#263b2b',
      'circle-stroke-width': 0.35
    }
  });

  map.addLayer({
    id: 'generated-tree-trunks',
    type: 'fill-extrusion',
    source: treeSourceId,
    filter: ['==', ['get', 'kind'], 'trunk'],
    minzoom: 12.2,
    paint: {
      'fill-extrusion-color': ['get', 'color'],
      'fill-extrusion-height': ['get', 'height'],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-opacity': 1
    }
  });

  for (const kind of ['canopy-low', 'canopy-mid', 'canopy-top']) {
    map.addLayer({
      id: `generated-tree-${kind}`,
      type: 'fill-extrusion',
      source: treeSourceId,
      filter: ['==', ['get', 'kind'], kind],
      minzoom: 12.2,
      paint: {
        'fill-extrusion-color': ['get', 'color'],
        'fill-extrusion-height': ['get', 'height'],
        'fill-extrusion-base': ['get', 'base'],
        'fill-extrusion-opacity': 0.98,
        'fill-extrusion-vertical-gradient': true
      }
    });
  }

  map.addLayer({
    id: 'mishennaya-tower-lod',
    type: 'circle',
    source: towerPointSourceId,
    minzoom: 8,
    maxzoom: 11.5,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 2.2, 11.4, 5],
      'circle-color': '#c6b9a2',
      'circle-stroke-color': '#303b3c',
      'circle-stroke-width': 1.2
    }
  });

  map.addLayer({
    id: 'mishennaya-tower-3d',
    type: 'fill-extrusion',
    source: towerSourceId,
    minzoom: 11.5,
    paint: {
      'fill-extrusion-color': ['get', 'color'],
      'fill-extrusion-height': ['get', 'height'],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-opacity': 1,
      'fill-extrusion-vertical-gradient': true
    }
  });

  addPattern(map, 'kamchatka-wetland-pattern', `
    <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
      <rect width="64" height="64" fill="#72836b"/>
      <g fill="none" stroke="#394e3d" stroke-width="1.7" opacity=".8">
        <path d="M7 64 Q10 46 8 30 M8 45 L3 37 M8 40 L14 32"/>
        <path d="M29 64 Q31 43 27 20 M28 42 L21 32 M28 35 L35 25"/>
        <path d="M51 64 Q48 44 53 24 M51 44 L44 35 M51 37 L59 28"/>
      </g>
      <g fill="#a2a27a" opacity=".7">
        <circle cx="18" cy="12" r="2"/><circle cx="43" cy="10" r="1.7"/>
        <circle cx="58" cy="55" r="2"/><circle cx="17" cy="53" r="1.5"/>
      </g>
    </svg>
  `, [{
    id: 'wetland-texture-overlay',
    type: 'fill',
    source: sourceId,
    'source-layer': 'landcover',
    filter: ['==', ['get', 'class'], 'wetland'],
    minzoom: 9,
    paint: { 'fill-pattern': 'kamchatka-wetland-pattern', 'fill-opacity': 0.62 }
  }]);

  addPattern(map, 'kamchatka-beach-pattern', `
    <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
      <rect width="48" height="48" fill="#d0bd91"/>
      <g fill="#9e8d69" opacity=".52">
        <circle cx="7" cy="8" r="1.2"/><circle cx="20" cy="14" r=".9"/>
        <circle cx="34" cy="7" r="1.1"/><circle cx="12" cy="31" r=".9"/>
        <circle cx="29" cy="27" r="1.3"/><circle cx="42" cy="39" r="1"/>
        <circle cx="5" cy="43" r=".8"/>
      </g>
    </svg>
  `, [{
    id: 'beach-texture-overlay',
    type: 'fill',
    source: sourceId,
    'source-layer': 'landcover',
    filter: ['==', ['get', 'subclass'], 'beach'],
    minzoom: 10,
    paint: { 'fill-pattern': 'kamchatka-beach-pattern', 'fill-opacity': 0.48 }
  }]);

  addPattern(map, 'kamchatka-paving-pattern', `
    <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
      <rect width="64" height="64" fill="#aaa494"/>
      <path d="M0 0H64M0 32H64M0 64H64M0 0V64M32 0V64M64 0V64" stroke="#79786f" stroke-width="1.4" opacity=".65"/>
      <path d="M0 16H32M32 48H64M16 0V32M48 32V64" stroke="#d3ccba" stroke-width=".8" opacity=".65"/>
    </svg>
  `, [{
    id: 'generated-plaza-paving-texture',
    type: 'fill',
    source: roadSourceId,
    filter: ['==', ['get', 'kind'], 'plaza'],
    minzoom: 12,
    paint: { 'fill-pattern': 'kamchatka-paving-pattern', 'fill-opacity': 0.76 }
  }]);

  let roadSignature = '';
  let shoreSignature = '';
  let treeSignature = '';
  let refreshPending = false;

  function scheduleRefresh() {
    if (refreshPending) return;
    refreshPending = true;
    window.requestAnimationFrame(() => {
      refreshPending = false;
      refreshGeneratedGeometry();
    });
  }

  function refreshGeneratedGeometry() {
    if (!map.isStyleLoaded() || !map.isSourceLoaded(sourceId)) return;

    const zoom = map.getZoom();
    const roadFeatures = [];
    const shoreFeatures = [];
    const roadSeen = new Set();
    const shoreSeen = new Set();

    if (zoom >= 10.3) {
      const transportation = map.querySourceFeatures(sourceId, {
        sourceLayer: 'transportation'
      });

      // Shore infrastructure is processed independently first. Dense city-road
      // tiles must never consume the cap before piers and breakwaters are reached.
      for (const feature of transportation) {
        const properties = feature.properties || {};
        const roadClass = properties.class || '';
        if (!SHORE_WIDTHS[roadClass]) continue;

        const key = geometryKey(feature, `shore:${roadClass}`);
        if (shoreSeen.has(key)) continue;
        shoreSeen.add(key);

        for (const part of geometryParts(feature.geometry)) {
          const meshGeometry = part.type === 'polygon'
            ? { type: 'Polygon', coordinates: part.coordinates }
            : bufferLine(part.coordinates, SHORE_WIDTHS[roadClass]);

          if (!meshGeometry) continue;
          shoreFeatures.push(polygonFeature(meshGeometry, {
            kind: roadClass,
            base: 0.25,
            height: 0.25 + SHORE_HEIGHTS[roadClass],
            color: roadClass === 'breakwater' ? '#929994' :
              roadClass === 'pier' ? '#bcb39e' :
              roadClass === 'quay' ? '#aaa99f' : '#9da69f'
          }));
        }

        if (shoreFeatures.length >= 1200) break;
      }

      for (const feature of transportation) {
        if (roadFeatures.length >= 5200) break;

        const properties = feature.properties || {};
        const roadClass = properties.class || '';
        if (SHORE_WIDTHS[roadClass]) continue;

        const style = getRoadSurface(properties);
        if (!ROAD_WIDTHS[roadClass] && style.kind !== 'walkway') continue;

        const key = geometryKey(feature, `road:${roadClass}:${properties.subclass || ''}`);
        if (roadSeen.has(key)) continue;
        roadSeen.add(key);

        for (const part of geometryParts(feature.geometry)) {
          let meshGeometry = null;
          let kind = style.kind;

          if (part.type === 'polygon') {
            meshGeometry = { type: 'Polygon', coordinates: part.coordinates };
            if (style.kind === 'walkway' && properties.subclass === 'pedestrian') {
              kind = 'plaza';
            }
          } else {
            meshGeometry = bufferLine(part.coordinates, style.width);
          }

          if (!meshGeometry) continue;
          roadFeatures.push(polygonFeature(meshGeometry, {
            kind,
            surface_type: kind === 'plaza' ? 'plaza' : style.surface
          }));
        }
      }
    }

    const nextRoadSignature = roadFeatures.map((feature) =>
      geometryKey(feature, feature.properties.surface_type)
    ).join('|');

    if (nextRoadSignature !== roadSignature) {
      map.getSource(roadSourceId).setData(featureCollection(roadFeatures));
      roadSignature = nextRoadSignature;
    }

    const nextShoreSignature = shoreFeatures.map((feature) =>
      geometryKey(feature, feature.properties.kind)
    ).join('|');

    if (nextShoreSignature !== shoreSignature) {
      map.getSource(shoreSourceId).setData(featureCollection(shoreFeatures));
      shoreSignature = nextShoreSignature;
    }

    const landcover = zoom >= 8.5
      ? [
          ...map.querySourceFeatures(sourceId, { sourceLayer: 'landcover' }),
          ...map.querySourceFeatures(sourceId, { sourceLayer: 'landuse' })
        ]
      : [];
    const { treeMeshes, treePoints } = collectTrees(landcover, zoom);
    const nextTreeSignature = treePoints.map((feature) =>
      geometryKey(feature, feature.properties.kind)
    ).join('|');

    if (nextTreeSignature !== treeSignature) {
      map.getSource(treeSourceId).setData(featureCollection(treeMeshes));
      map.getSource(treePointSourceId).setData(featureCollection(treePoints));
      treeSignature = nextTreeSignature;
    }
  }

  map.on('idle', scheduleRefresh);
  map.on('moveend', scheduleRefresh);
  scheduleRefresh();
}
