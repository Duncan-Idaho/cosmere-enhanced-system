// Jouer et annoncer une règle (docs/api.md, § 6), sans Foundry : en manuel la règle est annoncée (`due`), en auto elle
// est jouée puis annoncée (`done`). Les règles d'un même personnage passent l'une après l'autre.
import type {
  RuleEvent,
  RuleId,
  RuleMode,
  RuleRequest,
  StateChange,
  UndoToken,
} from '../api/types';

/** Ce qu'une règle a fait. */
export interface RuleOutcome {
  /** Phrase déjà traduite : ce qui a été fait. */
  label: string;
  changes?: StateChange[];
  /** Les messages du système produits (dégâts, jets). */
  messages?: string[];
  /** Par défaut : l'annulation de chaque changement qui en a une. */
  undo?: UndoToken[];
  /** Vrai : la règle n'a pas pu agir seule (montant inconnu…) ; elle est annoncée `due`, même en auto. */
  due?: boolean;
}

export interface Rule {
  /**
   * La règle a-t-elle encore lieu d'être ? Lu au moment de jouer, avant `due` comme avant l'auto : entre le
   * déclenchement et son tour dans la file, le personnage a pu changer. Absent : toujours.
   */
  applies?(request: RuleRequest): boolean;
  /**
   * `run` aussi se joue chez qui clique, quand il a des droits sur le personnage, au lieu d'aller au MJ actif : la règle
   * lance un dé, qui est à lui.
   */
  byClicker?: boolean;
  /** Les autres personnages que la règle écrirait : sans droits sur tous, elle va au MJ actif. Absent : aucun. */
  reach?(request: RuleRequest): string[];
  /** Vrai : même avec les droits, elle se joue chez le MJ actif, seul à pouvoir écrire ce qu'elle écrit. */
  central?(request: RuleRequest): boolean;
  /**
   * Cet utilisateur peut-il demander cela ? `user` : qui a envoyé la demande au MJ actif ; absent : ce client. Refusée,
   * la demande n'est ni jouée ni annoncée. Absent : toujours.
   */
  allows?(call: RuleCall, user?: string): boolean;
  /** Joue la règle ; `null` : plus rien à faire, aucune annonce. */
  play(request: RuleRequest): Promise<RuleOutcome | null>;
}

export interface RuleEnvironment {
  /** Ce client est-il le MJ actif (`self`), y en a-t-il un autre (`other`), ou aucun (`none`) ? */
  activeGM(): 'self' | 'other' | 'none';
  /** Ce client a-t-il des droits sur ce personnage ? */
  owns(actor: string): boolean;
  /** Fait jouer la demande chez le MJ actif. */
  forward(call: RuleCall): Promise<RuleEvent | null>;
  /** Sans MJ actif ni droits sur le personnage : la demande n'aura pas lieu. */
  lost(call: RuleCall): Promise<void>;
  mode(rule: RuleId): RuleMode;
  /** L'annonce `cosmere-enhanced-system.rule`, chez ce client : celui qui joue la règle. */
  announce(event: RuleEvent): void;
  logError(context: string, error: unknown): void;
}

/** Une demande, telle qu'elle voyage vers le MJ actif. */
export type RuleCall =
  | { type: 'trigger' | 'propose' | 'play'; request: RuleRequest; label: string }
  | { type: 'run'; request: RuleRequest };

export interface RuleEngine {
  /** Inscrit une règle : chacune depuis son fichier. */
  register(id: RuleId, rule: Rule): void;
  has(id: RuleId): boolean;
  /**
   * Une règle se déclenche : annoncée `due` en manuel (avec `label`, ce qui attend), jouée et annoncée `done` en auto.
   * Ici, si ce client a les droits qu'il faut ; sinon la demande va au MJ actif, et sans lui rien ne se fait. À appeler
   * chez un seul client : celui du geste (`isAuthor` quand le déclencheur est vu de tous), ou le MJ actif pour ce qui
   * n'en est pas un. Résolue une fois la règle réglée ; une erreur est écrite en console et rend `null`.
   */
  trigger(request: RuleRequest, label: string): Promise<RuleEvent | null>;
  /** Annonce `due` quel que soit le mode : ce que le socle ne peut ou ne doit pas faire seul. */
  propose(request: RuleRequest, label: string): Promise<RuleEvent | null>;
  /** Comme `trigger`, mais jouée quel que soit le mode : la règle sait elle-même que ce geste n'attend personne. */
  play(request: RuleRequest, label: string): Promise<RuleEvent | null>;
  /**
   * Joue une règle quel que soit son mode : le geste « à la main ». Chez le MJ actif (sauf `byClicker`), qui peut
   * mettre à jour la carte d'où vient le clic ; sans lui, ici, avec des droits sur le personnage.
   */
  run(request: RuleRequest): Promise<RuleEvent | null>;
  /** Chez le MJ actif : la demande reçue d'un autre client, et l'utilisateur qui l'a envoyée. */
  receive(call: RuleCall, user?: string): Promise<RuleEvent | null>;
  /** Résolue quand plus aucune règle n'est en cours ni en attente chez ce client. */
  settled(): Promise<void>;
}

