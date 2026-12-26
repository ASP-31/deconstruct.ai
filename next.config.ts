import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  productionBrowserSourceMaps: false,
  experimental: {
    serverActions: {
      bodySizeLimit: '50mb',
    },
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'avatars.githubusercontent.com' },
      { protocol: 'https', hostname: 'lh3.googleusercontent.com' },
    ],
  },
  webpack: (config, { webpack }) => {
    // pptxgenjs ships Node-only imports for its file/URL export paths; the
    // browser download path never calls them, so map them to empty modules.
    config.plugins.push(
      new webpack.NormalModuleReplacementPlugin(/^node:(fs|https|os|path)$/, (resource: { request: string }) => {
        resource.request = resource.request.replace(/^node:/, '');
      })
    );
    config.resolve.alias = {
      ...config.resolve.alias,
      fs: false,
      https: false,
      os: false,
      path: false,
    };
    return config;
  },
};

export default nextConfig;
