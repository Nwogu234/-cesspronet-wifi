import type { MetadataRoute } from 'next';

// Makes the site installable as a phone app. iPhones also need it for push notifications.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/wifi',
    name: 'Cesspro Networks WiFi',
    short_name: 'Cesspro WiFi',
    description: 'Buy WiFi plans at your lodge, see your codes, and get alerts before your plan runs out.',
    start_url: '/wifi?source=app',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#000080',
    categories: ['utilities', 'shopping'],
    // Lets Chrome on Android tell the site the app is already installed, so My WiFi stops asking.
    related_applications: [{ platform: 'webapp', url: '/manifest.webmanifest' }],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'My plan', url: '/my-plan', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
      { name: 'Buy a plan', url: '/wifi', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
