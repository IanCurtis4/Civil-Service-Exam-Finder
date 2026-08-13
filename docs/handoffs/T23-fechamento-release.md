# Mini handoff — T23: fechamento e preparação de release

Data: 13/08/2026

## Linha de base

- O plano, o README e o checklist foram reconciliados para registrar a entrega
  de T00–T23 e deixar T24/T25/T26 explicitamente como escopo futuro.
- As pendências históricas de T06 e T09 foram marcadas como resolvidas, com
  rastreabilidade para seus handoffs de implementação.
- A versão de referência é `0.1.0`. As notas estão em
  `docs/releases/v0.1.0.md` e os hashes SHA-256 de `package.json`,
  `package-lock.json` e dos três pontos de entrada de `dist/` estão em
  `docs/releases/v0.1.0.sha256`.

## Higiene de dados e artefatos

- `.gitignore` passou a excluir banco SQLite e seus arquivos auxiliares, dados
  locais, logs, PDFs, chaves e diretórios temporários. `data/.gitkeep` e os
  exemplos de configuração continuam permitidos.
- Foram removidos os diretórios temporários de smoke das tarefas T09–T13 e os
  artefatos temporários da verificação de GUI da T22, inclusive o diretório
  vazio temporário de PDFs. O banco principal local `data/exam-finder.sqlite`
  foi preservado e permanece ignorado.
- A cópia usada para a reprodução limpa da T23, incluindo seus 6.888 arquivos
  transitórios de dependências, build e banco de smoke, foi removida depois da
  validação. Com isso, a suíte canônica volta a executar uma única vez.
- `dist/`, `node_modules/` e os dados gerados não são baseline versionado; a
  linha de base foi calculada após build em instalação limpa.

## Reprodução limpa

Em cópia isolada do repositório, sem `node_modules`, `dist`, `data`, `tmp` ou
arquivos locais, `npm ci` instalou 222 pacotes e reportou zero vulnerabilidades.
Com `EXAM_FINDER_DATA_DIR` apontando para um diretório novo, passaram:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 139 passed, 1 skipped (rede opt-in)
npm run test:visual:install  # Chromium fixado pelo Playwright
npm run test:visual          # 4 cenários, 14 referências visuais
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # 001–011 aplicadas
npm audit --audit-level=high # 0 vulnerabilities
```

Os cinco hashes de referência também foram comparados com o build do workspace
após a limpeza e todos coincidiram.

## Smoke operacional isolado

No mesmo banco novo foram executados, em sequência, `seed validate`, `seed add`,
`profile save`, `target preview`, `sync --dry-run`, `list --json` e uma segunda
abertura com `db migrate`.

- A semente manual `targeting-manual` foi válida e persistida.
- O perfil `Smoke TI` aceitou um candidato e rejeitou outro pelo termo
  `encerrado`; a prévia propôs um único download, sem executá-lo.
- O sync controlado em `--dry-run` não acessou a rede nem criou concursos; a
  consulta retornou `[]` e a reabertura informou que o banco já estava
  atualizado.
- A GUI subiu em `127.0.0.1:4317`, respondeu `200` e enviou CSP com nonce. A
  rota contém o editor de sementes e os fluxos HTTP de histórico, rollback,
  autorização e diagnósticos permanecem cobertos por `tests/web-server.test.ts`.

## Verificação visual automatizada

O erro `Cannot redefine property: process` do navegador integrado deixou de ser
uma dependência da validação. A correção T23 instalou Playwright com versão
fixada, Chromium próprio e banco SQLite temporário por cenário. A suíte executa
em `1440×900` e `390×844`, sem acessar fontes externas, e cobre dashboard,
filtros, resultado vazio, detalhe, editor, seletor inválido, histórico, rollback
e autorização. Ela também falha diante de erro de console/página/transporte ou
overflow horizontal.

A primeira execução detectou que a página estreita ocupava 467 px e que os
painéis de detalhe/semente extrapolavam a viewport. O CSS responsivo foi
corrigido antes da aprovação humana das 14 referências. Uma execução posterior,
sem atualização de snapshots, passou os quatro cenários. Procedimento e política
de atualização estão em `docs/validacao-visual-playwright.md`; o mini handoff é
`docs/handoffs/T23-correcao-verificacao-visual-playwright.md`.

## Limites de release

- PCI segue apenas como radar; rotas protegidas e PDFs do PCI continuam
  bloqueados.
- OCR continua opcional e requer Poppler/Tesseract locais.
- Autorizações de sementes da T22 são locais, revogadas em edição/rollback e
  ainda não disparam coleta ou download (T24).
- Não há instalador Windows nesta linha de base (T25).
- Não há notificações de novos editais nesta linha de base (T26).
