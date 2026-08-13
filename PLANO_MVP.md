# Civil Service Exam Finder — plano do MVP

## Estado de implementação em 13/08/2026

As tarefas T00 a T25 foram concluídas e têm evidência em `docs/handoffs/`. A
T23 fechou a linha de base de release, reconciliou esta documentação, reproduziu
a instalação/smoke em diretório isolado e ganhou verificação visual automática
com Playwright. A T24 implementou a execução persistente e autorizada de
sementes, mantendo a política central de acesso em cada download. A T25 entregou
o pacote Windows local com runtime próprio; somente a T26 permanece planejada.

## 1. Objetivo

Criar uma aplicação local que use o PCI Concursos como radar de descoberta, mantenha um catálogo persistente de concursos e documentos e permita listar somente os concursos cujo período de inscrição inclui a data atual.

O primeiro MVP será uma CLI. A separação entre domínio, infraestrutura e interface deixará uma GUI simples para uma etapa posterior sem reescrever o coletor.

## 2. Escopo do primeiro MVP

### Incluído

- Descobrir concursos por meio do MCP público oficial do PCI Concursos.
- Persistir os dados estruturados retornados pelo PCI em SQLite.
- Buscar e arquivar o HTML público da notícia de cada concurso.
- Identificar links candidatos a edital na notícia e na fonte oficial indicada nela.
- Baixar localmente PDFs públicos e permitidos, validar o tipo do arquivo e calcular SHA-256.
- Preservar revisões do mesmo edital sem sobrescrever arquivos anteriores.
- Registrar separadamente documentos que não puderam ser capturados, com motivo e possibilidade de nova tentativa.
- Calcular o estado local da inscrição: `upcoming`, `open`, `closed` ou `unknown`.
- Expor comandos para sincronizar e listar apenas inscrições abertas na data atual.
- Ter testes unitários com fixtures e ao menos um teste integrado sem depender da internet.
- Ser idempotente: duas sincronizações com o mesmo conteúdo não criam duplicatas.

### Fora do primeiro MVP

- GUI.
- OCR de edital digitalizado.
- Classificação avançada por texto completo e sinônimos.
- Busca full-text sofisticada.
- Notificações e agendamento em segundo plano.
- Cobertura de fontes além do PCI.
- Contornar CAPTCHA, verificação JavaScript, autenticação ou regra de `robots.txt`.

## 3. Descobertas e restrições verificadas em 11/08/2026

1. O PCI mantém um MCP público oficial em `https://mcp.pciconcursos.com.br/mcp`. A ferramenta `listar_concursos` retorna dados estruturados como ID, órgão, cargos, formação, UF/região, início/fim das inscrições e URL da notícia.
2. A listagem não deve ser tratada como sinônimo perfeito de “inscrição aberta agora”. Em uma amostra, `datas.aberto` também veio verdadeiro para inscrição que ainda começaria no futuro. O programa deve manter o valor de origem, mas calcular um estado local explícito a partir de início, fim e fuso horário.
3. As páginas públicas de notícia contêm o texto expositivo e links para a entidade/banca, mas os arquivos hospedados pelo próprio PCI aparecem atrás de verificação JavaScript.
4. O `robots.txt` do PCI permite as páginas públicas, mas proíbe `/pdf/`, URLs `*.pdf` e outras áreas. O coletor não acessará essas rotas automaticamente.
5. Portanto, “PCI como varredura” significa: PCI descobre e descreve o concurso; o edital é baixado preferencialmente de uma URL pública da entidade ou banca oficial. Se isso não for possível, o documento fica `pending_manual`, sem tentar burlar a proteção do PCI.

Referências:

- MCP oficial: https://www.pciconcursos.com.br/mcp-e-gpt
- MCP endpoint: https://mcp.pciconcursos.com.br/mcp
- Listagem nacional: https://www.pciconcursos.com.br/concursos/nacional/
- Regras de robôs: https://www.pciconcursos.com.br/robots.txt

## 4. Escolha técnica

### Linguagem e execução

**TypeScript em Node.js**.

Motivos:

