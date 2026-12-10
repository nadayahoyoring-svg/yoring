import { GIFEncoder, quantize, applyPalette } from "https://cdn.jsdelivr.net/npm/gifenc@1.0.3/dist/gifenc.esm.js";

function makeCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function* gifFrames(reader) {
  const canvas = makeCanvas(reader.width, reader.height);
  const context = canvas.getContext("2d");
  const patch = makeCanvas(reader.width, reader.height);
  const patchContext = patch.getContext("2d");
  const pixels = patchContext.createImageData(reader.width, reader.height);
  for (let index = 0; index < reader.numFrames(); index++) {
    const frame = reader.frameInfo(index);
    const previous = frame.disposal === 3
      ? context.getImageData(frame.x, frame.y, frame.width, frame.height)
      : null;
    pixels.data.fill(0);
    reader.decodeAndBlitFrameRGBA(index, pixels.data);
    patchContext.putImageData(pixels, 0, 0, frame.x, frame.y, frame.width, frame.height);
    context.drawImage(patch, frame.x, frame.y, frame.width, frame.height,
      frame.x, frame.y, frame.width, frame.height);
    yield { image: canvas, delay: frame.delay * 10 };
    if (previous) context.putImageData(previous, frame.x, frame.y);
    if (frame.disposal === 2) context.clearRect(frame.x, frame.y, frame.width, frame.height);
  }
}

function drawCover(context, image, area) {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const scale = Math.max(area.width / width, area.height / height);
  const drawWidth = width * scale;
  const drawHeight = height * scale;
  context.save();
  context.beginPath();
  context.roundRect(area.x, area.y, area.width, area.height, area.radius);
  context.clip();
  context.imageSmoothingQuality = "high";
  context.drawImage(image, area.x + (area.width - drawWidth) / 2,
    area.y + (area.height - drawHeight) * area.position, drawWidth, drawHeight);
  context.restore();
}

async function captureBase(card, format) {
  await document.fonts.ready;
  const rect = card.getBoundingClientRect();
  const width = Math.ceil(rect.width);
  const height = Math.ceil(rect.height);
  const targetWidth = format === "gif" ? 1440 : 2400;
  const scale = Math.min(targetWidth / width, 4096 / height, Math.sqrt(12000000 / (width * height)));
  const image = card.querySelector("img[src]");
  let area;
  if (image) {
    const bounds = image.getBoundingClientRect();
    const style = getComputedStyle(image.parentElement);
    area = {
      x: (bounds.left - rect.left) * scale,
      y: (bounds.top - rect.top) * scale,
      width: bounds.width * scale,
      height: bounds.height * scale,
      radius: Math.max(0, parseFloat(style.borderTopLeftRadius) - parseFloat(style.borderTopWidth)) * scale,
      position: parseFloat(getComputedStyle(image).objectPosition.split(" ")[1]) / 100
    };
  }
  const source = image?.src;
  const base = await html2canvas(card, {
    scale,
    width,
    height,
    backgroundColor: "#f8f2fd",
    logging: false,
    onclone: (document, clone) => {
      document.activeElement?.blur();
      clone.classList.add("exporting");
      clone.querySelector("img")?.removeAttribute("src");
    }
  });
  return { base, area, source };
}

async function renderExport(card, format, progress) {
  const { base, area, source } = await captureBase(card, format);
  const output = makeCanvas(base.width, base.height);
  const context = output.getContext("2d", { willReadFrequently: format === "gif" });
  const compose = (image) => {
    context.drawImage(base, 0, 0);
    if (image) drawCover(context, image, area);
  };
  const sourceBlob = source ? await (await fetch(source)).blob() : null;
  const bytes = sourceBlob ? new Uint8Array(await sourceBlob.slice(0, 6).arrayBuffer()) : null;
  const reader = bytes && /^GIF8[79]a$/.test(String.fromCharCode(...bytes))
    ? new globalThis.GifReader(new Uint8Array(await sourceBlob.arrayBuffer()))
    : null;
  const still = source && !reader ? new Image() : null;
  if (still) {
    still.src = source;
    await still.decode();
  }
  const frames = reader ? gifFrames(reader) : [{ image: still, delay: 0 }];
  if (format === "png") {
    compose(frames[Symbol.iterator]().next().value.image);
    return await new Promise((resolve, reject) => {
      output.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png");
    });
  }
  const encoder = GIFEncoder();
  let index = 0;
  for (const { image, delay } of frames) {
    compose(image);
    const pixels = context.getImageData(0, 0, output.width, output.height).data;
    const palette = quantize(pixels, 256, { format: "rgb565" });
    encoder.writeFrame(applyPalette(pixels, palette, "rgb565"), output.width, output.height, {
      palette, delay, repeat: reader?.loopCount() ?? -1
    });
    progress(++index, reader?.numFrames() ?? 1);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  encoder.finish();
  return new Blob([encoder.bytesView()], { type: "image/gif" });
}

export { renderExport };
