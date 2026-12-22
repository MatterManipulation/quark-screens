// Icons: Lucide (ISC; older glyphs MIT from Feather, see THIRD-PARTY-NOTICES.md)
// and Matter's own sign, logo, quarks and gluon (MIT, Matter contributors). All on a
// 24-unit grid with a 2-unit round stroke in currentColor; the logo is a picture
// masking currentColor. Agents' engine marks are their owners' and are not bundled.
import lucide from "./icons-lucide.json" with { type: "json" };
import { matterLogoPng } from "./matter-logo.js";

type Catalog = {
  readonly version: string;
  readonly icons: Record<string, string>;
  readonly tags: Record<string, readonly string[]>;
};
const lucideCatalog = lucide as Catalog;

const matterIcons: Record<string, { readonly markup: string; readonly tags: readonly string[] }> = {
  "matter:mark": {
    markup:
      '<path d="M16.125 12.75c0 3.375-3.375 6-7.125 5.625S2.25 15.375 2.25 12M7.875 11.25c0-3.375 3.375-6 7.125-5.625S21.75 8.625 21.75 12"/><circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/>',
    tags: ["matter", "sign", "logo", "galaxy"],
  },
  // Matter's dot field, as Matter draws it: the picture's light lets the colour through.
  // `{id}` is the mask's ID, made unique per drawing by iconMarkup's key.
  "matter:logo": {
    markup: `<defs><mask id="{id}" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><image href="${matterLogoPng}" width="24" height="24"/></mask></defs><rect width="24" height="24" fill="currentColor" stroke="none" mask="url(#{id})"/>`,
    tags: ["matter", "logo", "mark", "galaxy", "dots", "brand"],
  },
  "matter:quarks": {
    markup:
      '<path d="M9.5 5.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M3 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M16 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M10.77 7.68L6.73 14.82M13.23 7.68l4.04 7.14M8 17h8"/>',
    tags: ["quarks", "apps", "matter"],
  },
  "matter:gluon": {
    markup:
      '<path d="M2 6.5c4 0 8 3 8 8a3 3 0 0 1-6 0c0-5 4-8 8-8s8 3 8 8a3 3 0 0 1-6 0c0-5 4-8 8-8"/>',
    tags: ["gluon", "attachment", "matter"],
  },
  "matter:agent": {
    markup:
      '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/>',
    tags: ["agent", "ai", "spark", "star", "matter"],
  },
  "matter:away": {
    markup:
      '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M12 13V7m3 3-3 3-3-3M12 17v4M8 21h8"/>',
    tags: ["away", "desktop", "minimize", "windows", "matter"],
  },
  "matter:waiting": {
    markup:
      '<path d="M10.1 2.182a10 10 0 0 1 3.8 0M13.9 21.818a10 10 0 0 1-3.8 0M17.609 3.721a10 10 0 0 1 2.69 2.7M2.182 13.9a10 10 0 0 1 0-3.8M20.279 17.609a10 10 0 0 1-2.7 2.69M21.818 10.1a10 10 0 0 1 0 3.8M3.721 6.391a10 10 0 0 1 2.7-2.69M6.391 20.279a10 10 0 0 1-2.69-2.7"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/>',
    tags: ["waiting", "pending", "loading", "status", "matter"],
  },
  "matter:current": {
    markup: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/>',
    tags: ["current", "step", "active", "status", "matter"],
  },
  "matter:theme": {
    markup:
      '<circle cx="12" cy="12" r="10"/><path d="M12 18a6 6 0 0 0 0-12v12z" fill="currentColor"/>',
    tags: ["theme", "appearance", "contrast", "mode", "matter"],
  },
  "matter:linux": {
    markup:
      '<path d="M12 2c-2.5 0-4 2-4 4.5 0 1.8-.7 3-1.8 4.5C5 12.6 4 14.5 4 16.5 4 19.5 7.6 22 12 22s8-2.5 8-5.5c0-2-1-3.9-2.2-5.5C16.7 9.5 16 8.3 16 6.5 16 4 14.5 2 12 2Z"/><path d="M10.5 6h.01M13.5 6h.01M11 8.5l1 1 1-1M9 14c0 3 1.3 5 3 5s3-2 3-5"/>',
    tags: ["linux", "penguin", "computer", "device", "matter"],
  },
  "matter:mini-pc": {
    markup: '<rect width="18" height="12" x="3" y="6" rx="2.5"/><path d="M7.5 12h.01"/>',
    tags: ["mini", "pc", "mac-mini", "computer", "device", "matter"],
  },
  "matter:workstation": {
    markup:
      '<rect width="18" height="14" x="3" y="5" rx="2"/><path d="M7 15h.01M11 15h.01M15 15h.01"/>',
    tags: ["workstation", "mac-studio", "studio", "computer", "device", "matter"],
  },
  // Lucide draws these six anew in the version bundled here; Matter keeps the shapes below.
  "matter:help": {
    markup:
      '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
    tags: ["help", "question", "about", "info", "matter"],
  },
  "matter:question": {
    markup:
      '<path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
    tags: ["question", "ask", "message", "chat", "matter"],
  },
  "matter:link": {
    markup:
      '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    tags: ["link", "chain", "url", "matter"],
  },
  "matter:devices": {
    markup: '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/>',
    tags: ["devices", "phone", "smartphone", "mobile", "device", "matter"],
  },
  "matter:fast": {
    markup:
      '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" fill="currentColor"/>',
    tags: ["fast", "zap", "lightning", "bolt", "speed", "matter"],
  },
  "matter:stop": {
    markup: '<rect width="14" height="14" x="5" y="5" rx="2" fill="currentColor"/>',
    tags: ["stop", "square", "end", "matter"],
  },
};