- É a opção mais direta para consumir JSON-RPC/MCP, tratar HTML e futuramente reaproveitar tipos e casos de uso em uma GUI web/desktop.
- Playwright pode ser adicionado depois para um fluxo interativo autorizado, caso a captura manual assistida seja necessária.
- Uma CLI permite validar rapidamente coleta, idempotência e modelo de dados antes de investir em interface.

### Componentes sugeridos

- CLI: `commander`.
- Validação de dados externos: `zod`.
- Banco: SQLite com `better-sqlite3` e migrações explícitas.
- HTML: `cheerio`.
- Logs: `pino`.
- Testes: `vitest`.
- Qualidade: TypeScript estrito, ESLint e Prettier.

As versões devem ser fixadas no lockfile no momento da implementação; este plano não fixa números de versão.

## 5. Arquitetura

```text
PCI MCP ──> PciDiscoveryAdapter ──> SyncService ──> SQLite
                                        │
PCI notícia ─> PciArticleAdapter ───────┤
                                        │
Fonte oficial ─> DocumentResolver ──────┼──> data/documents/<notice-id>/<sha256>.pdf
                                        └──> data/raw/<notice-id>/<sha256>.html

CLI (`sync`, `list`, `show`, `retry`) ──> casos de uso ──> repositórios
GUI futura                         ─────> mesmos casos de uso
```

Princípios:

- Adaptadores de fonte não conhecem a CLI.
- Casos de uso não conhecem SQLite diretamente; dependem de interfaces de repositório.
- Toda entrada externa passa por validação.
- O dado bruto é preservado para reprocessamento e auditoria.
- Arquivos são identificados por hash do conteúdo, não apenas por nome ou URL.
- Falha em um concurso não aborta o lote inteiro.

## 6. Fluxo de sincronização

1. Abrir um registro em `sync_runs`.
2. Inicializar o MCP e descobrir dinamicamente a ferramenta `listar_concursos`.
3. Receber e validar o lote; salvar também o JSON bruto da execução.
4. Fazer `upsert` de cada concurso pela chave `(source_id, external_id)`.
5. Sincronizar cargos e metadados de origem.
6. Calcular o estado local da inscrição usando `America/Sao_Paulo`:
   - `upcoming`: início maior que hoje;
   - `open`: início menor ou igual a hoje e fim maior ou igual a hoje;
   - `closed`: fim menor que hoje;
   - `unknown`: datas ausentes ou inválidas.
7. Se a notícia for nova ou tiver mudado, baixar o HTML público com limite de concorrência, timeout, `User-Agent` identificável, backoff e intervalo cortês.
8. Extrair título, texto principal, data de publicação, URL oficial e possíveis links de documentos.
9. Para links diretos permitidos:
   - limitar esquemas a HTTP/HTTPS;
   - bloquear hosts/endereços locais e privados para evitar SSRF;
   - seguir poucos redirecionamentos;
   - aceitar somente tamanho configurado;
   - conferir assinatura `%PDF-` e `Content-Type`;
   - calcular SHA-256 e gravar de forma atômica.
10. Para link indireto na fonte oficial, inspecionar somente a página indicada e procurar links de PDF associados a palavras como `edital`, `retificação` e `anexo`. Não fazer crawling irrestrito.
11. Se o arquivo existir apenas em rota bloqueada/protegida do PCI, registrar `pending_manual`.
12. Encerrar `sync_runs` com contadores e erros por item.

## 7. Modelo de dados inicial

### `sources`

- `id`
- `name`
- `base_url`
- `created_at`

### `sync_runs`

- `id`
- `source_id`
- `started_at`, `finished_at`
- `status`: `running | succeeded | partial | failed`
- `discovered_count`, `saved_count`, `downloaded_count`, `failed_count`
- `raw_payload_path`
- `error_summary`

### `notices`

- `id` (UUID local)
- `source_id`
- `external_id` (ID do PCI)
- `organization`
- `title`
- `summary`
- `education_level`
- `vacancies_salary_raw`
- `region`, `uf`
- `registration_start`, `registration_end`
- `source_open_flag` (valor recebido do PCI)
- `registration_status` (valor local)
- `source_article_url`
- `official_url`
- `source_updated_at`, `first_seen_at`, `last_seen_at`
- `raw_json`

Índice único: `(source_id, external_id)`.

Índices: `registration_status`, `registration_end`, `uf`, `last_seen_at`.

### `positions`

