# Mini handoff — T24: integridade de fusão, aliases e política por documento

Data: 13/08/2026

## Correções entregues

- A fusão transacional de candidatos não trata mais a URL de origem como prova
  de conteúdo idêntico. Hashes iguais continuam deduplicados; revisões baixadas
  com hashes distintos na mesma URL são preservadas.
- Ao encontrar um PDF baixado e uma observação incompleta da mesma origem, o
  PDF prevalece: a falha é removida, o documento válido é associado ao
  candidato canônico e o resultado da execução é `downloaded`, não
  `already_downloaded`.
- A migração `013-seed-sync-candidate-aliases` cria aliases canônicos de URL e
  os preenche para candidatos já existentes da T24. Fusões passam a levar todos
  os aliases consigo, permitindo reencontrar o candidato quando uma fonte deixa
  de informar seu hash.
- A mesma migração persiste a proveniência de cada documento. `TargetDocument`
  agora informa as sementes que forneceram aquela URL, e a allowlist enviada ao
  downloader usa somente essas sementes — não fontes históricas que forneceram
  apenas metadados do candidato.
- A verificação de idempotência usa também o hash já persistido do candidato,
  mesmo que a execução atual não receba hash da fonte.

## Regressões adicionadas

- PDF baixado substitui registro `failed` da mesma URL, sem descarte do arquivo
  válido e com resultado `downloaded`.
- Upgrade simulado de banco já na T24 para a migração 013, incluindo backfill
  do alias original.
- URL fundida continua sendo reconhecida depois que a fonte deixa de informar
  hash, sem download extra.
- Duas sementes no mesmo candidato, com uma fornecendo somente metadados e
  outra o PDF, aplicam exclusivamente a allowlist da fornecedora do documento.
- O targeting expõe separadamente a proveniência do documento e a proveniência
  geral do candidato.

## Validação executada

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 154 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # inclui 013-seed-sync-candidate-aliases
npm audit --audit-level=high # 0 vulnerabilities
npm run test:visual          # 4 passed
```

## Arquivos principais

- `src/infrastructure/sqlite/migrations/013-seed-sync-candidate-aliases.ts`
- `src/infrastructure/sqlite/repositories.ts`
- `src/domain/targeting.ts`
- `src/application/sync-authorized-seeds.ts`
- `tests/authorized-seed-sync.test.ts`
- `tests/targeting.test.ts`
