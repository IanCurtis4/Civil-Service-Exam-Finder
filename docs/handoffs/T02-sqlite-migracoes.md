# Handoff — T02 concluída

## Entregáveis

- SQLite via `better-sqlite3` com `foreign_keys = ON`, WAL e `busy_timeout`.
- Migração explícita `001-initial`, controlada por `schema_migrations` e idempotente.
- Todas as tabelas do modelo inicial: `sources`, `sync_runs`, `notices`, `positions`, `article_snapshots`, `documents`, `tags` e `notice_tags`.
- Índices de consulta de `notices` e índices únicos parciais de URL/hash em `documents`.
- Interfaces de repositório no domínio e implementações SQLite para fontes, concursos/cargos e execuções de sincronização.
- Upsert transacional de concurso e cargos: a chave é `(source_id, external_id)`, cargos são normalizados antes de deduplicar e cargos ausentes no novo lote são removidos na mesma transação.
- Configuração de `databasePath` (arquivo, ambiente ou padrão `<dataDir>/exam-finder.sqlite`).
- Comando `exam-finder db migrate`.

## Uso

```sh
npm run cli -- db migrate
```

Na primeira execução, aplica `001-initial`; nas seguintes, informa que o banco já está atualizado. `EXAM_FINDER_DATABASE_PATH` permite selecionar um banco local diferente.

## Validação executada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 3 arquivos e 10 testes aprovados
- `npm run cli -- db migrate` — primeira aplicação e segunda execução idempotente
- `npm audit --audit-level=high` — 0 vulnerabilidades

Os testes de SQLite usam bancos temporários e cobrem criação do esquema, WAL, foreign keys, idempotência, atualização, rollback transacional e violação de chave estrangeira.

## Próxima tarefa

T03 — Adaptador de descoberta PCI MCP. Deve depender das interfaces em `src/domain/repositories.ts`, validar o payload com Zod e importar a fixture de T00 sem fazer chamadas de rede nos testes padrão.

## Pendência futura

Antes de T06, ler `docs/pending/T06-capture-followups.md`. A importação manual segura de PDF poderá exigir uma migração complementar para registrar proveniência manual.
