import goldenPortrait from "../assets/pet-banner.jpg";
import beaglePortrait from "../assets/dog-beagle.jpg";
import companionPortrait from "../assets/dog-companion.jpg";

export const HERO_DOG_PORTRAIT = goldenPortrait;

const PORTRAIT_POOL = [goldenPortrait, beaglePortrait, companionPortrait];

export function getDogPortrait(breed?: string | null, seed?: string | number): string {
  const b = (breed || "").toLowerCase();
  if (b.includes("beagle") || b.includes("pug") || b.includes("dachshund") || b.includes("corgi") || b.includes("spaniel")) {
    return beaglePortrait;
  }
  if (
    b.includes("shepherd") ||
    b.includes("pariah") ||
    b.includes("indie") ||
    b.includes("husky") ||
    b.includes("pit") ||
    b.includes("rottweiler") ||
    b.includes("doberman")
  ) {
    return companionPortrait;
  }
  if (b.includes("golden") || b.includes("labrador") || b.includes("retriever")) {
    return goldenPortrait;
  }
  if (seed !== undefined && seed !== null) {
    const str = String(seed);
    let hash = 0;
    for (let i = 0; i < str.length; i += 1) {
      hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return PORTRAIT_POOL[hash % PORTRAIT_POOL.length];
  }
  return goldenPortrait;
}
