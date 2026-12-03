import type { MapPoint } from './types.js';

const aliases: Record<string, string> = {
  atms: 'atm', cards: 'card', collectibles: 'collectible', flamingos: 'flamingo',
  garages: 'garage', hotels: 'hotel', locations: 'location', magazines: 'magazine',
  meteorites: 'meteorite', packages: 'package', races: 'race', scans: 'scan',
  shops: 'shop', stations: 'station', stunts: 'stunt', stores: 'store',
  treasures: 'treasure', vehicles: 'vehicle', weapons: 'weapon'
};

/** Normalize spelling, accents and punctuation for English map searches. */
export function normalize(value: string) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .split(' ').map(term => Object.hasOwn(aliases, term) ? aliases[term] : term).join(' ');
}

/** Index names separately for ranking exact matches ahead of related locations. */
export function searchFields(title: string, ...details: (string | undefined)[]) {
  return { searchTitle: normalize(title), searchWords: normalize([title, ...details].filter(Boolean).join(' ')) };
}

/** Match every query term across the name, area, category and searchable notes. */
export function matchesSearch(point: MapPoint, terms: string[]) {
  return terms.every(term => point.searchWords.includes(term));
}
