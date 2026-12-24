import path from 'node:path';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { fromUrl } from 'geotiff';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import pngjs from 'pngjs';

const { PNG } = pngjs;

const TILE_SIZE = 256;
const MASK_SIZE = 512;
const MAX_ZOOM = 14;
const MAX_SOURCE_IMAGES = 32;
const MAX_WATER_MASKS = 96;
const SOURCE_CONCURRENCY = 4;

const FABDEM_BUCKET =
  'https://huggingface.co/buckets/links-ads/fabdem/resolve/tiles';
const WATER_TILE_URL =
  'https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf';
const OPENFREEMAP_TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const OPENFREEMAP_TILE_URL = 'https://tiles.openfreemap.org/planet';
const VECTOR_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const VECTOR_CACHE_MAX_BYTES = 12 * 1024 * 1024;

// Камчатский полуостров: южная оконечность — Хайрюзово и северная часть
// центрального полуострова. За пределами этой области DEM не выдаётся.
const REGION = Object.freeze({
  west: 154.2,
  south: 50.2,
  east: 164.5,
  north: 62.0
});

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataRoot = process.env.KAMCHATKA_DATA_DIR || path.join(projectRoot, 'data');
const cacheRoot = path.join(dataRoot, 'cache', 'fabdem-dem');
const vectorCacheRoot = path.join(dataRoot, 'cache', 'openfreemap');

const sourceImages = new Map();
const waterMasks = new Map();
const tileJobs = new Map();
const vectorJobs = new Map();

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function longitudeForPixel(z, x, pixelX) {
  const scale = 2 ** z;
  return ((x + pixelX / TILE_SIZE) / scale) * 360 - 180;
}

function latitudeForPixel(z, y, pixelY) {
  const scale = 2 ** z;
  const mercatorY = (y + pixelY / TILE_SIZE) / scale;
  const n = Math.PI * (1 - 2 * mercatorY);
  return Math.atan(Math.sinh(n)) * 180 / Math.PI;
}

function globalPixelYForLatitude(latitude, z) {
  const radians = clamp(latitude, -85.05112878, 85.05112878) * Math.PI / 180;
  const normalized =
    (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2;
  return normalized * (2 ** z) * TILE_SIZE;
}

function tileLatitudeBounds(z, y) {
  return {
    north: latitudeForPixel(z, y, 0),
    south: latitudeForPixel(z, y, TILE_SIZE)
  };
}

function pad(value, length) {
  return String(Math.abs(value)).padStart(length, '0');
}

function fabdemCellNames(southLatitude, westLongitude) {
  const latBase = Math.floor(southLatitude / 10) * 10;
  const lonBase = Math.floor(westLongitude / 10) * 10;

  const latStart = `N${pad(latBase, 2)}`;
  const latEnd = `N${pad(latBase + 10, 2)}`;
  const lonStart = `E${pad(lonBase, 3)}`;
  const lonEnd = `E${pad(lonBase + 10, 3)}`;

  const group = `${latStart}${lonStart}-${latEnd}${lonEnd}_FABDEM_V1-2`;
  const tile =
    `N${pad(southLatitude, 2)}E${pad(westLongitude, 3)}_FABDEM_V1-2.tif`;

  return { group, tile, key: `${southLatitude},${westLongitude}` };
}

async function getCachedVectorResource(relativePath, remoteUrl, maxAgeMs = VECTOR_CACHE_MAX_AGE_MS) {
  const filePath = path.join(vectorCacheRoot, relativePath);
  let staleBytes = null;

  try {
    const [bytes, info] = await Promise.all([readFile(filePath), stat(filePath)]);
    staleBytes = bytes;
    if (Date.now() - info.mtimeMs < maxAgeMs) return bytes;
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }

  if (vectorJobs.has(relativePath)) return vectorJobs.get(relativePath);

  const job = (async () => {
    try {
      const response = await fetch(remoteUrl, {
        headers: {
          accept: 'application/x-protobuf, application/octet-stream, application/json'
        },
        signal: AbortSignal.timeout(20000)
      });

      if (!response.ok) {
        throw new Error(`OpenFreeMap request failed: HTTP ${response.status}`);
      }

      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > VECTOR_CACHE_MAX_BYTES) {
        throw new Error(`OpenFreeMap resource exceeds ${VECTOR_CACHE_MAX_BYTES} bytes`);
      }

      await mkdir(path.dirname(filePath), { recursive: true });
      const temporaryPath = `${filePath}.tmp-${process.pid}`;
      await writeFile(temporaryPath, bytes);
      await rename(temporaryPath, filePath);
      return bytes;
    } catch (error) {
      if (staleBytes) {
        console.warn(`[OpenFreeMap cache] Using stale ${relativePath}: ${error?.message || error}`);
        return staleBytes;
      }
      throw error;
    }
  })().finally(() => {
    vectorJobs.delete(relativePath);
  });

  vectorJobs.set(relativePath, job);
  return job;
}

