import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import sharp from 'sharp';

const project = fileURLToPath(new URL('../../', import.meta.url));
const source = join(project, '.tools', 'terrain-source', 'SR_50M.tif');
const output = join(project, 'frontend', 'public', 'data', 'terrain-v023');
await mkdir(output, {recursive: true});

for (const [width, filename] of [[4096, 'world.webp'], [6144, 'world-hd.webp']]) {
  await sharp(source).resize(width, width / 2, {fit: 'fill'})
    .toColourspace('b-w').linear(.74, 70).webp({quality: width > 4096 ? 85 : 80})
    .toFile(join(output, filename));
}
