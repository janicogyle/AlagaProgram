// Leave headroom below Vercel's 4.5 MB function limit for multipart headers and fields.
const IMAGE_BUDGET = 4_300_000;
const MAX_SOURCE = 5 * 1024 * 1024;
const sizeError = 'These images are too large to send clearly. Choose a smaller JPG or PNG and try again.';

function encode(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function fitImage(file, budget) {
  if (!file || file.size <= budget) return file;
  if (file.size > MAX_SOURCE) throw new Error('Each image must be 5 MB or smaller.');
  if (!['image/jpeg', 'image/png'].includes(file.type)) {
    throw new Error('This file is too large to send. Choose a smaller file.');
  }

  // A browser can decode other formats even if the supplied MIME type is wrong.
  const signature = file.type === 'image/png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255];
  const header = new Uint8Array(await file.slice(0, signature.length).arrayBuffer());
  if (!signature.every((byte, index) => byte === header[index])) {
    throw new Error('Choose a valid JPG or PNG image.');
  }

  const image = new Image();
  const url = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    image.src = url;
    await image.decode().catch(() => { throw new Error('Choose a valid JPG or PNG image.'); });
    const w = image.naturalWidth;
    const h = image.naturalHeight;
    const long = Math.max(w, h);
    const short = Math.min(w, h);
    const context = canvas.getContext('2d');
    if (!context || !short) throw new Error(sizeError);

    // Redraw from the original each time. Preserve aspect, orientation and all four edges.
    const initial = Math.min(1, 4096 / long, Math.sqrt(12_000_000 / (w * h)));
    for (const scale of new Set([initial, Math.min(initial, 2560 / long), Math.min(initial, 2048 / long)])) {
      if (Math.round(short * scale) < 400 || Math.round(long * scale) < 640) break;
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      if (file.type === 'image/png' && scale === 1) {
        const png = await encode(canvas, 'image/png');
        if (png?.size && png.size <= budget) return new File([png], file.name, { type: png.type });
      }
      for (const quality of [0.94, 0.86]) {
        const jpeg = await encode(canvas, 'image/jpeg', quality);
        if (jpeg?.type === 'image/jpeg' && jpeg.size && jpeg.size <= budget) {
          return new File([jpeg], file.name.replace(/\.[^.]*$/, '') + '.jpg', { type: jpeg.type });
        }
      }
    }
    throw new Error(sizeError);
  } finally {
    canvas.width = canvas.height = 0;
    URL.revokeObjectURL(url);
  }
}

export async function prepareIdPair(front, back) {
  for (const file of [front, back]) {
    if (file && file.size > MAX_SOURCE) throw new Error('Each ID image must be 5 MB or smaller.');
  }
  const a = front?.size || 0;
  const b = back?.size || 0;
  if (a + b <= IMAGE_BUDGET) return [front, back];
  // Keep a smaller side unchanged. Decode sequentially to bound mobile memory use.
  const first = await fitImage(front, IMAGE_BUDGET - Math.min(b, IMAGE_BUDGET / 2));
  const second = await fitImage(back, IMAGE_BUDGET - (first?.size || 0));
  return [first, second];
}

export async function prepareSingleUpload(file) {
  return fitImage(file, IMAGE_BUDGET);
}

// Measure the browser's multipart framing with empty file parts, without copying the images.
export async function checkedBody(form) {
  const envelope = new FormData();
  let bytes = 0;
  for (const [key, value] of form) {
    if (typeof value === 'string') {
      envelope.append(key, value);
    } else {
      bytes += value.size;
      envelope.append(key, new Blob([], { type: value.type }), value.name);
    }
  }
  const framing = await new Response(envelope).blob();
  if (framing.size + bytes > 4_400_000) throw new Error(sizeError);
  return form;
}
