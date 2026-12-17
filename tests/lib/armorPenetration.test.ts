import { describe, expect, it } from 'vitest';
import { ClassSkillLine, createEmptyFightPlayerStuff, createEmptyPlayer } from '@/features/template/raidTemplate';
import {
  fetchSetCatalogIndex,
  getSlotItemOptions,
  type CatalogSetItem,
  type CatalogSetSummary,
} from '@/lib/esoSetCatalog';
import { getArmorPenetrationBreakdown } from '@/lib/armorPenetration';

async function getCatalog(): Promise<CatalogSetSummary[]> {
  return (await fetchSetCatalogIndex()).sets;
}

async function findSetItem(
  setId: number,
  slot: Parameters<typeof getSlotItemOptions>[0],
  predicate: (item: CatalogSetItem) => boolean,
): Promise<CatalogSetItem> {
  const items = await getSlotItemOptions(slot, setId);
  const item = items.find(predicate);
  if (!item) throw new Error(`No matching item in set ${setId} for ${slot}`);
  return item;
}

function equipItem(
  playerStuff: ReturnType<typeof createEmptyFightPlayerStuff>,
  slot: keyof ReturnType<typeof createEmptyFightPlayerStuff>['sets'],
  item: CatalogSetItem,
  enchantment = '',
): void {
  playerStuff.sets[slot] = {
    itemId: item.id,
    trait: item.trait,
    enchantment,
    poison: '',
  };
}

