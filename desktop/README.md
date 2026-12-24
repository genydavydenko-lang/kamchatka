# Kamchatka Desktop

Windows x64 desktop shell for the Kamchatka 3D terrain application.

## Runtime layout

The Windows package contains the WPF desktop executable and a private runtime folder:

- `runtime/node.exe` - bundled Node.js runtime.
- `runtime/project/dist` - production-built map interface.
- `runtime/project/node_modules` - Vite and map/terrain dependencies.
- `runtime/project/server` - FABDEM tile middleware.
- `runtime/project/vite.config.js` - local-only preview server configuration.

The desktop application starts the local server on a free loopback port, waits for
`/api/health`, and opens the map inside Microsoft Edge WebView2. It does not open a
normal browser window.

## Persistent data

DEM cache and WebView2 profile are stored under:

`%LOCALAPPDATA%\Kamchatka`

The cache survives application updates and does not need write access to the install folder.

## Build

Run the `Build Kamchatka Desktop` GitHub Actions workflow on Windows. It publishes
a self-contained .NET 8 x64 application and packages the Node.js map runtime alongside it.

Microsoft Edge WebView2 Runtime is required. Most Windows 10/11 installations already
have it through Microsoft Edge.
