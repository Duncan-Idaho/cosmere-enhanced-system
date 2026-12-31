// L'illusion simple (docs/api.md, § 11) : une infusion de lieu que montre une tuile, comme si elle faisait partie de la
// carte. L'auteur la choisit et la place (picture.ts), un MJ la crée, et l'une part avec l'autre. Rien n'y dit aux joueurs
// que c'est une illusion.
import type { ActionRule, Infusion, InfusionChange, InfusionResult, Reason } from '../../api/types';
import { MODULE_ID } from '../../constants';
import { surgeSize } from '../../infusions/zones';
import { catalogApi } from '../catalog';
import { hooks, logError, resolve, translate } from '../environment';
import { alertNoGM, noGM } from '../no-gm';
import type { ActorDocument, EffectDocument, ItemDocument } from '../types';
import { guard, keeps } from './keeper';
import { makePicture } from './picture';
import { allInfusions, effectOf, hostActor, ranksOf } from './read';
import { report } from './report';
import { tileAt, tileInfusion, type TileDocument, type TileScene } from './tile';
import { exclusive, finish, request } from './write';

const ruleOf = (item: ItemDocument | null) =>
  item ? ((catalogApi.find(item as never) as ActionRule | null)?.infuses ?? null) : null;

const itemAt = (uuid: string | null | undefined): ItemDocument | null => {
  const found = uuid ? (resolve(uuid) as unknown as ItemDocument | null) : null;
  return found?.documentName === 'Item' ? found : null;
};

const sourceOf = (infusion: Infusion) => itemAt(effectOf(infusion)?.origin);

/** Son action la montre par une tuile. */
export const showsAsTile = (infusion: Infusion): boolean => !!ruleOf(sourceOf(infusion))?.tile;

/** L'auteur choisit et place l'image ; sans MJ, personne ne peut créer la tuile. `null` : renoncé, ou pas de MJ. */
export async function showTile(
  author: ActorDocument,
  infusion: Infusion,
): Promise<InfusionResult | null> {
  if (noGM()) {
    await alertNoGM({
      cause: 'placement',
      text: 'Tile.absent',
      key: `tile:${infusion.id}`,
      actors: [author],
      data: { name: author.name },
    });
    return null;
  }
  const item = sourceOf(infusion);
  const name = item?.name ?? translate('CES.Infusions.Name');
  const most = surgeSize(ranksOf(author)(infusion.surge));
  const picture = await makePicture(author, name, ruleOf(item)?.tile?.img, most);
  return picture && request({ type: 'show', id: infusion.id, picture });
}

/** À la pose, sans être attendue. */
export function offerTile(author: ActorDocument, infusion: Infusion): void {
  showTile(author, infusion)
    .then((result) => result && report(result))
    .catch((error: unknown) => logError('infusion tile', error));
}

// ---------------------------------------------------------------------------------------------------------------------
// Le ménage
// ---------------------------------------------------------------------------------------------------------------------

/** L'une n'est plus : l'autre part. La copie d'une tuile, seule ou avec sa scène, désigne l'infusion d'une autre. */
async function sweep(): Promise<void> {
  const infusions = allInfusions();
  const tiles = new Map(infusions.flatMap(({ id, tile }) => (tile ? [[id, tile]] : [])));
  const left: string[] = [];
  for (const scene of game.scenes as unknown as Iterable<TileScene>) {
    for (const tile of [...scene.tiles]) {
      const id = tileInfusion(tile);
      if (!id || tiles.get(id) === tile.uuid) continue;
      if (game.user!.isGM) await tile.delete();
      else left.push(tile.uuid);
    }
  }
  if (left.length) {
    // Le MJ les retire à son retour (`settleTiles`).
    const key = `tile:${left.join()}`;
    await alertNoGM({ cause: 'orphans', text: 'Tile.left', key, actors: [] });
  }
  const gone: Reason = { rule: 'manual', label: translate('CES.Infusions.Tile.Gone') };
  for (const infusion of infusions) {
    if (!infusion.tile || tileAt(infusion.tile)) continue;
    const effect = effectOf(infusion);
    if (effect && hostActor(effect)?.isOwner) await finish(infusion, gone);
  }
}

const tidy = () =>
  void exclusive(sweep).catch((error: unknown) => logError('infusion tiles', error));

const guarded = guard('infusion tiles');

interface Message {
  flags: Record<string, { message?: { item?: string } } | undefined>;
  updateSource(changes: object): void;
}

/** La carte de l'action d'un PNJ dirait aux joueurs que la caisse, ou le jeton, est une illusion : elle ne va qu'au MJ. */
function hush(message: Message): void {
  const item = itemAt(message.flags['cosmere-rpg']?.message?.item);
  const author = item?.parent;
  if (!item || author?.documentName !== 'Actor' || !(ruleOf(item)?.tile || ruleOf(item)?.token))
    return;
  if ((author as ActorDocument).hasPlayerOwner) return;
  const gms = [...(game.users as unknown as Iterable<{ id: string; isGM: boolean }>)].filter(
    ({ isGM }) => isGM,
  );
  message.updateSource({ whisper: gms.map(({ id }) => id) });
}

export function registerInfusionTiles(): void {
  const { on } = hooks();
  on('preCreateChatMessage', guarded(hush));
  for (const hook of ['createTile', 'deleteTile']) {
    on(
      hook,
      guarded((tile: TileDocument, _options: object, user: string) => {
        if (tileInfusion(tile) && keeps(user)) tidy();
      }),
    );
  }
  for (const hook of ['createScene', 'deleteScene']) {
    on(
      hook,
      guarded((scene: TileScene, _options: object, user: string) => {
        if ([...scene.tiles].some(tileInfusion) && keeps(user)) tidy();
      }),
    );
  }
  // L'ancien porteur d'une infusion déplacée part sans annonce : sa tuile part ici.
  on(
    'deleteActiveEffect',
    guarded((effect: EffectDocument, _options: object, user: string) => {
      const data = effect.flags?.[MODULE_ID]?.infusion as { tile?: string } | undefined;
      if (data?.tile && keeps(user)) tidy();
    }),
  );
  on(
    `${MODULE_ID}.infusionChange`,
    guarded(({ change, before, user }: InfusionChange) => {
      if (change === 'ended' && before?.tile && keeps(user)) tidy();
    }),
  );
}

/** À l'ouverture du monde, chez le MJ actif : ce qu'une session sans lui a laissé. */
export function settleTiles(): void {
  if (game.users!.activeGM?.isSelf) tidy();
}
