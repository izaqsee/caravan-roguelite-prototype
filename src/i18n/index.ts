import en from "./en";
import ja from "./ja";

export type Locale = "ja" | "en";
export type Dict = Record<string, string>;

const dictionaries: Record<Locale, Dict> = {
  ja,
  en,
};

export function t(locale: Locale, key: string, params?: Record<string, string | number | null | undefined>): string {
  const dict = dictionaries[locale] ?? dictionaries.ja;
  let text = dict[key] ?? en[key as keyof typeof en] ?? key;
  if (!params) {
    return text;
  }
  for (const [name, value] of Object.entries(params)) {
    text = text.replaceAll(`{${name}}`, String(value ?? ""));
  }
  return text;
}

export function localeLabel(locale: Locale): string {
  return t(locale, `locale.${locale}`);
}

export const I18N_KEYS = en;