- `id`
- `notice_id`
- `name`
- `normalized_name`

Índice único: `(notice_id, normalized_name)`.

### `article_snapshots`

- `id`
- `notice_id`
- `url`
- `content_sha256`
- `html_path`
- `plain_text`
- `published_at`
- `fetched_at`
- `http_status`

Índice único: `(notice_id, content_sha256)`.

### `documents`

- `id`
- `notice_id`
- `kind`: `edital | retificacao | anexo | unknown`
- `label`
- `origin_url`
- `final_url`
- `origin_host`
- `status`: `discovered | downloaded | pending_manual | failed | rejected`
- `failure_code`, `failure_detail`
- `content_sha256`
- `file_path`
- `mime_type`, `byte_size`
- `discovered_at`, `downloaded_at`, `last_attempt_at`

Índices únicos parciais por `(notice_id, origin_url)` e por `(notice_id, content_sha256)` quando houver hash.

### Preparação para tags futuras

Já criar, mas não exigir preenchimento no MVP:

- `tags(id, slug, label, category, rule_version)`
- `notice_tags(notice_id, tag_id, source, confidence, evidence)`

`source` poderá ser `pci`, `article_rule`, `pdf_rule`, `manual` ou `model`.

## 8. Interface da CLI

```text
exam-finder db migrate
exam-finder sync --source pci
exam-finder sync --source pci --metadata-only
exam-finder retry-documents
exam-finder list --open
exam-finder list --open --uf SP
exam-finder list --open --sort registration-end
exam-finder show <local-id>
```

Saída padrão de `list --open`:

```text
Prazo       UF   Órgão                    Cargos                         Arquivo
20/08/2026  SP   Prefeitura de Santos     Advogado, Administrador...     2 PDFs
```

Regras:

- `--open` usa `registration_status = open`, não o booleano do PCI.
- Ordenação padrão: encerramento mais próximo primeiro, `unknown` ao final.
- `--json` deve existir para automação e para facilitar a GUI futura.
- `show` exibe fonte, datas, cargos, tags, documentos e motivos de pendência.

## 9. Critérios de aceite do MVP

1. Em banco vazio, `sync --source pci` cria uma execução e persiste todos os registros válidos retornados pelo MCP.
2. Um registro inválido é isolado e relatado; os demais continuam sendo processados.
3. Rodar a mesma sincronização duas vezes não duplica concursos, cargos, snapshots ou PDFs.
4. Uma fixture com inscrição começando amanhã aparece como `upcoming`, mesmo que `source_open_flag` seja verdadeiro.
5. Uma inscrição com `start <= hoje <= end` aparece em `list --open`; encerrada ou futura não aparece.
6. A data de hoje é obtida no fuso `America/Sao_Paulo` e pode ser injetada nos testes.
7. Ao encontrar um PDF público permitido, o programa grava o arquivo em caminho determinístico, valida assinatura/tamanho e salva o SHA-256.
8. Uma segunda versão do edital gera novo documento/snapshot sem destruir a anterior.
9. Uma URL protegida ou proibida é marcada como `pending_manual` ou `rejected`, sem tentativa de evasão.
10. O comando termina com resumo: descobertos, novos, atualizados, PDFs baixados, pendentes e falhas.
11. Testes, typecheck e lint passam em ambiente limpo.
12. README explica instalação, comandos, estrutura de `data/`, limitações e uso responsável.

## 10. Tarefas para o Terra

Cada tarefa abaixo deve resultar em uma alteração pequena, verificável e revisável. O Terra deve ler este plano, inspecionar o trabalho já existente e não refazer tarefas concluídas.

### T00 — Spike de captura e decisão do resolvedor (`M`)

**Dependências:** nenhuma.

**Objetivo:** validar a rota real dos dados antes de consolidar o código.

- Consultar `initialize`, `tools/list` e `listar_concursos` no MCP.
- Salvar fixtures sanitizadas com 3 casos: aberto, futuro e encerrado.
- Inspecionar 20 notícias variadas e classificar a disponibilidade do edital:
  - PDF direto em fonte oficial;
  - página oficial com PDF a um salto;
  - somente arquivo protegido do PCI;
  - sem link identificável.
