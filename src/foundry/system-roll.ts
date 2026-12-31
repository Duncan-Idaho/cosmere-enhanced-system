// Un jet de dégâts ou de soin du système, montré par sa carte, et les messages qu'une écriture produit.
import { hooks } from './environment';
import type { ActorDocument } from './types';

interface Rolled {
  total: number | undefined;
  evaluate(): Promise<unknown>;
}
type RollClass = (new (formula: string, data: object, options: object) => Rolled) & {
  name: string;
  validate(formula: string): boolean;
};

export interface SystemRoll {
  /** Lance le jet et montre sa carte, au nom de ce personnage. */
  show(actor: ActorDocument): Promise<void>;
  total(): number;
}

/** `null` : formule illisible. */
export function systemRoll(formula: string, data: object, damageType: string): SystemRoll | null {
  const Roll = (CONFIG.Dice.rolls as unknown as RollClass[]).find(
    ({ name }) => name === 'DamageRoll',
  );
  if (!Roll || !formula || !damageType || !Roll.validate(formula)) return null;
  const roll = new Roll(formula, data, { damageType });
  return {
    total: () => roll.total ?? 0,
    async show(actor) {
      await roll.evaluate();
      await ChatMessage.create({
        author: game.user!.id,
        speaker: ChatMessage.getSpeaker({ actor: actor as never }),
        rolls: [roll],
        flags: { 'cosmere-rpg': { message: { type: 'action' } } },
      } as never);
    },
  };
}

/** Joue une écriture et rend les messages de chat que cet utilisateur a créés pendant ce temps. */
export async function collectMessages(task: () => Promise<void>): Promise<string[]> {
  const ids: string[] = [];
  const hook = hooks().on(
    'createChatMessage',
    (message: { id: string }, _o: object, user: string) => {
      if (user === game.user!.id) ids.push(message.id);
    },
  );
  try {
    await task();
  } finally {
    Hooks.off('createChatMessage', hook);
  }
  return ids;
}
