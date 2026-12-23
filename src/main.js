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
import { registerSeaLevelDemProtocol } from './terrain.js';

setWorkerUrl(maplibreWorker);
registerSeaLevelDemProtocol();

// Ограничиваем проект югом Камчатки: ПКГО и Елизовским районом.
// Это рабочая область просмотра, а не утверждение о точном кадастровом контуре.
const SOUTH_KAMCHATKA_BOUNDS = [
  [155.45, 51.35],
  [161.65, 55.45]
];

const MAP_LIMITS = [
  [154.65, 50.85],
  [162.35, 56.0]
];

const DEM_SOURCE = 'kamchatka-dem';
const WATER_SOURCE = 'openmaptiles';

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

const map = new Map({
  container: 'map',
  style: {
    version: 8,
    sources: {
      [DEM_SOURCE]: {
        type: 'raster-dem',
        tiles: [
          'sea-level-dem://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
        ],
        tileSize: 256,
        minzoom: 0,
        maxzoom: 15,
        encoding: 'terrarium',
        attribution: 'Elevation: Tilezen / Mapzen Terrain Tiles; underlying sources include SRTM, GMTED2010 and ETOPO1.'
      },
      [WATER_SOURCE]: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
        attribution: 'Water polygons: © OpenMapTiles, data from © OpenStreetMap contributors.'
      }
    },
    layers: [
      {
        id: 'ocean-background',
        type: 'background',
        paint: {
          'background-color': '#0a2e45'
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
            -100, '#16445d',
            0, '#245e70',
            1, '#718d60',
            100, '#8fa36a',
            300, '#b8b77c',
            650, '#c5a174',
            1100, '#a7836d',
            1700, '#8d7b70',
            2350, '#c8c7bf',
            3150, '#f3f0e7'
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
          'hillshade-exaggeration': 0.58,
          'hillshade-shadow-color': '#35483f',
          'hillshade-highlight-color': '#f0ead8',
          'hillshade-accent-color': '#657363'
        }
      },
      {
        id: 'water-surfaces',
        type: 'fill',
        source: WATER_SOURCE,
        'source-layer': 'water',
        filter: [
          'match',
          ['get', 'class'],
          ['ocean', 'lake', 'pond', 'river'],
          true,
          false
        ],
        paint: {
          'fill-color': [
            'match',
            ['get', 'class'],
            'ocean', '#103f5d',
            'lake', '#286a82',
            'pond', '#367d90',
            'river', '#367d90',
            '#286a82'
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
        filter: [
          'match',
          ['get', 'class'],
          ['ocean', 'lake', 'pond', 'river'],
          true,
          false
        ],
        paint: {
          'line-color': '#76aebc',
          'line-opacity': 0.48,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            5, 0.45,
            10, 1.15,
            14, 1.8
          ]
        }
      },
      {
        id: 'elizovsky-district-boundary',
        type: 'line',
        source: WATER_SOURCE,
        'source-layer': 'boundary',
        filter: ['==', ['id'], 1783592],
        paint: {
          'line-color': '#8dc9c0',
          'line-opacity': 0.9,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            5, 1.1,
            9, 2,
            13, 3
          ],
          'line-dasharray': [2.4, 1.6]
        }
      },
      {
        id: 'pkgo-boundary',
        type: 'line',
        source: WATER_SOURCE,
        'source-layer': 'boundary',
        filter: ['==', ['id'], 4139922],
        paint: {
          'line-color': '#f0d99c',
          'line-opacity': 0.95,
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            5, 1.3,
            9, 2.4,
            13, 3.4
          ]
        }
      }
    ]
  },
  center: [158.72, 53.2],
  zoom: 6.2,
  pitch: 59,
  bearing: -14,
  minZoom: 5.3,
  maxZoom: 14.5,
  maxPitch: 82,
  maxBounds: MAP_LIMITS,
  renderWorldCopies: false,
  antialias: true,
  attributionControl: false,
  fadeDuration: 120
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
      'Terrain: Tilezen / Mapzen · Water: OpenMapTiles · © OpenStreetMap contributors'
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

function fitSouthernKamchatka(duration = 900) {
  map.fitBounds(SOUTH_KAMCHATKA_BOUNDS, {
    padding: {
      top: 112,
      right: 48,
      bottom: 60,
      left: 328
    },
    maxZoom: 7.25,
    pitch: 59,
    bearing: -14,
    duration
  });
}

map.once('load', () => {
  map.setTerrain({
    source: DEM_SOURCE,
    exaggeration: Number(ui.exaggeration.value)
  });

  fitSouthernKamchatka(0);
  setStatus('ЗАГРУЗКА РЕЛЬЕФА И ВОДЫ', 'loading');
  ui.loadingText.textContent = 'ПОЛУЧЕНИЕ DEM И ГИДРОГРАФИИ…';
});

map.on('idle', () => {
  if (!map.isStyleLoaded()) return;
  setStatus('3D РЕЛЬЕФ АКТИВЕН', 'ready');
  ui.loadingText.textContent = 'РЕЛЬЕФ И ВОДА ЗАГРУЖЕНЫ';
  hideLoading();
});

map.on('error', (event) => {
  const message = event?.error?.message || 'Unknown map data error';
  console.error('[Kamchatka map]', message);

  if (event?.sourceId === DEM_SOURCE) {
    setStatus('ОШИБКА DEM', 'error');
    ui.loadingText.textContent =
      'Не удалось получить тайлы высот. Проверь подключение к AWS Open Data.';
    ui.loading.classList.remove('is-hidden');
  } else if (event?.sourceId === WATER_SOURCE) {
    console.warn('[Kamchatka water]', message);
    setStatus('РЕЛЬЕФ ЗАГРУЖЕН / ВОДА НЕДОСТУПНА', 'loading');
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

ui.reset.addEventListener('click', () => fitSouthernKamchatka(850));

ui.tilt.addEventListener('click', () => {
  const targetPitch = map.getPitch() > 40 ? 24 : 62;
  map.easeTo({
    pitch: targetPitch,
    duration: 650
  });
});

ui.north.addEventListener('click', () => {
  map.easeTo({
    bearing: 0,
    duration: 500
  });
});

map.on('mousemove', (event) => {
  const { lng, lat } = event.lngLat;
  ui.coordinate.textContent =
    `${Math.abs(lat).toFixed(3)}° ${lat >= 0 ? 'N' : 'S'}   ${Math.abs(lng).toFixed(3)}° ${lng >= 0 ? 'E' : 'W'}`;
});

map.on('movestart', () => {
  ui.loading.classList.remove('is-hidden');
  ui.loadingText.textContent = 'ОБНОВЛЕНИЕ ТАЙЛОВ РЕЛЬЕФА…';
});

map.on('moveend', () => {
  if (map.isSourceLoaded(DEM_SOURCE)) {
    hideLoading();
  }
});

window.setTimeout(() => {
  if (!map.isSourceLoaded(DEM_SOURCE)) {
    ui.loadingText.textContent =
      'ТАЙЛЫ ЕЩЁ ЗАГРУЖАЮТСЯ. ПЕРВЫЙ ЗАПУСК МОЖЕТ ЗАНЯТЬ ВРЕМЯ.';
  }
}, 12000);
