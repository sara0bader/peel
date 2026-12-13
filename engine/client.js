;(() => {
  'use strict';
  __INFERENCE__

  // Everything needed for an inference session is stored in this file.
  const runtime = __ORT__;
  const binary = __WASM__;
  const weights = __MODEL__;

  async function unpack(base64) {
    const bytes = typeof Uint8Array.fromBase64 === 'function'
      ? Uint8Array.fromBase64(base64)
      : Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function scriptURL(code) {
    return URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  }

  // A classic worker can also start from a local document with an opaque origin.
  async function workerSession(ortSource) {
    const url = scriptURL(`
      ${scriptURL.toString()}
      ${createSession.toString()}
      ${unpack.toString()}
      let session;
      self.onmessage = async ({ data }) => {
        try {
          if (data.binary) {
            const url = scriptURL(data.ortSource);
            try {
              const { default: ort } = await import(url);
              session = await createSession(ort, await unpack(data.binary), await unpack(data.weights));
            } finally {
              URL.revokeObjectURL(url);
            }
            self.postMessage(true);
          } else {
            const alpha = await session(data);
            self.postMessage(alpha, [alpha.buffer]);
          }
        } catch (error) {
          self.postMessage({ error: error.message || String(error) });
        }
      };
    `);
    let worker;
    try {
      worker = new Worker(url, { name: 'Product cutout' });
      const run = (data, buffers = []) => new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data);
        worker.onerror = event => reject(new Error(event.message || 'Image processing worker failed'));
        worker.postMessage(data, buffers);
      });
      await run({ ortSource, binary, weights });
      return async data => {
        try {
          return await run(data, [data.thumb.buffer, data.photo.buffer]);
        } catch (error) {
          worker.terminate();
          ready = undefined;
          throw error;
        }
      };
    } catch (error) {
      worker?.terminate();
      throw error;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function initialize() {
    const ortSource = new TextDecoder().decode(await unpack(runtime));
    if (typeof Worker === 'function') {
      try {
        return await workerSession(ortSource);
      } catch (error) {
        console.warn('Worker unavailable. Using the main thread.', error);
      }
    }
    const url = scriptURL(ortSource);
    try {
      const { default: ort } = await import(url);
      return await createSession(ort, await unpack(binary), await unpack(weights));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  let ready;
  async function segment(canvas) {
    const run = await (ready ??= initialize().catch(error => {
      ready = undefined;
      throw error;
    }));
    const { width, height } = canvas;
    const size = 320;
    const reduced = document.createElement('canvas');
    reduced.width = reduced.height = size;
    const ctx = reduced.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, size, size);
    const thumb = ctx.getImageData(0, 0, size, size).data;
    const photo = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    return run({ width, height, size, thumb, photo });
  }

  // Serialize images to bound peak memory when the caller uses Promise.all.
  let queue = Promise.resolve();
  window.segmentItem = canvas => {
    const result = queue.then(() => segment(canvas));
    queue = result.catch(() => {});
    return result;
  };
})();
