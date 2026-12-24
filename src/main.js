import {
  Map,
  NavigationControl,
  ScaleControl,
  AttributionControl,
  setWorkerUrl
} from 'maplibre-gl';
import maplibreWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { registerFabdemProtocol } from './terrain.js';
import { installUrbanMeshes } from './urban-meshes.js';

setWorkerUrl(maplibreWorker);
registerFabdemProtocol();

const DEM_SOURCE = 'kamchatka-dtm';
const WATER_SOURCE = 'openfreemap-water';

// Область включает южную и центральную Камчатку: от южной оконечности
// через ПКГО, Елизово, Мильково и Усть-Камчатск до района Хайрюзово.
const KAMCHATKA_BOUNDS = [
  [154.2, 50.2],
  [164.5, 62.0]
];

const MAP_LIMITS = [
  [153.9, 49.9],
  [164.8, 62.3]
];

const ui = {
  status: document.querySelector('#system-status'),
  statusText: document.querySelector('#status-text'),
  loading: document.querySelector('#loading-indicator'),
  loadingText: document.querySelector('#loading-text'),
  coordinate: document.querySelector('#coordinate-readout'),
  exaggeration: document.querySelector('#exaggeration'),
  exaggerationValue: document.querySelector('#exaggeration-value'),
  reset: document.querySelector('#reset-button'),
  tilt: document.querySelector('#tilt-button'),
  north: document.querySelector('#north-button')
};

const VIEW_STORAGE_KEY = 'kamchatka-desktop-view-v1';

function loadSavedView() {
  try {
    const saved = JSON.parse(localStorage.getItem(VIEW_STORAGE_KEY) || 'null');
    if (
      saved &&
      Array.isArray(saved.center) &&
      saved.center.length === 2 &&
      saved.center.every(Number.isFinite) &&
      Number.isFinite(saved.zoom)
    ) {
      return saved;
    }
  } catch {
  }
  return null;
}

const savedView = loadSavedView();