- Registrar taxa de cobertura e exemplos em `docs/spike-captura.md`.
- Não automatizar/burlar a verificação do PCI.

**Aceite:** relatório reproduzível, fixtures e recomendação explícita para o resolvedor do MVP.

### T01 — Bootstrap do projeto (`S`)

**Dependências:** T00.

- Inicializar TypeScript/Node e lockfile.
- Configurar `src/`, `tests/`, `data/`, `docs/` e `.gitignore`.
- Adicionar scripts `build`, `typecheck`, `lint`, `format`, `test` e `cli`.
- Criar CLI com `--help` e configuração validada por variáveis/arquivo local.
- Não implementar coleta ainda.

**Aceite:** todos os scripts executam; teste de fumaça da CLI passa.

### T02 — SQLite, migrações e repositórios (`M`)

**Dependências:** T01.

- Implementar as tabelas da seção 7.
- Habilitar foreign keys e modo WAL.
- Criar migração inicial e comando `db migrate`.
- Implementar repositórios e transações de `upsert`.
- Testar constraints, idempotência e rollback.

**Aceite:** banco temporário nasce da migração e os testes de repositório passam.

### T03 — Adaptador de descoberta PCI MCP (`M`)

**Dependências:** T01 e T02.

- Implementar cliente MCP/JSON-RPC com initialize, descoberta de ferramenta, timeout e erros tipados.
- Validar a resposta com Zod; não confiar em campos ausentes ou inesperados.
- Mapear dados externos para entidades internas e guardar `raw_json`.
- Persistir concursos e cargos em transação por item.
- Usar fixtures nos testes; teste de rede real deve ser opt-in.

**Aceite:** fixture completa é importada; registros ruins viram falha por item e não quebram o lote.

### T04 — Estado das inscrições (`S`)

**Dependências:** T03.

- Implementar serviço puro de datas com relógio injetável e fuso `America/Sao_Paulo`.
- Tratar limites inclusivos, datas ausentes e formato inválido.
- Preservar `source_open_flag`, mas não usá-lo no filtro local.
- Adicionar testes de virada do dia e caso futuro sinalizado aberto pela origem.

**Aceite:** tabela de casos de data coberta por testes e sem dependência do relógio real.

### T05 — Captura e parsing da notícia (`M`)

**Dependências:** T02 e T03.

- Criar cliente HTTP cortês com timeout, retry limitado, backoff, limite de concorrência e User-Agent identificável.
- Respeitar `robots.txt` e uma allowlist de rotas públicas do PCI.
- Extrair apenas o artigo principal, texto, publicação, link oficial e rótulos de documentos.
- Salvar snapshots HTML por hash.
- Testar com fixtures HTML, sem seletores globais frágeis.

**Aceite:** parser extrai os campos de pelo menos 3 estruturas de fixture e mantém snapshot anterior quando o HTML muda.

### T06 — Resolução e download seguro de editais (`L`)

**Dependências:** T00, T02 e T05.

- Implementar a estratégia aprovada em T00.
- Restringir descoberta a link direto ou no máximo um salto na fonte oficial.
- Adicionar proteção SSRF, limite de redirecionamento, tamanho, timeout e streaming para arquivo temporário.
- Validar PDF por cabeçalho e assinatura; calcular hash durante o streaming.
- Mover atomicamente para o caminho final.
- Classificar `edital`, `retificacao`, `anexo` ou `unknown` pelo rótulo/URL.
- Registrar `pending_manual`, `rejected` e `failed` com códigos estáveis.

**Aceite:** testes com servidor HTTP local cobrem sucesso, HTML fingindo ser PDF, arquivo grande, redirecionamento, duplicata, nova revisão e host privado bloqueado.

### T07 — Orquestração da sincronização (`M`)

**Dependências:** T03 a T06.

- Implementar `sync --source pci` e `--metadata-only`.
- Registrar `sync_runs`, contadores, duração e resumo de erros.
- Limitar concorrência e permitir continuação após falha individual.
- Implementar desligamento limpo em Ctrl+C.
- Adicionar `retry-documents` apenas para estados elegíveis.

**Aceite:** teste integrado com MCP e HTTP falsos prova fluxo completo e idempotente.

### T08 — Consulta e filtro do MVP (`M`)

**Dependências:** T04 e T07.

