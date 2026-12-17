import { ESO_ENCHANTS } from '@/data/esoEnchants';
import { ESO_RACES } from '@/data/esoRaces';
import { getClassForSkillLine } from '@/data/esoClasses';
import {
  ClassName,
  ClassSkillLine,
  MAIN_BAR_SLOTS,
  BACK_BAR_SLOTS,
  MundusStone,
  RoleType,
  type FightPlayerStuff,
  type GearPiece,
  type RaidPlayer,
  type SetSlot,
  type SkillAbilityId,
  type Skills,
} from '@/features/template/raidTemplate';
import {
  getCachedCatalogItem,
  type CatalogSetSummary,
} from '@/lib/esoSetCatalog';
import { getSkillAbilityById, getSkillAbilityDescription } from '@/lib/esoSkills';
import { getSetSummary } from '@/lib/critDamage';

const TARGET_ARMOR = 18_200;
const MAJOR_BREACH_PENETRATION = 5_948;
const MINOR_BREACH_PENETRATION = 2_974;
const CRUSHER_TWO_HANDED_BASE = 1_622;
const CRUSHER_ONE_HANDED_BASE = CRUSHER_TWO_HANDED_BASE / 2;
const crusherEnchantId = ESO_ENCHANTS.find((enchant) => enchant.name === 'Glyph of Crushing')?.id;
if (crusherEnchantId === undefined) throw new Error('Glyph of Crushing is missing from the enchant catalog');
const CRUSHER_ENCHANT_ID = String(crusherEnchantId);
const LIGHT_ARMOR_PENETRATION_PER_PIECE = 939;
const DIVINES_MUNDUS_BONUS_PER_PIECE = 0.091;
const LOVER_BASE_PENETRATION = 2_744;
const MACE_PENETRATION_PER_ONE_HANDED = 1_487;
const MAUL_PENETRATION = 2_974;
const SHARPENED_PENETRATION_ONE_HANDED = 1_638;
const SHARPENED_PENETRATION_TWO_HANDED = 3_276;
const SPLINTERED_SECRETS_PER_SKILL = 1_240;

const ARMOR_SLOTS = ['head', 'chest', 'waist', 'boots', 'shoulders', 'gloves', 'legs'] as const;
const FRONT_WEAPON_SLOTS = ['mainHandFrontBar', 'offHandFrontBar'] as const satisfies readonly SetSlot[];
const BACK_WEAPON_SLOTS = ['mainHandBackBar', 'offHandBackBar'] as const satisfies readonly SetSlot[];
const FRONT_SKILL_SLOTS = [...MAIN_BAR_SLOTS, 'MainBarUlt'] as const satisfies readonly (keyof Skills)[];
const BACK_SKILL_SLOTS = [...BACK_BAR_SLOTS, 'BackBarUlt'] as const satisfies readonly (keyof Skills)[];

type BarWeapon = { gear: GearPiece; equipType: string; weaponType: string; trait: string };
type BarWeaponPenetration = { mace: number; sharpened: number };
type SetEffectWithSummary = {
  summary: ReturnType<typeof getSetSummary>[number];
  set: CatalogSetSummary;
  effect: CatalogSetSummary['effects'][number];
};

export type ArmorPenetrationContribution = { source: string; value: number };
export type ArmorPenetrationBreakdown = {
  total: number;
  calculatedTotal: number;
  cap: number;
  overCap: number;
  contributions: ArmorPenetrationContribution[];
};

function getPlayerStuff(playerId: number, encounterPlayerStuff: FightPlayerStuff[]): FightPlayerStuff | undefined {
  return encounterPlayerStuff.find((stuff) => stuff.id === playerId);
}

function getBarSkillIds(playerStuff: FightPlayerStuff, slots: readonly (keyof Skills)[]): SkillAbilityId[] {
  return slots
    .map((slot) => playerStuff.competencies[slot])
    .filter((abilityId): abilityId is SkillAbilityId => abilityId !== '');
}

