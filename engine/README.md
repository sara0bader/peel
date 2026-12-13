# Local cutout engine

Load `segment.js` as a classic browser script, either inline or as a local asset. `await window.segmentItem(canvas)` reads a canvas and returns one 8-bit alpha value per pixel at the original resolution. The caller composites the source and handles any pre-existing transparency. No API key, photo upload, first-run model download, or external script is needed.

The engine runs U²-NetP at 320 × 320, fits a local color model at that resolution, and uses the original colors for upsampling the alpha channel. Small details can still be missed. The model predicts a salient subject, so for very close shots an edge- or color-based mask may work better.

- Build with `node engine/build.mjs` from the project root. The build hashes its three binary inputs and appends the license notices to the output.
- Test with `node engine/test.cjs` after installing the project's dev dependencies. Uses Playwright in offline mode with a synthetic garment on three different canvases. Set `CHROMIUM_PATH` to select an installed Chromium binary.
- Requires a current browser with WebAssembly SIMD, DecompressionStream, and support for blob module imports. A dedicated worker runs inference where supported. The fallback runs on the main thread.

## Vendored inputs

- [U²-NetP](https://github.com/xuebinqin/U-2-Net) by Xuebin Qin et al., Apache-2.0. [ONNX conversion via rembg](https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx) distributed by Daniel Gatis through the MIT-licensed rembg project. The model retains its Apache 2.0 license. See LICENSE-U2Net.txt and LICENSE-rembg.txt.
- [ONNX Runtime Web 1.24.3](https://www.npmjs.com/package/onnxruntime-web/v/1.24.3) by Microsoft, MIT. The two ort files here are unchanged from the package's dist directory. See LICENSE-ORT.txt and LICENSE-ORT-THIRD-PARTY.txt.
