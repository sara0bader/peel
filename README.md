# Peel

**Product photos, ready to list.** Peel is a free photo editor for e-commerce and secondhand sellers. Give a whole listing the same background, check the details against the originals and download every angle in one ZIP.

Photos stay on your device. No account, credits or watermarks.

**[Download Peel for free](https://github.com/sara0bader/peel/raw/refs/heads/main/downloads/Peel.zip)** · [Release notes](https://github.com/sara0bader/peel/releases/latest)

Unzip `Peel.zip`, then double-click `Peel.html` to open it in a recent desktop browser. Choose **Try a sample** to edit the bag below. Keep the file on your computer to use Peel offline.

![Peel’s Compare slider shows the original bag on the left and the same bag on a white background on the right. The controls include background colors, edge brushes, lighting and download options.](media/editor.jpg)

## From camera roll to listing

1. **Add the set.** Drop in the front, back, label and detail shots together. Peel starts with a white background and keeps the original framing. Natural light is off by default.
2. **Choose a consistent look.** Pick a color, transparency or a background photo. Leave **Apply to all photos** on for a matching set. Turn it off to handle a close-up separately.
3. **Check the details.** Drag **Compare** across the image. Use **Refine edges** to restore a strap or erase a leftover patch. For a photo that just needs softer light, turn off **Remove background** and adjust **Natural light**.
4. **Save your work.** Download a full-size JPG or PNG, or choose **Download all** for a ZIP. Transparent images use PNG automatically.

Use photos you have permission to publish. Check the listing rules where you sell and make sure colors, labels, wear and flaws remain clear.

## What happens to a hard shadow?

Look at the shadow to the right of the bag. For this example we kept the background and tried four lighting adjustments on the same image.

![The same bag with original lighting, RawTherapee, GEGL, OpenCV and Peel Natural light. Peel lightens the shadow to the right of the bag.](media/lighting.jpg)

At 85% strength, Peel reduced the brightness difference between the lit tabletop and the bag’s shadow by **42%**. The leather in the center changed less in brightness than it did with the other three settings. We used this AI-generated sample while tuning Peel, so results on your photos will vary.

[See the settings, measurements and limitations](comparison/README.md) · [Get the original sample](media/sample.jpg)

## Privacy and practical limits

- All editing runs in your browser. The hosted version fetches the app and its cutout model. The offline file includes both. Peel has no analytics or photo storage. Save your downloads before closing the page.
- Start with JPG, PNG or WebP. The editor limits each image to 33,554,432 pixels and 16,384 pixels per side. Memory limits vary by device. Smaller batches help on phones.
- Fine hair, lace, reflections and similar foreground and background colors can confuse automatic removal. Lighting adjustments can shift colors and cannot recover detail lost to glare.

## Run from source

Use a recent Node.js LTS release and npm.

```sh
npm ci
npm run build
npm start
```

Open [localhost on port 4173](http://127.0.0.1:4173/). The build creates a self-contained `Peel.html` and a static site in `docs/`. To host the site on GitHub Pages, select the `main` branch and the `/docs` folder.

For tests, install Chromium with `npx playwright install chromium` or set `CHROMIUM_PATH` to an existing Chromium executable, then run `npm test`. The suite covers cutouts, lighting, edge brushes, full-size downloads, ZIP contents and offline use.

See [how the cutout model runs](engine/README.md) and [third-party licenses](THIRD_PARTY_NOTICES.md).
