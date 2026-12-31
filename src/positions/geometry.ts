// Les distances entre jetons, sans Foundry. Un jeton est une boîte en cases ; la distance se compte comme les
// déplacements de Foundry (diagonale = une case), du bord d'un jeton au bord de l'autre : deux jetons qui se touchent
// sont à une case l'un de l'autre.

/** Coin et taille d'un jeton, en cases ; `z` est son altitude en cases. */
export interface Box {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  /** Sa hauteur en cases ; absente : celle d'un jeton, son plus grand côté. */
  tall?: number;
}

/** Sur un axe : 0 si les deux se recouvrent, sinon l'écart plus la case d'arrivée. */
function along(from: number, size: number, to: number, otherSize: number): number {
  const gap = Math.max(to - (from + size), from - (to + otherSize));
  return gap < 0 ? 0 : gap + 1;
}

/** Distance en cases, la plus grande des trois dimensions. */
export function squares(a: Box, b: Box): number {
  const tall = (box: Box) => box.tall ?? Math.max(box.width, box.height);
  return Math.max(
    along(a.x, a.width, b.x, b.width),
    along(a.y, a.height, b.y, b.height),
    along(a.z, tall(a), b.z, tall(b)),
  );
}

/** Portée d'une allonge écrite dans un texte, en pieds ou en mètres ; `null` sans allonge écrite. */
export function writtenReach(text: string): number | null {
  const [, value, meters] =
    /(?:\breach|\ballonge)\D{0,3}(\d+(?:[.,]\d+)?)\s*(m\b)?/i.exec(text) ?? [];
  // 1,5 mètre fait une case de 5 pieds.
  return value ? Number(value.replace(',', '.')) * (meters ? 5 / 1.5 : 1) : null;
}

/** Ce qui parle d'une attaque à distance. */
export const mentionsRange = (text: string): boolean =>
  /\brang(e|ed)\b|portée|à distance/i.test(text);