const event = (
  request: RuleRequest,
  mode: RuleMode,
  phase: RuleEvent['phase'],
  label: string,
  outcome: RuleOutcome | null = null,
): RuleEvent => {
  const changes = outcome?.changes ?? [];
  return {
    rule: request.rule,
    phase,
    mode,
    request,
    label,
    changes,
    messages: outcome?.messages ?? [],
    undo: outcome?.undo ?? changes.flatMap(({ undo }) => (undo ? [undo] : [])),
  };
};

export function createEngine(environment: RuleEnvironment): RuleEngine {
  const rules = new Map<RuleId, Rule>();
  /** Par personnage : la dernière règle en file. */
  const queues = new Map<string, Promise<unknown>>();

  /** À la suite des règles du même personnage. Une règle ne doit pas attendre une autre règle du même personnage. */
  function queued<T>(actor: string, task: () => Promise<T>): Promise<T> {
    const result = (queues.get(actor) ?? Promise.resolve()).then(task);
    const tail = result.catch(() => undefined);
    queues.set(actor, tail);
    void tail.then(() => {
      if (queues.get(actor) === tail) queues.delete(actor);
    });
    return result;
  }

  async function play(request: RuleRequest, mode: RuleMode): Promise<RuleEvent | null> {
    const rule = rules.get(request.rule);
    if (!rule || rule.applies?.(request) === false) return null;
    const outcome = await rule.play(request);
    if (!outcome) return null;
    const announced = event(request, mode, outcome.due ? 'due' : 'done', outcome.label, outcome);
    environment.announce(announced);
    return announced;
  }

  async function local(call: RuleCall, user?: string): Promise<RuleEvent | null> {
    const { request } = call;
    const mode = environment.mode(request.rule);
    return queued(request.actor, async () => {
      if (rules.get(request.rule)?.allows?.(call, user) === false) return null;
      if (
        call.type === 'run' ||
        call.type === 'play' ||
        (call.type === 'trigger' && mode === 'auto')
      ) {
        return play(request, mode);
      }
      if (rules.get(request.rule)?.applies?.(request) === false) return null;
      const announced = event(request, mode, 'due', call.label);
      environment.announce(announced);
      return announced;
    });
  }

  /** Ce client a-t-il les droits que demande la règle ? Annoncer une règle en attente ne demande que le personnage. */
  function mine({ type, request }: RuleCall): boolean {
    if (!environment.owns(request.actor)) return false;
    const writes =
      type === 'run' ||
      type === 'play' ||
      (type === 'trigger' && environment.mode(request.rule) === 'auto');
    if (writes && rules.get(request.rule)?.central?.(request)) return false;
    const reached = (writes && rules.get(request.rule)?.reach?.(request)) || [];
    return reached.every((actor) => environment.owns(actor));
  }

  function dispatch(call: RuleCall): Promise<RuleEvent | null> {
    const { type, request } = call;
    const gm = environment.activeGM();
    if (gm === 'self') return local(call);
    // Sans MJ actif, la règle fait ce que les droits de ce client permettent.
    if (gm === 'none') {
      if (environment.owns(request.actor)) return local(call);
      // En manuel, un déclenchement n'aurait rien fait seul.
      if (type === 'trigger' && environment.mode(request.rule) !== 'auto') {
        return Promise.resolve(null);
      }
      return environment.lost(call).then(() => null);
    }
    const stays = type !== 'run' || rules.get(request.rule)?.byClicker;
    return stays && mine(call) ? local(call) : environment.forward(call);
  }

  const unfailing = (type: 'trigger' | 'propose' | 'play', request: RuleRequest, label: string) =>
    dispatch({ type, request, label }).catch((error: unknown) => {
      environment.logError(`rule ${request.rule}`, error);
      return null;
    });

  return {
    register: (id, rule) => void rules.set(id, rule),
    has: (id) => rules.has(id),
    trigger: (request, label) => unfailing('trigger', request, label),
    propose: (request, label) => unfailing('propose', request, label),
    play: (request, label) => unfailing('play', request, label),
    run: (request) => dispatch({ type: 'run', request }),
    receive: (call, user) =>
      environment.activeGM() === 'self' ? local(call, user) : Promise.resolve(null),
    async settled() {
      while (queues.size) await Promise.all(queues.values());
    },
  };
}
