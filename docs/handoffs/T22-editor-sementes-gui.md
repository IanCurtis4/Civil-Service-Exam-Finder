# Mini handoff — T22: editor de sementes na GUI

Data: 13/08/2026

## Entrega

- Adicionado o botão **Editor de sementes** à interface local. O formulário
  guiado suporta `listing_page`, `api`, `rss` e `sitemap`, com URL, tipo,
  allowlist, seletores de listagem, regras de inclusão/exclusão e limites.
- `Testar sem salvar` valida e executa a prévia por `SeedPreviewService`, sem
  criar linha em `seed_registry` e sem baixar documentos. A rota reaproveita a
  política central de DNS/IP público, `robots.txt`, redirecionamento, timeout,
  bytes, intervalo e concorrência.
- A API local agora traduz erros de política em diagnósticos legíveis para
  `robots.txt`, host fora da allowlist, destino privado, PCI protegido,
  redirecionamento, timeout e rede. Seletor CSS inválido, resposta incompatível,
  zero candidatos e filtragem acima de 80% também recebem diagnóstico próprio.
- Criada a migração `011-seed-history-and-automation`: configurações ganham
  histórico imutável em `seed_versions`; registros que já existiam recebem
  versão 1. Editar acrescenta versão e rollback restaura a configuração criando
  uma nova versão, sem apagar o histórico.
- A seção de autorização exige perfil salvo, checkbox e confirmação final. A
  API só aceita o token `HABILITAR`, grava a autorização por `(semente, perfil)`
  e não inicia rede/download; o targeting continua em prévia nesta tarefa.

## Regressões

- Prévia de definição `manual` sem salvar retorna candidato/documento e deixa o
  registro vazio.
- Versões 1/2 são preservadas e rollback cria versão 3; migração de banco que já
  possuía T18/T19 preenche versão 1.
- A fachada exige confirmação exata para autorização de perfil.
- Endpoints da GUI testam prévia, seletor CSS inválido, allowlist, salvamento,
  histórico e rollback com mesma origem.
- CSP por nonce, host local e proteção de origem existentes continuam cobertos.

## Verificação visual

- A inspeção visual automatizada foi tentada, mas o controlador local falhou ao
  inicializar antes de carregar a página (`Cannot redefine property: process`).
  A página e as interações foram verificadas pela API HTTP e pela execução do
  script no teste existente; a limitação é do controlador deste ambiente, não do
  servidor local.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 138 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # aplicada 011-seed-history-and-automation
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/web-server.ts`
- `src/application/manage-seeds.ts`
- `src/application/exam-finder-application.ts`
- `src/infrastructure/sqlite/migrations/011-seed-history-and-automation.ts`
- `src/infrastructure/sqlite/repositories.ts`
- `tests/web-server.test.ts`
