// Use the original color boundary for cool garments on warm wood, including
// close-ups where a subject detector may select only a pin or a label.
(() => {
  function suitable(d, w, h) {
    if (w < 40 || h < 40) return false;
    let warm = 0, cool = 0, middle = 0;
    const sides = [0, 0, 0, 0];
    for (let y = 0; y < 100; ++y) {
      const row = Math.floor((y + 0.5) * h / 100) * w;
      for (let x = 0; x < 100; ++x) {
        const i = 4 * (row + Math.floor((x + 0.5) * w / 100));
        if (d[i + 3] < 255) return false;
        const r = d[i], g = d[i + 1], b = d[i + 2], c = r - b;
        if (r > 58 && c > 38 && c > r * 0.21 && r - g > c * 0.19 && g - b > c * 0.25) {
          ++warm;
          if (y < 10) ++sides[0];
          if (y >= 90) ++sides[1];
          if (x < 10) ++sides[2];
          if (x >= 90) ++sides[3];
        } else if (c < 10 && r - g < 10) {
          ++cool;
          if (x >= 35 && x < 65 && y >= 35 && y < 65) ++middle;
        }
      }
    }
    return warm > 1450 && cool > 2000 && warm + cool > 9400 &&
      middle > 750 && Math.max(...sides) > 720 && sides.reduce((a, b) => a + b) > 1300;
  }

  // Keep the central piece. Reject disconnected objects such as a metal
  // table insert, but retain small warm details fully enclosed by fabric.
  function selectGarment(map, w, h, start) {
    const n = map.length;
    const queue = new Int32Array(n);
    let length, border;
    function push(i, label) {
      if (map[i] < 2 && (label === 3 || map[i] === 1)) {
        map[i] = label;
        queue[length++] = i;
      }
    }
    function flood(seed, label) {
      length = 0;
      border = false;
      push(seed, label);
      for (let j = 0; j < length; j++) {
        const i = queue[j], x = i % w;
        if (!x || x === w - 1 || i < w || i >= n - w) border = true;
        if (x) push(i - 1, label);
        if (x < w - 1) push(i + 1, label);
        if (i >= w) push(i - w, label);
        if (i < n - w) push(i + w, label);
      }
    }
    flood(start, 2);
    let discarded = 0;
    for (let i = 0; i < n; ++i) discarded += map[i] === 1;
    if (length < 0.18 * n || discarded > 0.035 * n) return false;
    for (let i = 0; i < n; ++i) {
      if (map[i] >= 2) continue;
      flood(i, 3);
      if (!border && length < n * 0.005) {
        for (let j = 0; j < length; ++j) map[queue[j]] = 2;
      }
    }
    for (let i = 0; i < n; ++i) map[i] = map[i] === 2;
    return true;
  }

  window.woodMask = function woodMask(d, width, height) {
    if (!suitable(d, width, height)) return null;
    // Bound the memory used for connectivity. Sample full-resolution color
    // at the actual contours, even on large phone photos.
    const step = Math.ceil(Math.max(width, height) / 1600);
    const w = Math.ceil(width / step), h = Math.ceil(height / step);
    const map = new Uint8Array(w * h);
    let start = -1, nearest = Infinity;
    function fabric(i) {
      return +(d[4 * i] - d[4 * i + 2] < 24);
    }
    for (let y = 0; y < h; ++y) {
      const row = Math.min(height - 1, y * step + (step >> 1)) * width;
      for (let x = 0; x < w; ++x) {
        const i = y * w + x;
        map[i] = fabric(row + Math.min(width - 1, x * step + (step >> 1)));
        if (map[i]) {
          const dist = (x - w / 2) ** 2 + (y - h / 2) ** 2;
          if (dist < nearest) {
            nearest = dist;
            start = i;
          }
        }
      }
    }
    if (start < 0 || !selectGarment(map, w, h, start)) return null;

    const alpha = new Uint8ClampedArray(width * height);
    function line(i, l, r) {
      return fabric(i - l) + 2 * fabric(i) + fabric(i + r);
    }
    for (let y = 0; y < h; ++y) {
      const u = y > 0 ? w : 0, v = y < h - 1 ? w : 0;
      for (let x = 0; x < w; ++x) {
        const i = y * w + x, l = +(x > 0), r = +(x < w - 1);
        const sum = map[i-u-l] + 2 * map[i-u] + map[i-u+r] +
          2 * (map[i-l] + 2 * map[i] + map[i+r]) +
          map[i+v-l] + 2 * map[i+v] + map[i+v+r];
        if (sum === 0) continue;
        if (sum === 16 && step === 1) {
          alpha[i] = 255;
          continue;
        }
        for (let py = y * step; py < Math.min((y + 1) * step, height); ++py) {
          const end = Math.min((x + 1) * step, width);
          for (let px = x * step; px < end; ++px) {
            const j = py * width + px;
            if (sum === 16) {
              alpha[j] = 255;
              continue;
            }
            // Blend subpixel color evidence with a local 3x3 Gaussian vote.
            let vote = sum;
            if (step > 1) {
              const a = +(px > 0), b = +(px < width - 1);
              vote = line(py ? j - width : j, a, b) + 2 * line(j, a, b) +
                line(py < height - 1 ? j + width : j, a, b);
            }
            const edge = 24 - (d[j * 4] - d[j * 4 + 2]);
            alpha[j] = 127.5 + 18 * (vote - 8) + 4.5 * Math.max(-18, Math.min(18, edge));
          }
        }
      }
    }
    return alpha;
  };
})();
