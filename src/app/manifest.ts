import type { MetadataRoute } from 'next';

// Lets phones add the site to the home screen. iPhones only allow push notifications for sites added this way.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Cesspro Networks WiFi',
    short_name: 'Cesspro WiFi',
    start_url: '/my-plan',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#000080',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
