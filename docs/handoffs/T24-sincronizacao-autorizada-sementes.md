# Mini handoff — T24: sincronização real de sementes autorizadas

Data: 13/08/2026

## Entrega

- A migração `012-authorized-seed-sync` adiciona execuções, resultados por
  semente, candidatos consolidados, proveniência, resultados por candidato e
  seus contadores. Bancos já existentes recebem a migração normalmente.
- A execução persistente foi separada em descoberta leve, targeting determinístico
  e download. Cada execução guarda URL canônica, hash quando a fonte o informa
  ou quando o PDF é obtido, evidências, classificação, decisão e todas as
  sementes de origem.
- A deduplicação une URL canônica equivalente ou hash conhecido, mas nunca título
  isolado. A segunda execução mantém o mesmo candidato/documento e registra
  `already_downloaded`, sem novo download.
- Um download exige, simultaneamente: semente `active`, candidato `matched`,
  proposta `download`, exatamente um documento e autorização válida do perfil
  para cada semente que contribuiu naquele candidato. Os demais resultados ficam
  persistidos como `pending_authorization`, `manual_review`, `rejected`,
  `not_downloaded`, `blocked` ou `failed`; não há opção de força.
- O PDF usa novamente `SafePdfDownloader`: política `robots.txt`, SSRF e DNS
  fixado, allowlist quando aplicável, redirecionamentos, timeout, streaming,
  limite de bytes, Content-Type e assinatura PDF. Um destino privado é bloqueado
  antes de abrir requisição.

## Interfaces

- CLI: `seed approve <id> <perfil> --confirm HABILITAR` e
  `seed sync <perfil> [--seed <id>]`.
- GUI local: a seção **Execução autorizada** mostra a ação explícita e os
  contadores de candidatos, downloads, pendências de autorização, bloqueios e
  falhas. As rotas locais incluem `POST /api/seeds/sync` e consulta de status de
  autorização por semente/perfil.
- Edição ou rollback de uma semente continua revogando suas autorizações; uma
  execução posterior fica em `pending_authorization` até nova confirmação.

## Regressões

`tests/authorized-seed-sync.test.ts` cobre:

- persistência, proveniência e idempotência de URL canônica;
- exigência de aprovação para toda a proveniência consolidada;
- deduplicação por hash conhecido com URLs distintas;
- candidato ambíguo em revisão manual;
- bloqueio de literal privado sem requisição de rede;
- revogação causada por edição da configuração.

`tests/web-server.test.ts` cobre a rota local, o status de autorização e uma
execução sem documento elegível. `tests/sqlite.test.ts` e
`tests/catalog-query.test.ts` validam o schema e o upgrade até a migração 012.

## Smoke isolado

Com `EXAM_FINDER_DATA_DIR=tmp/t24-cli-smoke`, foram executados `db migrate`,
`seed add` da fixture manual, `profile save` e `seed sync` sem autorização. O
resultado foi `succeeded`: duas descobertas/candidatos, um `matched`, um
`rejected`, um `pending_authorization` e zero downloads ou acessos à rede. O
diretório temporário foi removido após a verificação.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 147 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # inclui 012-authorized-seed-sync
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/application/sync-authorized-seeds.ts`
- `src/domain/seed-sync.ts`
- `src/infrastructure/sqlite/migrations/012-authorized-seed-sync.ts`
- `src/infrastructure/sqlite/repositories.ts`
- `src/web-server.ts`
