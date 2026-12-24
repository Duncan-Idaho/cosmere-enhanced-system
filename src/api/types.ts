// API publique et format des données du socle : PROPOSITION soumise à l'humain (issue #3), rien n'est encore
// implémenté. Le document qui l'explique, avec les exemples d'usage et les résultats des essais : docs/api.md.
//
// Tout ce qui sort par une annonce ou se range dans un drapeau est sérialisable (identifiants et UUID, jamais un
// document) : un module de cartes peut le garder dans un message et s'en resservir après un rechargement.

/** Identifiant du module : portée des drapeaux, préfixe des hooks, clé de `game.modules`. */
export type ModuleId = 'cosmere-enhanced-system';

/** Un document désigné par son UUID, ou le document lui-même. */
export type Ref = string | { readonly uuid: string };

// ---------------------------------------------------------------------------------------------------------------------
// États
// ---------------------------------------------------------------------------------------------------------------------

/** Les 22 états du système (`CONFIG.COSMERE.statuses`, 3.1.2). */
export type SystemStatusId =
  | 'afflicted'
  | 'blind'
  | 'burrowing'
  | 'dead'
  | 'depleted'
  | 'determined'
  | 'diminished'
  | 'disoriented'
  | 'empowered'
  | 'enhanced'
  | 'exhausted'
  | 'flying'
  | 'focused'
  | 'hidden'
  | 'immobilized'
  | 'invisible'
  | 'prone'
  | 'restrained'
  | 'slowed'
  | 'stunned'
  | 'surprised'
  | 'unconscious';

/** Les états que le socle connaît : ceux du système, et Braced qu'il ajoute. */
export type StatusId = SystemStatusId | 'braced';

/** La valeur d'un état qui en a une. Les autres états n'en ont pas (`null`). */
export interface StateValues {
  /** Dégâts en fin de tour. `damageType` est la clé du système (`vital`, `energy`…). */
  afflicted: { formula: string; damageType: string };
  /** Bonus à un attribut (`str`, `spd`…). `amount` est positif. */
  enhanced: { attribute: string; amount: number };
  /** Malus à un attribut. `amount` est positif. */
  diminished: { attribute: string; amount: number };
  /** Le pouvoir épuisé : texte libre. */
  depleted: { power: string };
}

export type StateValue<S extends StatusId = StatusId> = S extends keyof StateValues
  ? StateValues[S]
  : null;

/**
 * Quand un état finit. Rangé dans les champs natifs de l'effet quand ils savent le dire (V14 : `duration`, `start`),
 * sinon dans le drapeau `end` de l'effet ; la description de l'effet le dit toujours en clair.
 * Le premier jalon n'applique que les fins déjà automatisées par les modules d'origine (docs/api.md, « Fins »).
 */
export type StateEnd =
  /** Au début ou à la fin du prochain tour : celui du porteur, ou celui de qui a posé l'état (`origin`). */
  | { type: 'turnStart' | 'turnEnd'; whose: 'self' | 'origin' }
  /** Après ce nombre de rounds, au début de la même phase (V14 seulement). */
  | { type: 'rounds'; rounds: number }
  /** À la fin de la rencontre. */
  | { type: 'combatEnd' }
  /** Au prochain repos : `short` finit aussi au repos long. */
  | { type: 'rest'; rest: 'short' | 'long' }
  /** Quand le porteur se déplace, ou attaque (Braced). */
  | { type: 'event'; events: ('move' | 'attack')[] }
  /** Aucune fin automatique. */
  | { type: 'manual' };

/** D'où vient quelque chose : de quoi l'afficher tel quel, et de quoi retrouver le document. */
export interface Source {
  /** UUID de l'effet, de l'objet ou de l'acteur ; `null` pour une règle sans document. */
  uuid: string | null;
  /** Libellé déjà traduit. */
  label: string;
  /** L'état en cause, s'il y en a un. */
  status?: StatusId;
}

