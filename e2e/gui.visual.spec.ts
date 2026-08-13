import type { Locator, Page } from '@playwright/test';

import { expect, expectNoHorizontalOverflow, test } from './gui-fixture.js';

test.describe('verificação visual da GUI local', () => {
  test('dashboard, filtros e detalhe permanecem utilizáveis', async ({ appUrl, page }) => {
    await page.goto(appUrl);
    await expect(page.getByText('3 concurso(s) encontrado(s)')).toBeVisible();
    await expect(page.locator('#rows tr')).toHaveCount(3);
    await expectNoHorizontalOverflow(page);
    await expect(page).toHaveScreenshot('dashboard.png', { fullPage: true });

    await page.getByText('Analista de Sistemas — edital 2026', { exact: true }).click();
    const detail = page.locator('#detail');
    await expect(detail).toHaveClass(/show/);
    await expect(
      detail.getByRole('heading', { name: 'Analista de Sistemas — edital 2026' }),
    ).toBeVisible();
    await expect(detail.getByText('Tecnologia da Informação')).toBeVisible();
    await expect(detail.getByText(/Edital de abertura · downloaded/)).toBeVisible();
    await expect(detail).toHaveScreenshot('detalhe-concurso.png');
    await expectPanelInsideViewport(page, detail);

    await detail.getByRole('button', { name: 'Fechar' }).click();
    await page.getByPlaceholder('Título, órgão ou cargo').fill('resultado inexistente');
    await page.getByRole('button', { name: 'Aplicar filtros' }).click();
    await expect(page.getByText('Nenhum concurso encontrado.').first()).toBeVisible();
    await expect(page).toHaveScreenshot('resultado-vazio.png', { fullPage: true });
    await expectNoHorizontalOverflow(page);
  });

  test('editor mostra histórico, diagnóstico, rollback e autorização', async ({ appUrl, page }) => {
    await page.goto(appUrl);
    await expect(page.getByText('3 concurso(s) encontrado(s)')).toBeVisible();
    await page.getByRole('button', { name: 'Editor de sementes' }).click();

    const editor = page.getByRole('complementary', { name: 'Editor de sementes' });
    await expect(editor).toHaveClass(/show/);
    await expect(editor.getByText(/Editais acadêmicos revisados · active/)).toBeVisible();
    await expect(editor).toHaveScreenshot('editor-sementes.png');
    await expectPanelInsideViewport(page, editor);

    await editor.getByRole('button', { name: 'Editar' }).click();
    await expect(
      editor.locator('#seedHistory').getByRole('button', { name: 'Restaurar' }),
    ).toHaveCount(2);
    const historySection = editor
      .getByRole('heading', { name: 'Histórico e rollback' })
      .locator('..');
    const authorizationSection = editor
      .getByRole('heading', { name: 'Downloads automáticos por perfil' })
      .locator('..');
    const authorizedExecutionSection = editor
      .getByRole('heading', { name: 'Execução autorizada' })
      .locator('..');
    await expect(historySection).toHaveScreenshot('editor-historico.png');
    await expect(authorizationSection).toHaveScreenshot('editor-historico-autorizacao.png');
    await expect(
      authorizedExecutionSection.getByRole('button', {
        name: 'Sincronizar sementes autorizadas',
      }),
    ).toBeVisible();
    await expect(authorizedExecutionSection).toHaveScreenshot('editor-execucao-autorizada.png');

    await editor.getByLabel('Seletor do título').fill('[');
    await editor.getByRole('button', { name: 'Testar sem salvar' }).click();
    await expect(
      editor.getByText('Seletor CSS inválido. Corrija-o antes de testar ou salvar.'),
    ).toBeVisible();
    await expect(editor.locator('#seedDiagnostics')).toHaveScreenshot('diagnostico-seletor.png');
    await expect(editor.getByText(/Editais acadêmicos revisados · active/)).toBeVisible();

    page.once('dialog', (dialog) => dialog.accept());
    await editor.locator('#seedHistory').getByRole('button', { name: 'Restaurar' }).nth(1).click();
    await expect(editor.getByLabel('Nome')).toHaveValue('Editais acadêmicos');
    await expect(
      editor.getByText('Versão restaurada. Teste a prévia novamente antes de usar a semente.'),
    ).toBeVisible();

    await editor.getByLabel(/Entendo que a execução autorizada/).check();
    page.once('dialog', (dialog) => dialog.accept());
    await editor.getByRole('button', { name: 'Registrar autorização' }).click();
    await expect(
      editor.getByText('Autorização explícita registrada para o perfil selecionado.'),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});

async function expectPanelInsideViewport(page: Page, panel: Locator): Promise<void> {
  const box = await panel.boundingBox();
  const viewport = page.viewportSize();
  expect(box).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width);
}
