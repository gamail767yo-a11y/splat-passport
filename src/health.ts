import { PNG } from 'pngjs';

export function visiblePixels(png: Buffer, viewport: [number, number]): number {
  const image = PNG.sync.read(png, { checkCRC: true });
  if (image.width !== viewport[0] || image.height !== viewport[1]) {
    throw new Error('Unexpected snapshot dimensions');
  }
  const { data } = image;
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (Math.max(
      Math.abs(data[i] - data[0]),
      Math.abs(data[i + 1] - data[1]),
      Math.abs(data[i + 2] - data[2]),
      Math.abs(data[i + 3] - data[3]),
    ) > 16) count++;
  }
  return count;
}
