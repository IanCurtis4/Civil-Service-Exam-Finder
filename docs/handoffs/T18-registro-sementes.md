# Mini handoff — T18: registro declarativo de sementes

Data: 13/08/2026

## Entrega

- Criado o contrato estrito e versionado `seed/v1`, com adaptadores distintos
  para `api`, `rss`, `sitemap`, `listing_page` e `manual`.
- `listing_page` aceita somente URL inicial, hosts permitidos, seletores CSS
  declarativos de item/título/detalhe/data/documentos, padrões simples,
  limites de páginas/profundidade e limites de requisição. Seletores que
  tentem introduzir JavaScript são rejeitados pelo schema.
- A migração `009-seed-registry` armazena definição, versão, origem, última
  validação, mensagem de erro e estados `active`, `invalid`,
  `blocked_by_robots` e `paused`.
- Disponíveis os comandos `seed validate`, `seed add`, `seed pause` e
  `seed test <id> --dry-run`.
- A prévia de `listing_page` busca apenas a URL inicial na allowlist, recusa
  redirecionamentos, limita bytes por streaming, descarta links externos e
  somente descobre links de documento: PDFs nunca são baixados nessa etapa.
  O estado `blocked_by_robots` fica registrado para a política central da T19.

## Regressões

- Fixture inválida contendo host inicial externo, seletor impróprio e limite
  fora da faixa é recusada antes do registro.
- Cobertos todos os cinco tipos de adaptador, persistência de origem/versão/
  data de validação, pausa e prévia determinística.
- A prévia de listagem verifica que somente a URL inicial permitida é acessada;
  um link de PDF externo não é retornado nem requisitado, e a exclusão de um
  candidato é aplicada.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 105 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # 009-seed-registry aplicada
npm run cli -- seed validate tests/fixtures/seeds/v1/valid-listing.json
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/domain/seed.ts`
- `src/infrastructure/seeds/seed-schema.ts`
- `src/infrastructure/seeds/seed-preview.ts`
- `src/infrastructure/sqlite/migrations/009-seed-registry.ts`
- `src/application/manage-seeds.ts`
- `tests/seed-registry.test.ts`
