# Mini handoff — T24: reconciliação de hash, allowlist e matriz visual

Data: 13/08/2026

## Correções entregues

- A sincronização agora reconcilia a identidade de candidato pelo hash também
  quando ele só é conhecido após o download. A operação SQLite é transacional:
  preserva o candidato canônico, funde a proveniência das sementes, move ou
  deduplica documentos, redireciona o histórico de execuções e remove o
  candidato/concurso redundante.
- Um hash já conhecido em outra URL é checado antes da rede: o resultado é
  `already_downloaded` e nenhuma nova requisição é feita. Quando o hash só se
  revela após baixar, o segundo arquivo é reconciliado como
  `already_downloaded`, sem `failed` por restrição `UNIQUE` e sem documento
  duplicado no banco. Uma cópia local duplicada sem referência é descartada
  pelo downloader quando ele estiver presente.
- A allowlist das sementes automáticas acompanha cada documento até
  `SafePdfDownloader`. O cliente central a reaplica em todos os destinos de
  redirecionamento; uma URL que salte de `seed.test` para `outside.test` é
  bloqueada antes da requisição ao destino externo.
- A suíte visual ganhou captura específica de **Execução autorizada**, atualizou
  os baselines desktop/estreito da autorização e ajustou a asserção para o texto
  atual da confirmação de execução.

## Regressões adicionadas

`tests/authorized-seed-sync.test.ts` cobre:

- hash conhecido, URL diferente e ausência de segunda requisição;
- hash revelado somente após o download, com fusão de proveniência/documentos e
  nenhum registro `failed` residual;
- redirecionamento de documento para host fora da allowlist, sem requisição ao
  host externo.

`e2e/gui.visual.spec.ts` cobre a presença e o snapshot da nova seção
**Execução autorizada** nos dois viewports.

## Validação executada

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 150 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
npm run test:visual          # 4 passed
```

## Arquivos principais

- `src/application/sync-authorized-seeds.ts`
- `src/infrastructure/sqlite/repositories.ts`
- `src/infrastructure/documents/safe-pdf.ts`
- `tests/authorized-seed-sync.test.ts`
- `e2e/gui.visual.spec.ts`