- Implementar `list --open`, filtros `--uf` e ordenação por encerramento.
- Implementar `--json` estável.
- Implementar `show <id>` com documentos e falhas.
- Não misturar formatação da CLI com consultas/regras de negócio.

**Aceite:** testes de snapshot/estrutura cobrem lista vazia, abertos, futuros, encerrados e prazo desconhecido.

### T09 — Endurecimento e documentação (`M`)

**Dependências:** T08.

- Rodar o fluxo real em amostra controlada e registrar métricas.
- Confirmar que nenhum endpoint proibido do PCI foi acessado.
- Documentar instalação, comandos, backup do SQLite e remoção do cache.
- Explicar limites de cobertura, reexecução e captura manual.
- Adicionar exemplo de saída e solução de problemas.

**Aceite:** checklist da seção 9 concluída e execução limpa documentada.

## 11. Próximas fases

### Fase 2 — texto e tags próprias

#### T10 — Extração de texto de PDF (`M`)

- Extrair texto apenas de PDFs textuais.
- Guardar versão do extrator e hash do texto.
- Detectar documento sem camada de texto e marcar `needs_ocr`.

#### T11 — Motor de tags determinístico (`M`)

- Criar arquivo de regras versionado com palavras, expressões, sinônimos e exclusões.
- Normalizar acentos/caixa sem perder a evidência original.
- Aplicar regras primeiro ao artigo e depois ao PDF.
- Guardar tag, confiança, origem e trecho de evidência.
- Começar com categorias pequenas: área (`TI`, `jurídico`, `saúde`, `educação`), vínculo (`concurso`, `processo seletivo`), escolaridade e políticas de vagas.

#### T12 — Busca e filtros ampliados (`M`)

- SQLite FTS5 para título, órgão, cargos e texto.
- Filtros por tags, UF, escolaridade, prazo e disponibilidade de PDF.
- Combinação previsível de filtros e ordenação.

### Fase 3 — cache sob demanda

#### T13 — Perfis de interesse (`M`)

- Salvar consultas nomeadas (ex.: `TI + SP/MG + superior`).
- No modo seletivo, baixar documentos apenas para concursos que casem com o perfil.
- Manter metadados globais leves para saber o que pode entrar no cache.
- Política de retenção e comando explícito de limpeza com prévia.

### Fase 4 — GUI simples

#### T14 — API de aplicação reutilizável (`S`)

- Consolidar os casos de uso e DTOs que hoje servem à CLI.
- Não expor detalhes do banco à interface.

#### T15 — Interface desktop/web local (`L`)

- Tabela com busca, filtros laterais, prazo e estado do download.
- Tela de detalhe com artigo, tags, arquivos locais e links de origem.
- Botão para sincronizar, tentar novamente e abrir a pasta do edital.
- Barra de progresso e relatório de falhas legível.

### Fase 5 — robustez de longo prazo

#### T16 — OCR opcional e reprocessamento (`L`)

- OCR somente quando solicitado, com limite de páginas/CPU.
- Reprocessar tags sem baixar novamente o documento.

#### T17 — novas fontes e observabilidade (`L`)

- Adaptadores para Diário Oficial ou bancas específicas.
- Métricas de cobertura, quebra de parser e idade dos dados.
- Testes de contrato com fixtures versionadas.

### Fase 6 — sementes editáveis e targeting de editais

Esta fase só começa depois de T09 e da estabilização dos casos de uso de tags, busca e cache. O objetivo é permitir que o usuário acrescente fontes como páginas de agências de fomento, programas de pós-graduação e universidades sem transformar o aplicativo em um crawler irrestrito.

#### T18 — Registro declarativo de sementes (`L`)

- Criar um formato versionado de configuração para fontes (`seed`), validado por schema.
- Suportar inicialmente os tipos `api`, `rss`, `sitemap`, `listing_page` e `manual`; cada tipo terá um adaptador próprio.
- Para `listing_page`, permitir configurar somente:
  - URL inicial explícita;
  - hosts permitidos;
  - seletores de item, título, link de detalhe, datas e documentos;
  - padrões de inclusão/exclusão;
  - número máximo de páginas e profundidade máxima;
  - intervalo, concorrência e tamanho máximo de resposta.
