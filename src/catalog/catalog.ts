// Le catalogue : ce que font les actions que l'on ne peut pas modifier. Les entrées des modules, par identifiant en
// clair, l'emportent sur la liste intégrée, par empreinte. Sans Foundry.
import type { ActionRule } from '../api/types';
import { fingerprint } from './fingerprint';
import { textFingerprint } from './plain-text';
import { checkRule } from './validate';

export type Entries = Readonly<Record<string, ActionRule | ActionRule[]>>;

/** Entre des objets de même identifiant : la règle qui connaît ce texte ; à défaut, la première. */
export function selectRule(rules: readonly ActionRule[], description: string): ActionRule {
  if (rules.length === 1) return rules[0]!;
  const print = textFingerprint(description);
  return rules.find(({ texts }) => texts?.some((text) => print.startsWith(text))) ?? rules[0]!;
}

const isEmpty = (rule: ActionRule) => Object.keys(rule).every((key) => key === 'texts');

/**
 * Ce qu'une source tient de la suivante quand elle n'en dit rien : une action d'un livre que l'on décrit sur l'objet ou
 * dans un module reste permise sous Unconscious, et propose toujours le retour à la vie.
 */
export function inherited(rule: ActionRule | null): Pick<ActionRule, 'allowedWhile' | 'offers'> {
  const { allowedWhile, offers } = rule ?? {};
  return { ...(allowedWhile ? { allowedWhile } : {}), ...(offers ? { offers } : {}) };
}

/**
 * L'entrée sans son infusion, ni le corps de celle-ci (réglage `surgeActions` coupé, #113) : l'action fait alors ce qu'elle
 * fait sans le module. `null` : l'entrée ne disait rien d'autre.
 */
export function unlinked<T extends ActionRule>(rule: T & { from?: string }): T | null {
  if (!rule.infuses) return rule;
  const { applies, ...rest } = rule;
  delete rest.infuses;
  const others = applies?.filter(({ on }) => on !== 'infuse');
  const left = { ...rest, ...(others?.length ? { applies: others } : {}) };
  const silent = Object.keys(left).every((key) => key === 'texts' || key === 'from');
  return silent ? null : (left as T);
}

export class Catalog {
  /** Par identifiant : le module qui l'a inscrit, et ses règles. */
  private readonly modules = new Map<string, readonly ActionRule[]>();

  constructor(private readonly builtin: Entries) {}

  /** Tout ou rien : une entrée mal écrite n'en laisse inscrire aucune. Le dernier inscrit l'emporte. */
  register(module: string, entries: Entries): void {
    if (!module || typeof module !== 'string') throw new Error('catalog.register: missing module');
    if (!entries || typeof entries !== 'object') {
      throw new Error(`catalog.register(${module}): entries must be an object`);
    }
    const checked = Object.entries(entries).map(([id, given]) => {
      const rules: unknown[] = Array.isArray(given) ? given : [given];
      const path = `catalog.register(${module}): ${id}`;
      if (!rules.length) throw new Error(`${path}: no entry`);
      return [
        id,
        rules.map((rule, index) => {
          checkRule(rule, `${path}[${index}]`);
          return structuredClone(rule);
        }),
      ] as const;
    });
    for (const [id, rules] of checked) this.modules.set(id, rules);
  }

  /** Une copie : l'appelant peut la modifier. */
  find(id: string, description: string): (ActionRule & { from: 'module' | 'builtin' }) | null {
    const given = this.builtin[fingerprint(id)];
    const rule = given ? selectRule(Array.isArray(given) ? given : [given], description) : null;
    const own = this.modules.get(id);
    if (own) {
      const merged = { ...inherited(rule), ...selectRule(own, description) };
      return { ...structuredClone(merged), from: 'module' };
    }
    if (!rule) return null;
    // Un identifiant partagé, dont ce texte-ci n'est pas connu : la liste ne sait rien de cet objet.
    return isEmpty(rule) ? null : { ...structuredClone(rule), from: 'builtin' };
  }
}
