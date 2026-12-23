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

setWorkerUrl(maplibreWorker);
registerFabdemProtocol();

const DEM_SOURCE = 'kamchatka-dtm';
const WATER_SOURCE = 'openfreemap-water';

// Область включает южную и центральную Камчатку: от южной оконечности
// через ПКГО, Елизово, Мильково и Усть-Камчатск до района Хайрюзово.
const KAMCHATKA_BOUNDS = [
  [154.2, 50.2],
  [164.5, 59.0]
];

const MAP_LIMITS = [
  [153.9, 49.9],
  [164.8, 59.3]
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
        url: 'https://tiles.openfreemap.org/planet',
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
      }
    ]
  },
  center: [159.2, 54.8],
  zoom: 5.9,
  pitch: 55,
  bearing: -12,
  minZoom: 5.35,
  maxZoom: 14,
  maxPitch: 80,
  maxBounds: MAP_LIMITS,
  renderWorldCopies: false,
  antialias: false,
  attributionControl: false,
  fadeDuration: 80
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
