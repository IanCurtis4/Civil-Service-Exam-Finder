# Handoff — T16: OCR opcional e reprocessamento

Data: 12/08/2026

## Entregue

- Criado o comando explícito `ocr`, que considera somente documentos locais
  baixados cujo extrator de texto registrou `needs_ocr`.
- O OCR é executado localmente com `pdftoppm` (Poppler) e `tesseract`, com idioma
  `por`; não há download de PDF, envio a serviço externo ou instalação de
  dependência durante o comando.
- Cada PDF é contado antes da execução e respeita `--max-pages`. Suas páginas são
  rasterizadas em PNM temporário, com maior lado limitado a 2400 pixels e proporção
  preservada, antes de chegar ao Tesseract (que não aceita PDF como entrada).
- Conversão e OCR das páginas compartilham o orçamento por documento
  `--max-cpu-seconds`; o subprocesso em execução é interrompido quando esse tempo
  se esgota.
- O resultado do OCR é salvo como uma nova extração versionada (`tesseract-cli/v3`),
  preservando a extração original e seu estado `needs_ocr`.
- Incluído `reprocess-tags`, que reaplica as regras sobre snapshots e textos já
  persistidos — inclusive OCR — sem iniciar sincronização ou downloads.
- Documentados os pré-requisitos e os exemplos de uso no README e no guia de
  operação.

## Uso

```powershell
npm run cli -- ocr --max-pages 10 --max-cpu-seconds 60
npm run cli -- ocr --document <id-do-documento> --max-pages 5 --max-cpu-seconds 30
npm run cli -- reprocess-tags
npm run cli -- reprocess-tags --rules .\config\minhas-regras.json
```

Para o OCR efetivamente processar um PDF, a máquina deve ter `pdftoppm`,
`tesseract` e os dados do idioma `por` instalados localmente. A ausência ou falha
de um executável é devolvida no resultado do comando, sem alterar o arquivo PDF.

## Cobertura

- seleção exclusiva de documentos `needs_ocr` já baixados e persistência do
  resultado OCR versionado;
- propagação de limites de páginas e orçamento de execução;
- rejeição de limites inválidos e relato de limite atingido sem caminho de rede;
- bloqueio do OCR antes de invocar o binário quando o PDF excede o máximo de
  páginas;
- integração controlada PDF → PNM → Tesseract, comprovando que o Tesseract nunca
  recebe o PDF original e que o orçamento é cumulativo;
- ajuda da CLI incluindo `ocr` e `reprocess-tags`.

## Validação executada

Todos passaram:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 90 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/application/ocr-document-text.ts`
- `src/infrastructure/documents/tesseract-ocr.ts`
- `src/application/exam-finder-application.ts`
- `src/cli.ts`
- `tests/ocr-document-text.test.ts`
- `docs/operacao-mvp.md`
