export const PLATFORM_IDS = ["linkedin", "blog", "substack", "x"] as const;

export type PlatformId = (typeof PLATFORM_IDS)[number];

export type PlatformCapability = "direct_post" | "export_only" | "coming_soon";

export type PlatformInfo = {
  id: PlatformId;
  name: string;
  capability: PlatformCapability;
  badge: string;
  description: string;
  limit: number;
  glyph: string;
};

export const PLATFORMS: PlatformInfo[] = [
  {
    id: "linkedin",
    name: "LinkedIn",
    capability: "direct_post",
    badge: "Direct post",
    description: "A clean post with a strong first line, short paragraphs, and a few hashtags.",
    limit: 3000,
    glyph: "in",
  },
  {
    id: "blog",
    name: "Blog",
    capability: "export_only",
    badge: "Copy and export",
    description: "A titled article with sections, ready to copy or download.",
    limit: 20000,
    glyph: "Aa",
  },
  {
    id: "substack",
    name: "Substack",
    capability: "export_only",
    badge: "Copy and export",
    description: "A newsletter issue with a subtitle and a closing, ready to paste.",
    limit: 20000,
    glyph: "Ss",
  },
  {
    id: "x",
    name: "X",
    capability: "coming_soon",
    badge: "Coming soon",
    description: "Threads are not in this version.",
    limit: 280,
    glyph: "X",
  },
];

export function platformById(id: string) {
  return PLATFORMS.find((platform) => platform.id === id) ?? null;
}

export function isPlatformId(id: string): id is PlatformId {
  return PLATFORM_IDS.includes(id as PlatformId);
}
