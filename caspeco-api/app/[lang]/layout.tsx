import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SITE_URL, URLS, absUrl } from '../../lib/agent/config';
import { BCP47, LANGS, isLang } from '../../lib/agent/i18n';

// Not imported from lib/agent/ard.ts: that module pulls in mcp-tools (zod, demo-request).
const ARD_URL = absUrl('/.well-known/ard.json');

export const dynamicParams = false;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
};

export function generateStaticParams() {
  return LANGS.map((lang) => ({ lang }));
}

export default async function LangLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  return (
    <html lang={BCP47[lang]}>
      <head>
        <link rel="ard" href={ARD_URL} type="application/json" />
        <link rel="api-catalog" href={URLS.wellKnownApiCatalog} type="application/linkset+json" />
        <link rel="service-desc" href={URLS.openapi} type="application/vnd.oai.openapi+json;version=3.1" />
        <link rel="alternate" type="text/plain" href={URLS.llmsTxt} title="llms.txt" />
      </head>
      <body style={{ margin: 0, backgroundColor: '#0b0f14' }}>
        <main>{children}</main>
      </body>
    </html>
  );
}
