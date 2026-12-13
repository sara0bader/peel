# Third-party notices

Peel includes the following components under their respective licenses. The single-file build embeds their notices in the HTML source. Keep these notices when redistributing the app.

## Background removal

- **[U²-NetP](https://github.com/xuebinqin/U-2-Net)** by Xuebin Qin and colleagues uses the [Apache License 2.0](engine/LICENSE-U2Net.txt). The project author [confirmed the license for released models](https://github.com/xuebinqin/U-2-Net/issues/208#issuecomment-847883906). The training datasets have separate terms and are not included in Peel.
- **[rembg](https://github.com/danielgatis/rembg)** distributes the [ONNX version of U²-NetP](https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx) used here. Peel bundles that file unchanged. The [rembg MIT notice](engine/LICENSE-rembg.txt) credits Daniel Gatis. The original model retains its Apache 2.0 license.
- **[ONNX Runtime Web 1.24.3](https://www.npmjs.com/package/onnxruntime-web/v/1.24.3)** by Microsoft runs the model in the browser. The JavaScript and WebAssembly files come from the package's `dist` directory. See the [MIT license](engine/LICENSE-ORT.txt) and [Microsoft's third-party notices](engine/LICENSE-ORT-THIRD-PARTY.txt).

## Icons and fonts

- **[Lucide 0.468.0](https://www.npmjs.com/package/lucide/v/0.468.0)** supplies the SVG icons. The [icon notices](notices/icons.txt) include the Lucide Contributors' ISC license and the MIT license for portions from Cole Bemis's Feather project.
- **[Inter](https://github.com/rsms/inter)** version 4.001 and **[Manrope](https://github.com/googlefonts/manrope)** version 4.505 are embedded as WOFF2 fonts under the SIL Open Font License 1.1. See the [Inter notice](src/assets/LICENSE-inter.txt) and [Manrope notice](src/assets/LICENSE-manrope.txt).

## ZIP downloads

Peel uses the MIT option for **[JSZip 3.10.1](https://www.npmjs.com/package/jszip/v/3.10.1)**. The [browser bundle notices](notices/jszip.txt) cover JSZip, pako and its JavaScript port of zlib, lie, immediate, setimmediate, and the module wrappers. The zlib portions retain the zlib license.
