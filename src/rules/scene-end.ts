// Fin de scène : les états qu'elle lève, sans Foundry.
import type { StatusId } from '../api/types';

/** Les états de scène : ils finissent avec elle, quelle que soit leur durée. */
export const SCENE_STATES: readonly StatusId[] = ['empowered', 'determined', 'focused'];

const isScene = (status: string) => (SCENE_STATES as readonly string[]).includes(status);

/**
 * Ce que la fin de scène fait des effets posés sur un personnage : ceux qui ne portent que des états de scène sont
 * retirés ; ceux qui en portent d'autres les gardent.
 */
export function liftSceneStates(effects: Iterable<{ id: string; statuses: ReadonlySet<string> }>): {
  delete: string[];
  update: { _id: string; statuses: string[] }[];
} {
  const removed: string[] = [];
  const update: { _id: string; statuses: string[] }[] = [];
  for (const { id, statuses } of effects) {
    const others = [...statuses].filter((status) => !isScene(status));
    if (others.length === statuses.size) continue;
    if (others.length) update.push({ _id: id, statuses: others });
    else removed.push(id);
  }
  return { delete: removed, update };
}
