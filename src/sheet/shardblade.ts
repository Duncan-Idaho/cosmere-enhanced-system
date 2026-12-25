// Le jet de blessure d'une Shardblade, à côté de celui du système sur la fiche : la table du Stormlight Handbook, sans la
// déflexion de la cible. Il donne la carte de blessure du système, dont la flèche ajoute la blessure comme d'habitude.
//
// Les résultats de cette table n'ont pas les données que lit la carte : leur type se déduit de leur rang, et la formule de
// durée vient du résultat du même type dans la table du système. Rien du livre n'est recopié.
import { fingerprint } from '../catalog/fingerprint';
import { hooks, logError, translate } from '../foundry/environment';
import type { ActorDocument } from '../foundry/types';
import type { Application } from './index';
import { injuryTypes } from './injury-types';

const SYSTEM = 'cosmere-rpg';
const HANDBOOK = 'cosmere-rpg-stormlight-handbook';
/** L'empreinte de l'identifiant de la table. */
const TABLE = 'a966d82e91b8108d88713201e275baff86d31d363168b5ec8b42795e8497c48b';

interface InjuryData {
  type: string;
  durationFormula?: string;
}

interface Result {
  range: [number, number];
  flags: Record<string, { 'injury-data'?: InjuryData } | undefined>;
  toObject(): { flags: Record<string, unknown> } & Record<string, unknown>;
}

interface Table {
  results: Iterable<Result>;
  draw(options: { roll: Roll; displayChat: false }): Promise<{ roll: Roll; results: Result[] }>;
}

interface InjuredActor {
  system: { injuryRollBonus?: number; injuries: { value: number } };
}

class MissingTable extends Error {}

const callHook = (name: string, ...args: unknown[]) =>
  (Hooks as unknown as { call(name: string, ...args: unknown[]): boolean }).call(
    `${SYSTEM}.${name}`,
    ...args,
  );

async function handbookTable(): Promise<Table | null> {
  for (const pack of game.packs!) {
    if (pack.metadata.packageName !== HANDBOOK || pack.documentName !== 'RollTable') continue;
    const id = [...pack.index.keys()].find((id) => fingerprint(id) === TABLE);
    if (id) return (await pack.getDocument(id)) as unknown as Table;
  }
  return null;
}

async function systemTable(): Promise<Table | null> {
  const { injury } = (CONFIG as unknown as { COSMERE: { injury: { durationTable: string } } })
    .COSMERE;
  return (await fromUuid(injury.durationTable as never)) as unknown as Table | null;
}

async function roll(actor: ActorDocument): Promise<void> {
  const [table, durations] = await Promise.all([handbookTable(), systemTable()]);
  const results = [...(table?.results ?? [])];
  const types = injuryTypes(results);
  if (!table || !durations || !types) throw new MissingTable();

  // La formule du système, sans la déflexion.
  const { injuryRollBonus = 0, injuries } = (actor as unknown as InjuredActor).system;
  const typeRoll = new foundry.dice.Roll(
    ['1d20', injuryRollBonus, injuries.value * -5].join(' + '),
  );
  if (callHook('preInjuryTypeRoll', typeRoll, actor) === false) return;
  const draw = await table.draw({ roll: typeRoll, displayChat: false });
  const result = draw.results[0]!;
  hooks().callAll(`${SYSTEM}.injuryTypeRoll`, typeRoll, result, actor);

  const type = types.get(result);
  const data = [...durations.results]
    .map(({ flags }) => flags[SYSTEM]?.['injury-data'])
    .find((entry) => entry?.type === type);
  if (!data) throw new MissingTable();
  const details = result.toObject();
  details.flags = { ...details.flags, [SYSTEM]: { 'injury-data': data } };

  const rolls: Roll[] = [];
  if (data.durationFormula) {
    const duration = new foundry.dice.Roll(data.durationFormula);
    if (callHook('preInjuryDurationRoll', duration, actor) === false) return;
    await duration.evaluate();
    rolls.push(duration);
    hooks().callAll(`${SYSTEM}.injuryDurationRoll`, duration, actor, {});
  }

  await ChatMessage.create({
    author: game.user!.id,
    speaker: ChatMessage.getSpeaker({ actor: actor as never }),
    flags: { [SYSTEM]: { message: { type: 'injury' }, injury: { details, roll: draw.roll } } },
    rolls,
  } as never);
}

function onClick(actor: ActorDocument, event: Event): void {
  event.preventDefault();
  event.stopPropagation();
  roll(actor).catch((error: unknown) => {
    const missing = error instanceof MissingTable;
    ui.notifications!.warn(translate(`CES.Sheet.Shardblade.${missing ? 'NoTable' : 'Failed'}`));
    logError('sheet, shardblade', error);
  });
}

/** Seulement quand le Handbook, qui a la table, est actif. */
export function addShardbladeButton({ actor, element }: Application): void {
  if (!actor || !game.modules!.get(HANDBOOK)?.active) return;
  for (const button of element.querySelectorAll('[data-action="roll-injury"]')) {
    if (button.nextElementSibling?.classList.contains('ces-shardblade')) continue;
    const own = document.createElement('a');
    own.setAttribute('role', 'button');
    own.className = 'ces-shardblade';
    own.dataset.tooltip = 'CES.Sheet.Shardblade.Roll';
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-gem';
    own.append(icon);
    own.addEventListener('click', (event) => onClick(actor, event));
    button.after(own);
  }
}