const map = new Map({
  container: 'map',
  style: {
    version: 8,
    sources: {
      [DEM_SOURCE]: {
        type: 'raster-dem',
        tiles: ['fabdem://tiles/{z}/{x}/{y}.png'],
        tileSize: 256,
        minzoom: 5,
        maxzoom: 14,
        encoding: 'terrarium',
        attribution:
          'Elevation: FABDEM v1.2, University of Bristol / Fondazione LINKS. © Copernicus DEM.'
      },
      [WATER_SOURCE]: {
        type: 'vector',
        url: `${location.origin}/api/vector/metadata.json`,
        attribution:
          'Water geometry: © OpenMapTiles, © OpenStreetMap contributors.'
      }
    },
    layers: [
      {
        id: 'ocean-background',
        type: 'background',
        paint: {
          'background-color': '#0b3042'
        }
      },
      {
        id: 'terrain-color-relief',
        type: 'color-relief',
        source: DEM_SOURCE,
        paint: {
          'color-relief-color': [
            'interpolate',
            ['linear'],
            ['elevation'],
            0, '#66815a',
            50, '#839868',
            150, '#a7aa75',
            350, '#c2a277',
            700, '#b88a6e',
            1200, '#9e7d70',
            1800, '#8a8078',
            2400, '#c5c6bf',
            3200, '#f2f0e9'
          ],
          'color-relief-opacity': 1
        }
      },
      {
        id: 'terrain-hillshade',
        type: 'hillshade',
        source: DEM_SOURCE,
        paint: {
          'hillshade-method': 'multidirectional',
          'hillshade-illumination-direction': [225, 270, 315, 0],
          'hillshade-illumination-altitude': [35, 40, 45, 35],
          'hillshade-exaggeration': 0.38,
          'hillshade-shadow-color': '#435347',
          'hillshade-highlight-color': '#e8e4d7',
          'hillshade-accent-color': '#687564'
        }
      },
      {
        id: 'water-surfaces',
        type: 'fill',
        source: WATER_SOURCE,
        'source-layer': 'water',
        paint: {
          'fill-color': [
            'match',
            ['get', 'class'],
            'ocean', '#103f5a',
            'lake', '#286a82',
            'pond', '#367d90',
            'river', '#367d90',
            'reservoir', '#286a82',
            'dock', '#244f64',
            '#1a536d'
          ],
          'fill-opacity': 1,
          'fill-antialias': true
        }
      },
      {
        id: 'water-edges',
        type: 'line',
        source: WATER_SOURCE,
        'source-layer': 'water',
        paint: {
          'line-color': '#78aebc',
          'line-opacity': 0.35,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            5, 0.35,
            9, 0.8,
            13, 1.35
          ]
        }
      },
      {
        id: 'shore-infrastructure-lod',
        type: 'line',
        source: WATER_SOURCE,
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['pier', 'breakwater', 'groyne', 'quay']]],
        minzoom: 7,
        maxzoom: 11,
        layout: {
          'line-cap': 'round',
          'line-join': 'round'
        },
        paint: {
          'line-color': [
            'match', ['get', 'class'],
            'pier', '#b9b19e',
            'breakwater', '#87938f',
            'quay', '#a8a99f',
            '#929b91'
          ],
          'line-opacity': 0.95,
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            7, 0.65,
            9, 1.25,
            10.99, 2.4
          ]
        }
      },
      {
        id: 'shore-structures-casing',
        type: 'line',
        source: WATER_SOURCE,
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['pier', 'breakwater', 'groyne', 'quay']]],
        minzoom: 11,
        layout: {
          'line-cap': 'square',
          'line-join': 'round'
        },
        paint: {
          'line-color': '#263b3b',
          'line-opacity': 0.98,
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            11, ['match', ['get', 'class'], 'pier', 1.8, 'breakwater', 2.4, 'quay', 2.2, 1.5],
            15, ['match', ['get', 'class'], 'pier', 5.5, 'breakwater', 7.0, 'quay', 6.0, 4.0],
            18, ['match', ['get', 'class'], 'pier', 10, 'breakwater', 12, 'quay', 11, 7]
          ]
        }
      },
      {
        id: 'shore-structures-deck',
        type: 'line',
        source: WATER_SOURCE,
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['pier', 'breakwater', 'groyne', 'quay']]],
        minzoom: 11,
        layout: {
          'line-cap': 'square',
          'line-join': 'round'
        },
        paint: {
          'line-color': [
            'match', ['get', 'class'],
            'pier', '#c4b99e',
            'breakwater', '#8d9995',
            'quay', '#b6b5a7',
            '#9caa9f'
          ],
          'line-opacity': 1,
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            11, ['match', ['get', 'class'], 'pier', 1.0, 'breakwater', 1.4, 'quay', 1.2, 0.9],
            15, ['match', ['get', 'class'], 'pier', 3.2, 'breakwater', 4.2, 'quay', 3.8, 2.6],
            18, ['match', ['get', 'class'], 'pier', 6.5, 'breakwater', 8, 'quay', 7.2, 5]
          ]
        }
      },
      {
        id: 'pier-deck-extrusion',
        type: 'fill-extrusion',
        source: WATER_SOURCE,
        'source-layer': 'transportation',
        filter: ['==', ['get', 'class'], 'pier'],
        minzoom: 13,
        paint: {
          'fill-extrusion-color': '#b9b29f',
          'fill-extrusion-height': 1.6,
          'fill-extrusion-base': 0.35,
          'fill-extrusion-opacity': 1,
          'fill-extrusion-vertical-gradient': true
        }
      },
      {
        id: 'wetland-biome',
        type: 'fill',
        source: WATER_SOURCE,
        'source-layer': 'landcover',
        filter: ['==', ['get', 'class'], 'wetland'],
        minzoom: 9,
        paint: {
          'fill-color': [
            'match', ['get', 'subclass'],
            'swamp', '#526d55',
            'marsh', '#71856a',
            'bog', '#6e7860',
            'fen', '#84906d',
            'reedbed', '#87916a',
            'saltmarsh', '#7b8d78',
            '#71816c'
          ],
          'fill-opacity': 0.78,
          'fill-outline-color': '#9aa17d'
        }
      },
      {
        id: 'coast-beach-edge',
        type: 'line',
        source: WATER_SOURCE,
        'source-layer': 'landcover',
        filter: ['==', ['get', 'subclass'], 'beach'],
        minzoom: 11,
        paint: {
          'line-color': '#e0cfaa',
          'line-opacity': 0.9,
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            11, 0.5, 15, 1.4, 18, 2.2
          ]
        }
      },
      {
        id: 'coast-beaches',
        type: 'fill',
        source: WATER_SOURCE,
        'source-layer': 'landcover',
        filter: ['==', ['get', 'subclass'], 'beach'],
        minzoom: 10,
        paint: {
          'fill-color': '#c9b88c',
          'fill-opacity': 0.9
        }
      },
      {
        id: 'road-casing',
        type: 'line',
        source: WATER_SOURCE,
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'track', 'ferry']]],
        minzoom: 5,
        layout: {
          'line-cap': 'round',
          'line-join': 'round'
        },
        paint: {
          'line-color': '#51483d',
          'line-opacity': 0.88,
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            5, 0.45, 9, 1.2, 13, 2.8, 18, 6.2
          ]
        }
      },
      {
        id: 'roads-main',
        type: 'line',
        source: WATER_SOURCE,
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary']]],
        minzoom: 5,
        layout: {
          'line-cap': 'round',
          'line-join': 'round'
        },
        paint: {
          'line-color': [
            'case',
            ['match',
              ['coalesce', ['get', 'name:ru'], ['get', 'name'], ['get', 'name:en'], ''],
              ['literal', ['Ленинская', 'ул. Ленинская', 'улица Ленинская', 'Советская', 'ул. Советская', 'улица Советская', 'Leninskaya', 'Sovetskaya']],
              true,
              false
            ],
            '#3a403d',
            ['==', ['get', 'surface'], 'unpaved'], '#8c795f',
            ['match', ['get', 'class'],
              'motorway', '#252b2a',
              'trunk', '#303735',
              'primary', '#3a403d',
              'secondary', '#555a54',
              'tertiary', '#696d63',
              '#77786c'
            ]
          ],
          'line-opacity': 0.98,
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            5, ['match', ['get', 'class'], 'motorway', 0.55, 'trunk', 0.48, 'primary', 0.4, 'secondary', 0.3, 0.25],
            9, ['match', ['get', 'class'], 'motorway', 1.8, 'trunk', 1.6, 'primary', 1.4, 'secondary', 1.15, 0.9],
            13, ['match', ['get', 'class'], 'motorway', 4.8, 'trunk', 4.2, 'primary', 3.6, 'secondary', 3.0, 2.5],
            18, ['match', ['get', 'class'], 'motorway', 9.5, 'trunk', 8.5, 'primary', 7.2, 'secondary', 6.0, 5.0]
          ]
        }
      },
      {
        id: 'roads-local',
        type: 'line',
        source: WATER_SOURCE,
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'track']]],
        minzoom: 9,
        layout: {
          'line-cap': 'round',
          'line-join': 'round'
        },
        paint: {
          'line-color': [
            'case',
            ['match',
              ['coalesce', ['get', 'name:ru'], ['get', 'name'], ['get', 'name:en'], ''],
              ['literal', ['Ленинская', 'ул. Ленинская', 'улица Ленинская', 'Советская', 'ул. Советская', 'улица Советская', 'Leninskaya', 'Sovetskaya']],
              true,
              false
            ],
            '#3a403d',
            ['==', ['get', 'surface'], 'unpaved'], '#a58a67',
            ['match', ['get', 'class'],
              'track', [
                'case',
                ['==', ['get', 'surface'], 'paved'], '#626a63',
                '#9a876a'
              ],
              'service', '#686d66',
              '#5e655f'
            ]
          ],
          'line-opacity': 0.92,
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            9, ['match', ['get', 'class'], 'minor', 0.85, 'service', 0.55, 'track', 0.45, 0.35],
            13, ['match', ['get', 'class'], 'minor', 2.1, 'service', 1.45, 'track', 1.2, 0.85],
            18, ['match', ['get', 'class'], 'minor', 4.4, 'service', 3.0, 'track', 2.6, 1.8]
          ]
        }
      },
      {
        id: 'pedestrian-access',
        type: 'line',
        source: WATER_SOURCE,
        'source-layer': 'transportation',
        filter: [
          'all',
          ['==', ['get', 'class'], 'path'],
          ['in', ['get', 'subclass'], ['literal', ['footway', 'path', 'pedestrian', 'cycleway', 'steps', 'bridleway', 'corridor', 'platform']]]
        ],
        minzoom: 8,
        layout: {
          'line-cap': 'round',
          'line-join': 'round'
        },
        paint: {
          'line-color': [
            'match', ['get', 'subclass'],
            'pedestrian', '#b6ad98',
            'platform', '#a8a393',
            'steps', '#c4b79d',
            '#98968a'
          ],
          'line-opacity': 0.96,
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            8, 0.45,
            11, 0.9,
            14, 1.8,
            18, 3.4
          ]
        }
      },
      {
        id: 'waterways',
        type: 'line',
        source: WATER_SOURCE,
        'source-layer': 'waterway',
        minzoom: 8,
        layout: {
          'line-cap': 'round',
          'line-join': 'round'
        },
        paint: {
          'line-color': '#4a91a5',
          'line-opacity': 0.8,
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            8, 0.5, 12, 1.3, 18, 3.0
          ]
        }
      },
      {
        id: 'harbor-markers',
        type: 'circle',
        source: WATER_SOURCE,
        'source-layer': 'poi',
        filter: ['==', ['get', 'class'], 'harbor'],
        minzoom: 11,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2, 16, 5],
          'circle-color': '#e0b879',
          'circle-stroke-color': '#3b4a47',
          'circle-stroke-width': 1,
          'circle-opacity': 0.95
        }
      },
      {
        id: 'port-landuse',
        type: 'fill',
        source: WATER_SOURCE,
        'source-layer': 'landuse',
        filter: ['in', ['get', 'class'], ['literal', ['industrial', 'commercial']]],
        minzoom: 11,
        paint: {
          'fill-color': '#9b8970',
          'fill-opacity': 0.24,
          'fill-outline-color': '#bca17d'
        }
      },
      {
        id: 'building-mass-lod',
        type: 'fill-extrusion',
        source: WATER_SOURCE,
        'source-layer': 'building',
        minzoom: 12.5,
        maxzoom: 14,
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': '#a49d8d',
          'fill-extrusion-height': [
            'case',
            [
              'all',
              ['has', 'render_height'],
              ['!=', ['to-number', ['get', 'render_height']], 5]
            ],
            ['to-number', ['get', 'render_height']],
            3.0
          ],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.72,
          'fill-extrusion-vertical-gradient': true
        }
      },
      {
        id: 'building-footprints',
        type: 'fill-extrusion',
        source: WATER_SOURCE,
        'source-layer': 'building',
        minzoom: 14,
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': [
            'case',
            ['has', 'colour'], ['get', 'colour'],
            '#b9b09b'
          ],
          'fill-extrusion-height': [
            'case',
            [
              'all',
              ['has', 'render_height'],
              ['!=', ['to-number', ['get', 'render_height']], 5]
            ],
            ['to-number', ['get', 'render_height']],
            3.0
          ],
          'fill-extrusion-base': [
            'case',
            ['has', 'render_min_height'], ['to-number', ['get', 'render_min_height']],
            0
          ],
          'fill-extrusion-opacity': 0.88,
          'fill-extrusion-vertical-gradient': true
        }
      },
    ]
  },
  center: savedView?.center || [159.2, 54.8],
  zoom: savedView?.zoom ?? 5.9,
  pitch: savedView?.pitch ?? 55,
  bearing: savedView?.bearing ?? -12,
  minZoom: 5.35,
  maxZoom: 18,
  maxPitch: 80,
  maxBounds: MAP_LIMITS,
  renderWorldCopies: false,
  antialias: false,
  transformRequest: (url) => {
    try {
      const parsed = new URL(url);
      if (
        parsed.hostname === 'tiles.openfreemap.org' &&
        parsed.pathname.startsWith('/planet/')
      ) {
        const tilePath = parsed.pathname.slice('/planet/'.length);
        return {
          url: `${location.origin}/api/vector/${tilePath}${parsed.search}`
        };
      }
    } catch {
    }
    return { url };
  },
  attributionControl: false,
  fadeDuration: 80
});

