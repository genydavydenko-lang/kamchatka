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

setWorkerUrl(maplibreWorker);

const TERRAIN_TILE_URL =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

const KAMCHATKA_BOUNDS = [
  [154.2, 50.3],
  [168.5, 64.8]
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
      'kamchatka-dem': {
        type: 'raster-dem',
        tiles: [TERRAIN_TILE_URL],
        tileSize: 256,
        minzoom: 0,
        maxzoom: 15,
        encoding: 'terrarium',
        attribution:
          'Elevation: Tilezen / Mapzen Terrain Tiles. Sources include ArcticDEM, SRTM, GMTED2010 and ETOPO1.'
      }
    },
    layers: [
      {
        id: 'deep-water-background',
        type: 'background',
        paint: {
          'background-color': '#0a1a20'
        }
      },
      {
        id: 'terrain-hillshade',
        type: 'hillshade',
        source: 'kamchatka-dem',
        paint: {
          'hillshade-illumination-direction': 315,
          'hillshade-illumination-anchor': 'viewport',
          'hillshade-exaggeration': 0.82,
          'hillshade-shadow-color': '#182b32',
          'hillshade-highlight-color': '#d5d0bf',
          'hillshade-accent-color': '#65746e'
        }
      }
    ]
  },
  center: [160.6, 57.4],
  zoom: 4.5,
  pitch: 54,
  bearing: -14,
  minZoom: 3,
  maxZoom: 15,
  maxPitch: 85,
  renderWorldCopies: false,
  antialias: true,
  attributionControl: false,
  fadeDuration: 150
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
      'Terrain: Tilezen / Mapzen · ArcticDEM · SRTM · GMTED2010 · ETOPO1'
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
      top: 112,
      right: 48,
      bottom: 60,
      left: 328
    },
    maxZoom: 4.85,
    pitch: 54,
    bearing: -14,
    duration
  });
}

map.once('load', () => {
  map.setTerrain({
    source: 'kamchatka-dem',
    exaggeration: Number(ui.exaggeration.value)
  });

  fitKamchatka(0);
  setStatus('РЕЛЬЕФ ЗАГРУЖАЕТСЯ', 'loading');
  ui.loadingText.textContent = 'ПОЛУЧЕНИЕ ТАЙЛОВ ВЫСОТ…';
});

map.on('idle', () => {
  if (!map.isStyleLoaded()) return;
  setStatus('3D DEM АКТИВЕН', 'ready');
  ui.loadingText.textContent = 'МОДЕЛЬ ВЫСОТ ГОТОВА';
  hideLoading();
});

map.on('error', (event) => {
  const message = event?.error?.message || 'Unknown map data error';
  console.error('[Kamchatka DEM]', message);

  if (event?.sourceId === 'kamchatka-dem') {
    setStatus('ОШИБКА ЗАГРУЗКИ DEM', 'error');
    ui.loadingText.textContent =
      'Не удалось получить тайлы высот. Проверь подключение к AWS Open Data.';
    ui.loading.classList.remove('is-hidden');
  }
});

ui.exaggeration.addEventListener('input', () => {
  const value = Number(ui.exaggeration.value);
  ui.exaggerationValue.value = `${value.toFixed(1)}×`;
  ui.exaggerationValue.textContent = `${value.toFixed(1)}×`;

  map.setTerrain({
    source: 'kamchatka-dem',
    exaggeration: value
  });
});

ui.reset.addEventListener('click', () => fitKamchatka(850));

ui.tilt.addEventListener('click', () => {
  const targetPitch = map.getPitch() > 40 ? 20 : 58;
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
  ui.loadingText.textContent = 'ОБНОВЛЕНИЕ РЕЛЬЕФА…';
});

map.on('moveend', () => {
  if (map.isSourceLoaded('kamchatka-dem')) {
    hideLoading();
  }
});

// Avoid leaving an endless loading state if a remote tile is slow.
window.setTimeout(() => {
  if (!map.isSourceLoaded('kamchatka-dem')) {
    ui.loadingText.textContent =
      'ТАЙЛЫ ЕЩЁ ЗАГРУЖАЮТСЯ. ПЕРВЫЙ ЗАПУСК МОЖЕТ ЗАНЯТЬ ВРЕМЯ.';
  }
}, 12000);