- Não aceitar JavaScript arbitrário na configuração da semente.
- Guardar versão, origem, última validação e estado da semente (`active`, `invalid`, `blocked_by_robots`, `paused`).
- Expor `seed validate`, `seed test --dry-run`, `seed add` e `seed pause` antes da GUI.

**Aceite:** uma fixture de semente inválida é recusada; uma semente válida produz uma prévia determinística sem baixar PDFs nem sair dos hosts/limites configurados.

#### T19 — Política central de acesso e `robots.txt` (`L`)

- Avaliar `robots.txt` antes de cada página de listagem, detalhe e documento, usando o User-Agent real do aplicativo.
- Reavaliar a política em cada redirecionamento e manter cache com validade curta.
- Se `robots.txt` estiver temporariamente indisponível, falhar de forma conservadora e tentar novamente depois; nunca presumir autorização a partir de uma cópia antiga vencida.
- Se a rota estiver proibida, marcar a semente/item como `blocked_by_robots`, explicar a decisão e não oferecer botão de “forçar scraping”.
- Manter as proteções de SSRF, DNS, limite de bytes, timeout, tipo de conteúdo e escrita atômica da T06.
- Preferir, nesta ordem: API oficial, RSS/Atom, sitemap autorizado, página HTML permitida e importação manual.
- Registrar URL, regra aplicada, data e resultado da avaliação para auditoria.

**Aceite:** testes cobrem allow/disallow específico, wildcard, User-Agent, redirecionamento, política indisponível e mudança de política entre sincronizações.

#### T20 — Motor de targeting e prévia (`L`)

- Separar descoberta de download: a semente primeiro produz candidatos leves; nenhum arquivo é baixado durante essa etapa.
- Permitir perfis com regras explícitas e combináveis:
  - palavras/expressões obrigatórias, opcionais e excluídas;
  - instituição, tipo de oportunidade (`concurso`, `fomento`, `mestrado`, `doutorado`, `bolsa`);
  - área/tema, público-alvo, localidade e situação do prazo;
  - tipos de documento desejados (`edital`, `retificação`, `anexo`).
- Normalizar acentos e sinônimos, mas guardar o trecho de evidência e a regra que produziu cada correspondência.
- Classificar candidatos como `matched`, `uncertain` ou `rejected`.
- Política padrão de download: somente `matched` com associação inequívoca entre item e documento; `uncertain` exige aprovação manual; `rejected` não é baixado.
- Expor `target preview <perfil> --seed <semente>` e `sync --dry-run` com URL, evidência, prazo e ação proposta.
- Deduplicar entre sementes por URL canônica e hash, sem fundir automaticamente chamadas diferentes que compartilhem título.

**Aceite:** fixtures provam inclusão, exclusão, conflito de regras, evidência explicável, ausência de falso download e idempotência.

#### T21 — Adaptadores-piloto de fomento e pós-graduação (`L`)

- Implementar primeiro um adaptador FAPERJ baseado na página anual de editais, condicionado à validação atual de `robots.txt` no momento de cada execução.
- Para FINEP, não fazer scraping enquanto o `robots.txt` continuar com `Disallow: /`; procurar API/feed oficial, obter autorização expressa ou oferecer semente `manual`.
- Criar uma semente de fixture para página de seleção de mestrado/doutorado, sem depender de uma universidade específica nos testes padrão.
- Medir precisão dos candidatos, cobertura dos documentos, falsos positivos e itens bloqueados.
- Só promover um adaptador-piloto a padrão após revisão manual da amostra e testes de contrato.

**Aceite:** FAPERJ funciona em modo de prévia dentro das rotas autorizadas; FINEP aparece explicitamente como bloqueada ou usa uma interface oficial documentada, sem requisição proibida.

#### T22 — Editor de sementes na GUI (`M`)

- Formulário guiado para URL, tipo, seletores e regras de targeting.
- Botão “Testar sem salvar” que mostra candidatos e documentos sem baixá-los.
- Diagnóstico legível de `robots.txt`, seletor quebrado, redirecionamento, host fora da allowlist e baixa confiança.
- Histórico e rollback da configuração da semente.
- Confirmação explícita antes de habilitar download automático para um perfil.

