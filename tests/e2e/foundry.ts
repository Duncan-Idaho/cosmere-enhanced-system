// Attentes dans une page de Foundry.
import type { Page } from '@playwright/test';
import { attendrePret, attendreRepos } from './kit/foundry.mjs';

/** Recharge la page, canevas compris. */
export async function reload(page: Page): Promise<void> {
  await page.reload();
  await attendrePret(page);
  await page.waitForFunction(() => canvas.ready === true);
}

/** Pour vérifier que « rien ne se passe » : chaque page, celle du geste puis celles qui observent, n'a plus rien en cours. */
export async function settled(...pages: Page[]): Promise<void> {
  for (const page of pages) {
    if (!(await attendreRepos(page))) throw new Error('pas de repos après 10 s');
  }
}
