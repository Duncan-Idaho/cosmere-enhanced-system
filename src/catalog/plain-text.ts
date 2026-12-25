// Le texte d'un objet, et son empreinte : ce qui choisit entre des objets de même identifiant.
import { sha256 } from './fingerprint';

const plainText = (html: string): string =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const known = new Map<string, string>();

/** SHA-256 du texte de la description : balises retirées, espaces réduits, en minuscules. */
export function textFingerprint(html: string): string {
  const text = plainText(html).toLowerCase();
  let found = known.get(text);
  if (!found) known.set(text, (found = sha256(text)));
  return found;
}