**Aceite:** a GUI valida e testa uma semente sem persistir ou baixar documentos; edição e rollback preservam histórico imutável; autorizações explícitas são revogadas quando a configuração muda.

#### T23 — Fechamento e preparação de release (`M`)

- Reconciliar README, checklist de validação, plano e handoffs com o estado final de T00–T22.
- Marcar como resolvidas ou arquivar as pendências antigas de T06 e T09, mantendo sua rastreabilidade nos handoffs correspondentes.
- Remover artefatos temporários de desenvolvimento e garantir que banco, WAL, logs, PDFs e dados reais continuem fora do controle de versão.
- Executar a matriz em instalação limpa com `npm ci`, banco vazio, todas as migrações, build e inicialização da GUI.
- Fazer smoke test operacional em diretório de dados isolado: configuração, migração, prévia de semente, sincronização controlada, consulta e reabertura do banco.
- Realizar inspeção visual da GUI em resolução desktop e janela estreita, incluindo editor de sementes, diagnósticos, histórico, rollback e autorização; a automação deve usar referências aprovadas e produzir diferenças/trace em caso de regressão.
- Criar uma linha de base versionada do projeto, com versão, notas de release e checksum dos artefatos que vierem a ser distribuídos.

**Aceite:** uma máquina de desenvolvimento limpa reproduz build, testes e smoke test a partir dos arquivos versionados; documentação e pendências refletem o estado real; nenhum dado local ou segredo entra no pacote.

#### T24 — Sincronização real de sementes autorizadas (`L`)

- Separar novamente descoberta, targeting e download no fluxo persistente: sementes `active` primeiro produzem candidatos leves e auditáveis.
- Persistir candidatos, URL canônica, hash quando disponível, sementes de origem, evidências, classificação e decisão proposta.
- Deduplicar candidatos entre sementes por URL canônica ou hash, preservando toda a proveniência e sem unir chamadas apenas pelo título.
- Reavaliar `robots.txt`, SSRF, DNS fixado, redirecionamentos, limites e tipo de conteúdo em cada execução e destino.
- Aplicar perfis autorizados: somente `matched`, com associação inequívoca a um único documento e autorização ainda válida para a configuração atual, pode seguir para download.
- Manter `uncertain` em revisão manual e `rejected`/`blocked_by_robots` sem download; nunca oferecer opção de força.
- Tornar a sincronização idempotente e observável, com contadores por semente, candidato, classificação, download, bloqueio e falha.
- Expor execução e resultados na CLI e na GUI, deixando claro quando uma semente está apenas em prévia, pausada, bloqueada ou autorizada.

**Aceite:** fixtures integradas provam persistência, deduplicação, proveniência, idempotência e ausência de falso download; edição/rollback invalida autorização; rota proibida não é requisitada; somente um candidato `matched` inequívoco e autorizado produz download.

#### T25 — Executável e distribuição para Windows (`L`)

- Empacotar a aplicação com runtime próprio; o usuário final não deve precisar instalar Node.js.
- Preferir um shell desktop que reutilize a API e a interface local existentes, mantendo o servidor preso a loopback, CSP, validação de `Host` e proteção de origem.
- Gerar inicialmente um pacote portátil ou instalador por usuário, sem exigir privilégios administrativos para o uso normal.
- Guardar dados mutáveis em diretório próprio do usuário, como `%LOCALAPPDATA%\CivilServiceExamFinder`, nunca dentro da pasta do executável.
- Garantir instância única, escolha segura de porta, encerramento limpo do servidor e preservação do SQLite durante atualização.
- Detectar dependências opcionais de OCR e explicar na interface quando Poppler/Tesseract não estiverem disponíveis; o restante do aplicativo deve continuar funcionando.
- Automatizar build reproduzível para Windows x64, gerar checksum SHA-256 e documentar assinatura de código como requisito antes de distribuição pública ampla.
- Testar instalação, primeira execução, migração, atualização, desinstalação e preservação dos dados em uma VM Windows limpa.

**Aceite:** o artefato inicia em Windows limpo sem Node.js instalado, abre uma única janela, cria/migra os dados no diretório do usuário, executa consulta e sincronização controlada e preserva o banco após atualização; build e checksum são reproduzíveis.

#### T26 — Notificações de novos editais (`L`)

