// Ce que les talents d'un personnage changent à ses actions et à ses infusions. Un talent se désigne par son `system.id`, ou
// par l'empreinte de celui-ci (un livre).
import type { ActionRule } from '../api/types';
import { fingerprint } from '../catalog/fingerprint';
import type { ActorDocument, ItemDocument } from './types';

/** Cet objet est-il celui que `id` désigne ? */
export const isNamed = ({ system }: ItemDocument, id: string): boolean =>
  !!system.id && (system.id === id || fingerprint(system.id) === id);

export const hasTalent =
  (actor: ActorDocument | null) =>
  (talent: string): boolean =>
    [...(actor?.items ?? [])].some((item) => item.type === 'talent' && isNamed(item, talent));

/** Cet effet d'une action vaut-il pour qui l'utilise ? */
export function standsFor(
  {
    talent,
    withoutTalent,
  }: Pick<NonNullable<ActionRule['applies']>[number], 'talent' | 'withoutTalent'>,
  actor: ActorDocument | null,
): boolean {
  const has = hasTalent(actor);
  return (
    (talent === undefined || has(talent)) && (withoutTalent === undefined || !has(withoutTalent))
  );
}
