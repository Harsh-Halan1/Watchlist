import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import sharp from 'sharp';
import { splashImages } from '../lib/splash-sizes.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'public', 'splash');
await mkdir(output, { recursive: true });

for (const image of splashImages()) {
  const size = 160 * image.ratio;
  const radius = Math.round(size * .18);
  const mask = Buffer.from('<svg width="' + size + '" height="' + size +
    '"><rect width="100%" height="100%" rx="' + radius + '" fill="white"/></svg>');
  const logo = await sharp(join(root, 'public', 'icon-512.png')).resize(size, size)
    .ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  await sharp({ create: { width: image.width, height: image.height, channels: 4,
    background: '#0c0d13' } }).composite([{ input: logo, gravity: 'centre' }])
    .png({ compressionLevel: 9 }).toFile(join(output, image.href.split('/').at(-1)));
}
