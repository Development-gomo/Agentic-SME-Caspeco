import type { ReactNode } from 'react';
import { ui, type Lang } from '../../../../lib/agent/i18n';
import s from '../agent.module.css';
import { Ext, Sources, sourcesFor } from './shared';

/** Anchor links to other entities on the same page by id (ids are language-neutral). */
export function IdLinks({ label, ids, names }: { label: string; ids?: string[]; names: Map<string, string> }) {
  const known = (ids ?? []).filter((i) => names.has(i));
  if (known.length === 0) return null;
  return (
    <p>
      <span className={s.key}>{label}:</span>{' '}
      {known.map((i, n) => (
        <span key={i}>
          {n > 0 ? ', ' : ''}
          <a href={`#${i}`}>{names.get(i)}</a>
        </span>
      ))}
    </p>
  );
}

/**
 * One entity block: `<section id="{entity id}">` with heading, summary, body, page link, JSON link and sources.
 * The "view page" line is left out when the page URL is already one of the (page-language) sources.
 */
export function Entity({
  lang,
  as: Tag = 'section',
  id,
  name,
  summary,
  description,
  url,
  apiUrl,
  sources,
  children,
}: {
  lang: Lang;
  as?: 'section' | 'article';
  id: string;
  name: string;
  summary?: string;
  description?: string;
  url?: string;
  apiUrl?: string;
  sources?: string[];
  children?: ReactNode;
}) {
  const t = ui(lang).labels;
  const src = sources?.length ? sources : url ? [url] : [];
  const showUrl = url && !sourcesFor(lang, src).includes(url);
  return (
    <Tag id={id} className={s.item}>
      <h3 className={s.h3}>{name}</h3>
      {summary ? <p>{summary}</p> : null}
      {description && description !== summary ? <p>{description}</p> : null}
      {children}
      {showUrl ? (
        <p>
          <span className={s.key}>{t.view_page}:</span> <Ext href={url} />
        </p>
      ) : null}
      {apiUrl ? (
        <p>
          <span className={s.key}>{t.json_endpoint}:</span> <Ext href={apiUrl} />
        </p>
      ) : null}
      <Sources lang={lang} urls={src} />
    </Tag>
  );
}
