# Mini handoff — T17: separadores no texto INLABS

Data: 13/08/2026

## Correção aplicada

- A extração do conteúdo HTML em `body/Texto` agora insere fronteiras antes de
  normalizar whitespace: `p`, `div`, `li`, `tr`, títulos e `br` não são mais
  concatenados.
- O conteúdo passa a preservar separação legível para resumo, busca e
  classificação. Exemplo: `<p>Primeiro.</p><p>Segundo.</p><br>Linha` resulta em
  `Primeiro. Segundo. Linha`.

## Regressão e validação

- Adicionado teste com parágrafos adjacentes e `br`, usando `Texto` como fallback
  de resumo quando a ementa está vazia.
- Matriz completa aprovada:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 99 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/dou/discovery.ts`
- `tests/dou-discovery.test.ts`
