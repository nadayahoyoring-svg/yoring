/**
 * export.js
 * 일정표 카드를 고화질 PNG 또는 GIF로 내보내는 모듈
 */

export async function renderExport(cardEl, format = "png", onProgress = null) {
  if (!window.html2canvas) {
    throw new Error("html2canvas 라이브러리가 로드되지 않았습니다.");
  }

  const isGif = format.toLowerCase() === "gif";
  const scale = isGif ? 1.5 : 2;

  const canvas = await window.html2canvas(cardEl, {
    backgroundColor: "#140E24",
    scale,
    useCORS: true,
    allowTaint: true,
    logging: false
  });

  if (!isGif) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("PNG 변환 실패"));
      }, "image/png");
    });
  }

  // GIF 내보내기 (omggif 사용)
  if (!window.GifWriter) {
    throw new Error("omggif 라이브러리가 로드되지 않았습니다.");
  }

  const width = canvas.width;
  const height = canvas.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, width, height).data;

  // 256색 팔레트 생성 및 인덱싱
  const palette = [];
  const colorMap = new Map();
  const indexedPixels = new Uint8Array(width * height);

  for (let i = 0, p = 0; i < imgData.length; i += 4, p++) {
    const r = imgData[i] & 0xf8;
    const g = imgData[i + 1] & 0xf8;
    const b = imgData[i + 2] & 0xf8;
    const key = (r << 16) | (g << 8) | b;

    let idx = colorMap.get(key);
    if (idx === undefined) {
      if (palette.length < 256) {
        idx = palette.length;
        palette.push(key);
        colorMap.set(key, idx);
      } else {
        idx = findNearestColorIndex(palette, r, g, b);
        colorMap.set(key, idx);
      }
    }
    indexedPixels[p] = idx;
    if (onProgress && p % (width * 60) === 0) {
      onProgress(Math.min(90, Math.round((p / indexedPixels.length) * 90)), 100);
    }
  }

  // 2의 거듭제곱 크기로 패딩
  let palSize = 2;
  while (palSize < palette.length) palSize *= 2;
  while (palette.length < palSize) palette.push(0x000000);

  const buf = new Uint8Array(width * height * 2 + 4096);
  const gif = new window.GifWriter(buf, width, height, { loop: 0, palette });
  gif.addFrame(0, 0, width, height, indexedPixels, { delay: 10 });
  const endPos = gif.end();

  if (onProgress) onProgress(100, 100);
  return new Blob([buf.subarray(0, endPos)], { type: "image/gif" });
}

function findNearestColorIndex(palette, r, g, b) {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const c = palette[i];
    const pr = (c >> 16) & 0xff;
    const pg = (c >> 8) & 0xff;
    const pb = c & 0xff;
    const dist = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}
