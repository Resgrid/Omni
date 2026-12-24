import { i18n, translate } from './i18n';

/**
 * The names Resgrid itself gives to statuses, staffing levels and call priorities ("On Scene", "High"). The API sends them in
 * English; this shows them in the app's language. Translate only where a name is drawn, never where it is compared or sent.
 * A name the department wrote ("In quarters") has no text here and comes back as written.
 */
export function builtInName(name: string): string;
export function builtInName(name: string | null | undefined): string | null | undefined;
export function builtInName(name: string | null | undefined): string | null | undefined {
  if (!name) return name;
  const key = `built_in.${name.trim().toLowerCase().replaceAll(' ', '_')}`;

  return i18n.exists(key) ? translate(key) : name;
}
