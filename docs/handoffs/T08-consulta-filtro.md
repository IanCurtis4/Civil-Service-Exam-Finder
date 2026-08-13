# Handoff — T08 concluída

## Entregáveis

- `list [--open] [--uf <UF>] [--json]` consulta o catálogo local sem misturar regras de filtro com a CLI.
- A lista ordena por encerramento crescente; prazos desconhecidos ficam no fim. Empates usam órgão, título e ID para ordem determinística.
- `--open` recalcula o estado no início da consulta usando datas inclusivas e `America/Sao_Paulo`; `--uf` normaliza para maiúsculas e exige duas letras.
- `show <id> [--json]` apresenta dados completos do concurso, cargos, documentos e a coleção separada de falhas (`failed` e `rejected`). ID inexistente retorna código 1 com mensagem curta.
- As serializações JSON usam campos, ordem de campos e ordem de coleções estáveis.
- A consulta foi isolada em `QueryCatalogService` e `SqliteCatalogQueryRepository`; a camada `presentation/catalog-output.ts` concentra a saída humana e JSON.
- README atualizado com exemplos de consulta.

## Testes de aceite

Os testes de consulta cobrem:

- catálogo vazio;
- concursos abertos, futuros, encerrados e com prazo desconhecido;
- filtro `--open`, filtro `--uf` e validação de UF;
- ordenação determinística por prazo;
- recálculo de estado desatualizado, limites inclusivos e virada de dia em `America/Sao_Paulo`;
- estrutura estável de JSON;
- detalhe com cargos, documento baixado e falha de documento.

## Validação executada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 60 testes aprovados; 1 teste de rede opt-in ignorado
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm run cli -- db migrate`
- `npm audit --audit-level=high` — 0 vulnerabilidades

## Próxima tarefa

T09 — endurecimento e documentação, incluindo o escopo aprovado de DNS rebinding em `docs/pending/T09-dns-rebinding.md`.
