export type RecentAddressParts = { title: string; subtitle: string };

const COUNTRY_SUFFIXES = new Set(["armenia", "russia", "france", "usa"]);

function trimPart(p: string): string {
  return p.trim();
}

export function formatRecentAddress(raw: string): RecentAddressParts {
  const parts = raw.split(",").map(trimPart).filter(Boolean);

  // Drop consecutive duplicate parts (case-insensitive).
  const deduped: string[] = [];
  for (const part of parts) {
    const previous = deduped[deduped.length - 1];
    if (previous && previous.toLowerCase() === part.toLowerCase()) continue;
    deduped.push(part);
  }

  // Drop a trailing country suffix.
  const withoutCountry =
    deduped.length && COUNTRY_SUFFIXES.has(deduped[deduped.length - 1].toLowerCase())
      ? deduped.slice(0, -1)
      : deduped;

  const title = withoutCountry.slice(0, 2).join(", ");
  const subtitle = withoutCountry.slice(2).join(", ");

  return { title, subtitle };
}
