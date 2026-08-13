# Handoff — T05 concluída

## Entregáveis

- `PciArticleHttpClient` para notícias públicas do PCI:
  - aceita somente URLs HTTPS em `www.pciconcursos.com.br/noticias/`;
  - consulta e aplica `robots.txt` antes da notícia;
  - bloqueia rota não permitida antes de qualquer requisição;
  - usa User-Agent identificável, timeout, redirecionamento bloqueado, retry exponencial limitado, intervalo mínimo entre requisições e concorrência limitada globalmente por instância, inclusive em chamadas diretas de `fetchArticle`.
- `parsePciArticle`, baseado em Cheerio, extrai de um escopo de artigo:
  - título, texto principal, publicação, primeiro link oficial externo e candidatos a documento;
  - candidatos são links HTTP(S) cujo rótulo/URL mencione `edital`, `retificação` ou `anexo`;
  - elementos de navegação, script, publicidade e rodapé não contaminam o texto.
- `RawArticleArchive`: calcula SHA-256 do HTML e grava atomicamente em `data/raw/<notice-id>/<sha256>.html`.
- `SqliteArticleSnapshotRepository` e `CapturePciArticleService`: registram snapshots, deduplicam conteúdo igual e preservam cada revisão de HTML diferente.

## Testes

- Parser com 3 estruturas HTML de fixture, incluindo links relativos e fallback de metadados.
- HTTP com robots, allowlist, User-Agent, retry/backoff, intervalo cortês e concorrência máxima 2.
- Snapshot: mesma versão não duplica; uma segunda versão gera arquivo e registro adicionais sem apagar a primeira.

## Limites que devem ser preservados em T06

O cliente de T05 não acessa `/pdf/`, URLs `*.pdf` no PCI nem o endpoint protegido de liberação de links. Um card `edital-pdf-link` do PCI deve continuar como `pending_manual`; só fontes externas públicas e associadas ao concurso poderão alimentar o resolvedor. Antes de T06, cumprir também `docs/pending/T06-capture-followups.md`.

## Validação executada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 41 testes aprovados; 1 teste MCP de rede opt-in ignorado no fluxo padrão
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm run cli -- db migrate`
- `npm audit --audit-level=high` — 0 vulnerabilidades

## Próxima tarefa

T06 — Resolução e download seguro de editais. Usar candidatos extraídos pelo parser, limitar a no máximo um salto na fonte externa e manter as restrições da spike e deste handoff.
