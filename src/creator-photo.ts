export async function creatorJpeg(file: Blob, square = false): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.size > 15 * 1024 * 1024) throw new Error('Invalid photo');
  const picture = new Image();
  picture.src = await photoDataUrl(file);
  await picture.decode();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context || !picture.naturalWidth || !picture.naturalHeight ||
    Math.max(picture.naturalWidth, picture.naturalHeight) > 10000 ||
    picture.naturalWidth * picture.naturalHeight > 40_000_000) throw new Error('Invalid photo dimensions');
  const shortSide = Math.min(picture.naturalWidth, picture.naturalHeight);
  const sourceWidth = square ? shortSide : picture.naturalWidth;
  const sourceHeight = square ? shortSide : picture.naturalHeight;
  for (const width of [900, 650, 450, 300]) {
    const scale = Math.min(1, width / Math.max(sourceWidth, sourceHeight));
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, (picture.naturalWidth - sourceWidth) / 2, (picture.naturalHeight - sourceHeight) / 2,
      sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (blob && blob.size <= 195000) return blob;
  }
  throw new Error('Photo is too large');
}

/** Inspect common raster headers before asking the browser to allocate decoded pixels. */
export async function validateCreatorPhoto(file: Blob) {
  const bytes = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
  const view = new DataView(bytes.buffer);
  const textAt = (offset: number, text: string) =>
    [...text].every((character, index) => bytes[offset + index] === character.charCodeAt(0));
  let dimensions: [number, number] | undefined;
  if (bytes.length >= 24 && bytes[0] === 137 && textAt(1, 'PNG') && textAt(12, 'IHDR')) {
    dimensions = [view.getUint32(16), view.getUint32(20)];
  } else if (bytes.length >= 30 && textAt(0, 'RIFF') && textAt(8, 'WEBP')) {
    if (textAt(12, 'VP8X')) dimensions = [
      1 + bytes[24]! + (bytes[25]! << 8) + (bytes[26]! << 16),
      1 + bytes[27]! + (bytes[28]! << 8) + (bytes[29]! << 16),
    ];
    if (textAt(12, 'VP8L') && bytes[20] === 0x2f) {
      const size = view.getUint32(21, true);
      dimensions = [1 + (size & 0x3fff), 1 + ((size >>> 14) & 0x3fff)];
    }
    if (textAt(12, 'VP8 ') && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a) {
      dimensions = [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
    }
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const frameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    for (let offset = 2; offset + 8 < bytes.length;) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1]!;
      if (marker === 0xff) { offset++; continue; }
      if (marker === 0xda || marker === 0xd9) break;
      const segment = view.getUint16(offset + 2);
      if (segment < 2 || offset + 2 + segment > bytes.length) break;
      if (frameMarkers.has(marker) && segment >= 8) {
        dimensions = [view.getUint16(offset + 7), view.getUint16(offset + 5)];
        break;
      }
      offset += 2 + segment;
    }
  }
  if (!dimensions || dimensions.some(size => size < 1 || size > 10000) || dimensions[0] * dimensions[1] > 40_000_000) {
    throw new Error('Choose a JPEG, PNG, or WebP photo no larger than 40 megapixels.');
  }
}

export function photoDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Invalid photo'));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