function getAllSlottedSkillIds(playerStuff: FightPlayerStuff): SkillAbilityId[] {
  return [
    ...getBarSkillIds(playerStuff, FRONT_SKILL_SLOTS),
    ...getBarSkillIds(playerStuff, BACK_SKILL_SLOTS),
  ];
}

function playerHasClass(player: RaidPlayer, className: ClassName): boolean {
  return Object.values(player.skillClasses).some((skillLine) => getClassForSkillLine(skillLine) === className);
}

function hasSkillLineOnBar(playerStuff: FightPlayerStuff, skillLine: ClassSkillLine): boolean {
  return [...getBarSkillIds(playerStuff, FRONT_SKILL_SLOTS), ...getBarSkillIds(playerStuff, BACK_SKILL_SLOTS)]
    .some((abilityId) => getSkillAbilityById(abilityId)?.skillLine === skillLine);
}

function hasSkillNameOnBar(playerStuff: FightPlayerStuff, skillName: string): boolean {
  return [...getBarSkillIds(playerStuff, FRONT_SKILL_SLOTS), ...getBarSkillIds(playerStuff, BACK_SKILL_SLOTS)]
    .some((abilityId) => getSkillAbilityById(abilityId)?.skillName.toLowerCase() === skillName.toLowerCase());
}

function hasEncounterSkillDescription(encounterPlayerStuff: FightPlayerStuff[], phrase: string): boolean {
  const normalizedPhrase = phrase.toLowerCase();
  return encounterPlayerStuff.some((stuff) => getAllSlottedSkillIds(stuff).some((abilityId) =>
    getSkillAbilityDescription(abilityId).toLowerCase().includes(normalizedPhrase)));
}

function getActiveSetEffects(
  playerStuff: FightPlayerStuff,
  catalogSets: CatalogSetSummary[],
): SetEffectWithSummary[] {
  return getSetSummary(playerStuff.sets, catalogSets).flatMap((summary) => {
    const set = catalogSets.find((candidate) => candidate.id === summary.id);
    if (!set) return [];
    return set.effects
      .filter((effect) => (
        summary.pieceCount >= effect.numberOfPiecesRequired
        && (!effect.isPerfected || summary.setName.toLowerCase().includes('perfected'))
      ))
      .map((effect) => ({ summary, set, effect }));
  });
}

function hasEncounterSetEffectDescription(
  encounterPlayerStuff: FightPlayerStuff[],
  catalogSets: CatalogSetSummary[],
  phrase: string,
): boolean {
  const normalizedPhrase = phrase.toLowerCase();
  return encounterPlayerStuff.some((stuff) => getActiveSetEffects(stuff, catalogSets).some(({ effect }) =>
    effect.description.toLowerCase().includes(normalizedPhrase)));
}

function hasEncounterDebuff(
  encounterPlayerStuff: FightPlayerStuff[],
  catalogSets: CatalogSetSummary[],
  debuff: string,
): boolean {
  return hasEncounterSkillDescription(encounterPlayerStuff, debuff)
    || hasEncounterSetEffectDescription(encounterPlayerStuff, catalogSets, debuff);
}

function getBarWeapons(
  playerStuff: FightPlayerStuff,
  slots: readonly SetSlot[],
): BarWeapon[] {
  return slots.flatMap((slot) => {
    const gear = playerStuff.sets[slot];
    if (gear.itemId === null || (slot.startsWith('offHand') && getCachedCatalogItem(gear.itemId, gear.trait)?.equipType === 'Two Hand')) {
      return [];
    }

    const item = getCachedCatalogItem(gear.itemId, gear.trait);
    if (!item || item.gearType !== 'weapon') return [];
    return [{
      gear,
      equipType: item.equipType,
      weaponType: item.weaponType,
      trait: gear.trait || item.trait,
    }];
  });
}

function getCrusherValueForWeapon(weapon: BarWeapon): number {
  if (weapon.gear.enchantment !== CRUSHER_ENCHANT_ID) return 0;
  const baseValue = weapon.equipType === 'Two Hand'
    ? CRUSHER_TWO_HANDED_BASE
    : CRUSHER_ONE_HANDED_BASE;
  return Math.floor(baseValue * (weapon.trait === 'Infused' ? 1.3 : 1));
}

