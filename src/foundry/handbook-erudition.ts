// Correctif du Stormlight Handbook (3.1.1) : la règle « retiré du personnage » du talent Érudition appelle sa macro
// `clear()` sans le personnage, qui échoue sans rien défaire. Le Handbook n'est pas modifié : le client qui retire le talent
// appelle la macro avec le personnage, et l'appel sans personnage ne fait plus rien chez personne.
import { hooks, isAuthor, logError } from './environment';

const HANDBOOK = 'cosmere-rpg-stormlight-handbook';

/** L'appel fautif. Une règle corrigée, qui passe le personnage, ne le porte plus : on ne s'en mêle pas. */
const BROKEN = /\btalents\.erudition\.clear\(\s*\)/;

interface Erudition {
  clear(actor?: object): Promise<void>;
}

interface Item {
  /** Le personnage qui portait l'objet, encore connu après sa suppression. */
  parent: { documentName?: string } | null;
  system: {
    events?: Iterable<{ event: string; handler?: { macro?: { command?: string } | null } }>;
  };
}

interface Handbook {
  macros?: { talents?: { erudition?: Erudition } };
}

const macros = () => (globalThis as { stormlightHandbook?: Handbook }).stormlightHandbook?.macros;

const active = () => game.modules!.get(HANDBOOK)?.active === true;

const isBroken = ({ system }: Item) =>
  [...(system.events ?? [])].some(
    ({ event, handler }) =>
      event === 'remove-from-actor' && BROKEN.test(handler?.macro?.command ?? ''),
  );

/** La macro d'origine, gardée quand l'appel sans personnage est neutralisé. */
let original: Erudition | undefined;

/** La macro du Handbook est un objet gelé : c'est `talents`, au-dessus, qu'on remplace. */
function ignoreCallWithoutActor() {
  const handbook = macros();
  const erudition = handbook?.talents?.erudition;
  if (!active() || !handbook || !erudition) return;
  original = erudition;
  handbook.talents = {
    ...handbook.talents,
    erudition: {
      ...erudition,
      clear: (actor) => (actor ? erudition.clear(actor) : Promise.resolve()),
    },
  };
}

async function undoChoices(item: Item, _: unknown, user: string) {
  const actor = item.parent;
  if (actor?.documentName !== 'Actor' || !isAuthor(user) || !original || !isBroken(item)) return;
  try {
    await original.clear(actor);
  } catch (error) {
    logError('Erudition', error);
  }
}

export function registerErudition(): void {
  original = undefined;
  // À `ready` : la globale du Handbook est posée à son `init`, qui passe après le nôtre.
  hooks().once('ready', ignoreCallWithoutActor);
  hooks().on('deleteItem', (item: Item, options: unknown, user: string) => {
    void undoChoices(item, options, user);
  });
}
