const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const JSZip = require('jszip');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const read = file => readFileSync(path.join(root, file));
const executablePath = process.env.CHROMIUM_PATH ||
  [chromium.executablePath(), '/usr/bin/chromium'].find(existsSync);

// Deterministic opaque fixtures. The gray surface requires the general model,
// while the warm table exercises the faster color-based path.
async function fixture(page, name, background, garment) {
  const png = await page.evaluate(([bg, fg]) => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = fg;
    ctx.fill(new Path2D('M114 60 L366 60 432 470 48 470 Z'));
    ctx.fillStyle = '#eceef2';
    ctx.fillRect(150, 110, 180, 8);
    return canvas.toDataURL().split(',')[1];
  }, [background, garment]);
  return { name, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
}

// Use the same coordinates for previews, originals and decoded exports.
async function sample(page, source = '#output') {
  return page.evaluate(async src => {
    let canvas;
    if (src.startsWith('#')) {
      // Slider events schedule the preview paint on the next animation frame.
      await new Promise(requestAnimationFrame);
      canvas = document.querySelector(src);
    } else {
      const image = new Image();
      image.src = 'data:image/png;base64,' + src;
      await image.decode();
      canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext('2d').drawImage(image, 0, 0);
    }
    const ctx = canvas.getContext('2d');
    const pixel = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
    return { size: [canvas.width, canvas.height], corner: pixel(20, 20), center: pixel(240, 270) };
  }, Buffer.isBuffer(source) ? source.toString('base64') : source);
}

async function download(page, selector) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  return readFileSync(await file.path());
}

