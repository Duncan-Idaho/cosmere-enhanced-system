// La fin de scène : un geste du MJ (`scene.end`, et son bouton dans les outils de jeton). Elle lève Empowered
// et fait finir les effets dont la durée nomme `sceneEnd`. L'effet d'un objet n'est jamais
// touché : seuls les effets posés sur le personnage sont lus.
import type { Reason, Ref, SceneApi, StateChange } from '../api/types';
import { MODULE_ID } from '../constants';
import { liftSceneStates } from '../rules/scene-end';
import { collectChanges } from './announce';
import { actorOf, hooks, logError, translate } from './environment';
import { expire } from './expiry';
import type { ActorDocument, TokenDocument } from './types';

/**
 * Sans cibles : les jetons de la scène active de Foundry et les personnages des joueurs, même sans jeton.
 */
function sceneActors(): ActorDocument[] {
  const scene = game.scenes!.active as unknown as { tokens: Iterable<TokenDocument> } | null;
  const tokens = [...(scene?.tokens ?? [])].map(({ actor }) => actor);
  const characters = [...(game.actors as unknown as Iterable<ActorDocument>)].filter(
    (actor) => actor.type === 'character' && (actor as Owned).hasPlayerOwner,
  );
  return [...tokens, ...characters].filter((actor) => actor !== null);
}

type Owned = ActorDocument & { hasPlayerOwner: boolean };

async function lift(actor: ActorDocument, reason: Reason): Promise<StateChange[]> {
  const { delete: deleted, update } = liftSceneStates(actor.effects);
  const changes =
    deleted.length || update.length
      ? await collectChanges(reason, async (operation) => {
          if (update.length) {
            await actor.updateEmbeddedDocuments('ActiveEffect', update, operation);
          }
          if (deleted.length) {
            await actor.deleteEmbeddedDocuments('ActiveEffect', deleted, operation);
          }
        })
      : [];
  // Après les états : un état de scène est retiré, et peut être remis, avant que sa durée ne le fasse expirer.
  return [...changes, ...(await expire([actor], `${MODULE_ID}.sceneEnd`, { reason }))];
}

async function end(targets?: Ref[]): Promise<StateChange[] | null> {
  if (!game.user!.isGM) return null;
  const actors = targets ? targets.map(actorOf) : sceneActors();
  const reason: Reason = { rule: 'scene.end', label: translate('CES.Scene.Ended') };
  const changes: StateChange[] = [];
  // Par UUID : plusieurs jetons liés désignent le même personnage.
  const unique = new Map(actors.map((actor) => [actor.uuid, actor]));
  for (const actor of unique.values()) {
    changes.push(...(await lift(actor, reason)));
  }
  // Annoncée même quand rien n'est levé : un module peut avoir ses propres règles de fin de scène.
  hooks().callAll(`${MODULE_ID}.sceneEnd`, { actors: [...unique.keys()], changes });
  return changes;
}

export const sceneApi: SceneApi = Object.freeze({ end });

/** Le geste du MJ : les jetons sélectionnés, ou tous ceux de la scène et les joueurs si rien ne l'est. */
async function click(): Promise<void> {
  const layer = (canvas as unknown as { tokens?: { controlled: { document: TokenDocument }[] } })
    .tokens;
  const selected = (layer?.controlled ?? []).map(({ document }) => document);
  const changes = await end(selected.length ? selected : undefined);
  if (!changes) return;
  const count = String(changes.length);
  ui.notifications!.info(translate('CES.Scene.Done', { count }));
}

interface Controls {
  tokens?: { tools: Record<string, object> };
}

export function registerSceneEnd(): void {
  hooks().on('getSceneControlButtons', (controls: Controls) => {
    const tools = controls.tokens?.tools;
    if (!tools || !game.user!.isGM) return;
    tools['ces-scene-end'] = {
      name: 'ces-scene-end',
      title: 'CES.Scene.End',
      icon: 'fa-solid fa-flag-checkered',
      order: Object.keys(tools).length,
      button: true,
      visible: true,
      onChange: () => void click().catch((error: unknown) => logError('end of scene', error)),
    };
  });
}
