// Ce que chaque posture change aux jets et aux coûts, en données. Les postures sont des talents d'un livre : elles se
// désignent par l'empreinte de leur identifiant, comme dans le catalogue. Un effet du talent qui porte lui-même ces
// changements l'emporte sur cette liste.
import type { Contributions } from '../api/types';

/** La modalité du système que les postures portent, et le mode qu'il écrit quand on la quitte. */
export const STANCE_MODALITY = 'stance';
export const END_STANCE = 'end-stance';

/** Le seuil d'opportunité du d20 sans rien. */
export const BASE_OPPORTUNITY = 20;

/** Les compétences physiques. */
const PHYSICAL = ['agi', 'ath', 'hwp', 'lwp', 'stl', 'thv'];
const WIDENED = BASE_OPPORTUNITY - 2;

const advantage = (skill: string): Contributions => ({
  rolls: [{ kind: 'advantage', skills: [skill] }],
});

/** Par empreinte du `system.id` de la posture. */
export const STANCES: Readonly<Record<string, Contributions>> = {
  b8267b370320c85e6d94bf41e762508987ec175e148dd8803cea21317ee06747: {
    costs: [{ resource: 'foc', delta: -1, items: ['dodge', 'reactive_strike'] }],
  },
  fe9a6dceed2b2eb08f1e2614b93134fb5b7d2c8770b835c5f16ef79858f7d8f4: advantage('inm'),
  c249bd690b064476bf1d27b4b9e5aea7735e11ca130c441ef66201f9840699a0: advantage('ins'),
  eb2f84875fa25e1a5b516c359ffbbbf27376fa66726d5ad8aead92f17e3423ce: advantage('agi'),
  '63f3d7e308035b3b31e6f15a7971febcbc9384740497ed19e59dc5d914dc6319': {
    rolls: [
      { kind: 'opportunity', value: WIDENED, skills: PHYSICAL },
      { kind: 'opportunity', value: WIDENED, attack: true },
    ],
  },
};
