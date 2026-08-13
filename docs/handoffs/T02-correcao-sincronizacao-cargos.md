# Mini handoff — Correção da sincronização de cargos da T02

## Correção aplicada

`SqliteCatalogRepository.upsertNotice` agora trata `positions` como o conjunto completo recebido da fonte. Na mesma transação que atualiza o concurso:

1. normaliza e faz upsert dos cargos recebidos;
2. remove as posições daquele concurso que não constem do conjunto normalizado;
3. quando a lista recebida está vazia, remove todas as posições do concurso.

Assim, cargos removidos pelo PCI deixam de contaminar filtros futuros. Um cargo preservado conserva seu identificador local, mesmo quando o rótulo recebido muda apenas em espaços ou caixa.

## Testes adicionados

- remoção parcial de cargo ausente;
- preservação do cargo ainda presente e do seu ID;
- remoção completa para lista vazia.

## Matriz reexecutada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 3 arquivos e 10 testes aprovados
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm run cli -- db migrate`
- `npm audit --audit-level=high` — 0 vulnerabilidades