function getEncounterCrusherContribution(encounterPlayerStuff: FightPlayerStuff[]): ArmorPenetrationContribution | null {
  let maximum: ArmorPenetrationContribution | null = null;
  for (const stuff of encounterPlayerStuff) {
    for (const [barName, slots] of [
      ['Front Bar', FRONT_WEAPON_SLOTS],
      ['Back Bar', BACK_WEAPON_SLOTS],
    ] as const) {
      for (const weapon of getBarWeapons(stuff, slots)) {
        const value = getCrusherValueForWeapon(weapon);
        if (value <= (maximum?.value ?? 0)) continue;
        const handLabel = weapon.equipType === 'Two Hand' ? 'two-handed' : 'one-handed';
        const infusedLabel = weapon.trait === 'Infused' ? 'Infused' : 'not Infused';
        maximum = {
          source: `Crusher Enchant (${handLabel}, ${infusedLabel}, ${barName})`,
          value,
        };
      }
    }
  }
  return maximum;
}

function getBarWeaponPenetration(
  playerStuff: FightPlayerStuff,
  slots: readonly SetSlot[],
): BarWeaponPenetration {
  let mace = 0;
  let sharpened = 0;
  for (const weapon of getBarWeapons(playerStuff, slots)) {
    const isTwoHanded = weapon.equipType === 'Two Hand';
    const weaponType = weapon.weaponType.toLowerCase();
    if (weaponType.includes('hammer') || weaponType.includes('mace') || weaponType.includes('maul')) {
      mace += isTwoHanded ? MAUL_PENETRATION : MACE_PENETRATION_PER_ONE_HANDED;
    }
    if (weapon.trait === 'Sharpened') {
      sharpened += isTwoHanded
        ? SHARPENED_PENETRATION_TWO_HANDED
        : SHARPENED_PENETRATION_ONE_HANDED;
    }
  }
  return { mace, sharpened };
}

function getWeaponPenetrationContribution(playerStuff: FightPlayerStuff): ArmorPenetrationContribution[] {
  const frontBar = getBarWeaponPenetration(playerStuff, FRONT_WEAPON_SLOTS);
  const backBar = getBarWeaponPenetration(playerStuff, BACK_WEAPON_SLOTS);
  const winningBar = frontBar.mace + frontBar.sharpened >= backBar.mace + backBar.sharpened
    ? { name: 'Front Bar', ...frontBar }
    : { name: 'Back Bar', ...backBar };

  return [
    ...(winningBar.mace ? [{ source: `Mace / Maul (${winningBar.name})`, value: winningBar.mace }] : []),
    ...(winningBar.sharpened ? [{ source: `Sharpened (${winningBar.name})`, value: winningBar.sharpened }] : []),
  ];
}

function getActivePenetrationValue(description: string): number {
  const normalizedDescription = description.replace(/\|c[0-9a-f]{6}/gi, '').replace(/\|r/gi, '');
  const match = /\bAdds\s+(?:[\d,]+\s*-\s*)?([\d,]+)\s+Offensive Penetration\b/i.exec(normalizedDescription);
  return match ? Number(match[1].replace(/,/g, '')) : 0;
}

function isArenaWeaponSet(set: CatalogSetSummary): boolean {
  return set.availableSlots.length > 0
    && set.availableSlots.every((slot) => /^(mainBar|backBar)Weapon\d+$/.test(slot));
}

function getSetPenetrationContributions(
  playerStuff: FightPlayerStuff,
  catalogSets: CatalogSetSummary[],
): ArmorPenetrationContribution[] {
  return getActiveSetEffects(playerStuff, catalogSets).flatMap(({ summary, set, effect }) => {
    const value = getActivePenetrationValue(effect.description);
    if (value === 0) return [];
    const source = isArenaWeaponSet(set)
      ? `Arena Weapon: ${summary.setName} (${effect.numberOfPiecesRequired} pieces)`
      : `${summary.setName} (${effect.numberOfPiecesRequired} pieces)`;
    return [{ source, value }];
  });
}

