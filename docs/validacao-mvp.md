# Checklist de aceite do MVP

Esta lista fecha os critérios da seção 9 do plano. Os testes padrão não fazem
chamadas de rede; a verificação real controlada está registrada ao final.

| Critério                                         | Evidência                                                                                                                     |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| 1. Banco vazio persiste registros válidos do MCP | `tests/pci-discovery.test.ts` e `tests/sync-pci.test.ts`.                                                                     |
| 2. Registro inválido é isolado                   | Mesmos testes e amostra real: 431 salvos, 1 inválido isolado.                                                                 |
| 3. Nova sincronização não duplica                | `tests/sqlite.test.ts`, `tests/sync-pci.test.ts`, `tests/document-resolver.test.ts`.                                          |
| 4 e 6. Datas futuras e fuso                      | `tests/registration-status.test.ts`.                                                                                          |
| 5. `list --open` atual e inclusivo               | `tests/catalog-query.test.ts`, inclusive virada de dia em São Paulo.                                                          |
| 7 e 8. PDF seguro, hash e revisões               | `tests/safe-pdf.test.ts` e `tests/document-resolver.test.ts`.                                                                 |
| 9. URL proibida não é acessada                   | `tests/safe-pdf.test.ts`; cobre host PCI, redirecionamento para PCI, IPv4/IPv6 privados e DNS rebinding no transporte nativo. |
| 10. Resumo de sync                               | `tests/pci-discovery.test.ts` e `tests/sync-pci.test.ts` validam novos, atualizados, baixados, pendentes e falhas.            |
| 11. Qualidade em ambiente limpo                  | Matriz de validação registrada no handoff da T09.                                                                             |
| 12. Documentação                                 | `README.md` e `docs/operacao-mvp.md`.                                                                                         |

## Amostra real controlada

Executada em 12/08/2026, em diretório de dados isolado:

```powershell
$env:EXAM_FINDER_DATA_DIR='data/t09-controlled-sample'; npm run cli -- sync --source pci --metadata-only
```

Resultado: `partial`, 432 descobertos, 431 salvos, 431 novos, zero artigos,
PDFs ou pendências manuais e uma falha de validação isolada. O diretório gerado
contém somente `exam-finder.sqlite` e um payload em `raw/sync/pci/`; portanto
esta execução acessou somente o endpoint MCP público e não acessou notícias,
`/pdf/`, arquivos `*.pdf` ou qualquer outro endpoint proibido do PCI.

O teste integrado padrão cobre o fluxo completo com MCP e HTTP falsos, sem
dependência da internet. Para uma consulta manual do contrato MCP público, use
o teste opt-in documentado no README.

## Extensões T10–T24

| Escopo                                  | Evidência principal                                                                                                                                                    |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T10–T12: texto, tags e busca            | `tests/document-text-extraction.test.ts`, `tests/tag-classification.test.ts`, `tests/catalog-query.test.ts`                                                            |
| T13–T15: perfis, API e GUI local        | `tests/interest-profiles.test.ts`, `tests/exam-finder-application.test.ts`, `tests/web-server.test.ts`                                                                 |
| T16–T17: OCR e DOU/observabilidade      | `tests/ocr-document-text.test.ts`, `tests/dou-discovery.test.ts`                                                                                                       |
| T18–T20: sementes, política e targeting | `tests/seed-registry.test.ts`, `tests/access-policy.test.ts`, `tests/targeting.test.ts`                                                                                |
| T21–T22: pilotos e editor de sementes   | `tests/pilot-sources.test.ts`, `tests/web-server.test.ts`, `docs/handoffs/T21-adaptadores-piloto-fomento-pos-graduacao.md`, `docs/handoffs/T22-editor-sementes-gui.md` |
| T24: execução autorizada de sementes    | `tests/authorized-seed-sync.test.ts`, `tests/web-server.test.ts`, `tests/targeting.test.ts`                                                                            |

Autorizações por perfil da T22 valem apenas para a configuração atual e são
revogadas em edição ou rollback. A T24 consome-as no fluxo persistente, mas só
baixa candidato `matched` com documento único e autorização válida para toda a
proveniência; `uncertain`, `rejected`, bloqueios e ausência de autorização não
disparam download.

## Distribuição Windows T25

O shell Electron reutiliza o servidor local e é coberto por
`tests/desktop-runtime.test.ts`: diretório mutável sob `LOCALAPPDATA`, porta
efêmera no loopback, instância única, política de navegação local, renderer sem
Node e desligamento idempotente. `tests/ocr-dependencies.test.ts` confirma que
Poppler/Tesseract são opcionais, e `tests/desktop-package-verification.test.ts`
cobre SHA-256 e a presença do binding x64 de `better-sqlite3`.

Em 13/08/2026, `npm run desktop:pack` produziu o pacote Windows x64 e
`npm run desktop:smoke -- ".\release\win-unpacked\Civil Service Exam Finder.exe"`
iniciou o executável sem Node externo no `PATH`, criou/migrou SQLite em
`LOCALAPPDATA` temporário e encerrou normalmente. `npm run desktop:dist` gerou
o executável portátil e seu checksum; `npm run desktop:verify -- release`
confirmou ambos e o binding SQLite. A assinatura de código ainda é pendência
obrigatória para distribuição pública, e instalação/atualização em VM Windows
limpa continua o checklist manual de release.

## Fechamento de release T23

A reprodução em instalação limpa, o smoke isolado e a checagem de artefatos
estão registrados em `docs/handoffs/T23-fechamento-release.md`. A antiga
limitação do navegador integrado foi eliminada como dependência: a GUI agora é
exercitada pelo Chromium do Playwright em desktop e janela estreita, com 14
imagens de referência revisadas. Os fluxos e o procedimento de aprovação estão
em `docs/validacao-visual-playwright.md`. A linha de base `0.1.0`, notas e
checksums estão em `docs/releases/`.
