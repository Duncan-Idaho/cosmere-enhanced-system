// « Décider plus tard » (issue #106), sans Foundry : ce que garde une dépense remise à plus tard, et quand elle n'attend plus.
import type { RuleRequest, TurnStep } from '../api/types';

/** La dépense qui attend une décision. Dans le drapeau `later` de sa carte, interne au socle : il peut changer sans préavis. */
export interface Waiting {
  /** La demande `infusion.upkeep` à jouer, et sa phrase. */
  request: RuleRequest;
  label: string;
  /** Ce qui se décide : les infusions sur soi, et les autres. */
  own: string[];
  external: string[];
  /** Les UUID des actions dont l'effet finit ce tour-ci s'il n'est pas maintenu. Absent : aucune. */
  maintained?: string[];
  /** La phase de ce tour : un effet dont la phase vient plus tard dans le round ne finit pas encore. */
  phase?: number | null;
}

export interface CardData extends Waiting {
  settled: boolean;
}

/** La demande telle qu'on l'annonce quand une carte du socle en montre le résultat (issue #111) ; une copie. */
export const reported = (request: RuleRequest): RuleRequest => ({
  ...request,
  data: { ...request.data, reported: true },
});

/** Aucune infusion à dépenser : seulement des effets à maintenir, la demande n'est pas à jouer. */
export const spends = ({ request }: Waiting): boolean => {
  const { infusions } = request.data;
  return Array.isArray(infusions) && infusions.length > 0;
};

const isList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((each) => typeof each === 'string');

export function readCard(flag: unknown): CardData | null {
  const card = flag as Partial<CardData> | null | undefined;
  const { request } = card ?? {};
  const valid =
    request?.rule === 'infusion.upkeep' &&
    typeof request.actor === 'string' &&
    typeof request.combat === 'string' &&
    Number.isInteger((request.data as { round?: unknown } | undefined)?.round) &&
    isList(card!.own) &&
    isList(card!.external) &&
    (card!.maintained === undefined || isList(card!.maintained));
  return valid ? (card as CardData) : null;
}

export interface StepSeen {
  step: TurnStep;
  combat: string;
  round: number;
  actor: string | null;
}

/**
 * Cette étape clôt-elle l'attente ? La fin du tour de l'auteur ; à défaut (MJ rechargé pendant ce tour : sa fin n'est pas
 * vue), le tour d'un autre, un autre tour de l'auteur, la fin du round ou de la rencontre.
 */
export function closes({ step, combat, round, actor }: StepSeen, { request }: Waiting): boolean {
  if (request.combat !== combat) return false;
  if (step === 'turnEnd') return actor === request.actor;
  if (step === 'turnStart') return actor !== request.actor || round !== request.data?.round;
  return step === 'roundEnd' || step === 'combatEnd';
}