/** Un état porté par un effet. Un personnage peut avoir plusieurs instances du même état. */
export interface StateInstance<S extends StatusId = StatusId> {
  status: S;
  /** UUID de l'effet qui porte l'état. */
  effect: string;
  /** Nom de l'effet, tel que Foundry l'affiche (`Afflicted [1d4 vital]`). */
  label: string;
  /** Qui porte l'effet : le personnage lui-même, ou un de ses objets (blessure, armure…). */
  carrier: { type: 'actor' | 'item'; uuid: string; name: string };
  /** La source de l'état (champ natif `origin` de l'effet) : l'action, le talent ou l'acteur qui l'a posé. */
  origin: { uuid: string; name: string } | null;
  /** Niveau (`system.stacks`, Exhausted) ; 1 pour les autres états. */
  level: number;
  value: StateValue<S>;
  end: StateEnd | null;
  /** Faux quand l'effet est désactivé : l'état est là, mais n'agit pas. */
  active: boolean;
  /** Faux quand un objet le porte : le socle ne supprime jamais l'effet d'un objet. */
  removable: boolean;
}

/** L'état d'un personnage pour un identifiant : toutes ses instances, quelle que soit leur source. */
export interface StateSummary<S extends StatusId = StatusId> {
  status: S;
  /** Au moins une instance active. */
  active: boolean;
  /** Somme des niveaux des instances actives. */
  level: number;
  instances: StateInstance<S>[];
}

/** Pourquoi un état change. Voyage avec l'écriture et se retrouve dans l'annonce, chez tous les clients. */
export interface Reason {
  /** La règle du socle, `manual` (fiche, palette, macro, API sans raison) ou l'identifiant d'un autre module. */
  rule: RuleId | 'manual' | (string & {});
  /** Phrase déjà traduite, affichable telle quelle. */
  label?: string;
  /** L'objet (action, talent, blessure) à l'origine. */
  item?: string;
  /** Le message de chat à l'origine. */
  message?: string;
}

export interface ApplyStateOptions<S extends StatusId = StatusId> {
  /** Requise pour Afflicted, Enhanced, Diminished et Depleted. */
  value?: StateValue<S>;
  /** Niveaux à ajouter (Exhausted) ; 1 par défaut. */
  levels?: number;
  /** La source : UUID de l'action, du talent ou de l'acteur. */
  origin?: string;
  end?: StateEnd;
  reason?: Reason;
}

export interface RemoveStateOptions {
  /** Niveaux à retirer (Exhausted) ; par défaut, tout l'état. */
  levels?: number;
  reason?: Reason;
}

/** Pourquoi une écriture n'a pas eu lieu. */
export type Refusal =
  /** Le personnage est immunisé. */
  | 'immune'
  /** Rien à retirer. */
  | 'absent'
  /** L'état est porté par un objet : le socle ne le retire pas. */
  | 'item'
  /** Ni propriétaire, ni MJ actif pour le faire à sa place. */
  | 'noGM'
  /** Valeur absente ou invalide. */
  | 'invalid';

export type StateResult = { ok: true; change: StateChange } | { ok: false; refused: Refusal };

/** De quoi annuler un changement simple : remettre un état retiré, rendre un niveau. */
export interface UndoToken {
  type: 'restoreState';
  actor: string;
  /** Les données de l'effet retiré, ou son niveau d'avant. */
  effect: Record<string, unknown>;
}

/**
 * Annonce `cosmere-enhanced-system.stateChange`, chez tous les clients, quelle que soit la voie du changement (fiche,
 * palette du jeton, macro, API, objet ajouté ou retiré).
 */
export interface StateChange<S extends StatusId = StatusId> {
  actor: string;
  status: S;
  change: 'applied' | 'removed' | 'level' | 'value' | 'suspended' | 'resumed';
  before: StateInstance<S> | null;
  after: StateInstance<S> | null;
  /** Le personnage avait-il, a-t-il l'état, toutes instances confondues. */
  wasActive: boolean;
  isActive: boolean;
  reason: Reason;
  /** L'utilisateur qui a fait l'écriture. */
  user: string;
  /** Présent seulement quand l'annulation est simple. */
  undo: UndoToken | null;
}

