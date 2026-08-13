# Handoff — T09: endurecimento e documentação

Data: 12/08/2026

## Entregue

- Eliminada a janela de DNS rebinding do download automático: a resolução DNS
  validada agora fornece o IP fixado à conexão HTTP. O hostname original é
  preservado para `Host` e SNI/TLS, e cada redirecionamento é revalidado.
- Incluído teste que simula a resolução e confirma que a conexão recebe o IP
  aprovado, sem nova resolução pelo cliente HTTP.
- O resumo de `sync` agora expõe `newCount`, `updatedCount` e
  `pendingManualCount`, além dos contadores já existentes. Há teste integrado
  para todos esses estados.
- Criados `docs/operacao-mvp.md` e `docs/validacao-mvp.md`; o README aponta
  para ambos. Eles cobrem instalação, configuração, comandos, dados, backup
  SQLite/WAL, remoção segura apenas do cache bruto, reexecução, importação
  manual, limites de cobertura e troubleshooting.

## Amostra real controlada

Comando executado em diretório isolado:

```powershell
$env:EXAM_FINDER_DATA_DIR='data/t09-controlled-sample'; npm run cli -- sync --source pci --metadata-only
```

Resultado: 432 descobertos, 431 salvos/novos, zero artigos e PDFs, zero
pendências manuais e uma falha de validação isolada (`datas.*` nulos na origem).
O diretório produzido contém somente o banco SQLite e
`raw/sync/pci/<sha256>.json`. Logo a amostra consultou exclusivamente o MCP
público e não acessou notícia, `/pdf/`, `*.pdf` nem outra rota proibida do PCI.

O fluxo completo permanece coberto pelo teste integrado com MCP e HTTP falsos,
sem chamadas de rede nos testes padrão. A documentação explica essa escolha de
amostra e como fazer uma nova execução responsável.

## Validação executada

Todos passaram:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 65 passed, 1 skipped (teste de rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/documents/safe-pdf.ts`
- `tests/safe-pdf.test.ts`
- `src/application/sync-pci.ts`
- `src/application/import-pci-discovery.ts`
- `src/application/resolve-documents.ts`
- `tests/sync-pci.test.ts`
- `docs/operacao-mvp.md`
- `docs/validacao-mvp.md`
