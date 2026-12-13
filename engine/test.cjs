const { chromium } = require('playwright');
const { existsSync, readFileSync } = require('node:fs');
const assert = require('node:assert/strict');

(async () => {
  const html = '<!doctype html><meta charset="utf-8"><script>' +
    readFileSync(__dirname + '/segment.js', 'utf8') + '</script>';
  const executablePath = process.env.CHROMIUM_PATH ||
    [chromium.executablePath(), "/usr/bin/chromium"].find(existsSync);
  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage({ offline: true });
    const errors = [];
    let workers = 0;
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => {
      if (['warning', 'error'].includes(msg.type())) errors.push(msg.text().slice(0, 200));
    });
    page.on('worker', () => workers++);
    page.on('request', request => {
      if (/^https?:/.test(request.url())) errors.push('Network request: ' + request.url());
    });
    await page.setContent(html);
    const results = await page.evaluate(async () => {
      const canvases = [[720, 880],[1024, 1024],[1800,1200]].map(([w,h]) => {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.scale(w / 800, h / 800);
        ctx.fillStyle = '#e9e9ee';
        ctx.fillRect(0, 0, 800, 800);
        ctx.fillStyle = '#222b4d';
        ctx.fill(new Path2D('M 190,100 L 610,100 720,685 80,685 Z'));
        ctx.fillStyle = '#ffeded';
        ctx.font = 'bold 50px sans-serif';
        ctx.fillText('print', 300, 410);
        return canvas;
      });
      const start = performance.now();
      return Promise.all(canvases.map(async canvas => {
        const mask = await window.segmentItem(canvas);
        const w = canvas.width, h = canvas.height;
        let error = 0;
        for (let y = 0; y < h; y++) {
          const t = (800 * (y + 0.5) / h - 100) / 585;
          for (let x = 0; x < w; x++) {
            const inside = t >= 0 && t <= 1 && Math.abs(800 * (x + 0.5) / w - 400) < 210 + t * 110;
            error += Math.abs(Number(inside) - mask[y*w+x] / 255);
          }
        }
        return {
          ok: mask instanceof Uint8ClampedArray && mask.length === w * h,
          error: error / mask.length, ms: Math.round(performance.now()-start)
        };
      }));
    });
    console.log({ workers, results, errors });
    assert.equal(workers, 1);
    assert.deepEqual(errors, []);
    assert.ok(results.every(m => m.ok && m.error < 0.02));
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
