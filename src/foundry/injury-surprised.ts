// Surprised porté par une blessure, au choix de la table : tant que dure la blessure, ou au début de chaque rencontre
// jusqu'à la fin du premier tour. Dans le second cas, l'effet de la blessure est désactivé le reste du temps.
import { MODULE_ID } from '../constants';
import { FORMAT } from '../migration';
import { ruleMode } from '../rules/automation';
import { choice } from '../settings/choices';
import { automation, formatVersion } from '../settings/settings';
import { collectChanges } from './announce';
import { hooks, logError, translate } from './environment';
import { onJoin, type StepContext } from './turns';
import type { ActorDocument, EffectDocument, ItemDocument, TokenDocument } from './types';

type Carrier = Pick<ActorDocument, 'uuid'> & {
  items: Iterable<ItemDocument & { type: string; effects: Iterable<EffectDocument> }>;
};

interface Combat {
  started: boolean;
  combatants: Iterable<{ actor: Carrier | null }>;
}

interface World {
  actors: Iterable<Carrier>;
  scenes: Iterable<{ tokens: Iterable<TokenDocument & { actorLink: boolean }> }>;
  combats: Iterable<Combat>;
}

const world = () => game as unknown as World;

const atCombat = () => choice('injurySurprised') === 'combat';

/** La règle est en auto, et ce client est celui qui écrit. */
const acts = () =>
  !!game.users!.activeGM?.isSelf && ruleMode(automation(), 'injury.state') === 'auto';

const fighters = (combat: Combat) => [...combat.combatants].map(({ actor }) => actor);

/** Un effet à créer est-il désactivé ? Oui « au combat », sauf pour qui attend une rencontre pas encore lancée. */
export const startsDisabled = (actor: { uuid: string }): boolean =>
  atCombat() &&
  ![...world().combats].some(
    (combat) => !combat.started && fighters(combat).some((other) => other?.uuid === actor.uuid),
  );

/** Active ou désactive le Surprised de toutes les blessures, posé par la règle ou à la main. */
async function setSurprised(actors: Iterable<Carrier | null>, active: boolean): Promise<void> {
  for (const actor of actors) {
    for (const item of actor?.items ?? []) {
      if (item.type !== 'injury') continue;
      for (const effect of item.effects) {
        if (!effect.statuses.has('surprised') || effect.disabled !== active) continue;
        const label = translate('CES.Rules.injury.state.Name');
        await collectChanges({ rule: 'injury.state', label, item: item.uuid }, (operation) =>
          effect.update({ disabled: !active }, operation),
        );
      }
    }
  }
}

/** Une écriture à la fois : une fin de tour ne double pas le début de la rencontre. */
let queue: Promise<void> = Promise.resolve();
const run = (actors: Iterable<Carrier | null>, active: boolean): Promise<void> => {
  queue = queue
    .then(() => setSurprised(actors, active))
    .catch((error: unknown) => logError('Surprised of an injury', error));
  return queue;
};

/** Le choix a changé : les blessures déjà là le suivent. Pas pendant la migration, qui reprend un monde déjà réglé. */
function followChoice(): void {
  if (formatVersion() < FORMAT || !acts()) return;
  const { actors, scenes } = world();
  const unlinked = [...scenes].flatMap(({ tokens }) =>
    [...tokens]
      .filter(({ actorLink }) => !actorLink)
      .map(({ actor }) => actor as unknown as Carrier | null),
  );
  void run([...actors, ...unlinked], !atCombat());
}

/** La règle agit-elle sur les rencontres ? */
const active = () => atCombat() && acts();

type InCombat = Pick<StepContext, 'combat'>;
const fightersOf = ({ combat }: InCombat) => fighters(combat as unknown as Combat);

/** Début de rencontre : les blessures des combattants s'activent. */
export async function surpriseInjured(context: InCombat): Promise<void> {
  if (active()) await run(fightersOf(context), true);
}

/**
 * La fin du tour d'un personnage, quand les tours sont suivis. Avec le système seul, un tour ne finit que quand le
 * suivant commence : la règle attend la fin du round.
 */
export async function restInjuredAtTurnEnd({ actor, tracked }: StepContext): Promise<void> {
  if (active() && tracked) await run([actor as unknown as Carrier | null], false);
}

/** Fin de round ou de rencontre : tous les combattants. */
export async function restInjured(context: InCombat): Promise<void> {
  if (active()) await run(fightersOf(context), false);
}

export function registerInjurySurprised(): void {
  const { on } = hooks();
  for (const hook of ['createSetting', 'updateSetting']) {
    on(hook, ({ key }: { key: string }) => {
      if (key === `${MODULE_ID}.injurySurprised`) followChoice();
    });
  }
  onJoin(({ actor }) => {
    if (active()) void run([actor as unknown as Carrier | null], true);
  });
}
