# Mini handoff — T17: células de tabela no texto INLABS

Data: 13/08/2026

## Correção aplicada

- A normalização de `body/Texto` agora adiciona fronteiras também após `td` e
  `th`, além de blocos, linhas e quebras já cobertos.
- Cabeçalhos e valores de tabela deixam de ser concatenados. Exemplo:
  `Cargo | Vagas` e `Analista | 10` passam a `Cargo Vagas Analista 10`.

## Regressão e validação

- Adicionado teste com `th` e `td` adjacentes, exercitando `Texto` como resumo
  quando não há ementa.
- Matriz completa aprovada:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 100 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/dou/discovery.ts`
- `tests/dou-discovery.test.ts`
