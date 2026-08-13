# Mini handoff — T23: verificação visual automática

Data: 13/08/2026

## Entrega

- Playwright `1.62.1` fixado no lockfile e Chromium correspondente.
- Projetos `chromium-desktop` (`1440×900`) e `chromium-estreito` (`390×844`).
- Banco SQLite temporário e determinístico por cenário, sem acesso externo.
- Quatro cenários funcionais e 14 imagens de referência para dashboard, filtros,
  resultado vazio, detalhe e editor de sementes.
- Cobertura de diagnóstico, histórico, rollback, autorização, erros do navegador,
  falhas de transporte e overflow horizontal.
- Relatório, diferenças, vídeo e trace em `output/playwright/`.
- Descoberta do Vitest limitada a `tests/**/*.test.ts`, sem executar arquivos do
  Playwright por engano.

## Defeito encontrado pela nova suíte

O primeiro ensaio em 390 px mediu `scrollWidth` de 467 px. O cabeçalho não
quebrava linha e os painéis fixos somavam `width: 100%` com padding fora da caixa,
deslocando o editor 48 px para fora da viewport. Foram corrigidos `box-sizing`,
quebra do cabeçalho, larguras da tabela, checkboxes e disposição da autorização.

## Validação

```text
npm run lint                # passou
npm run test:visual:update  # referências geradas e revisadas
npm run test:visual         # 4 passaram
npm run test:release        # passou em cópia limpa após npm ci
npm audit --audit-level=high # 0 vulnerabilidades
```

O procedimento de execução e a regra para aprovar novas referências estão em
`docs/validacao-visual-playwright.md`. A limitação do navegador integrado não
bloqueia mais o aceite visual da T23.
