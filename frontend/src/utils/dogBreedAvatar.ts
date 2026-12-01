import beaglePortrait from "../assets/breeds/beagle.jpg";
import germanShepherdPortrait from "../assets/breeds/german-shepherd.jpg";
import goldenRetrieverPortrait from "../assets/breeds/golden-retriever.jpg";
import huskyPortrait from "../assets/breeds/husky.jpg";
import indiePortrait from "../assets/breeds/indie.jpg";
import labradorPortrait from "../assets/breeds/labrador.jpg";
import pitbullPortrait from "../assets/breeds/pitbull.jpg";
import pugPortrait from "../assets/breeds/pug.jpg";

export const BREED_PORTRAITS = {
  beagle: beaglePortrait,
  "german-shepherd": germanShepherdPortrait,
  "golden-retriever": goldenRetrieverPortrait,
  husky: huskyPortrait,
  indie: indiePortrait,
  labrador: labradorPortrait,
  pitbull: pitbullPortrait,
  pug: pugPortrait,
} as const;

export type BreedPortraitKey = keyof typeof BREED_PORTRAITS;

const BREED_ALIASES: ReadonlyArray<{ key: BreedPortraitKey; aliases: readonly string[] }> = [
  {
    key: "husky",
    aliases: ["husky", "siberian husky", "alaskan husky", "ski", "huskie", "huskies", "siberian"],
  },
  {
    key: "pitbull",
    aliases: [
      "pitbull",
      "pit bull",
      "american pit bull terrier",
      "american pitbull terrier",
      "american staffordshire terrier",
      "american staffordshire",
      "staffy",
      "staffordshire bull terrier",
      "amstaff",
      "pit",
    ],
  },
  {
    key: "golden-retriever",
    aliases: ["golden retriever", "golden", "retriever", "golden retreiver"],
  },
  {
    key: "labrador",
    aliases: [
      "labrador retriever",
      "labrador",
      "lab",
      "chocolate lab",
      "black lab",
      "yellow lab",
      "labradour",
    ],
  },
  {
    key: "german-shepherd",
    aliases: ["german shepherd", "german shepherd dog", "gsd", "alsatian", "german shepard"],
  },
  { key: "beagle", aliases: ["beagle", "beagal"] },
  { key: "pug", aliases: ["pug", "pugg"] },
  {
    key: "indie",
    aliases: ["indie", "indian pariah", "indian pariah dog", "desidog", "desi dog", "mixed", "mixed breed", "mutt"],
  },
];

export const DOG_BREED_ALIASES = BREED_ALIASES.flatMap(({ key, aliases }) =>
  aliases.map((alias) => ({ key, alias })),
);

function normalizeBreed(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function editDistance(left: string, right: string): number {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitutionCost = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + substitutionCost,
      );
    }
    previous = current;
  }
  return previous[right.length];
}

function aliasScore(query: string, alias: string): number {
  if (query === alias) return 10_000 + alias.length;
  if (` ${query} `.includes(` ${alias} `)) return 8_000 + alias.length;
  if (query.length >= 3 && alias.includes(query)) return 4_000 + query.length;

  const queryTokens = query.split(" ");
  const aliasTokens = alias.split(" ");
  let score = 0;
  for (const token of queryTokens) {
    let best = 0;
    for (const candidate of aliasTokens) {
      if (token === candidate) {
        best = Math.max(best, 100);
      } else if (token.length >= 3 && candidate.startsWith(token)) {
        best = Math.max(best, 70);
      } else if (candidate.length >= 3 && token.startsWith(candidate)) {
        best = Math.max(best, 60);
      } else {
        const distance = editDistance(token, candidate);
        const limit = token.length >= 6 ? 2 : 1;
        if (distance <= limit) best = Math.max(best, 50 - distance * 10);
      }
    }
    if (!best) return 0;
    score += best;
  }
  return score + Math.min(alias.length, 30);
}

export function resolveDogBreedPortraitKey(breed?: string | null): BreedPortraitKey {
  const query = normalizeBreed(breed || "");
  if (!query) return "indie";

  let bestKey: BreedPortraitKey = "indie";
  let bestScore = 0;
  for (const group of BREED_ALIASES) {
    for (const rawAlias of group.aliases) {
      const score = aliasScore(query, normalizeBreed(rawAlias));
      if (score > bestScore) {
        bestScore = score;
        bestKey = group.key;
      }
    }
  }
  return bestKey;
}

export function getDogPortrait(breed?: string | null): string {
  return BREED_PORTRAITS[resolveDogBreedPortraitKey(breed)];
}

export const DEFAULT_DOG_PORTRAIT = BREED_PORTRAITS.indie;
export const HERO_DOG_PORTRAIT = BREED_PORTRAITS["golden-retriever"];