function trimLru(map, maxSize) {
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

async function getFabdemImage(southLatitude, westLongitude) {
  const cell = fabdemCellNames(southLatitude, westLongitude);
  if (sourceImages.has(cell.key)) {
    const value = sourceImages.get(cell.key);
    sourceImages.delete(cell.key);
    sourceImages.set(cell.key, value);
    return value;
  }

  const url = `${FABDEM_BUCKET}/${cell.group}/${cell.tile}`;
  const imagePromise = fromUrl(url)
    .then((tiff) => tiff.getImage())
    .catch((error) => {
      const message = String(error?.message || error);
      if (/\b404\b|Not Found|does not exist/i.test(message)) {
        console.info(`[FABDEM] Нет сухопутного тайла ${cell.tile}; оставляем 0 м.`);
        return null;
      }
      throw new Error(`Не удалось открыть FABDEM ${cell.tile}: ${message}`);
    });

  sourceImages.set(cell.key, imagePromise);
  trimLru(sourceImages, MAX_SOURCE_IMAGES);
  return imagePromise;
}

function sampleBilinear(values, width, height, x, y, noData) {
  const sx = clamp(x, 0, width - 1);
  const sy = clamp(y, 0, height - 1);
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = sx - x0;
  const fy = sy - y0;

  const candidates = [
    [values[y0 * width + x0], (1 - fx) * (1 - fy)],
    [values[y0 * width + x1], fx * (1 - fy)],
    [values[y1 * width + x0], (1 - fx) * fy],
    [values[y1 * width + x1], fx * fy]
  ];

  let sum = 0;
  let weight = 0;

  for (const [rawValue, contribution] of candidates) {
    if (
      contribution <= 0 ||
      !Number.isFinite(rawValue) ||
      rawValue <= noData + 0.01 ||
      rawValue < -1000
    ) {
      continue;
    }

    sum += rawValue * contribution;
    weight += contribution;
  }

  return weight > 0 ? sum / weight : 0;
}

async function readFabdemCellIntoTile(z, x, y, tileBounds, heights, cellLat, cellLon) {
  const cellNorth = cellLat + 1;
  const cellSouth = cellLat;
  const cellWest = cellLon;
  const cellEast = cellLon + 1;

  const intersectionWest = Math.max(tileBounds.west, cellWest, REGION.west);
  const intersectionEast = Math.min(tileBounds.east, cellEast, REGION.east);
  const intersectionNorth = Math.min(tileBounds.north, cellNorth, REGION.north);
  const intersectionSouth = Math.max(tileBounds.south, cellSouth, REGION.south);

  if (
    intersectionWest >= intersectionEast ||
    intersectionSouth >= intersectionNorth
  ) {
    return;
  }

  const image = await getFabdemImage(cellLat, cellLon);
  if (!image) return;

  const bbox = image.getBoundingBox();
  const sourceWest = bbox[0];
  const sourceSouth = bbox[1];
  const sourceEast = bbox[2];
  const sourceNorth = bbox[3];
  const sourceWidth = image.getWidth();
  const sourceHeight = image.getHeight();

  const x0 = clamp(
    Math.floor(((intersectionWest - tileBounds.west) /
      (tileBounds.east - tileBounds.west)) * TILE_SIZE) - 1,
    0,
    TILE_SIZE
  );
  const x1 = clamp(
    Math.ceil(((intersectionEast - tileBounds.west) /
      (tileBounds.east - tileBounds.west)) * TILE_SIZE) + 1,
    0,
    TILE_SIZE
  );

  const y0 = clamp(
    Math.floor(globalPixelYForLatitude(intersectionNorth, z) - y * TILE_SIZE) - 1,
    0,
    TILE_SIZE
  );
  const y1 = clamp(
    Math.ceil(globalPixelYForLatitude(intersectionSouth, z) - y * TILE_SIZE) + 1,
    0,
    TILE_SIZE
  );

  if (x1 <= x0 || y1 <= y0) return;

  const sourceColumnStart = clamp(
    Math.floor(((intersectionWest - sourceWest) /
      (sourceEast - sourceWest)) * sourceWidth) - 2,
    0,
    sourceWidth - 1
  );
  const sourceColumnEnd = clamp(
    Math.ceil(((intersectionEast - sourceWest) /
      (sourceEast - sourceWest)) * sourceWidth) + 2,
    sourceColumnStart + 1,
    sourceWidth
  );
  const sourceRowStart = clamp(
    Math.floor(((sourceNorth - intersectionNorth) /
      (sourceNorth - sourceSouth)) * sourceHeight) - 2,
    0,
    sourceHeight - 1
  );
  const sourceRowEnd = clamp(
    Math.ceil(((sourceNorth - intersectionSouth) /
      (sourceNorth - sourceSouth)) * sourceHeight) + 2,
    sourceRowStart + 1,
    sourceHeight
  );

  const windowWidth = sourceColumnEnd - sourceColumnStart;
  const windowHeight = sourceRowEnd - sourceRowStart;
  const bufferWidth = clamp((x1 - x0) * 2, 2, 1024);
  const bufferHeight = clamp((y1 - y0) * 2, 2, 1024);

  const rasterResult = await image.readRasters({
    window: [
      sourceColumnStart,
      sourceRowStart,
      sourceColumnEnd,
      sourceRowEnd
    ],
    width: bufferWidth,
    height: bufferHeight,
    samples: [0],
    interleave: true,
    resampleMethod: 'bilinear'
  });

  const values = ArrayBuffer.isView(rasterResult)
    ? rasterResult
    : rasterResult[0];

  const parsedNoData = Number(image.getGDALNoData());
  const noData = Number.isFinite(parsedNoData) ? parsedNoData : -9999;

  for (let py = y0; py < y1; py += 1) {
    const latitude = latitudeForPixel(z, y, py + 0.5);
    if (latitude < intersectionSouth || latitude > intersectionNorth) continue;

    const sourcePixelY =
      ((sourceNorth - latitude) / (sourceNorth - sourceSouth)) * sourceHeight;
    const bufferY =
      ((sourcePixelY - sourceRowStart) / windowHeight) * bufferHeight - 0.5;

    for (let px = x0; px < x1; px += 1) {
      const longitude = longitudeForPixel(z, x, px + 0.5);
      if (
        longitude < intersectionWest ||
        longitude > intersectionEast ||
        longitude < REGION.west ||
        longitude > REGION.east
      ) {
        continue;
      }

      const sourcePixelX =
        ((longitude - sourceWest) / (sourceEast - sourceWest)) * sourceWidth;
      const bufferX =
        ((sourcePixelX - sourceColumnStart) / windowWidth) * bufferWidth - 0.5;

      const rawElevation = sampleBilinear(
        values,
        bufferWidth,
        bufferHeight,
        bufferX,
        bufferY,
        noData
      );

      // В FABDEM могут быть небольшие отрицательные значения ниже среднего
      // уровня моря. В этой карте береговая поверхность начинается с 0 м.
      const elevation = Number.isFinite(rawElevation)
        ? Math.max(0, rawElevation)
        : 0;

      heights[py * TILE_SIZE + px] = elevation;
    }
  }
}

function rasterizeWaterFeature(mask, rings, extent) {
  const allPoints = rings.flat();
  if (allPoints.length < 3) return;

  let minY = Infinity;
  let maxY = -Infinity;

  for (const point of allPoints) {
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }

  const firstRow = clamp(
    Math.floor((minY / extent) * MASK_SIZE),
    0,
    MASK_SIZE - 1
  );
  const lastRow = clamp(
    Math.ceil((maxY / extent) * MASK_SIZE),
    0,
    MASK_SIZE - 1
  );

  for (let row = firstRow; row <= lastRow; row += 1) {
    const scanY = ((row + 0.5) / MASK_SIZE) * extent;
    const intersections = [];

    for (const ring of rings) {
      if (ring.length < 3) continue;

      for (let index = 0; index < ring.length; index += 1) {
        const a = ring[index];
        const b = ring[(index + 1) % ring.length];

        const crossesScanline =
          (a.y <= scanY && b.y > scanY) ||
          (b.y <= scanY && a.y > scanY);

        if (!crossesScanline) continue;

        const ratio = (scanY - a.y) / (b.y - a.y);
        intersections.push(a.x + ratio * (b.x - a.x));
      }
    }

    intersections.sort((a, b) => a - b);

    // Правило чётности корректно обрабатывает внутренние кольца-острова
    // и отверстия в водных полигонах.
    for (let index = 0; index + 1 < intersections.length; index += 2) {
      const left = intersections[index];
      const right = intersections[index + 1];

      const firstColumn = clamp(
        Math.ceil((left / extent) * MASK_SIZE - 0.5),
        0,
        MASK_SIZE - 1
      );
      const lastColumn = clamp(
        Math.floor((right / extent) * MASK_SIZE - 0.5),
        0,
        MASK_SIZE - 1
      );

      for (let column = firstColumn; column <= lastColumn; column += 1) {
        mask[row * MASK_SIZE + column] = 1;
      }
    }
  }
}

async function getWaterMask(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (waterMasks.has(key)) {
    const cached = waterMasks.get(key);
    waterMasks.delete(key);
    waterMasks.set(key, cached);
    return cached;
  }

  const promise = (async () => {
    const url = WATER_TILE_URL
      .replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y));

    const bytes = new Uint8Array(await getCachedVectorResource(
      `${z}/${x}/${y}.pbf`,
      url
    ));
    const vectorTile = new VectorTile(new Pbf(bytes));
    const waterLayer = vectorTile.layers.water;
    const supersampled = new Uint8Array(MASK_SIZE * MASK_SIZE);

    if (waterLayer) {
      for (let index = 0; index < waterLayer.length; index += 1) {
        const feature = waterLayer.feature(index);
        if (feature.type !== 3) continue;

        const geometry = feature.loadGeometry();
        rasterizeWaterFeature(supersampled, geometry, waterLayer.extent || 4096);
      }
    }

    const mask = new Uint8Array(TILE_SIZE * TILE_SIZE);

    for (let py = 0; py < TILE_SIZE; py += 1) {
      for (let px = 0; px < TILE_SIZE; px += 1) {
        let waterSamples = 0;

        for (let sy = 0; sy < 2; sy += 1) {
          for (let sx = 0; sx < 2; sx += 1) {
            const highX = px * 2 + sx;
            const highY = py * 2 + sy;
            waterSamples += supersampled[highY * MASK_SIZE + highX];
          }
        }

        // Неопределённый береговой пиксель относится к воде при покрытии >= 50%.
        if (waterSamples >= 2) {
          mask[py * TILE_SIZE + px] = 1;
        }
      }
    }

    return mask;
  })();

  waterMasks.set(key, promise);
  trimLru(waterMasks, MAX_WATER_MASKS);

  try {
    return await promise;
  } catch (error) {
    waterMasks.delete(key);
    throw error;
  }
}