/** Ce qu'un état change et interdit : la table des 23 états, en données. */
export interface StateDefinition {
  status: StatusId;
  /** A une valeur (`StateValues`). */
  valued: boolean;
  /** A des niveaux. */
  stackable: boolean;
  speed?: 'half' | 'none' | 'fixedOnly';
  actions?: { actions?: number; reactions?: number; fastTurn?: false };
  /** Seules ces actions restent permises (empreintes du catalogue) ; absent : aucune interdiction. */
  allowsOnly?: string[];
  rolls?: RollModifierData[];
  grants?: RollModifierData[];
  costs?: CostModifierData[];
  /** Fin par défaut d'un état posé sans fin. */
  end?: StateEnd;
}

export interface StatesApi {
  /** La table : ce que chaque état change et interdit. */
  readonly table: Readonly<Record<StatusId, StateDefinition>>;
  /** Les états présents sur le personnage. */
  list(actor: Ref): StateSummary[];
  get<S extends StatusId>(actor: Ref, status: S): StateSummary<S>;
  has(actor: Ref, status: StatusId): boolean;
  /** Pose un état, ou ajoute des niveaux. Sans droit sur le personnage, le MJ actif le fait. */
  apply<S extends StatusId>(
    actor: Ref,
    status: S,
    options?: ApplyStateOptions<S>,
  ): Promise<StateResult>;
  /** Retire un état (toutes ses instances retirables) ou une instance (UUID de l'effet). */
  remove(actor: Ref, target: StatusId | string, options?: RemoveStateOptions): Promise<StateResult>;
  /** Annule : remet l'état retiré, rend le niveau. Sans effet si l'état est déjà revenu. */
  restore(undo: UndoToken): Promise<StateResult>;
}

// ---------------------------------------------------------------------------------------------------------------------
// Questions : valeurs calculées, jamais enregistrées
// ---------------------------------------------------------------------------------------------------------------------

/** Une ligne d'explication d'une valeur calculée. */
export interface Part {
  source: Source;
  /** Ce que cette source change, en clair et déjà traduit (« vitesse divisée par deux »). */
  label: string;
}

export type MovementMode = 'walk' | 'swim' | 'fly';

export interface SpeedAnswer {
  /** Vitesse nette, en pieds. */
  value: number;
  /** Vitesse de la fiche (`system.movement.<mode>.rate.value`), bonus d'effets compris. */
  sheet: number;
  /**
   * `fixedOnly` : la vitesse est nulle mais une distance fixe reste permise (Restrained) ; `none` : aucun déplacement
   * (Immobilized, Unconscious).
   */
  movement: 'normal' | 'fixedOnly' | 'none';
  parts: Part[];
}

export interface ActionsAnswer {
  /** Actions en moins au début du tour (Stunned : 2, Surprised : 1). */
  actionsLost: number;
  /** Réactions en moins. */
  reactionsLost: number;
  /** Faux : le tour rapide est interdit (Surprised, Unconscious). */
  fastTurn: boolean;
  parts: Part[];
}