- Notificar apenas após uma sincronização concluída ou parcial com resultados persistidos; a notificação não pode antecipar a transação do catálogo.
- Permitir adesão explícita por perfil e fonte, com opção de desativar notificações sem apagar perfil, semente ou histórico.
- Considerar “novo” a primeira aparição persistida para aquele perfil; atualização, repetição de sync ou duplicata entre sementes não pode gerar alerta repetido.
- Persistir uma caixa de entrada local e eventos de entrega com chave idempotente por perfil, item canônico e tipo de evento.
- Exibir título, fonte, prazo quando conhecido e ação segura para abrir o detalhe local; URLs externas não devem abrir sem passar pela validação já usada pela GUI.
- Usar notificação nativa do Windows quando o executável estiver em execução e mantiver permissão; oferecer a caixa de entrada na GUI como fallback e histórico auditável.
- Agrupar grandes lotes para evitar dezenas de toasts e nunca incluir texto integral do edital ou conteúdo sensível na notificação do sistema.
- Tratar falha de toast como falha de entrega, não de sincronização, permitindo nova tentativa sem duplicar eventos já entregues.
- Deixar agendamento em segundo plano fora desta tarefa: inicialmente as notificações são produzidas por sincronizações iniciadas pelo usuário enquanto o aplicativo está aberto.

**Aceite:** testes provam alerta para item realmente novo e aderente ao perfil, ausência de alerta para repetição/duplicata/`uncertain`/`rejected`, agrupamento de lote, opt-out e fallback na GUI; falha da notificação nativa não reverte a sincronização nem perde o evento local.

## 12. Ordem recomendada

```text
T00 → T01 → T02 → T03 → T04
                  └──→ T05 → T06
T04 + T06 → T07 → T08 → T09

Depois: T10 → T11 → T12 → T13 → T14 → T15 → T16 → T17

Sementes editáveis, depois da base robusta: T18 → T19 → T20 → T21 → T22

Fechamento e evolução distribuível: T23 → T24 → T25 → T26
```

T04 e T05 podem ser desenvolvidas em paralelo após T03. T10 pode começar após T06, independentemente da GUI.

## 13. Riscos e respostas

| Risco | Resposta planejada |
|---|---|
| Mudança no HTML do PCI | Preferir MCP estruturado; parser com fixtures e falha observável. |
| MCP beta mudar de esquema | Inicialização/descoberta dinâmica, validação e payload bruto preservado. |
| PDF protegido pelo PCI | Não burlar; buscar fonte oficial ou marcar captura manual. |
| Fonte oficial heterogênea | Resolver limitado a um salto e registrar cobertura; adaptadores específicos depois. |
| Datas ambíguas | Guardar valor de origem, estado local separado e `unknown` explícito. |
| Retificações sobrescreverem edital | Versionar por hash e manter todos os documentos. |
| Duplicatas por URL diferente | Deduplicar por hash do conteúdo dentro do concurso. |
| Arquivo malicioso ou enorme | Streaming, limite de bytes, validação de assinatura e nunca executar o arquivo. |
| Bloqueio por excesso de requisições | Concorrência baixa, backoff, cache e sincronização incremental. |
| Resultado incompleto do PCI | Exibir origem/última sincronização e documentar que é um radar, não fonte única. |
| Semente configurada com seletor amplo demais | Prévia obrigatória, limites de páginas/profundidade e targeting explicável antes de habilitar downloads. |
| Fonte passa a proibir crawling | Reavaliar `robots.txt`, pausar automaticamente e registrar `blocked_by_robots`. |
| Página permitida, mas sem associação clara entre item e PDF | Guardar apenas o candidato; exigir revisão manual e não baixar por similaridade fraca. |
| Mesma chamada aparece em várias sementes | URL canônica e hash para deduplicação, preservando proveniência de todas as fontes. |

## 14. Definição de pronto para cada tarefa

- Código e migrações revisáveis, sem segredos no repositório.
- Testes relevantes adicionados e passando.
- Typecheck e lint passando.
- Erros têm mensagem útil e não expõem conteúdo sensível.
- README ou documento técnico atualizado quando o comportamento muda.
- Nenhuma chamada real à internet em testes padrão.
- Nenhuma tentativa de acessar rota que a origem proíbe ou protege.
