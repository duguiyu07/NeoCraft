import type {NextConfig} from 'next';

const nextConfig: NextConfig = {
  trailingSlash: true,
  output: 'standalone',
  images: {unoptimized: true},
  poweredByHeader: false,
  async headers() {
    return ['terrain-v022', 'terrain-v023'].map(directory => ({
      source: '/data/' + directory + '/:path*',
      headers: [{key: 'Cache-Control', value: 'public, max-age=86400'}],
    }));
  },
  async redirects() {
    return [
      {source: '/province/:province/', destination: '/?province=:province', permanent: false},
      {source: '/about/', destination: '/content/post/about/', permanent: false},
      {source: '/content/post/privacy/', destination: '/agreement/#privacy', permanent: false},
      {source: '/privacy/', destination: '/agreement/#privacy', permanent: false},
      {source: '/experience/:rest*', destination: '/', permanent: false},
    ];
  },
};
export default nextConfig;