let viewSaveTimer = null;
map.on('moveend', () => {
  if (viewSaveTimer) clearTimeout(viewSaveTimer);
  viewSaveTimer = setTimeout(() => {
    const center = map.getCenter();
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify({
        center: [center.lng, center.lat],
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing()
      }));
    } catch {
    }
  }, 180);
});

map.addControl(
  new NavigationControl({
    showCompass: true,
    showZoom: true,
    visualizePitch: true
  }),
  'bottom-right'
);

map.addControl(
  new ScaleControl({
    maxWidth: 150,
    unit: 'metric'
  }),
  'bottom-left'
);

map.addControl(
  new AttributionControl({
    compact: true,
    customAttribution:
      'FABDEM v1.2 · © Copernicus DEM · Water: OpenMapTiles / OpenStreetMap'
  }),
  'bottom-right'
);

function setStatus(label, state = 'loading') {
  ui.statusText.textContent = label;
  ui.status.dataset.state = state;
}

function hideLoading() {
  ui.loading.classList.add('is-hidden');
}

function fitKamchatka(duration = 900) {
  map.fitBounds(KAMCHATKA_BOUNDS, {
    padding: {
      top: 108,
      right: 42,
      bottom: 58,
      left: 320
    },
    maxZoom: 6.05,
    pitch: 55,
    bearing: -12,
    duration
  });
}

