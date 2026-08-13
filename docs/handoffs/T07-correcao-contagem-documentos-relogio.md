# Mini handoff — correções de aceite da T07

## Correções aplicadas

- `SyncPciService` agora fecha como `partial` quando `failedCount > 0`, quando há erros registrados ou quando o sinal de cancelamento é observado.
- `DocumentResolver.resolve()` devolve um resultado explícito com downloads, falhas e mensagens. A sincronização usa esse resultado diretamente, sem comparar IDs antes/depois no banco.
- Ao encontrar novamente a mesma combinação de concurso, URL de origem e rótulo, `SqliteDocumentRepository` promove o registro incompleto (`failed`, `rejected` ou `pending_manual`) ao resultado mais recente. Uma promoção para `downloaded` preserva o ID original e remove o item da lista elegível de `retry-documents`.
- A deduplicação por hash continua preservando revisões de conteúdo diferente. Se o hash já estiver associado a outro registro do mesmo concurso, o incompleto obsoleto é removido para não ficar elegível para retry.
- O relógio é congelado em `SyncPciService` no início do lote e repassado ao importador e ao mapeamento de candidatos; todos os estados de inscrição do mesmo payload usam esse instante.

## Regressões cobertas

- Três downloads que falham resultam em `status: partial`, `failedCount: 3` e resumo de erros não nulo.
- Uma sincronização posterior com os mesmos documentos bem-sucedidos transforma os três registros existentes em `downloaded`, mantém seus IDs e deixa zero registros `failed`/retryable.
- Itens com o mesmo período processados em torno da meia-noite persistem todos como `upcoming`, conforme o instante inicial do lote.

## Validação reexecutada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 57 aprovados; 1 teste de rede opt-in ignorado
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm run cli -- db migrate`
- `npm audit --audit-level=high` — 0 vulnerabilidades

## T09

O escopo de DNS rebinding foi marcado como aprovado em `docs/pending/T09-dns-rebinding.md`. A implementação permanece na T09, após a dependência T08.
