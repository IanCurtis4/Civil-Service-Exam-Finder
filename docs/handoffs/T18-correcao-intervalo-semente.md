# Mini handoff — T18: intervalo e concorrência da prévia

Data: 13/08/2026

## Correção aplicada

- A prévia passou a controlar o início de cada requisição por `origin`.
  Assim, depois de consultar `robots.txt`, ela espera o restante de
  `minIntervalMs` antes de acessar a página de listagem.
- O controle é compartilhado entre chamadas da mesma instância e mantém um
  limite de requisições ativas por origem conforme `concurrency`. A sequência
  normal `robots.txt → página` continua serializada e, portanto, não excede
  esse limite.
- Relógio e espera são injetáveis em `SeedPreviewService`, eliminando espera
  real nos testes.

## Regressão

- Nova cobertura cria uma semente com `minIntervalMs: 1000` e relógio falso.
  Ela confirma inícios em `10_000` e `11_000`, uma única espera lógica de
  1.000 ms e no máximo uma requisição ativa para `concurrency: 1`.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 109 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/seeds/seed-preview.ts`
- `tests/seed-registry.test.ts`
- `README.md`
- `docs/operacao-mvp.md`