export const lucideVersion = lucideCatalog.version;
export const matterIconNames: readonly string[] = Object.keys(matterIcons);

/** An icon's SVG markup; `key` keeps the IDs inside one drawing apart from another's. */
export function iconMarkup(name: string, key = "0"): string | undefined {
  const own = matterIcons[name]?.markup;
  if (own === undefined) return lucideCatalog.icons[name];
  return own.includes("{id}")
    ? own.replaceAll("{id}", `screens-${name.replace(/\W/g, "-")}-${key.replace(/\W/g, "")}`)
    : own;
}

export function isIcon(name: string): boolean {
  return iconMarkup(name) !== undefined;
}

export const iconCount = Object.keys(lucideCatalog.icons).length + Object.keys(matterIcons).length;

function scoreIconWord(name: string, tags: readonly string[], word: string): number {
  if (name === word) return 10;
  if (name.split(/[-:]/).includes(word)) return 6;
  if (name.includes(word)) return 3;
  if (tags.includes(word)) return 2;
  if (tags.some((tag) => tag.includes(word))) return 1;
  return 0;
}

/** Names whose name or tags match every word of the query, best matches first. */
export function searchIcons(query: string, limit = 24): string[] {
  const words = query
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (!words.length) return [];
  const scored: [string, number][] = [];
  const consider = (name: string, tags: readonly string[]) => {
    let score = 0;
    for (const word of words) {
      const hit = scoreIconWord(name, tags, word);
      if (!hit) return;
      score += hit;
    }
    scored.push([name, score - name.length / 100]);
  };
  for (const [name, icon] of Object.entries(matterIcons)) consider(name, icon.tags);
  for (const name of Object.keys(lucideCatalog.icons))
    consider(name, lucideCatalog.tags[name] ?? []);
  return scored
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name]) => name);
}

/** Up to `limit` known icons nearest an unknown name, using the same word match as search. */
export function nearestIcons(
  raw: string,
  limit = 3,
  accept: (name: string) => boolean = isIcon,
): string[] {
  const words = [
    ...new Set(
      raw
        .toLowerCase()
        .split(/[\s,:-]+/)
        .filter(Boolean),
    ),
  ];
  if (!words.length) return [];
  const all: [string, number][] = [];
  const partial: [string, number][] = [];
  const consider = (name: string, tags: readonly string[]) => {
    if (!accept(name)) return;
    let score = 0;
    let hits = 0;
    for (const word of words) {
      const hit = scoreIconWord(name, tags, word);
      if (hit > 0) {
        score += hit;
        hits++;
      }
    }
    if (hits === words.length) all.push([name, score - name.length / 100]);
    else if (hits > 0) partial.push([name, hits * 20 + score - name.length / 100]);
  };
  for (const [name, icon] of Object.entries(matterIcons)) consider(name, icon.tags);
  for (const name of Object.keys(lucideCatalog.icons))
    consider(name, lucideCatalog.tags[name] ?? []);
  const pick = all.length ? all : partial;
  return pick
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name]) => name);
}

/** Plain refusal for an unknown icon name, naming up to three nearest matches when any exist. */
export function unknownIconMessage(
  name: string,
  accept: (name: string) => boolean = isIcon,
): string {
  const near = nearestIcons(name, 3, accept);
  return `${name} isn't a known icon.${near.length ? ` Did you mean ${near.join(", ")}?` : " Search kit icons."}`;
}

/** Comma-separated icon lookup: one batch call resolves several terms at once. */
export function searchIconGroups(
  query: string,
  perTerm = 8,
  maxTerms = 16,
): { readonly groups: Record<string, string[]>; readonly omitted: readonly string[] } {
  const groups: Record<string, string[]> = {};
  const omitted: string[] = [];
  for (const raw of query.split(",")) {
    const term = raw.trim();
    if (!term || term in groups || omitted.includes(term)) continue;
    if (Object.keys(groups).length >= maxTerms) omitted.push(term);
    else groups[term] = searchIcons(term, perTerm);
  }
  return { groups, omitted };
}
