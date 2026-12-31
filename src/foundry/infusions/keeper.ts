// Ce que partagent les écoutes qui tiennent la suite des infusions (watch.ts, zones.ts, tiles.ts).
import { isAuthor, logError } from '../environment';

/** Un seul client tient la suite d'un geste : le MJ actif, sinon qui l'a fait. */
export const keeps = (user: string): boolean => {
  const gm = game.users!.activeGM;
  return gm ? gm.isSelf : isAuthor(user);
};

/** Une greffe d'écoute qui échoue ne doit pas arrêter les autres modules. */
export const guard =
  (context: string) =>
  <T extends unknown[]>(task: (...args: T) => void) =>
  (...args: T): void => {
    try {
      task(...args);
    } catch (error) {
      logError(context, error);
    }
  };
