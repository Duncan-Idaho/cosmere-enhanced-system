// V14 : le registre des effets de Foundry cherche les effets à finir à chaque événement de rencontre et à chaque avance du
// temps du monde. Il se trompe de tour ici : sans tour courant (système seul), il croit que le premier de la liste joue, et
// entre deux tours d'Advanced Encounters il n'annonce rien. Les étapes de la rencontre sont donc laissées à la file du
// socle (rules/turn.ts) ; pour le reste, Foundry choisit et le socle fait finir, avec sa raison et son annonce.
import { byPhase } from '../states/expiry';
import { finish } from './expiry';
import { config, generation, logError } from './environment';
import { affectedActor, readDuration, readStart } from './read';
import type { EffectDocument } from './types';

const STEPS: readonly string[] = [
  'combatStart',
  'combatEnd',
  'roundStart',
  'roundEnd',
  'turnStart',
  'turnEnd',
];

interface Context {
  /** Un combattant rejoint une rencontre lancée : Foundry lui annonce `combatStart`. Ce n'est pas une étape. */
  actors?: unknown;
}

export function takeOverExpiry(): void {
  const { registry, prototype } = config().ActiveEffect.documentClass;
  if (generation() < 14 || !registry) return;
  const effects = prototype as {
    isExpiryEvent(this: EffectDocument, event: string, context?: Context): boolean;
  };
  /** Ce que le registre a choisi pendant `refresh`, dont la recherche est synchrone. */
  let chosen: EffectDocument[] | null = null;

  const isExpiryEvent = effects.isExpiryEvent;
  effects.isExpiryEvent = function (event, context) {
    // Un effet qui n'agit sur aucun personnage n'est pas l'affaire du socle.
    const native = () => isExpiryEvent.call(this, event, context);
    if (!affectedActor(this)) return native();
    if (this.duration?.expiry && STEPS.includes(event) && !context?.actors) return false;
    // « N rounds » sur une rencontre en cours : la règle les finit par phase, pas au changement de round.
    const start = readStart(this);
    if (byPhase(readDuration(this), start, game.combats!.get(start.combat ?? '')?.id)) return false;
    if (!chosen || !native()) return chosen ? false : native();
    chosen.push(this);
    return false;
  };

  const refresh = registry.refresh.bind(registry);
  registry.refresh = async (event, context) => {
    const mine: EffectDocument[] = [];
    chosen = mine;
    let done: Promise<void>;
    try {
      done = refresh(event, context);
    } finally {
      chosen = null;
    }
    await done;
    // `null` : un autre module a pris les expirations en charge.
    if (!mine.length || !game.users!.activeGM?.isSelf || !config().ActiveEffect.expiryAction)
      return;
    try {
      await finish(mine);
    } catch (error) {
      logError(`expiry on ${event}`, error);
    }
  };
}