function countLightArmorPieces(playerStuff: FightPlayerStuff): number {
  return ARMOR_SLOTS.filter((slot) => {
    const gear = playerStuff.sets[slot];
    return getCachedCatalogItem(gear.itemId, gear.trait)?.armorWeight === 'light';
  }).length;
}

function countDivinesArmorPieces(playerStuff: FightPlayerStuff): number {
  return ARMOR_SLOTS.filter((slot) => {
    const gear = playerStuff.sets[slot];
    const item = getCachedCatalogItem(gear.itemId, gear.trait);
    return (gear.trait || item?.trait) === 'Divines';
  }).length;
}

function getSplinteredSecretsContribution(playerStuff: FightPlayerStuff): ArmorPenetrationContribution | null {
  const frontCount = getBarSkillIds(playerStuff, FRONT_SKILL_SLOTS)
    .filter((abilityId) => getSkillAbilityById(abilityId)?.skillLine === ClassSkillLine.HeraldOfTheTomes).length;
  const backCount = getBarSkillIds(playerStuff, BACK_SKILL_SLOTS)
    .filter((abilityId) => getSkillAbilityById(abilityId)?.skillLine === ClassSkillLine.HeraldOfTheTomes).length;
  const value = Math.max(frontCount, backCount) * SPLINTERED_SECRETS_PER_SKILL;
  return value ? { source: `Splintered Secrets (${Math.max(frontCount, backCount)} skills on one bar)`, value } : null;
}

function hasPlayerSetPieces(
  playerStuff: FightPlayerStuff,
  setName: string,
  requiredPieces: number,
  catalogSets: CatalogSetSummary[],
): boolean {
  const normalizedSetName = setName.toLowerCase();
  return getSetSummary(playerStuff.sets, catalogSets).some((summary) => (
    summary.setName.toLowerCase() === normalizedSetName && summary.pieceCount >= requiredPieces
  ));
}

function hasEncounterSetPieces(
  encounterPlayerStuff: FightPlayerStuff[],
  setName: string,
  requiredPieces: number,
  catalogSets: CatalogSetSummary[],
): boolean {
  return encounterPlayerStuff.some((stuff) => hasPlayerSetPieces(stuff, setName, requiredPieces, catalogSets));
}

function getClassSkillLineContribution(
  encounterPlayers: RaidPlayer[],
  encounterPlayerStuff: FightPlayerStuff[],
  className: ClassName,
  skillLine: ClassSkillLine,
  value: number,
  source: string,
  requireDps = false,
): ArmorPenetrationContribution | null {
  const hasEligiblePlayer = encounterPlayers.some((player) => {
    const stuff = getPlayerStuff(player.id, encounterPlayerStuff);
    return Boolean(
      stuff
      && (!requireDps || player.role === RoleType.DPS)
      && playerHasClass(player, className)
      && hasSkillLineOnBar(stuff, skillLine),
    );
  });
  return hasEligiblePlayer ? { source, value } : null;
}

function getGroupSkillNameContribution(
  encounterPlayers: RaidPlayer[],
  encounterPlayerStuff: FightPlayerStuff[],
  className: ClassName,
  skillName: string,
  value: number,
  source: string,
): ArmorPenetrationContribution | null {
  const hasEligiblePlayer = encounterPlayers.some((player) => {
    const stuff = getPlayerStuff(player.id, encounterPlayerStuff);
    return Boolean(stuff && playerHasClass(player, className) && hasSkillNameOnBar(stuff, skillName));
  });
  return hasEligiblePlayer ? { source, value } : null;
}

