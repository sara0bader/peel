import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('.', import.meta.url)));

const read = file => readFileSync(file, 'utf8');
const encode = (name, expectedSha256) => {
  const data = readFileSync(name);
  if (createHash('sha256').update(data).digest('hex') !== expectedSha256) {
    throw new Error('Unexpected contents for ' + name);
  }
  return JSON.stringify(gzipSync(data, { level: 9 }).toString('base64'));
};

const notices = [
  'U²-NetP by Xuebin Qin et al. https://github.com/xuebinqin/U-2-Net',
  read('LICENSE-U2Net.txt'),
  'ONNX conversion https://github.com/danielgatis/rembg',
  read('LICENSE-rembg.txt'),
  'ONNX Runtime Web 1.24.3 https://github.com/microsoft/onnxruntime',
  read('LICENSE-ORT.txt'), read('LICENSE-ORT-THIRD-PARTY.txt')
].join('\n\n');
const script = read('client.js')
  .replace('__INFERENCE__', () => read('inference.js').trim().replaceAll('\n', '\n  '))
  .replace('__ORT__', encode('ort.wasm.bundle.min.mjs', '9f716d6e3c4280dcced6f0fcb9814c1d7630de83d8177880a2ef445fe48ca913'))
  .replace('__WASM__', encode('ort-wasm-simd-threaded.wasm', 'be0e129949062ad50290ef94683fac8be5bb6156f709e030b7a5f1661a2f6c17'))
  .replace('__MODEL__', encode('u2netp.onnx', '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8'));
const output = script + '\n/*!\n' + notices.replaceAll('*/', '* /') + '\n*/\n';
if (/<\/script|<!--/i.test(output)) throw new Error('Unsafe HTML in bundle');
writeFileSync('segment.js', output);
