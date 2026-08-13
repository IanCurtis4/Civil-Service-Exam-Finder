# Mini handoff — Correção de concorrência da T05

## Correção aplicada

`PciArticleHttpClient` agora possui um semáforo compartilhado dentro de `fetchArticle()`. O limite `concurrency` vale para todas as capturas concorrentes realizadas pela mesma instância, incluindo chamadas diretas usadas por `CapturePciArticleService` e chamadas feitas futuramente pela T07.

`fetchArticles()` foi simplificado para delegar cada URL ao mesmo `fetchArticle()`. Portanto, não há semáforos sobrepostos nem um caminho que ignore o limite.

## Teste de regressão

Foi adicionado um teste com `Promise.all()` de quatro chamadas diretas a `fetchArticle()` e `concurrency: 2`. O máximo observado de requisições de artigo ativas é exatamente `2`.

## Matriz reexecutada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 41 testes aprovados; 1 teste de rede opt-in ignorado
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm run cli -- db migrate`
- `npm audit --audit-level=high` — 0 vulnerabilidades