map.once('load', () => {
  map.setTerrain({
    source: DEM_SOURCE,
    exaggeration: Number(ui.exaggeration.value)
  });

  installUrbanMeshes(map, WATER_SOURCE);
  fitKamchatka(0);
  setStatus('ЗАГРУЗКА МОДЕЛИ ГОЛОЙ ЗЕМЛИ', 'loading');
  ui.loadingText.textContent = 'ЗАГРУЗКА FABDEM И ВОДНОЙ МАСКИ…';
});

map.on('idle', () => {
  if (!map.isStyleLoaded()) return;
  setStatus('FABDEM / DTM АКТИВЕН', 'ready');
  ui.loadingText.textContent = 'РЕЛЬЕФ ГОТОВ';
  hideLoading();
});

map.on('error', (event) => {
  const message = event?.error?.message || 'Unknown map data error';
  console.error('[Kamchatka DTM]', message);

  if (event?.sourceId === DEM_SOURCE) {
    setStatus('ОШИБКА ЗАГРУЗКИ DTM', 'error');
    ui.loadingText.textContent =
      'Не удалось подготовить рельеф. Проверь интернет и доступ к FABDEM.';
    ui.loading.classList.remove('is-hidden');
  } else if (event?.sourceId === WATER_SOURCE) {
    console.warn('[Kamchatka water]', message);
    setStatus('DTM ЗАГРУЖЕН / ВОДНЫЙ СЛОЙ НЕДОСТУПЕН', 'loading');
  }
});