export function getArmorPenetrationBreakdown(
  player: RaidPlayer,
  playerStuff: FightPlayerStuff,
  encounterPlayers: RaidPlayer[],
  encounterPlayerStuff: FightPlayerStuff[],
  catalogSets: CatalogSetSummary[],
): ArmorPenetrationBreakdown {
  const contributions: ArmorPenetrationContribution[] = [];

  if (hasEncounterDebuff(encounterPlayerStuff, catalogSets, 'Major Breach')) {
    contributions.push({ source: 'Major Breach', value: MAJOR_BREACH_PENETRATION });
  }
  if (hasEncounterDebuff(encounterPlayerStuff, catalogSets, 'Minor Breach')) {
    contributions.push({ source: 'Minor Breach', value: MINOR_BREACH_PENETRATION });
  }

  const crusherContribution = getEncounterCrusherContribution(encounterPlayerStuff);
  if (crusherContribution) contributions.push(crusherContribution);

  if (hasEncounterSetPieces(encounterPlayerStuff, 'Roar of Alkosh', 5, catalogSets)) {
    contributions.push({ source: 'Roar of Alkosh', value: 6_000 });
  }
  if (hasEncounterSetPieces(encounterPlayerStuff, "Crimson Oath's Rive", 5, catalogSets)) {
    contributions.push({ source: "Crimson Oath's Rive", value: 3_541 });
  }
  if (hasEncounterSetPieces(encounterPlayerStuff, 'Tremorscale', 2, catalogSets)) {
    // Replace this fixed value when target armor is calculated.
    contributions.push({ source: 'Tremorscale', value: 2_648 });
  }

  const exploitation = getClassSkillLineContribution(
    encounterPlayers,
    encounterPlayerStuff,
    ClassName.Sorcerer,
    ClassSkillLine.DarkMagic,
    2_974,
    'Exploitation',
  );
  if (exploitation) contributions.push(exploitation);

  const runicSunder = getClassSkillLineContribution(
    encounterPlayers,
    encounterPlayerStuff,
    ClassName.Arcanist,
    ClassSkillLine.SoldierOfApocrypha,
    2_200,
    'Runic Sunder',
    true,
  );
  if (runicSunder) contributions.push(runicSunder);

  const crystalWeapon = getGroupSkillNameContribution(
    encounterPlayers,
    encounterPlayerStuff,
    ClassName.Sorcerer,
    'Crystal Weapon',
    1_000,
    'Crystal Weapon',
  );
  if (crystalWeapon) contributions.push(crystalWeapon);

  if (hasSkillLineOnBar(playerStuff, ClassSkillLine.GraveLord)) {
    contributions.push({ source: 'Dismember', value: 3_271 });
  }
  contributions.push({ source: 'Piercing (CP)', value: 700 });
  if (ESO_RACES.find((race) => race.id === player.race)?.name === 'Bosmer') {
    contributions.push({ source: 'Wood Elf Racial', value: 950 });
  }

  const lightArmorPieces = countLightArmorPieces(playerStuff);
  if (lightArmorPieces) {
    contributions.push({
      source: `Light Armor (${lightArmorPieces} ${lightArmorPieces === 1 ? 'piece' : 'pieces'})`,
      value: lightArmorPieces * LIGHT_ARMOR_PENETRATION_PER_PIECE,
    });
  }

  if (player.mundus === MundusStone.Lover) {
    const divinePieces = countDivinesArmorPieces(playerStuff);
    const value = Math.round(LOVER_BASE_PENETRATION * (1 + divinePieces * DIVINES_MUNDUS_BONUS_PER_PIECE));
    contributions.push({ source: `Lover (${divinePieces} Divines)`, value });
  }

  contributions.push(...getWeaponPenetrationContribution(playerStuff));
  const splinteredSecrets = getSplinteredSecretsContribution(playerStuff);
  if (splinteredSecrets) contributions.push(splinteredSecrets);
  contributions.push(...getSetPenetrationContributions(playerStuff, catalogSets));

  const calculatedTotal = contributions.reduce((total, contribution) => total + contribution.value, 0);
  return {
    total: Math.min(TARGET_ARMOR, calculatedTotal),
    calculatedTotal,
    cap: TARGET_ARMOR,
    overCap: Math.max(0, calculatedTotal - TARGET_ARMOR),
    contributions,
  };
}
