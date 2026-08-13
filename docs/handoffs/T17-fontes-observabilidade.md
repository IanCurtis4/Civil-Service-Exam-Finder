# Handoff — T17: fontes e observabilidade

Data: 13/08/2026

## Entregue

- Adicionado adaptador para artigos XML do Diário Oficial da União, compatível
  com a estrutura de edição INLABS.
- Novo comando `import-dou <xml-file>` para importar uma edição que o usuário
  já tenha obtido localmente. Ele não faz login, download, captura de PDFs ou
  varredura de URLs.
- Artigos DOU inválidos são isolados por item; os artigos válidos da mesma edição
  continuam persistidos.
- Criada a migração `008-source-observability`, que guarda observações por fonte:
  descobertos, parseados, quebras de parser e persistidos.
- Novo comando `metrics`, que entrega por fonte:
  `parserCoverage`, `parserFailureRate`, `catalogCoverage`, `lastObservedAt` e
  `dataAgeSeconds`.
- A sincronização PCI agora também registra essas observações, sem alterar seu
  protocolo de descoberta/captura.

## Contratos e cobertura

- Fixture XML versionada do DOU em `tests/fixtures/dou/v1/` e contrato explícito
  `dou-inlabs-v1`;
- mapeamento de campos do artigo, incluindo ID externo, órgão, título, URL e data;
- isolamento de artigo sem URL válida;
- métricas agregadas de mais de uma observação sem multiplicação pelos registros
  do catálogo;
- migração de banco existente atualizada para `008`.

## Uso

```powershell
npm run cli -- import-dou .\edicao-dou.xml
npm run cli -- metrics
```

## Validação executada

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 97 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # aplicou 008-source-observability
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/dou/discovery.ts`
- `src/application/import-dou-discovery.ts`
- `src/domain/source-observability.ts`
- `src/infrastructure/sqlite/migrations/008-source-observability.ts`
- `src/infrastructure/sqlite/repositories.ts`
- `tests/dou-discovery.test.ts`
