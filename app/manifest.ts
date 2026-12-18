import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Anime Tracker',
    short_name: 'Anime Tracker',
    start_url: '/',
    display: 'standalone',
    background_color: '#0c0d13',
    theme_color: '#0c0d13',
    icons: [192, 512].map(size => ({ src: '/icon-' + size + '.png', sizes: size + 'x' + size, type: 'image/png', purpose: 'any' as const })),
  };
}
