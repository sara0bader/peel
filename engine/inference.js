async function createSession(ort, wasmBinary, weights) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = wasmBinary;
  ort.env.logLevel = 'error';
  const session = await ort.InferenceSession.create(weights, { executionProviders: ['wasm'] });
  const input = session.inputNames[0];
  const output = session.outputNames[0];

  function normalize(thumb, count) {
    const channels = new Float32Array(count * 3);
    let scale = 1;
    for (let i = 0; i < thumb.length; i += 4) {
      scale = Math.max(scale, thumb[i], thumb[i + 1], thumb[i + 2]);
    }
    for (let i = 0; i < count; i++) {
      channels[i] = (thumb[4 * i] / scale - 0.485) / 0.229;
      channels[i + count] = (thumb[4 * i + 1] / scale - 0.456) / 0.224;
      channels[i + 2 * count] = (thumb[4 * i + 2] / scale - 0.406) / 0.225;
    }
    return channels;
  }

  // Color guided upsampling. Fit alpha = a·RGB + b in each small window
  // on the thumbnail so the full-resolution image can supply edge detail.
  function guidedCoefficients(rgb, mask, size) {
    const coefficients = new Float32Array(mask.length * 4);
    for (let y = 0; y < size; y++) {
      const top = Math.max(y - 2, 0), bottom = Math.min(y + 2, size - 1);
      for (let x = 0; x < size; x++) {
        const left = Math.max(x - 2, 0), right = Math.min(x + 2, size - 1);
        let r = 0, g = 0, b = 0, a = 0;
        let rr = 0, rg = 0, rb = 0, gg = 0, gb = 0, bb = 0;
        let ra = 0, ga = 0, ba = 0;
        for (let row = top; row <= bottom; row++) {
          const end = row * size + right;
          for (let i = row * size + left; i <= end; i++) {
            const red = rgb[4 * i], green = rgb[4 * i + 1], blue = rgb[4 * i + 2];
            const alpha = mask[i];
            r += red; g += green; b += blue; a += alpha;
            rr += red * red; rg += red * green; rb += red * blue;
            gg += green * green; gb += green * blue; bb += blue * blue;
            ra += red * alpha; ga += green * alpha; ba += blue * alpha;
          }
        }
        const n = (bottom - top + 1) * (right - left + 1);
        r /= n; g /= n; b /= n; a /= n;
        // Stabilize the inverse covariance on even-colored material.
        const epsilon = 14 * 14;
        rr = rr / n - r * r + epsilon; gg = gg / n - g * g + epsilon;
        bb = bb / n - b * b + epsilon;
        rg = rg / n - r * g; rb = rb / n - r * b; gb = gb / n - g * b;
        ra = ra / n - r * a; ga = ga / n - g * a; ba = ba / n - b * a;
        const c00 = gg * bb - gb * gb, c01 = rb * gb - rg * bb, c02 = rg * gb - rb * gg;
        const c11 = rr * bb - rb * rb, c12 = rg * rb - rr * gb, c22 = rr * gg - rg * rg;
        const det = rr * c00 + rg * c01 + rb * c02;
        const ar = (ra * c00 + ga * c01 + ba * c02) / det;
        const ag = (ra * c01 + ga * c11 + ba * c12) / det;
        const ab = (ra * c02 + ga * c12 + ba * c22) / det;
        const j = (y * size + x) * 4;
        coefficients[j] = ar;
        coefficients[j + 1] = ag;
        coefficients[j + 2] = ab;
        coefficients[j + 3] = a - r * ar - g * ag - b * ab;
      }
    }
    return coefficients;
  }

  function upsample(mask, { size, thumb, photo, width, height }) {
    const coeff = guidedCoefficients(thumb, mask, size);
    const alpha = new Uint8ClampedArray(width * height);
    const sourceX = new Float32Array(width);
    for (let x = 0; x < width; x++) {
      sourceX[x] = Math.max(0, Math.min(size - 1.001, (x + 0.5) * size / width - 0.5));
    }
    for (let y = 0; y < height; y++) {
      const sy = Math.max(0, Math.min(size - 1.001, (y + 0.5) * size / height - 0.5));
      const row = Math.floor(sy);
      const fy = sy - row;
      for (let x = 0; x < width; x++) {
        const index = y * width + x;
        const col = Math.floor(sourceX[x]), fx = sourceX[x] - col;
        const i = size * row + col, j = i + size;
        const a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
        const estimate = mask[i] * a + mask[i + 1] * b + mask[j] * c + mask[j + 1] * d;
        const p = i * 4, q = j * 4;
        let guided = 0;
        for (let k = 0; k < 4; k++) {
          const factor = coeff[p + k] * a + coeff[p + k + 4] * b +
                         coeff[q + k] * c + coeff[q + k + 4] * d;
          guided += factor * (k === 3 ? 1 : photo[index * 4 + k]);
        }
        // Keep the model's spatial prior even on patterned clothing at a boundary.
        const confidence = 0.32 * estimate + 0.68 * Math.max(0, Math.min(1, guided));
        const t = Math.max(0, Math.min(1, (confidence - 0.22) / 0.53));
        alpha[index] = 255 * t * t * (3 - 2 * t);
      }
    }
    return alpha;
  }

  return async data => {
    const { thumb, size } = data;
    const pixels = normalize(thumb, size * size);
    const tensor = new ort.Tensor('float32', pixels, [1, 3, size, size]);
    const results = await session.run({ [input]: tensor }, [output]);
    const mask = results[output].data;
    let low = 1, high = 0;
    for (let i = 0; i < mask.length; i++) {
      low = Math.min(low, mask[i]);
      high = Math.max(high, mask[i]);
    }
    if (high - low < 0.02) throw new Error('No distinct subject found');
    for (let i = 0; i < mask.length; i++) mask[i] = (mask[i] - low) / (high - low);
    return upsample(mask, data);
  };
}
