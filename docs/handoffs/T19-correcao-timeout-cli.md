# Mini handoff — T19: estabilidade do teste de CLI

Data: 13/08/2026

## Correção

- O teste de integração `exam-finder CLI › shows help` agora declara prazo de
  20 segundos, apropriado para iniciar um subprocesso Node com o carregador
  `tsx` quando a suíte padrão executa arquivos em paralelo.
- O próprio subprocesso tem limite explícito de 15 segundos. Assim, uma falha
  real de inicialização encerra de modo controlado, enquanto a carga normal do
  pool não é confundida com timeout padrão de teste (5 segundos).

## Validação

```text
npm run typecheck
npm run lint
npm run format
npm test
```