export interface UsableAnswer {
  allowed: boolean;
  /** Ce qui l'interdit. */
  by: Part | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Jets et coûts : donnée publiée sur le personnage
// ---------------------------------------------------------------------------------------------------------------------

/** À quels jets une entrée s'applique. Sans aucun champ : à tous les tests. */
export interface RollScope {
  /** Compétences (`ath`, `prc`…). */
  skills?: string[];
  /** Attributs (`str`…) : tout test qui s'en sert. */
  attributes?: string[];
  /** Seulement les attaques (`true`), de mêlée ou à distance. */
  attack?: true | 'melee' | 'ranged';
  /** Seulement ces actions (`system.id`). */
  items?: string[];
  /** Pour `grants` : l'attaquant doit être à portée de mêlée de la cible. */
  reach?: true;
}

/**
 * Ce qu'un auteur écrit : la valeur d'un changement d'effet dont la clé est
 * `flags.cosmere-enhanced-system.rolls` ou `.grants`, mode « Ajouter », en JSON.
 */
export interface RollModifierData extends RollScope {
  kind:
    | 'advantage'
    | 'disadvantage'
    /** Ajouté au résultat. */
    | 'bonus'
    /** Retiré du résultat, qui ne descend pas sous 0. */
    | 'penalty'
    /** Nouveau seuil d'opportunité sur le d20 ; le plus bas l'emporte. */
    | 'opportunity'
    /** Nouveau seuil de complication ; le plus haut l'emporte. */
    | 'complication'
    /** Rien de chiffré : un rappel à afficher. */
    | 'note';
  /** Montant d'un bonus ou d'une pénalité, seuil d'une opportunité ou d'une complication. */
  value?: number;
  /** Le dé visé ; `d20` par défaut. */
  die?: 'd20' | 'plot' | 'damage';
  /** Texte libre, pour `note` ou pour préciser. */
  text?: string;
}

/** Une entrée publiée : ce que l'auteur a écrit, plus d'où elle vient. */
export interface RollModifier extends RollModifierData {
  /** Stable d'une préparation à l'autre : `state:restrained`, `stance:flamestance`, `effect:<uuid>:<n>`. */
  id: string;
  source: Source;
  /** Affichable tel quel. */
  label: string;
}

export interface CostModifierData {
  /** Ressource (`foc`, `inv`) ou coût en actions (`act`). */
  resource: string;
  /** Ajouté au coût ; le coût ne descend pas sous 0. */
  delta: number;
  /** Seulement ces actions (`system.id`) ; absent : toutes. */
  items?: string[];
  /** Appliqué après les autres (Focused). */
  last?: true;
}

export interface CostModifier extends CostModifierData {
  id: string;
  source: Source;
  label: string;
}

/**
 * La donnée calculée du personnage, à `actor.flags['cosmere-enhanced-system']`, en mémoire seulement : refaite à chaque
 * préparation de l'acteur, chez chaque client, jamais enregistrée.
 */
export interface ActorData {
  /** Ce qui joue par défaut sur ses propres jets. */
  rolls: RollModifier[];
  /** Ce qu'il donne à qui l'attaque (cible Prone, Braced). */
  grants: RollModifier[];
  /** Ce qui change ses coûts. */
  costs: CostModifier[];
}

export interface RollContext {
  actor: Ref;
  /** Compétence du test. */
  skill?: string | null;
  /** Attribut du test, s'il diffère de celui de la compétence. */
  attribute?: string | null;
  /** L'action ou l'arme. */
  item?: Ref | null;
  /** Les jetons visés ; par défaut, aucun. */
  targets?: Ref[];
  /** Le jeton de qui lance ; par défaut, son premier jeton actif. */
  token?: Ref | null;
}

export interface ResolvedRoll {
  /** Les entrées qui s'appliquent à ce jet, dans l'ordre : les siennes, puis celles de chaque cible. */
  modifiers: (RollModifier & {
    /** La cible qui donne l'entrée ; absent pour les siennes. */
    target?: string;
    /** Faux quand une partie des cibles seulement la donne : à afficher, pas à appliquer. */
    all: boolean;
  })[];
}

export interface RollsApi {
  /** La donnée publiée d'un personnage (la même que le drapeau en mémoire). */
  of(actor: Ref): ActorData;
  /** Ce qui s'applique à un jet précis : filtre par compétence et par action, joint les cibles et leur portée. */
  resolve(context: RollContext): ResolvedRoll;
  /** Les changements de coût d'une action pour ce personnage, dans l'ordre d'application. */
  costs(actor: Ref, item: Ref): CostModifier[];
}

// ---------------------------------------------------------------------------------------------------------------------
// Tours
// ---------------------------------------------------------------------------------------------------------------------

export type TurnStep =
  'combatStart' | 'roundStart' | 'turnStart' | 'turnEnd' | 'roundEnd' | 'combatEnd';

export interface TurnEvent {
  step: TurnStep;
  combat: string;
  round: number;
  /** Absent pour les étapes de round et de rencontre. */
  combatant: string | null;
  actor: string | null;
  token: string | null;
  /** Le tour joué. Un boss a deux tours par round : un `fast`, un `slow`. */
  speed: 'fast' | 'slow' | null;
  boss: boolean;
}

/** Appelé dans la file du MJ actif ; l'étape suivante attend la fin de la promesse rendue. */
export type TurnHandler = (event: TurnEvent) => void | Promise<void>;

export interface TurnsApi {
  /**
   * Inscrit un travail dans une étape, après les règles du socle, dans l'ordre d'inscription. Rend de quoi le retirer.
   * Ne tourne que chez le MJ actif.
   */
  on(step: TurnStep, id: string, handler: TurnHandler): () => void;
  /** Résolue quand tout ce qui est en file pour cette rencontre est réglé. */
  settled(combat?: Ref): Promise<void>;
  /**
   * Pour un module qui mène les tours à sa façon : signale une étape que le socle ne peut pas voir. Sans droit, le MJ
   * actif la reçoit. Une étape déjà vue (même rencontre, round, combattant, tour) est ignorée.
   */
  signal(event: Omit<TurnEvent, 'actor' | 'token' | 'boss'>): Promise<void>;
  /** Le tour en cours, ou `null` entre deux tours. */
  current(combat?: Ref): TurnEvent | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Règles : manuel ou auto, annonces
// ---------------------------------------------------------------------------------------------------------------------

/** Les règles du premier jalon. Chacune est en manuel ou en auto. */
export type RuleId =
  /** Fin de Surprised à la fin du tour. */
  | 'surprised.turnEnd'
  /** Dégâts d'Afflicted à la fin du tour. */
  | 'afflicted.turnEnd'
  /** Investiture au maximum pour un Empowered, au début de la rencontre et de chacun de ses tours. */
  | 'empowered.refill'
  /** Fin d'Empowered au repos. */
  | 'empowered.rest'
  /** Un niveau d'Exhausted en moins au repos long. */
  | 'exhausted.longRest'
  /** Vision limitée d'un Disoriented. */
  | 'disoriented.vision'
  /** Santé à 0 : Unconscious et Prone. */
  | 'health.zero'
  /** Retour au-dessus de 0 : reprendre conscience. */
  | 'health.recover'
  /** L'état que porte une blessure. */
  | 'injury.state'
  /** Retour à la vie. */
  | 'life.return'
  /** Se relever : fin de Prone, vitesse réduite jusqu'au prochain tour. */
  | 'prone.standUp'
  /** Braced posé par l'action. */
  | 'braced.apply'
  /** Fins de Braced : déplacement, attaque, fin de la rencontre. */
  | 'braced.end'
  /** Fin de la posture avec la rencontre. */
  | 'stance.combatEnd'
  /** Ce qu'une action ou un talent du catalogue pose à son usage. */
  | 'catalog.use';

export type RuleMode = 'manual' | 'auto';

/** Le réglage du monde `automation` : un choix général, puis chaque règle. */
export interface AutomationSetting {
  default: RuleMode;
  rules: Partial<Record<RuleId, RuleMode>>;
}

/** De quoi appliquer une règle plus tard, par un clic : sérialisable. */
export interface RuleRequest {
  rule: RuleId;
  actor: string;
  combat?: string;
  combatant?: string;
  /** Ce que la règle a relevé au moment du déclenchement (effet visé, blessure, tour). */
  data: Record<string, unknown>;
}

/**
 * Annonce `cosmere-enhanced-system.rule`, chez le MJ actif seulement.
 * `due` : une règle en manuel attend son déclenchement (`rules.run(request)`). `done` : la règle a agi.
 */
export interface RuleEvent {
  rule: RuleId;
  phase: 'due' | 'done';
  mode: RuleMode;
  request: RuleRequest;
  /** Phrase déjà traduite : ce qui arrive, ou ce qui a été fait. */
  label: string;
  /** `done` : les changements d'état faits. */
  changes: StateChange[];
  /** `done` : les messages du système produits (dégâts, jets). */
  messages: string[];
  /** `done` : présent seulement quand l'annulation est simple. */
  undo: UndoToken[];
}

export interface RulesApi {
  readonly ids: readonly RuleId[];
  mode(rule: RuleId): RuleMode;
  /** Applique une règle : le geste « à la main » du mode manuel. Sans droit, le MJ actif le fait. */
  run(request: RuleRequest): Promise<RuleEvent | null>;
}

// ---------------------------------------------------------------------------------------------------------------------
// Catalogue, postures, positions
// ---------------------------------------------------------------------------------------------------------------------

/** Ce que fait une action ou un talent. */
export interface CatalogEntry {
  /** Empreintes du texte, pour choisir entre des objets de même identifiant ; sans correspondance, la première entrée. */
  texts?: string[];
  movement?: {
    distance: { feet: number } | { rate: 1 | 0.5 | 0.25 };
    mode?: MovementMode;
    /** Demander la distance au joueur. */
    ask?: boolean;
  };
  /** Le coût réel, quand celui de l'objet ne le dit pas. */
  cost?: { type: 'act' | 'rea' | 'fre' | 'spe'; value?: number };
  /** Les états posés à l'usage. */
  states?: {
    status: StatusId;
    target: 'self' | 'targets';
    value?: StateValue;
    end?: StateEnd;
    /** `hit` : seulement les cibles touchées. */
    on?: 'use' | 'hit';
  }[];
  /** Reste permise à un Unconscious. */
  allowedUnconscious?: true;
}

export interface CatalogApi {
  /** Ajoute ou remplace les entrées d'un module, par `system.id` en clair. */
  register(module: string, entries: Record<string, CatalogEntry | CatalogEntry[]>): void;
  /** L'entrée d'un objet : celles des modules d'abord, puis la liste intégrée (par empreinte), puis le repli. */
  find(item: Ref): CatalogEntry | null;
  /** L'empreinte d'un identifiant : SHA-256 de `cosmere-enhanced-system/catalog:<system.id>`, en hexadécimal. */
  fingerprint(systemId: string): string;
}

export interface PositionsApi {
  /** Distance en pieds entre deux jetons, de bord à bord, la plus grande des trois dimensions. */
  distance(a: Ref, b: Ref): number;
  /** L'allonge d'un personnage avec cette arme ou cette action, en pieds. */
  reach(actor: Ref, item?: Ref | null): number;
  /** Les jetons ennemis à cette distance au plus (5 pieds par défaut). */
  enemiesWithin(token: Ref, feet?: number): string[];
  /** Les jetons alliés à cette distance au plus. */
  alliesWithin(token: Ref, feet?: number): string[];
}

// ---------------------------------------------------------------------------------------------------------------------
// L'API
// ---------------------------------------------------------------------------------------------------------------------

/** `game.modules.get('cosmere-enhanced-system').api`, disponible dès le hook `init` du socle. */
export interface CosmereEnhancedSystemApi {
  /** Version du module (SemVer) : un changement incompatible de cette API change le premier nombre. */
  readonly version: string;
  readonly states: StatesApi;
  readonly rolls: RollsApi;
  readonly turns: TurnsApi;
  readonly rules: RulesApi;
  readonly catalog: CatalogApi;
  readonly positions: PositionsApi;
  /** Vitesse nette d'un personnage. */
  speed(actor: Ref, mode?: MovementMode): SpeedAnswer;
  /** Ce que ses états changent à ses actions. */
  actions(actor: Ref): ActionsAnswer;
  /** Peut-il utiliser cette action ? */
  usable(actor: Ref, item: Ref): UsableAnswer;
  /** La posture en cours (`system.id` du talent), ou `null`. */
  stance(actor: Ref): string | null;
}

/** Les annonces, par `Hooks.on`. */
export interface Announcements {
  /** À la fin de l'`init` du socle : le moment d'inscrire catalogue et travaux de tour. */
  'cosmere-enhanced-system.init': (api: CosmereEnhancedSystemApi) => void;
  /** Chez tous les clients. */
  'cosmere-enhanced-system.stateChange': (change: StateChange) => void;
  /** Chez le MJ actif. */
  'cosmere-enhanced-system.rule': (event: RuleEvent) => void;
  /** Chez le MJ actif, une fois l'étape entièrement réglée (règles du socle et travaux inscrits). */
  'cosmere-enhanced-system.turn': (event: TurnEvent) => void;
}

/** Les drapeaux du socle (portée `cosmere-enhanced-system`), publics au même titre que l'API. */
export interface EffectFlags {
  /** Valeur d'Afflicted ou de Depleted. Celle d'Enhanced et de Diminished se lit dans les changements de l'effet. */
  value?: StateValues['afflicted'] | StateValues['depleted'];
  /** La fin, quand les champs natifs de l'effet ne savent pas la dire. */
  end?: StateEnd;
  /** La règle qui a posé l'effet. */
  rule?: RuleId;
}
