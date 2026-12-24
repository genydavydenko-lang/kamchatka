# Desktop build and smoke-test notes

## Package contents

The portable ZIP contains:

- `Kamchatka.Desktop.exe` and the self-contained .NET 8 runtime files.
- `MicrosoftEdgeWebView2Setup.exe`, used only if the Evergreen WebView2 Runtime is missing.
- `runtime/node.exe`, the private Node.js runtime.
- `runtime/project/dist`, the production-built map interface.
- `runtime/project/node_modules`, the production server and tile-processing dependencies.
- `runtime/project/server`, the FABDEM and OpenFreeMap cache middleware.

## First launch

1. Extract the ZIP to a writable folder.
2. Run `Kamchatka.Desktop.exe` or `START-KAMCHATKA.bat`.
3. If WebView2 Runtime is missing, the bundled bootstrapper installs it.
4. The app starts the Vite preview server on loopback port 43127.
5. The desktop window opens the local map after `/api/health` responds.

## Persistent data

All mutable data lives under `%LOCALAPPDATA%\Kamchatka`, not inside the application folder.
This keeps the cache when the application ZIP is replaced.

- DEM: `data/cache/fabdem-dem/{z}/{x}/{y}.png`
- Vector tiles: `data/cache/openfreemap/{z}/{x}/{y}.pbf`
- TileJSON: `data/cache/openfreemap/metadata.json`
- WebView2 user profile and HTTP cache: `WebView2`
- Local server logs: `logs/desktop-server.log`

The app uses a stable local origin and reuses previously downloaded terrain and vector data.
New map areas still need an internet connection on first visit. Stale vector tiles are used as
a fallback when the network is unavailable.

## Smoke-test checklist

- [ ] App opens without a visible browser window.
- [ ] Local health endpoint responds on port 43127.
- [ ] Initial camera view renders terrain and vector features.
- [ ] DEM tile requests are written to the local cache.
- [ ] OpenFreeMap TileJSON and PBF requests are written to the local cache.
- [ ] Restarting the app reuses both caches.
- [ ] Last camera position, zoom, pitch, and bearing are restored.
- [ ] Closing the app stops its child Node.js server process.
