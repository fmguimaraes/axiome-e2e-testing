import { expect, test } from '@playwright/test';
import { NO_STACK, newWord, PASSWORD } from '../AXI-3009/harness/agents-local';
import { endOpenRuns } from '../AXI-3006/harness/runs';
import { drawer, inProject, openProposal, reaches, runState, send, steps } from './harness/drawer';
import { highlighted, note, STUDY } from './harness/guide';
import { makeWorld, type World } from './harness/world';

const REPORT = 'Assembler le rapport';

/** AXI-3010, FR15 and AC8: the drawer in French. The other files read it in English. Scenarios: `tests/AXI-3010/SCENARIOS.md`. */
test.describe('Assistant drawer: in French', { tag: ['@SI-089'] }, () => {
  test.skip(!PASSWORD, NO_STACK);
  test.describe.configure({ timeout: 180_000 });
  test.use({ locale: 'fr-FR' });
  let world: World;

  test.beforeAll(async () => {
    if (PASSWORD) world = await makeWorld();
  });
  test.afterEach(() => world && endOpenRuns(world.person));
  test.afterAll(() => world?.close());

  test('AXI-3039 AXI-3041 AXI-3047 AXI-3058: shell, context, steps, answer and history are in French', async ({ page }) => {
    await inProject(page, world);
    await expect(page.getByTestId('assistant-toggle')).toHaveAccessibleName("Fermer l'assistant");
    await expect(page.getByTestId('assistant-context')).toContainText("Ce que voit l'assistant");
    await expect(page.getByTestId('assistant-chip-project').getByRole('button')).toHaveAccessibleName(/^Retirer du contexte : /);
    await expect(page.getByTestId('assistant-mode').locator('option')).toHaveText(['Demander', 'Me montrer', 'Le faire']);
    await expect(page.getByTestId('assistant-composer')).toContainText("Répond seulement. Rien n'est modifié.");
    await expect(page.getByTestId('assistant-send')).toHaveText('Envoyer');
    await page.getByTestId('assistant-message').pressSequentially(`@${newWord()}`);
    await expect(page.getByTestId('assistant-mention-list')).toContainText('Rien de ce nom ne vous est accessible.');

    await send(page, { text: 'Quels jeux de données contient ce projet ?' });
    await page.getByTestId('assistant-run-pause').click();
    await reaches(page, 'paused');
    await expect(runState(page)).toContainText("Rien de plus n'est fait tant que vous ne reprenez pas.");
    await expect(page.getByTestId('assistant-run-resume')).toHaveText('Reprendre');
    await expect(page.getByTestId('assistant-run-cancel')).toHaveText('Annuler la demande');
    await page.getByTestId('assistant-run-resume').click();
    await reaches(page, 'completed');
    await expect(steps(page).first()).toContainText(/Fait$/);
    await expect(page.getByTestId('assistant-sources')).toContainText('Sources');
    await page.getByTestId('assistant-history-toggle').click();
    await expect(page.getByTestId('assistant-history')).toContainText('Ce projet seulement');
    await expect(page.getByTestId('assistant-history-run').first()).toContainText('Terminé · Demander');
    await expect(drawer(page)).not.toContainText(/\b(Done|Steps|Ask|Past requests|What the assistant sees|No skill)\b/);
  });

  test('AXI-3045 AXI-3053: the plan and the decision on a change are in French', async ({ page }) => {
    await inProject(page, world);
    await send(page, { text: `Remplace la description : "${newWord()}"`, mode: 'do_it', skill: 'Mettre à jour ce projet' });
    await reaches(page, 'awaiting_approval');
    await expect(runState(page)).toContainText("Rien n'a commencé. Lisez le plan, puis lancez-le.");
    await expect(page.getByTestId('assistant-plan')).toContainText("Vous approuvez chaque modification avant qu'elle soit faite.");
    await expect(page.getByTestId('assistant-plan')).toContainText('fait une modification, après votre approbation');
    await expect(page.getByTestId('assistant-plan-start')).toHaveText('Lancer');
    await expect(page.getByTestId('assistant-plan')).not.toContainText(/\b(Will read|Would change|Cost|reads only|About)\b/);
    await page.getByTestId('assistant-plan-start').click();
    await reaches(page, 'completed');
    const card = await openProposal(page);
    await expect(card).toContainText('Modifier un projet');
    await expect(card.getByTestId('proposal-state')).toHaveText('À examiner');
    await expect(card.getByTestId('proposal-approve')).toHaveText('Approuver');
    await expect(card.getByTestId('proposal-reject')).toHaveText('Rejeter');
    await expect(card.getByTestId('proposal-inbox')).toHaveText('Toutes les propositions de cette demande');
    await expect(card).not.toContainText(/\b(Before|After|Written by|To review|Asked by)\b/);
  });

  test('AXI-3043 AXI-3050: the guide and the highlight are in French', async ({ page }) => {
    await inProject(page, world);
    await send(page, { text: 'Comment assembler le rapport ?', mode: 'show_me', skill: REPORT });
    const guide = page.getByTestId('assistant-guide');
    await expect(guide).toContainText("Ouvrez la page de l'étude et vérifiez quels résultats sont signés.");
    await expect(note(page)).toHaveText('Mis en évidence sur la page : le lien « Study » du projet, dans le menu de navigation.');
    await expect(highlighted(page)).toHaveText(STUDY);
    await expect(page.getByTestId('assistant-guide-confirm')).toHaveText("J'ai fait cette étape");
    await expect(guide).toContainText('En cours');
    await expect(guide).toContainText('À venir');
    await page.getByTestId('assistant-guide-end').click();
    await reaches(page, 'completed');
  });

  test('AXI-3045: the skill of a run is named in French, as the user picked it', async ({ page }) => {
    await inProject(page, world);
    await send(page, { text: 'Comment faire ?', mode: 'show_me', skill: REPORT });
    await expect(page.getByTestId('assistant-run-skill')).toContainText(`Compétence utilisée : ${REPORT}`);
    await reaches(page, 'completed');
  });
});
