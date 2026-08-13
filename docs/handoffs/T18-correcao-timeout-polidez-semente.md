# Mini handoff — T18: timeout após a espera de polidez

Data: 13/08/2026

## Correção aplicada

- O `AbortSignal.timeout` deixa de ser criado antes da fila de polidez. Ele é
  criado somente depois de adquirir a vaga, concluir o intervalo mínimo por
  origem e imediatamente antes de chamar o transporte.
- O sinal que iniciou o transporte permanece associado à resposta agendada até
  o corpo ser consumido ou cancelado; portanto, o orçamento continua cobrindo
  uma leitura lenta, mas não a espera de polidez.

## Regressões

- Com `minIntervalMs: 40` e `timeoutMs: 10`, a espera real de polidez não
  entrega um sinal abortado à página, confirmando que ela não consome o
  orçamento do transporte.
- Um stream de página sem fim recebe o aborto real de 10 ms durante a leitura,
  provando que o mesmo timeout continua ativo após os cabeçalhos.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 112 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/seeds/seed-preview.ts`
- `tests/seed-registry.test.ts`
