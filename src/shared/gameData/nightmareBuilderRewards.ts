import catalogue from './covensMapRewards.json';

// Base rewards per Nightmare affix in the Atlas Drops map pool.
export interface NightmareMapRewards {
  atlasDrops: number;
  rarity: number;
  pack: number;
  currency?: number;
  threads?: number;
  maps?: number;
}

export interface CovensAffix {
  id: string;
  pool: string;
  side: string;
  name: string;
  stats: readonly string[];
  rewards: NightmareMapRewards;
}

export const COVENS_AFFIXES: readonly CovensAffix[] = catalogue.mods;

export const presetAffixes: Readonly<Record<string, string>> = {
  hap: 'MapUberModShaperTouched',
  syn: 'MapUberModSynthMiniboss',
  rch: 'MapUberModExarch',
  wni: 'MapUberModDrowningOrbs',
  maxres: 'MapUberModMinusMax',
  maven: 'MapUberModMavenFollower',
  xpir: 'MapUberModMonsterDebuffSpeed',
  kat: 'MapUberModMonsterAttackBlock',
  fph: 'MapUberModReflect',
  life: 'MapUberModMonsterLife',
  sks: 'MapUberModLessFlaskEffect',
  wb: 'MapUberModSawblades',
  tunn: 'MapUberModJuggernaut',
  eteor: 'MapUberModFlaskMeteor',
  chain3: 'MapUberModChain',
  poss: 'MapUberModPossessedBoss',
  aoe: 'MapUberModProjAOE',
  mondam: 'MapUberModMonsterDamage',
  speed: 'MapUberModTurbo',
  labyhaz: 'MapUberModLabyrinthHazards',
  expres: 'MapUberModMinusMax',
  penet: 'MapUberModEleDamagePenetration',
  afflict: 'MapUberModMonsterAilments',
  volati: 'MapUberModVolatiles',
  curses: 'MapUberModCurses',
  defenc: 'MapUberModGlobalDefences',
  bufscar: 'MapUberModBuffExpiry',
  marked: 'MapUberModPlayerMarked',
  grasp: 'MapUberModVines',
  shield: 'MapUberModLifeAsEnergyShield',
  oppress: 'MapUberModMonsterSuppress',
  protect: 'MapUberModResistancePDR',
  powchg: 'MapUberModPowerCharges',
  frenzchg: 'MapUberModFrenzyCharges',
  endchg: 'MapUberModEnduranceCharges',
  shrine: 'MapUberModShrineBuff',
};

export const NIGHTMARE_BUILDER_REWARDS: Readonly<Record<string, NightmareMapRewards | undefined>> =
  Object.fromEntries(Object.entries(presetAffixes).map(([preset, id]) => [
    preset, COVENS_AFFIXES.find(affix => affix.id === id)?.rewards,
  ]));
