// Règle `infusion.heal` : une infusion qui soigne (Régénération) lance son soin au début de chaque tour de son porteur, par
// les cartes du système. La dépense, elle, suit l'auteur (upkeep.ts).
import type { EffectFlags, HealingData, Infusion } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { type HealedAt, healsAt, surgeDie } from '../../infusions/healing';
import { readContributions } from '../../states/contributions';
import { actorOf, resolve, translate } from '../environment';
import { changesOf } from '../read';
import { registerRule, trigger } from '../rules';
import { collectMessages, systemRoll } from '../system-roll';
import type { StepContext } from '../turns';
import type { ActorDocument, EffectDocument } from '../types';
import { actorAt, ranksOf, readInfusion } from './read';

const RULE = 'infusion.heal';

const healingOf = (effect: EffectDocument): HealingData[] =>
  readContributions(changesOf(effect)).healing ?? [];

const healedAt = (effect: EffectDocument) =>
  effect.flags[MODULE_ID]?.healed as EffectFlags['healed'];

/** Au début du tour : une demande par effet qui soigne. Un mort ne se soigne pas. */
export async function healAtTurnStart({ event, actor, combatant }: StepContext): Promise<void> {
  if (!actor || !combatant || actor.statuses.has('dead')) return;
  const { combat, round, speed, boss } = event;
  for (const effect of [...actor.allApplicableEffects()]) {
    if (!effect.active || !healingOf(effect).length) continue;
    if (!healsAt(healedAt(effect), { combat, round, speed }, boss)) continue;
    await trigger(
      {
        rule: RULE,
        actor: actor.uuid,
        combat,
        combatant: combatant.id,
        data: { effect: effect.uuid, round, speed, boss },
      },
      translate('CES.Rules.infusion.heal.Due', { actor: combatant.name, effect: effect.name }),
    );
  }
}

/** L'effet visé, s'il soigne encore ce personnage. */
function healer(actor: ActorDocument, uuid: unknown): EffectDocument | null {
  const effect =
    typeof uuid === 'string' ? (resolve(uuid) as unknown as EffectDocument | null) : null;
  const applied = [...actor.allApplicableEffects()].some((each) => each.uuid === uuid);
  return effect && applied && effect.active && healingOf(effect).length ? effect : null;
}

/** Les rangs et le modificateur de l'auteur, lus maintenant ; d'un auteur disparu, les rangs gardés. */
function rollData(infusion: Infusion | null, bearer: ActorDocument): object {
  const author = infusion && actorAt(infusion.author);
  const source = infusion ? author : bearer;
  const data = foundry.utils.deepClone((source?.getRollData() ?? {}) as object);
  if (!infusion) return data;
  const { surge, orphan } = infusion;
  const rank = author ? ranksOf(author)(surge) : (orphan?.ranks[surge] ?? 0);
  if (!author) foundry.utils.setProperty(data, `skills.${surge}`, { rank, mod: rank });
  // Le système ne donne le dé qu'à qui possède le pouvoir.
  const path = `scalar.power.${surge}.die`;
  if (!foundry.utils.getProperty(data, path)) {
    const { ranks } = (
      CONFIG as unknown as {
        COSMERE: { scaling: { power: { die: { ranks: { value: number; formula: string }[] } } } };
      }
    ).COSMERE.scaling.power.die;
    foundry.utils.setProperty(data, path, surgeDie(ranks, rank));
  }
  return data;
}

export function registerInfusionHeal(): void {
  registerRule(RULE, {
    applies({ actor: uuid, combat, data }) {
      const actor = actorOf(uuid);
      const effect = healer(actor, data.effect);
      if (!effect || actor.statuses.has('dead')) return false;
      const { round, speed, boss } = data as unknown as HealedAt & { boss?: boolean };
      return healsAt(healedAt(effect), { combat: combat ?? '', round, speed }, boss === true);
    },
    async play({ actor: uuid, combat, data }) {
      const actor = actorOf(uuid);
      const effect = healer(actor, data.effect)!;
      const names = { actor: actor.name, effect: effect.name };
      const values = rollData(readInfusion(effect), actor);
      const rolls = healingOf(effect).map(({ formula }) => systemRoll(formula, values, 'heal'));
      if (rolls.includes(null)) {
        return { label: translate('CES.Rules.infusion.heal.Unknown', names), due: true };
      }
      const { round, speed } = data as unknown as HealedAt;
      const healed: HealedAt = { combat: combat ?? '', round, speed: speed ?? null };
      // Noté d'abord : un soin interrompu ne se rejoue pas.
      await effect.update({ [`flags.${MODULE_ID}.healed`]: healed });
      const messages = await collectMessages(async () => {
        for (const roll of rolls) {
          await roll!.show(actor);
          await actor.applyDamage([{ amount: roll!.total(), type: 'heal' }]);
        }
      });
      return { label: translate('CES.Rules.infusion.heal.Done', names), messages };
    },
  });
}