describe('armor penetration calculator', () => {
  it('only counts static set penetration bonuses when their piece threshold is met', async () => {
    const catalogSets = await getCatalog();
    const player = createEmptyPlayer(1);
    const playerStuff = createEmptyFightPlayerStuff(player);
    const shatteredFate = catalogSets.find((set) => set.setName === 'Shattered Fate');
    expect(shatteredFate).toBeDefined();

    const slots = ['head', 'chest', 'waist', 'boots', 'shoulders'] as const;
    for (const slot of slots) {
      const item = await findSetItem(shatteredFate!.id, slot, () => true);
      equipItem(playerStuff, slot, item);
    }

    const fivePieceBreakdown = getArmorPenetrationBreakdown(
      player, playerStuff, [player], [playerStuff], catalogSets,
    );
    expect(fivePieceBreakdown.contributions).toContainEqual({
      source: 'Shattered Fate (5 pieces)',
      value: 7_918,
    });

    playerStuff.sets.shoulders = { itemId: null, enchantment: '' };
    const fourPieceBreakdown = getArmorPenetrationBreakdown(
      player, playerStuff, [player], [playerStuff], catalogSets,
    );
    expect(fourPieceBreakdown.contributions).not.toContainEqual(expect.objectContaining({
      source: expect.stringContaining('Shattered Fate'),
    }));
  });

  it('parses perfected arena weapon penetration from its active two-handed bonus', async () => {
    const catalogSets = await getCatalog();
    const player = createEmptyPlayer(1);
    const playerStuff = createEmptyFightPlayerStuff(player);
    const arenaSet = catalogSets.find((set) => set.setName === 'Perfected Crushing Wall');
    expect(arenaSet).toBeDefined();
    const weapon = await findSetItem(
      arenaSet!.id,
      'mainHandFrontBar',
      (item) => item.equipType === 'Two Hand',
    );
    equipItem(playerStuff, 'mainHandFrontBar', weapon);
    equipItem(playerStuff, 'offHandFrontBar', weapon);

    const breakdown = getArmorPenetrationBreakdown(player, playerStuff, [player], [playerStuff], catalogSets);
    expect(breakdown.contributions).toContainEqual({
      source: 'Arena Weapon: Perfected Crushing Wall (2 pieces)',
      value: 1_190,
    });
  });

  it('scales Crusher by weapon hand and Infused trait', async () => {
    const catalogSets = await getCatalog();
    const hawksEye = catalogSets.find((set) => set.setName === "Hawk's Eye");
    expect(hawksEye).toBeDefined();
    const player = createEmptyPlayer(1);
    const playerStuff = createEmptyFightPlayerStuff(player);
    const cases = [
      { equipType: 'Two Hand', weaponType: 'Bow', trait: 'Charged', expected: 1_622 },
      { equipType: 'Two Hand', weaponType: 'Bow', trait: 'Infused', expected: 2_108 },
      { equipType: 'One Hand', weaponType: 'Hammer', trait: 'Charged', expected: 811 },
      { equipType: 'One Hand', weaponType: 'Hammer', trait: 'Infused', expected: 1_054 },
    ] as const;

    for (const testCase of cases) {
      const weapon = await findSetItem(
        hawksEye!.id,
        'mainHandFrontBar',
        (item) => item.equipType === testCase.equipType
          && item.weaponType === testCase.weaponType
          && item.trait === testCase.trait,
      );
      equipItem(playerStuff, 'mainHandFrontBar', weapon, '8');
      const breakdown = getArmorPenetrationBreakdown(player, playerStuff, [player], [playerStuff], catalogSets);
      expect(breakdown.contributions.find(({ source }) => source.startsWith('Crusher Enchant'))?.value)
        .toBe(testCase.expected);
      playerStuff.sets.mainHandFrontBar = { itemId: null, enchantment: '' };
    }
  });

  it('chooses the bar with the highest combined mace and sharpened penetration', async () => {
    const catalogSets = await getCatalog();
    const hawksEye = catalogSets.find((set) => set.setName === "Hawk's Eye");
    expect(hawksEye).toBeDefined();
    const player = createEmptyPlayer(1);
    const playerStuff = createEmptyFightPlayerStuff(player);

    const frontMainMace = await findSetItem(
      hawksEye!.id,
      'mainHandFrontBar',
      (item) => item.equipType === 'One Hand' && item.weaponType === 'Hammer' && item.trait === 'Sharpened',
    );
    const frontOffMace = await findSetItem(
      hawksEye!.id,
      'offHandFrontBar',
      (item) => item.equipType === 'One Hand' && item.weaponType === 'Hammer' && item.trait !== 'Sharpened',
    );
    const backMaul = await findSetItem(
      hawksEye!.id,
      'mainHandBackBar',
      (item) => item.equipType === 'Two Hand' && item.weaponType === 'Two Handed Hammer' && item.trait === 'Sharpened',
    );

    equipItem(playerStuff, 'mainHandFrontBar', frontMainMace);
    equipItem(playerStuff, 'offHandFrontBar', frontOffMace);
    equipItem(playerStuff, 'mainHandBackBar', backMaul);
    equipItem(playerStuff, 'offHandBackBar', backMaul);

    const breakdown = getArmorPenetrationBreakdown(player, playerStuff, [player], [playerStuff], catalogSets);
    expect(breakdown.contributions).toContainEqual({
      source: 'Mace / Maul (Back Bar)',
      value: 2_974,
    });
    expect(breakdown.contributions).toContainEqual({
      source: 'Sharpened (Back Bar)',
      value: 3_276,
    });
    expect(breakdown.contributions.some(({ source }) => source.includes('Front Bar'))).toBe(false);
  });

  it('applies encounter buffs and crusher using the best weapon setup', async () => {
    const catalogSets = await getCatalog();
    const templar = createEmptyPlayer(1);
    templar.skillClasses.MainSkillClass = ClassSkillLine.AedricSpear;
    const templarStuff = createEmptyFightPlayerStuff(templar);
    templarStuff.competencies.MainBar1 = 41477;
    templarStuff.competencies.MainBar2 = 41497;

    const sorcerer = createEmptyPlayer(2);
    sorcerer.skillClasses.MainSkillClass = ClassSkillLine.DarkMagic;
    const sorcererStuff = createEmptyFightPlayerStuff(sorcerer);
    sorcererStuff.competencies.MainBar1 = 29_844;
    sorcererStuff.competencies.MainBar2 = 47_560;

    const arcanist = createEmptyPlayer(3);
    arcanist.skillClasses.MainSkillClass = ClassSkillLine.SoldierOfApocrypha;
    const arcanistStuff = createEmptyFightPlayerStuff(arcanist);
    arcanistStuff.competencies.MainBar1 = 40_183_430;

    const crusherSet = catalogSets.find((set) => set.setName === "Hawk's Eye");
    expect(crusherSet).toBeDefined();
    const infusedBow = await findSetItem(
      crusherSet!.id,
      'mainHandFrontBar',
      (item) => item.equipType === 'Two Hand' && item.weaponType === 'Bow' && item.trait === 'Infused',
    );
    equipItem(arcanistStuff, 'mainHandFrontBar', infusedBow, '8');
    equipItem(arcanistStuff, 'offHandFrontBar', infusedBow, '8');

    const breakdown = getArmorPenetrationBreakdown(
      templar,
      templarStuff,
      [templar, sorcerer, arcanist],
      [templarStuff, sorcererStuff, arcanistStuff],
      catalogSets,
    );

    expect(breakdown.contributions).toEqual(expect.arrayContaining([
      { source: 'Major Breach', value: 5_948 },
      { source: 'Minor Breach', value: 2_974 },
      { source: 'Crusher Enchant (two-handed, Infused, Front Bar)', value: 2_108 },
      { source: 'Exploitation', value: 2_974 },
      { source: 'Runic Sunder', value: 2_200 },
      { source: 'Crystal Weapon', value: 1_000 },
    ]));
  });

  it('always includes Piercing and caps at target armor', async () => {
    const catalogSets = await getCatalog();
    const player = createEmptyPlayer(1);
    player.race = 3;
    player.mundus = 'The Lover';
    const playerStuff = createEmptyFightPlayerStuff(player);

    const shatteredFate = catalogSets.find((set) => set.setName === 'Shattered Fate');
    expect(shatteredFate).toBeDefined();
    for (const slot of ['head', 'chest', 'waist', 'boots', 'shoulders'] as const) {
      equipItem(playerStuff, slot, await findSetItem(shatteredFate!.id, slot, () => true));
    }

    const breakdown = getArmorPenetrationBreakdown(player, playerStuff, [player], [playerStuff], catalogSets);
    expect(breakdown.contributions).toContainEqual({ source: 'Piercing (CP)', value: 700 });
    expect(breakdown.contributions.filter(({ source }) => source === 'Piercing (CP)')).toHaveLength(1);
    expect(breakdown.contributions).toContainEqual({ source: 'Wood Elf Racial', value: 950 });
    expect(breakdown.total).toBe(12_312);
    expect(breakdown.cap).toBe(18_200);
    expect(breakdown.overCap).toBe(0);

    player.skillClasses.MainSkillClass = ClassSkillLine.AedricSpear;
    playerStuff.competencies.MainBar1 = 41_477;
    playerStuff.competencies.MainBar2 = 41_497;
    const cappedBreakdown = getArmorPenetrationBreakdown(
      player, playerStuff, [player], [playerStuff], catalogSets,
    );
    expect(cappedBreakdown.calculatedTotal).toBe(21_234);
    expect(cappedBreakdown.total).toBe(18_200);
    expect(cappedBreakdown.overCap).toBe(3_034);
  });
});
