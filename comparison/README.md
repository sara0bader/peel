# Lighting on a pale tabletop

The [sample](../media/sample.jpg) is an AI-generated illustration of a red bag under hard light. Its strong cast shadow makes it easy to see how each adjustment affects the table and the item. Peel was tuned with this image. This example compares four specific settings on one scene. Different settings, materials or lighting can change the outcome.

![Original and four lighting adjustments with the background left in place](../media/lighting.jpg)

## What changed?

We measured the average brightness of small areas on the same tabletop, one in shadow and one in the light. A smaller difference means the shadow stands out less. We also measured one patch of red leather to see how much the item brightened.

| Adjustment | Difference at left strap | Difference at right strap | Difference beside bag | Leather brightness |
| --- | ---: | ---: | ---: | ---: |
| Original | 109.1 | 102.2 | 107.2 | 73.8 |
| RawTherapee | 103.3 | 97.2 | 99.1 | 96.8 |
| GEGL | 105.7 | 100.7 | 93.7 | 86.9 |
| OpenCV | 93.4 | 89.3 | 92.8 | 94.7 |
| Peel | 58.8 | 54.8 | 61.7 | 80.5 |

On this bag, Peel softened the shadow beside the body by about 42% and the shadows by the straps by about 46%. The red patch brightened by about seven levels on a 0–255 scale. These measurements describe brightness only. They cannot establish color accuracy, realism or which result a seller will prefer.

## Reproduce the example

Start with the unmodified 1100 × 1100 JPEG. Keep the original framing and background throughout. The measurements use full-size results before resizing them for the illustration.

- **Peel** — Choose **Try a sample**, switch off **Remove background**, enable **Natural light**, set strength to 85% and download as PNG. We used Chromium.
- **[RawTherapee 5.11](https://github.com/Beep6581/RawTherapee)** — Apply the custom [Window profile](Window.pp3) with Lab shadows 31, highlights 23, radius 45 and a luminance curve. This was an 8-bit PNG export using `rawtherapee-cli -q -p Window.pp3 -o RawTherapee.png -n -b8 -c ../media/sample.jpg`. The test installation reported missing global camera profiles. The input was already a JPEG and the custom profile loaded.
- **[GEGL 0.4.62](https://gegl.org/operations/gegl-shadows-highlights.html)** — Apply `gegl:shadows-highlights` with shadows 56, highlights −48, radius 60, compress 35, shadow color adjustment 25 and highlight color adjustment 30. Export as an 8-bit PNG.
- **[OpenCV 4.10.0](https://github.com/opencv/opencv)** — Run `illuminationChange` with alpha 1 and beta 0.06, using an 8-bit mask set to 255 except for a three-pixel black border. Save as PNG.

Each patch is a 24 × 24 pixel square. The coordinates in [measurements.json](measurements.json) are its top-left corner, counting from zero. For each decoded pixel compute `0.2126 × R + 0.7152 × G + 0.0722 × B` from 8-bit sRGB channels. Average the values in each patch, then subtract the shadow mean from the lit mean before rounding. We used sharp for decoding. Small variations are possible across decoders and versions.

The other tools run independently. Peel ships its own [lighting adjustment](../src/light.js).
