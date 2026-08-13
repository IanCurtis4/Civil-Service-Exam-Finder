# Mini handoff — T16: correção de rasterização OCR

Data: 12/08/2026

## Correção aplicada

- Removida a chamada inválida de `tesseract <arquivo.pdf>`.
- Cada página elegível é agora convertida localmente com `pdftoppm` para PNM
  temporário e só então passada ao Tesseract. PNM é um formato de imagem aceito
  pelo Tesseract; PDF não é.
- A rasterização ocorre página a página, depois da contagem e do bloqueio por
  `--max-pages`, com maior lado limitado a 2400 pixels e sem deformar a página.
- O mesmo prazo por documento passa a abranger rasterização e OCR de todas as
  páginas; o processo ativo é encerrado quando o orçamento se esgota.
- A versão da extração OCR mudou para `tesseract-cli/v3`, permitindo reexecutar
  itens que receberam a implementação anterior sem sobrescrever registros.
- README e guia de operação agora declaram os dois pré-requisitos locais:
  Poppler (`pdftoppm`) e Tesseract com `por`.

## Regressões

- fluxo representativo PDF de duas páginas → duas imagens PNM → Tesseract;
- as entradas do Tesseract são verificadas como `page-1.ppm` e `page-2.ppm`, sem
  o caminho do PDF original;
- orçamento cumulativo entre conversão e OCR;
- preservadas as regressões de seleção `needs_ocr`, limites e persistência
  versionada.

## Validação executada

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 92 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/documents/tesseract-ocr.ts`
- `tests/ocr-document-text.test.ts`
- `README.md`
- `docs/operacao-mvp.md`
