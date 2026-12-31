import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['@google/genai', 'ffmpeg-static', '@ffprobe-installer/ffprobe'],
  // The binaries are found at runtime by path, so tracing has to be told to ship them.
  outputFileTracingIncludes: {
    '/api/jobs/[id]/export': ['./node_modules/ffmpeg-static/ffmpeg*', './node_modules/@ffprobe-installer/*/ffprobe*'],
    '/api/status': ['./node_modules/ffmpeg-static/ffmpeg*'],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '25mb',
    },
  },
  images: {
    unoptimized: true,
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
