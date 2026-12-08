import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

const discoveryLink = [
  '<https://www.caspeco.com/.well-known/ard.json>; rel="ard"; type="application/json"',
  '<https://www.caspeco.com/.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json"',
  '<https://www.caspeco.com/openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json;version=3.1"',
  '<https://www.caspeco.com/llms.txt>; rel="alternate"; type="text/plain"',
].join(', ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Static assets are served under /agent-static so www.caspeco.com can rewrite them to this deployment
  // without clashing with the main site's own /_next/static.
  assetPrefix: '/agent-static',
  poweredByHeader: false,
  outputFileTracingRoot: root,
  turbopack: { root },
  async redirects() {
    return [{ source: '/sv/agent', destination: '/agent', statusCode: 301 }];
  },
  async rewrites() {
    return {
      beforeFiles: [{ source: '/agent', destination: '/sv/agent' }],
    };
  },
  async headers() {
    return [
      { source: '/agent', headers: [{ key: 'Link', value: discoveryLink }] },
      { source: '/:lang(en|no|fr|frbg|nl)/agent', headers: [{ key: 'Link', value: discoveryLink }] },
    ];
  },
};

export default nextConfig;
