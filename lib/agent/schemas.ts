/**
 * Zod schemas shared by the REST route handlers and the MCP tools.
 *
 * ZOD COMPATIBILITY: this file is written to compile and behave identically with zod v3 (>= 3.23)
 * and zod v4 (and `zod/v4` from 3.25). It deliberately uses only APIs present in both:
 * z.object / z.string / z.number / z.boolean / z.array / z.enum / z.literal, .min/.max/.int/.regex/
 * .trim/.optional/.describe/.omit/.shape and plain-string error messages.
 * Avoided on purpose: z.email()/z.url() (v4-only), .email()/.url() (deprecated in v4),
 * .default() (different input/output typing), .strict()/.passthrough(), errorMap/{ error } params,
 * transforms/refinements (MCP converts these schemas to JSON Schema, which cannot express them).
 * Unknown keys are stripped (default in both versions).
 */

import { z } from 'zod';
import { LANGS } from './i18n';
import { ID_MAX_LENGTH, ID_PATTERN, LIMITS } from './config';
import type { DemoRequest } from './types';

/* ------------------------------------------------------------------------------------------ */
/* Shared parameters (MCP tool inputs; REST parses query strings with parseLang() etc.)       */
/* ------------------------------------------------------------------------------------------ */

const LANG_OR_ALL = [...LANGS, 'all'] as const;

/** `lang` tool/query parameter. Optional; handlers default to 'sv'. */
export const LangParam = z
  .enum(LANG_OR_ALL)
  .describe(
    "Content language: sv (Swedish, default), en, no (Norwegian), fr (French), frbg (Belgian French), nl (Dutch), or 'all' for every language.",
  );

/** A single content language (no 'all'). */
export const ContentLangParam = z.enum(LANGS);

export const IncludeUntranslatedParam = z
  .boolean()
  .describe('If true, items missing in the requested language are returned in a fallback language and marked untranslated: true.');

export const IdParam = z
  .string()
  .min(1)
  .max(ID_MAX_LENGTH)
  .regex(ID_PATTERN, 'Must be a kebab-case id, e.g. product-pos')
  .describe('Stable kebab-case id, e.g. product-pos, case-…, integration-…');

export const SearchQueryParam = z
  .string()
  .trim()
  .min(LIMITS.search.minQueryLength)
  .max(LIMITS.search.maxQueryLength)
  .describe('Free-text search query.');

/* ------------------------------------------------------------------------------------------ */
/* Demo request                                                                               */
/* ------------------------------------------------------------------------------------------ */

/**
 * Email (V-04): only what WordPress' sanitize_email() / is_email() keep unchanged, so the plugin never
 * rejects an address Next.js has already counted against both rate-limit buckets.
 * - local part: ASCII letters, digits and !#$&'*+/=?^_`{|}~.- (WP's allowed set minus %, because the
 *   plugin's sanitize_text_field() strips %XX octets before sanitize_email() runs)
 * - domain: dot-separated labels of [A-Za-z0-9-] with no leading or trailing hyphen (no underscores,
 *   no non-ASCII; IDN domains must be sent in punycode, xn--...)
 * - TLD: 2 or more letters
 */
const EMAIL_RE = /^[A-Za-z0-9!#$&'*+\/=?^_`{|}~.-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
const PHONE_RE = /^\+?[0-9][0-9 ().\-/]{4,29}$/;
const HTTP_URL_RE = /^https?:\/\/[^\s<>"]+$/i;

const optionalText = (max: number) => z.string().trim().max(max).optional();

export const DemoCountrySchema = z.enum(['SE', 'NO', 'FR', 'BE', 'NL', 'other']);

export const DemoRequestSchema = z.object({
  person: z.object({
    name: z.string().trim().min(1).max(120).describe('Full name of the person who wants the demo.'),
    email: z.string().trim().max(254).regex(EMAIL_RE, 'Must be a valid email address'),
    phone: z.string().trim().max(40).regex(PHONE_RE, 'Must be a phone number').optional(),
    role: optionalText(120).describe('Job title / role, e.g. "Restaurant owner".'),
  }),
  company: z.object({
    name: z.string().trim().min(1).max(200),
    country: DemoCountrySchema.describe('SE, NO, FR, BE, NL or other.'),
    industry: optionalText(120).describe("Industry id (e.g. 'industry-restaurants') or free text."),
    venues: z.number().int().min(1).max(100000).optional().describe('Number of venues/units.'),
    website: z.string().trim().max(300).regex(HTTP_URL_RE, 'Must be an http(s) URL').optional(),
  }),
  interest: z.object({
    products: z
      .array(z.string().trim().min(1).max(80))
      .max(10)
      .optional()
      .describe("Product ids (e.g. 'product-pos', 'product-booking') or product names."),
    message: optionalText(2000).describe("The user's own words about what they need."),
    preferred_language: ContentLangParam.optional().describe(
      'Language for the follow-up. Defaults from company.country.',
    ),
  }),
  agent_context: z.object({
    user_authorized_submission: z
      .literal(true)
      .describe('Must be true. Set ONLY after the human user explicitly asked you to submit this demo request.'),
    agent_name: optionalText(100),
    consent_statement: optionalText(500).describe("How/when the user gave consent, e.g. the user's instruction."),
  }),
  /**
   * Honeypot (undocumented): a non-empty value gets a silent fake 202 and is never forwarded or counted.
   * The check runs in demo-request.ts after this schema and the leads-config check (V-07), so the schema
   * only types the field.
   */
  website_url_confirm: z.string().optional(),
});

/** MCP tool input: same as the REST body, without the honeypot. Use `.shape` where a raw shape is required. */
export const DemoRequestToolSchema = DemoRequestSchema.omit({ website_url_confirm: true });

export type DemoRequestInput = z.infer<typeof DemoRequestSchema>;

/* Compile-time guard: the zod schema and the hand-written DemoRequest type must stay identical. */
type Expect<T extends true> = T;
type Equivalent<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export type DemoRequestSchemaMatchesType = Expect<Equivalent<DemoRequestInput, DemoRequest>>;
