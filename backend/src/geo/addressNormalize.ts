/**
 * Armenia address transliteration + normalization.
 *
 * Nominatim, Photon and Overpass index Armenian street names inconsistently:
 * some streets are tagged only in Armenian (`Ազատամարտիկների`), some in Russian
 * (`Азатамартикнери`) and some in Latin (`Azatamartikneri`). A user typing any
 * one of those scripts must resolve the same building. This module normalizes
 * a query into a comparable Latin form and provides a transliterated variant
 * so the geocoder can be queried with BOTH the original and the Latin form.
 */

const ARMENIAN_MAP: Record<string, string> = {
  ա: "a", բ: "b", գ: "g", դ: "d", ե: "e", զ: "z", է: "e", ը: "y", թ: "t",
  ժ: "zh", ի: "i", լ: "l", խ: "kh", ծ: "ts", կ: "k", հ: "h", ձ: "dz", ղ: "gh",
  ճ: "ch", մ: "m", յ: "y", ն: "n", շ: "sh", ո: "o", չ: "ch", պ: "p", ջ: "j",
  ռ: "r", ս: "s", վ: "v", տ: "t", ր: "r", ց: "ts", ու: "u", փ: "p", ք: "q",
  օ: "o", ֆ: "f", և: "ev",
};

const RUSSIAN_MAP: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh",
  щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

const ARMENIAN_RE = /[\u0530-\u058f]/;
const CYRILLIC_RE = /[\u0400-\u052f]/;

function transliterate(text: string): string {
  let out = "";
  for (const ch of text.toLowerCase()) {
    if (ARMENIAN_MAP[ch] !== undefined) out += ARMENIAN_MAP[ch];
    else if (RUSSIAN_MAP[ch] !== undefined) out += RUSSIAN_MAP[ch];
    else out += ch;
  }
  return out;
}

/** Latin-only, lowercased, punctuation-collapsed form used for comparison. */
export function normalizeAddressKey(input: string): string {
  const latin = transliterate(input);
  return latin
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+\s*/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Expanding exact street-name abbreviations to their OSM long form helps
 *  Nominatim match "Azatamartikneri Ave 34" and "Azatamartikneri 34". */
const STREET_ABBREVIATIONS: Array<[RegExp, string]> = [
  [/\bave\b\.?/i, "avenue"],
  [/\bst\b\.?/i, "street"],
  [/\bstr\b\.?/i, "street"],
  [/\bpr\b\.?/i, "prospekt"],
  [/\bpr-t\b\.?/i, "prospekt"],
];

function expandAbbreviations(input: string): string {
  let out = input;
  for (const [pattern, replacement] of STREET_ABBREVIATIONS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export type GeocodeQueryVariants = {
  /** The user's original query, trimmed. */
  original: string;
  /** A Latin (transliterated) variant, present only when it differs. */
  latin: string | null;
  /** Abbreviation-expanded Latin variant, present only when it differs. */
  expanded: string | null;
  /** Normalized comparison key. */
  key: string;
};

/**
 * Build the query variants for the geocoder. The caller issues the original
 * query first and falls back to the Latin variants so a search typed in any
 * script resolves to the same Armenian building.
 */
export function geocodeQueryVariants(raw: string): GeocodeQueryVariants {
  const original = raw.trim();
  const hasArmenianOrCyrillic = ARMENIAN_RE.test(original) || CYRILLIC_RE.test(original);
  const latinRaw = hasArmenianOrCyrillic ? transliterate(original) : null;
  const latin = latinRaw ? latinRaw.replace(/\s+/g, " ").trim() : null;
  const expandedBase = expandAbbreviations(latin ?? original);
  const expanded =
    expandedBase.toLowerCase() !== (latin ?? original).toLowerCase()
      ? expandedBase
      : null;
  return {
    original,
    latin: latin && latin.toLowerCase() !== original.toLowerCase() ? latin : null,
    expanded,
    key: normalizeAddressKey(original),
  };
}

/** True when two address strings refer to the same normalized street/number. */
export function addressesMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  return normalizeAddressKey(a) === normalizeAddressKey(b);
}
