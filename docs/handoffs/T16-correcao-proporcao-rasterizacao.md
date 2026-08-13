# Mini handoff — T16: correção da proporção de rasterização

Data: 13/08/2026

## Correção aplicada

- Substituídos `-scale-to-x 2400` e `-scale-to-y 3200` por `-scale-to 2400` no
  `pdftoppm`.
- O maior lado da página rasterizada é limitado a 2400 pixels, sem impor largura e
  altura independentes; páginas retrato continuam retrato e páginas paisagem
  continuam paisagem.
- A versão do extrator passou para `tesseract-cli/v3`, permitindo reprocessar
  resultados obtidos com a rasterização deformada sem sobrescrever sua revisão.
- Permanecem inalterados o limite cumulativo conversão + OCR e a remoção do
  diretório temporário em `finally`.

## Regressões

- uma página A4 retrato produz PNM de 1855 × 2400;
- uma página A4 paisagem produz PNM de 2400 × 1855;
- os dois casos verificam o maior lado, a razão de aspecto e a ausência das opções
  `-scale-to-x` e `-scale-to-y`.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high
```