async function mapWithLimit(items, limit, callback) {
  const output = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      output[index] = await callback(items[index]);
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    () => worker()
  );
  await Promise.all(workers);
  return output;
}

async function generateDemTile(z, x, y) {
  const count = 2 ** z;
  if (z < 5 || z > MAX_ZOOM || x < 0 || y < 0 || x >= count || y >= count) {
    throw new Error('Запрошен тайл вне поддерживаемого диапазона масштаба.');
  }

  const west = longitudeForPixel(z, x, 0);
  const east = longitudeForPixel(z, x + 1, 0);
  const north = latitudeForPixel(z, y, 0);
  const south = latitudeForPixel(z, y + 1, 0);

  const tileBounds = { west, east, north, south };
  const heights = new Float32Array(TILE_SIZE * TILE_SIZE);

  const clippedWest = Math.max(west, REGION.west);
  const clippedEast = Math.min(east, REGION.east);
  const clippedNorth = Math.min(north, REGION.north);
  const clippedSouth = Math.max(south, REGION.south);

  if (
    clippedWest < clippedEast &&
    clippedSouth < clippedNorth
  ) {
    const firstLatitude = Math.max(
      Math.floor(clippedSouth),
      Math.floor(REGION.south)
    );
    const lastLatitude = Math.min(
      Math.ceil(clippedNorth) - 1,
      Math.ceil(REGION.north) - 1
    );
    const firstLongitude = Math.max(
      Math.floor(clippedWest),
      Math.floor(REGION.west)
    );
    const lastLongitude = Math.min(
      Math.ceil(clippedEast) - 1,
      Math.ceil(REGION.east) - 1
    );

    const cells = [];

    for (let lat = firstLatitude; lat <= lastLatitude; lat += 1) {
      for (let lon = firstLongitude; lon <= lastLongitude; lon += 1) {
        cells.push({ lat, lon });
      }
    }

    await mapWithLimit(
      cells,
      SOURCE_CONCURRENCY,
      ({ lat, lon }) =>
        readFabdemCellIntoTile(z, x, y, tileBounds, heights, lat, lon)
    );
  }

  let waterMask;
  let waterMaskComplete = true;
  try {
    waterMask = await getWaterMask(z, x, y);
  } catch (error) {
    // Keep terrain responsive, but never persist an unmasked fallback tile.
    // The next request retries the mask and can replace this temporary response.
    console.warn(`[Kamchatka water mask] ${z}/${x}/${y}: ${error?.message || error}`);
    waterMask = new Uint8Array(TILE_SIZE * TILE_SIZE);
    waterMaskComplete = false;
  }

  const png = new PNG({ width: TILE_SIZE, height: TILE_SIZE });

  for (let index = 0; index < heights.length; index += 1) {
    let elevation = waterMask[index] ? 0 : heights[index];
    if (!Number.isFinite(elevation) || elevation < 0) elevation = 0;

    // Terrarium RGB elevation encoding, metres with 1/256 m precision.
    let encoded = Math.round((elevation + 32768) * 256);
    encoded = clamp(encoded, 0, 0xFFFFFF);

    const pixel = index * 4;
    png.data[pixel] = (encoded >> 16) & 255;
    png.data[pixel + 1] = (encoded >> 8) & 255;
    png.data[pixel + 2] = encoded & 255;
    png.data[pixel + 3] = 255;
  }

  return {
    buffer: PNG.sync.write(png),
    cacheable: waterMaskComplete
  };
}

