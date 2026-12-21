/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['pg'],
  poweredByHeader: false,
  experimental: { serverActions: { bodySizeLimit: '3mb' } },
};
export default nextConfig;
