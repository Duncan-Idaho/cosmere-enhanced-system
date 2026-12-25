// La blessure ajoutée par la carte du système, qui la crée sans type ni effet : la règle la complète, tire son effet à
// la table du système et range l'état dans la blessure, qui le porte tant qu'elle dure.
import type { RuleRequest, StateChange } from '../api/types';
import { EFFECTS_TABLE_UUID, injuryState, isDeath } from '../rules/injury';
import { collectChanges } from './announce';
import { actorOf, hooks, resolve, translate } from './environment';
import { startsDisabled } from './injury-surprised';
import { statusesOf } from './read';
import { registerRule, trigger } from './rules';
import type { ActorDocument, EffectDocument, ItemDocument } from './types';
import { stateEffect } from './write';

interface Injury extends ItemDocument {
  effects: Iterable<EffectDocument>;
  system: ItemDocument['system'] & { duration: { remaining: number | null } };
  update(data: object): Promise<unknown>;
  createEmbeddedDocuments(type: string, data: object[], operation: object): Promise<unknown>;
}

interface InjuryMessage {
  id: string;
  speaker: object;
  whisper: string[];
  blind: boolean;
  getFlag(scope: string, key: string): unknown;
}

interface Result {
  description?: string;
}

interface Table {
  draw(options: object): Promise<{ roll: { total: number }; results: Result[] }>;
  toMessage(results: Result[], options: object): Promise<{ id: string } | undefined>;
}

/** Ce que la carte du système dit de la blessure : la suite ne dépend plus du message. */
interface InjuryData extends Record<string, unknown> {
  injury: string;
  message: string;
  type: string;
  img: string | null;
  /** Qui a cliqué sur la carte : son tirage est signé par lui. */
  user?: string;
}

const injuryOf = ({ data }: RuleRequest) =>
  resolve((data as InjuryData).injury) as unknown as Injury | null;

/**
 * Lance la table d'effets ; le résultat est le message de Foundry pour cette table, visible comme la carte. Le MJ actif
 * le crée, au nom de qui a cliqué.
 */
async function drawEffect(
  actor: ActorDocument,
  message: InjuryMessage | undefined,
  author: string | undefined,
) {
  const table = (await fromUuid(EFFECTS_TABLE_UUID as never)) as unknown as Table | null;
  if (!table) throw new Error(`table not found: ${EFFECTS_TABLE_UUID}`);
  const { roll, results } = await table.draw({ displayChat: false });
  const gms = game.users!.filter((user) => user.isGM).map((user) => user.id);
  const card = await table.toMessage(results, {
    roll,
    messageData: {
      ...(author && game.users!.get(author) && { author }),
      speaker: message?.speaker ?? ChatMessage.getSpeaker({ actor: actor as unknown as Actor }),
      whisper: message ? [...message.whisper] : gms,
      blind: message?.blind ?? false,
    },
    // Vides : la visibilité donnée l'emporte sur le mode du chat (V13 et V14).
    messageOptions: { rollMode: '', messageMode: '' },
  });
  return { total: roll.total, text: results[0]?.description ?? '', card: card?.id };
}

async function complete(request: RuleRequest) {
  const actor = actorOf(request.actor);
  const injury = injuryOf(request)!;
  const { type, img, message: id, user } = request.data as InjuryData;
  const message = game.messages!.get(id) as unknown as InjuryMessage | undefined;
  const drawn = isDeath(type) ? null : await drawEffect(actor, message, user);
  // Sans la durée de départ, une blessure permanente s'afficherait « 0 jour ».
  await injury.update({
    ...(img && { img }),
    'system.type': type,
    'system.duration.initial': injury.system.duration.remaining ?? 0,
    ...(drawn && { 'system.description.value': drawn.text }),
  });

  const state = injuryState(type, drawn?.total ?? null);
  let changes: StateChange[] = [];
  if (state && !actor.system.immunities?.condition?.[state.status]) {
    const reason = {
      rule: request.rule,
      label: translate(`CES.Rules.${request.rule}.Name`),
      item: injury.uuid,
      message: id,
    };
    const data = await stateEffect(state.status, { levels: state.levels, reason });
    const disabled = state.status === 'surprised' && startsDisabled(actor);
    changes = await collectChanges(reason, (operation) =>
      injury.createEmbeddedDocuments('ActiveEffect', [{ ...data, transfer: true, disabled }], {
        ...operation,
        keepId: true,
      }),
    );
  }
  return {
    label: translate('CES.Done.injury', { name: actor.name, injury: injury.name }),
    changes,
    messages: drawn?.card ? [drawn.card] : [],
  };
}

export function registerInjury(): void {
  registerRule('injury.state', {
    applies(request) {
      const injury = injuryOf(request);
      return !!injury && ![...injury.effects].some((effect) => statusesOf(effect).length > 0);
    },
    play: complete,
  });

  // Annoncé par le système chez le seul client qui a cliqué sur la flèche de la carte.
  hooks().on(
    'cosmere-rpg.applyInjury',
    (message: InjuryMessage, actor: ActorDocument, injury: ItemDocument) => {
      const details = message.getFlag('cosmere-rpg', 'injury.details') as
        { img?: string; flags?: Record<string, { 'injury-data'?: { type?: string } }> } | undefined;
      const type = details?.flags?.['cosmere-rpg']?.['injury-data']?.type;
      if (!type) return;
      const data: InjuryData = {
        injury: injury.uuid,
        message: message.id,
        type,
        img: details.img ?? null,
        user: game.user!.id!,
      };
      const label = translate('CES.Due.injury', { name: actor.name, injury: injury.name });
      void trigger({ rule: 'injury.state', actor: actor.uuid, data }, label);
    },
  );
}