async function getCachedDemTile(z, x, y) {
  const relativePath = path.join(String(z), String(x), `${y}.png`);
  const filePath = path.join(cacheRoot, relativePath);
  const key = `${z}/${x}/${y}`;

  try {
    return await readFile(filePath);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }

  if (tileJobs.has(key)) return tileJobs.get(key);

  const job = generateDemTile(z, x, y)
    .then(async ({ buffer, cacheable }) => {
      if (cacheable) {
        await mkdir(path.dirname(filePath), { recursive: true });
        await writeFile(filePath, buffer);
      }
      return buffer;
    })
    .finally(() => {
      tileJobs.delete(key);
    });

  tileJobs.set(key, job);
  return job;
}

function sendJson(response, statusCode, payload) {
  response.statusCode = statusCode;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.setHeader('cache-control', 'no-store');
  response.end(JSON.stringify(payload));
}

function createMiddleware() {
  return async (request, response, next) => {
    const requestUrl = new URL(request.url || '/', 'http://localhost');

    if (requestUrl.pathname === '/api/health') {
      sendJson(response, 200, {
        ok: true,
        terrain: 'FABDEM v1.2',
        resolution: '1 arc-second, approximately 30 m',
        region: REGION,
        tileCache: cacheRoot,
        vectorCache: vectorCacheRoot
      });
      return;
    }

    const vectorTileMatch = requestUrl.pathname.match(
      /^\/api\/vector\/(\d+)\/(\d+)\/(\d+)\.pbf$/
    );
    const isTileJson = requestUrl.pathname === '/api/vector/metadata.json';

    if (vectorTileMatch || isTileJson) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        sendJson(response, 405, { error: 'Method not allowed' });
        return;
      }

      try {
        const relativePath = isTileJson
          ? 'metadata.json'
          : `${vectorTileMatch[1]}/${vectorTileMatch[2]}/${vectorTileMatch[3]}.pbf`;
        const remoteUrl = isTileJson
          ? OPENFREEMAP_TILEJSON_URL
          : `${OPENFREEMAP_TILE_URL}/${vectorTileMatch[1]}/${vectorTileMatch[2]}/${vectorTileMatch[3]}.pbf${requestUrl.search}`;
        const maxAge = isTileJson ? 60 * 60 * 1000 : VECTOR_CACHE_MAX_AGE_MS;
        let buffer = await getCachedVectorResource(relativePath, remoteUrl, maxAge);

        if (isTileJson) {
          const metadata = JSON.parse(buffer.toString('utf8'));
          const localOrigin = `http://${request.headers.host || '127.0.0.1'}`;
          if (Array.isArray(metadata.tiles)) {
            metadata.tiles = metadata.tiles.map((tileUrl) => {
              try {
                const parsed = new URL(tileUrl, OPENFREEMAP_TILEJSON_URL);
                if (
                  parsed.hostname === 'tiles.openfreemap.org' &&
                  parsed.pathname.startsWith('/planet/')
                ) {
                  const tilePath = parsed.pathname.slice('/planet/'.length);
                  return `${localOrigin}/api/vector/${tilePath}${parsed.search}`;
                }
              } catch {
              }
              return tileUrl;
            });
          }
          buffer = Buffer.from(JSON.stringify(metadata));
        }

        response.statusCode = 200;
        response.setHeader(
          'content-type',
          isTileJson ? 'application/json; charset=utf-8' : 'application/x-protobuf'
        );
        response.setHeader('content-length', buffer.length);
        response.setHeader(
          'cache-control',
          isTileJson ? 'public, max-age=3600' : 'public, max-age=2592000'
        );
        response.setHeader('x-kamchatka-cache', 'disk');
        response.end(request.method === 'HEAD' ? undefined : buffer);
      } catch (error) {
        console.error('[Kamchatka vector cache]', error);
        sendJson(response, 502, {
          error: 'Не удалось получить векторный тайл.',
          details: String(error?.message || error)
        });
      }
      return;
    }

    const match = requestUrl.pathname.match(
      /^\/api\/dem\/(\d+)\/(\d+)\/(\d+)\.png$/
    );

    if (!match) {
      next();
      return;
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendJson(response, 405, { error: 'Method not allowed' });
      return;
    }

    const [, zText, xText, yText] = match;
    const z = Number(zText);
    const x = Number(xText);
    const y = Number(yText);

    try {
      const buffer = await getCachedDemTile(z, x, y);
      response.statusCode = 200;
      response.setHeader('content-type', 'image/png');
      response.setHeader('content-length', buffer.length);
      response.setHeader('cache-control', 'public, max-age=31536000, immutable');
      response.setHeader('x-terrain-source', 'FABDEM-v1.2');
      response.end(request.method === 'HEAD' ? undefined : buffer);
    } catch (error) {
      console.error('[Kamchatka FABDEM]', error);
      sendJson(response, 502, {
        error: 'Не удалось подготовить тайл рельефа.',
        details: String(error?.message || error)
      });
    }
  };
}

export function fabdemServerPlugin() {
  const middleware = createMiddleware();

  return {
    name: 'kamchatka-fabdem-server',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    }
  };
}