async function exercise(page) {
  const white = [255, 255, 255, 255];
  const first = { size: [480, 540], center: [34, 43, 77, 255], corner: white };
  const second = { ...first, center: [31, 39, 50, 255] };
  const original = { ...first, corner: [191, 194, 198, 255] };
  await page.waitForSelector('#empty');
  assert.equal(await page.locator('#strip .thumb').count(), 0);
  await page.setInputFiles('#files', [
    await fixture(page, 'gray.png', '#bfc2c6', '#222b4d'),
    await fixture(page, 'wood.png', '#c18b49', '#1f2732')
  ]);
  await page.waitForSelector('#batch:enabled', { timeout: 60000 });
  assert.equal(await page.locator('#strip .thumb').count(), 2);
  assert.deepEqual(await sample(page), first);
  assert.ok(await page.isChecked('#remove-bg'));
  assert.ok(!await page.isChecked('#light'));
  await page.setInputFiles('#backdrop', await fixture(page, 'paper.png', '#bed3ff', '#bed3ff'));
  await page.waitForSelector('#upload.chosen');
  assert.deepEqual(await sample(page), { ...first, corner: [190, 211, 255, 255] });
  await page.click('[data-name="White"]');
  await page.uncheck('#all');

  await page.uncheck('#remove-bg');
  assert.deepEqual(await sample(page), original, 'Switching off both adjustments restores the source');
  await page.check('#light');
  await page.press('#strength', 'End');
  const full = await sample(page);
  assert.ok(full.center[0] > original.center[0], 'Light lifts deep shadows');
  assert.notDeepEqual(full.corner, white, 'Lighting alone keeps the background');
  assert.deepEqual(await sample(page, await download(page, '#download')), full);
  await page.press('#strength', 'Home');
  assert.ok((await sample(page)).center[0] < full.center[0], 'Lower intensity reduces the lift');
  await page.press('#strength', 'End');
  await page.click('#compare');
  await page.waitForSelector('#comparison');
  assert.deepEqual(await sample(page, '#before'), original);
  await page.click('#compare');
  await page.waitForSelector('#comparison', { state: 'hidden' });

  await page.check('#remove-bg');
  await page.click('[data-name="Transparent"]');
  const transparent = { ...full, corner: [0, 0, 0, 0] };
  assert.deepEqual(await sample(page), transparent);
  assert.equal(await page.inputValue('#format'), 'png');
  await page.click('#next');
  await page.waitForSelector('#download:enabled');
  assert.ok(!await page.isChecked('#light'), 'Changes were limited to the first photo');
  assert.deepEqual(await sample(page), second);
  const zip = await JSZip.loadAsync(await download(page, '#batch'), { checkCRC32: true });
  const entries = Object.values(zip.files).filter(file => !file.dir);
  assert.equal(entries.length, 2);
  for (const [i, expected] of [transparent, second].entries()) {
    assert.match(entries[i].name, /\.png$/i);
    assert.deepEqual(await sample(page, await entries[i].async('nodebuffer')), expected);
  }

  await page.setViewportSize({ width: 360, height: 800 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.click('#clear');
  await page.click('#confirm-clear');
  await page.waitForSelector('#empty');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function checkDemo(page) {
  await page.press('#reveal', 'Home');
  assert.equal(await page.inputValue('#reveal'), '0');
  await page.click('#sample');
  await page.waitForSelector('#download:enabled', { timeout: 60000 });
  assert.ok(!await page.isVisible('#warning'));
  const pixel = (x, y) => page.evaluate(([x, y]) =>
    [...document.querySelector('#output').getContext('2d').getImageData(x, y, 1, 1).data], [x, y]);
  const white = [255, 255, 255, 255];
  const strap = await pixel(325, 220);
  assert.ok(strap[0] > strap[1] + 20 && strap[1] < 80, 'The thin strap is intact');
  assert.deepEqual(await pixel(285, 435), white, 'The strap shadow is gone');
  await page.selectOption('#format', 'jpg');
  const jpg = await download(page, '#download');
  assert.deepEqual([...jpg.subarray(0, 3)], [255, 216, 255]);
  await page.click('#refine');
  await page.waitForSelector('#stage.draw');
  const box = await page.locator('#sheet').boundingBox();
  const brush = () => page.mouse.click(box.x + box.width / 2, box.y + box.height * 750 / 1100);
  const original = await pixel(550, 750);
  assert.ok(original[0] > original[1] + 60);
  await brush();
  assert.deepEqual(await pixel(550, 750), white);
  await page.click('#undo');
  assert.deepEqual(await pixel(550, 750), original);
  await page.click('#redo');
  assert.deepEqual(await pixel(550, 750), white);
  await page.click('[data-tool="restore"]');
  await brush();
  await page.click('#done');
  assert.deepEqual(await pixel(550, 750), original);
  await page.uncheck('#remove-bg');
  const before = await pixel(285, 435);
  await page.check('#light');
  const after = await pixel(285, 435);
  assert.ok(after[1] > before[1] + 20, 'Natural light lifts the cast shadow');
}

async function run(browser, origin) {
  const offline = !origin;
  const page = await browser.newPage({ offline, viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.route(/^https?:/, route => {
    const req = route.request();
    if (req.method() === 'GET' && new URL(req.url()).origin === origin) return route.continue();
    errors.push('Unexpected request ' + req.method() + ' ' + req.url());
    return route.abort();
  });
  try {
    if (offline) await page.setContent(read('Peel.html').toString('utf8'));
    else await page.goto(origin);
    await exercise(page);
    if (offline) await checkDemo(page);
    assert.deepEqual(errors, []);
    console.log((offline ? 'Offline copy' : 'Static site') + ' passed');
  } finally {
    await page.close();
  }
}

(async () => {
  const files = new Map([
    ['/', ['text/html; charset=utf-8', read('docs/index.html')]],
    ['/segment.js', ['text/javascript', read('docs/segment.js')]]
  ]);
  const server = http.createServer((req, res) => {
    const file = files.get(req.url);
    if (!file || req.method !== 'GET') return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': file[0] }).end(file[1]);
  });
  const browser = await chromium.launch({ executablePath });
  try {
    await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve));
    await run(browser, 'http://127.0.0.1:' + server.address().port);
    await run(browser);
  } finally {
    server.close();
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
