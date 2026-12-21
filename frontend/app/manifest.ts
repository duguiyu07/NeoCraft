import type {MetadataRoute} from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'NewCraft',
    short_name: 'NewCraft',
    lang: 'zh-CN',
    description: '探索非遗地图，与 Neo 小燕一起规划旅程。',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#fff9ee',
    theme_color: '#fff9ee',
    icons: [
      {src: '/neo-192.png', sizes: '192x192', type: 'image/png'},
      {src: '/neo-512.png', sizes: '512x512', type: 'image/png'},
    ],
  };
}
