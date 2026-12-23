import { addProtocol } from 'maplibre-gl';

const PROTOCOL = 'sea-level-dem';
const ORIGINAL_TERRAIN_HOST = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';

let protocolRegistered = false;

/**
 * Terrarium stores elevation as:
 * elevation = R * 256 + G + B / 256 - 32768
 *
 * Negative elevations are replaced with 0 m before MapLibre builds the
 * terrain mesh. This removes ETOPO1 ocean-floor relief from the 3D surface:
 * the sea becomes a flat plane at mean sea level instead of a second
 * mountain range under the water.
 */
export function registerSeaLevelDemProtocol() {
  if (protocolRegistered) return;
  protocolRegistered = true;

  addProtocol(PROTOCOL, async (request, abortController) => {
    const sourceUrl = request.url.replace(
      new RegExp(`^${PROTOCOL}://`),
      'https://'
    );

    const response = await fetch(sourceUrl, {
      mode: 'cors',
      signal: abortController.signal
    });

    if (!response.ok) {
      throw new Error(
        `DEM request failed (${response.status}): ${sourceUrl}`
      );
    }

    const imageBitmap = await createImageBitmap(await response.blob());

    let canvas;
    if (typeof OffscreenCanvas !== 'undefined') {
      canvas = new OffscreenCanvas(imageBitmap.width, imageBitmap.height);
    } else if (typeof document !== 'undefined') {
      canvas = document.createElement('canvas');
      canvas.width = imageBitmap.width;
      canvas.height = imageBitmap.height;
    } else {
      imageBitmap.close?.();
      throw new Error('This browser does not support canvas DEM processing.');
    }

    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) {
      imageBitmap.close?.();
      throw new Error('Could not create a 2D context for DEM processing.');
    }

    context.drawImage(imageBitmap, 0, 0);
    imageBitmap.close?.();

    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = image.data;

    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index + 3] === 0) continue;

      const elevation =
        pixels[index] * 256 +
        pixels[index + 1] +
        pixels[index + 2] / 256 -
        32768;

      if (elevation < 0) {
        // Terrarium value for 0 m: R=128, G=0, B=0.
        pixels[index] = 128;
        pixels[index + 1] = 0;
        pixels[index + 2] = 0;
      }
    }

    context.putImageData(image, 0, 0);

    let outputBlob;
    if (typeof canvas.convertToBlob === 'function') {
      outputBlob = await canvas.convertToBlob({ type: 'image/png' });
    } else {
      outputBlob = await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Could not encode the processed DEM tile.'));
        }, 'image/png');
      });
    }

    return {
      data: await outputBlob.arrayBuffer()
    };
  });
}