ui.exaggeration.addEventListener('input', () => {
  const value = Number(ui.exaggeration.value);
  const label = `${value.toFixed(1)}×`;
  ui.exaggerationValue.value = label;
  ui.exaggerationValue.textContent = label;

  map.setTerrain({
    source: DEM_SOURCE,
    exaggeration: value
  });
});

ui.reset.addEventListener('click', () => fitKamchatka(850));

ui.tilt.addEventListener('click', () => {
  const targetPitch = map.getPitch() > 40 ? 22 : 58;
  map.easeTo({ pitch: targetPitch, duration: 600 });
});

ui.north.addEventListener('click', () => {
  map.easeTo({ bearing: 0, duration: 500 });
});

map.on('mousemove', (event) => {
  const { lng, lat } = event.lngLat;
  ui.coordinate.textContent =
    `${Math.abs(lat).toFixed(3)}° ${lat >= 0 ? 'N' : 'S'}   ${Math.abs(lng).toFixed(3)}° ${lng >= 0 ? 'E' : 'W'}`;
});

map.on('movestart', () => {
  ui.loading.classList.remove('is-hidden');
  ui.loadingText.textContent = 'ЗАГРУЗКА ТАЙЛОВ РЕЛЬЕФА…';
});

map.on('moveend', () => {
  if (map.isSourceLoaded(DEM_SOURCE)) hideLoading();
});

window.setTimeout(() => {
  if (!map.isSourceLoaded(DEM_SOURCE)) {
    ui.loadingText.textContent =
      'ПЕРВЫЕ ТАЙЛЫ ЗАГРУЖАЮТСЯ. ПОСЛЕ ЭТОГО ОНИ БУДУТ БРАТЬСЯ ИЗ КЭША.';
  }
}, 12000);
