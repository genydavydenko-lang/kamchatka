import { addProtocol } from 'maplibre-gl';

const PROTOCOL = 'fabdem';
let registered = false;

export function registerFabdemProtocol() {
  if (registered) return;
  registered = true;

  addProtocol(PROTOCOL, async (request, abortController) => {
    const match = request.url.match(
      /^fabdem:\/\/tiles\/(\d+)\/(\d+)\/(\d+)\.png$/
    );

    if (!match) {
      throw new Error(`Некорректный адрес DEM-тайла: ${request.url}`);
    }

    const [, z, x, y] = match;
    const origin =
      typeof location !== 'undefined' && location.origin
        ? location.origin
        : 'http://127.0.0.1:5173';
    const url = new URL(`/api/dem/${z}/${x}/${y}.png`, origin);

    const response = await fetch(url, {
      signal: abortController?.signal,
      cache: 'force-cache'
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(
        `FABDEM tile ${z}/${x}/${y} failed: HTTP ${response.status}. ${body}`
      );
    }

    return {
      data: await response.arrayBuffer()
    };
  });
}
