export interface RegexSessionAverages {
  avgQuant: number;
  avgRarity: number;
  avgPack: number;
  avgCurr: number;
  avgScarabs?: number;
  atlasDrops?: boolean;
  avgThreads?: number;
}

export function formatRegexAverageSummary(averages: RegexSessionAverages): string {
  const avgScarabs = averages.avgScarabs ?? 0;
  const parts = [
    `${averages.avgQuant.toFixed(0)}% ${averages.atlasDrops ? 'Atlas Drops' : 'Quantity'}`,
    `${averages.avgRarity.toFixed(0)}% Rarity`,
    `${averages.avgPack.toFixed(0)}% Pack Size`,
  ];

  if (averages.avgCurr > 0) {
    parts.push(`${averages.avgCurr.toFixed(0)}% More Currency`);
  }
  if (averages.atlasDrops && averages.avgThreads !== undefined) {
    parts.push(`${averages.avgThreads.toFixed(0)}% More Threads`);
  }
  if (!averages.atlasDrops && avgScarabs > 0) {
    parts.push(`${avgScarabs.toFixed(0)}% Scarabs`);
  }

  return parts.join(' · ');
}

export interface RegexSlamMapState {
  isCorrupted: boolean;
  isNightmare: boolean;
}

export function isSlamUnavailableForSession(maps: RegexSlamMapState[]): boolean {
  return maps.length > 0 && maps.every((map) => map.isCorrupted || map.isNightmare);
}
