# Handoff — T12: busca e filtros ampliados

Data: 12/08/2026

## Entregue

- Adicionada a migração `005-notice-search-fts`, com índice SQLite FTS5 para
  título, órgão, cargos, snapshots de artigo e texto extraído de PDFs.
- O índice é preenchido para registros existentes pela migração e é mantido por
  triggers quando concurso, cargo, snapshot ou extração de PDF muda.
- `list --search` normaliza acentos e caixa e procura todos os termos. A busca
  usa parâmetros FTS gerados a partir de tokens alfanuméricos, sem expor a
  sintaxe FTS ao usuário.
- Adicionados filtros combináveis: `--tag` repetível, `--uf`, `--education`,
  `--deadline-after`, `--deadline-before` e `--has-pdf`.
- A semântica é de interseção: todos os filtros e todas as tags devem casar.
  Limites de prazo são inclusivos. `--has-pdf` exige documento local baixado
  com MIME `application/pdf`.
- A ordenação padrão `registration-end` mantém prazo desconhecido ao fim e
  desempata por órgão, título e ID. `--sort relevance` ordena pelo ranking FTS5
  e exige `--search`.
- README e `docs/operacao-mvp.md` documentam o uso e os limites.

## Exemplos

```powershell
npm run cli -- list --search "analista sistemas" --tag area-ti --has-pdf
npm run cli -- list --education Superior --deadline-after 2026-08-01 --deadline-before 2026-08-31
npm run cli -- list --search auditor --sort relevance --json
```

## Cobertura de testes

`tests/catalog-query.test.ts` verifica busca em cada campo FTS (título, órgão,
cargo, artigo e PDF), filtros combinados de UF/escolaridade/prazo/PDF/duas
tags, remoção de um cargo reindexando a busca, e validação da ordenação por
relevância sem busca.

## Validação executada

Todos passaram:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 75 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # aplicada 005-notice-search-fts
npm run cli -- list --search analista --tag area-ti --has-pdf --sort relevance --json
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/sqlite/migrations/005-notice-search-fts.ts`
- `src/infrastructure/sqlite/repositories.ts`
- `src/application/query-catalog.ts`
- `src/cli.ts`
- `tests/catalog-query.test.ts`
