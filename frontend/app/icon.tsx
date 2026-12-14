import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {ImageResponse} from 'next/og';

export const size = {width: 200, height: 200};
export const contentType = 'image/png';

export default async function Icon() {
  const image = await readFile(join(process.cwd(), 'public', 'neocraft-icon.jpg'));
  const src = 'data:image/jpeg;base64,' + image.toString('base64');
  return new ImageResponse(
    // eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders this element into the tab icon.
    <img src={src} alt="" width={size.width} height={size.height} style={{borderRadius: 38}}/>,
    size,
  );
}
