# Mini handoff — correção de aceite da T11

Data: 12/08/2026

## Correções

- As exclusões de cada regra são avaliadas sobre todos os snapshots de artigo e
  todos os textos de PDF do concurso antes de qualquer busca positiva. Assim,
  uma exclusão em uma fonte bloqueia a tag no concurso inteiro.
- A normalização do texto analisado agora remove acentos/caixa e colapsa espaços
  repetidos, tabs e quebras de linha, igual à normalização dos termos.
- O mapeamento da string normalizada para o texto original foi mantido; a
  evidência preserva inclusive os espaços e quebras de linha originais do
  trecho correspondente.

## Regressões

`tests/tag-classification.test.ts` acrescenta cobertura para:

- exclusão no artigo com termo positivo no PDF;
- exclusão em um snapshot e termo positivo em outro;
- espaços repetidos e quebras de linha na expressão positiva;
- evidência original após a normalização.

## Validação

Todos passaram:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 74 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```
