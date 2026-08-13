# Operação do MVP

## Instalação e configuração

Requer Node.js 22 ou superior e npm. Em uma cópia limpa do repositório:

```powershell
npm ci
npm run cli -- config
npm run cli -- db migrate
```

Por padrão, os dados ficam em `data/` e o banco é
`data/exam-finder.sqlite`. Para isolar uma execução, informe
`EXAM_FINDER_DATA_DIR`; `EXAM_FINDER_DATABASE_PATH` tem precedência para
escolher o arquivo SQLite. `config/local.example.json` pode ser copiado para
um arquivo local ignorado pelo Git e apontado por `EXAM_FINDER_CONFIG`.

```powershell
$env:EXAM_FINDER_DATA_DIR='data/local'; npm run cli -- config
```

## Aplicativo Windows (T25)

O usuário final pode executar `CivilServiceExamFinder-<versão>-win-x64.exe`
sem instalar Node.js nem ter privilégios administrativos. A janela Electron
abre somente a GUI local: o servidor usa `127.0.0.1` e porta efêmera, a CSP, a
validação de `Host` e a proteção de origem continuam ativas, e o renderer não
tem integração Node nem permissão para navegar para origem externa.

O aplicativo cria e migra o SQLite em
`%LOCALAPPDATA%\CivilServiceExamFinder\exam-finder.sqlite`; PDFs, cache e WAL
ficam no mesmo diretório. Atualizar ou trocar o executável preserva esses dados.
Remover o executável portátil não remove dados: faça backup desse diretório e
apague-o manualmente apenas quando desejar remover definitivamente o catálogo.

Uma segunda abertura foca a janela existente. No encerramento, o servidor local
e a conexão SQLite são fechados antes do processo sair. A interface informa se
`pdftoppm` (Poppler) e `tesseract` estão ausentes; OCR continua opcional e não
impede consulta, sincronização ou importação manual.

Para produzir o artefato x64 e confirmar sua integridade:

```powershell
npm ci
npm run desktop:dist
npm run desktop:smoke -- ".\release\win-unpacked\Civil Service Exam Finder.exe"
Get-FileHash .\release\CivilServiceExamFinder-0.1.0-win-x64.exe -Algorithm SHA256
```

`desktop:dist` fixa as dependências pelo lockfile, gera o `.exe` portátil e o
`.sha256`, e verifica também o binding x64 do SQLite dentro do pacote. O
executável atual não está assinado: assinatura de código e publicação do
checksum por canal autenticado são obrigatórias antes de distribuição pública.

## Comandos usuais

```powershell
npm run cli -- sync --source pci
npm run cli -- import-dou .\edicao-dou.xml
npm run cli -- metrics
npm run cli -- seed validate .\config\seeds\universidade.json
npm run cli -- seed add .\config\seeds\universidade.json
npm run cli -- seed test universidade-exemplo-editais --dry-run
npm run cli -- seed pause universidade-exemplo-editais
npm run cli -- sync --source pci --metadata-only
npm run cli -- retry-documents
npm run cli -- extract-text
npm run cli -- ocr --max-pages 10 --max-cpu-seconds 60
npm run cli -- classify-tags
npm run cli -- reprocess-tags
npm run cli -- profile save "TI SP/MG superior" --uf SP --uf MG --education Superior --term analista
npm run cli -- sync --source pci --profile "TI SP/MG superior"
npm run cli -- profile save "Mestrado TI" --term ti --exclude-term encerrado --opportunity-type mestrado --document-kind edital
npm run cli -- target preview "Mestrado TI" --seed universidade-exemplo-editais
npm run cli -- sync --dry-run --profile "Mestrado TI" --seed universidade-exemplo-editais
npm run cli -- cache prune --older-than 30
npm run cli -- list --open --uf SP
npm run cli -- list --open --json
npm run cli -- list --search "analista sistemas" --tag area-ti --has-pdf
npm run cli -- list --education Superior --deadline-after 2026-08-01 --deadline-before 2026-08-31
npm run cli -- show <id-local-do-concurso> --json
npm run cli -- import-pdf <id-local-do-concurso> .\edital.pdf --label "Edital de abertura" --kind edital
```

`sync` devolve JSON com `discoveredCount`, `newCount`, `updatedCount`,
`downloadedCount`, `pendingManualCount` e `failedCount`. O código de saída é
zero somente para uma execução concluída sem falhas; `partial` conserva os
dados válidos e relata os itens que exigem atenção.

Exemplo de uma execução somente de metadados:

```json
{
  "status": "partial",
  "discoveredCount": 432,
  "savedCount": 431,
  "newCount": 431,
  "updatedCount": 0,
  "downloadedCount": 0,
  "pendingManualCount": 0,
  "failedCount": 1
}
```

O exemplo acima é a amostra controlada registrada em 12/08/2026. O item
inválido do MCP tinha `datas.inicio`, `datas.fim` e `datas.dias_restantes`
como `null`; foi isolado sem impedir a persistência dos outros 431 itens.

## Diário Oficial e métricas por fonte

`import-dou` recebe uma edição XML do DOU que o usuário já tenha obtido
localmente, no formato de artigo do INLABS. Não executa login, download ou
varredura de URLs. O comando valida cada artigo de forma independente, mantendo
os registros válidos quando outro artigo estiver inválido.

`metrics` retorna JSON por fonte com `parserCoverage`, `parserFailureRate`,
`catalogCoverage`, `lastObservedAt` e `dataAgeSeconds`. A cobertura do parser é
itens estruturados com sucesso sobre itens descobertos; a cobertura do catálogo é
itens persistidos sobre itens descobertos. Valores `null` indicam que a fonte ainda
não teve observação com itens.

## Sementes declarativas

Uma semente externa é um JSON `seed/v1` validado estritamente. Os adaptadores
disponíveis são `api`, `rss`, `sitemap`, `listing_page` e `manual`. Em
`listing_page`, a configuração se limita a URL inicial explícita, hosts
permitidos, seletores CSS declarativos de item/título/detalhe/data/documentos,
padrões simples de inclusão/exclusão e limites de páginas, profundidade,
intervalo, concorrência e bytes de resposta. JavaScript não é aceito.

`seed validate <arquivo>` não altera o banco; `seed add <arquivo>` persiste a
versão, a origem, a data da validação e o estado inicial `active`; `seed pause
<id>` suspende a semente. Os estados armazenados são `active`, `invalid`,
`blocked_by_robots` e `paused`. A política central consulta `robots.txt` com o
User-Agent real antes de cada listagem, detalhe e documento, e consulta de novo
cada destino de redirecionamento. A cache de uma resposta válida dura no máximo
cinco minutos; erro temporário, redirecionamento ou resposta imprópria de
`robots.txt` bloqueia a tentativa de forma conservadora e não aproveita cache
vencido.

`seed test <id> --dry-run` é uma prévia sem downloads de documentos. Se a rota
for proibida, a semente passa a `blocked_by_robots` e não há comando de força.
Cada requisição resolve e fixa a conexão em IP público, aplica timeout, limite
de corpo, intervalo e concorrência por origem. Redirecionamentos só continuam
quando o novo destino permanece na allowlist e é permitido por `robots.txt`.
As decisões são registradas na tabela local `access_policy_audits` com URL,
origem, regra, data e resultado (`allowed`, `blocked`, `unavailable` ou
`redirect`). Ao cadastrar uma nova fonte, prefira API oficial, RSS/Atom,
sitemap autorizado, HTML permitido e, por último, importação manual.

### Execução persistente autorizada

```powershell
npm run cli -- seed approve universidade-exemplo-editais "Mestrado TI" --confirm HABILITAR
npm run cli -- seed sync "Mestrado TI" --seed universidade-exemplo-editais
```

`seed sync` separa descoberta, targeting e download. A execução salva um
registro em `seed_sync_runs`, o resultado por semente, cada candidato consolidado
e sua evidência/proveniência. A deduplicação usa URL canônica e hash conhecido,
nunca o título isoladamente. Sementes pausadas ou bloqueadas são registradas como
`skipped`/`blocked` e não fazem download.

Somente um candidato `matched`, com associação inequívoca a um único documento e
aprovação atual para **cada** semente contribuinte pode seguir para download.
`uncertain` recebe `manual_review`, `rejected` permanece rejeitado, e ausência de
aprovação resulta em `pending_authorization`. Cada URL de documento passa de novo
pelo transporte central: DNS público fixado, `robots.txt`, allowlist,
redirecionamentos, timeout, tamanho e Content-Type. Não há flag de força.

`extract-text` lê exclusivamente PDFs já arquivados em `data/documents/`. Ele
persiste a versão do extrator e o SHA-256 do texto. PDFs sem camada textual são
marcados como `needs_ocr`; OCR não é executado automaticamente nem enviado a
serviços externos.

Para executar OCR explicitamente, instale localmente `pdftoppm` (Poppler) e o
executável `tesseract` com os dados do idioma `por`, e rode:

```powershell
npm run cli -- ocr --max-pages 10 --max-cpu-seconds 60
npm run cli -- ocr --document <id-do-documento> --max-pages 5 --max-cpu-seconds 30
```

O comando seleciona somente PDFs locais que o extrator marcou como `needs_ocr`.
Não há download, envio de arquivo ou instalação automática. Cada página é
rasterizada para PNM temporário antes de ser entregue ao Tesseract (que não aceita
PDF como entrada); seu maior lado é limitado a 2400 pixels, preservando a
proporção original. O limite de páginas é verificado antes do OCR e os subprocessos
locais compartilham o orçamento por PDF.
Falhas retornam código de saída diferente de zero e preservam o documento para
inspeção/reprocessamento manual.

`classify-tags` lê `config/tag-rules.v1.json` por padrão. O arquivo declara uma
versão, `slug`, categoria, termos, sinônimos, exclusões e confiança de cada
regra. A comparação normaliza caixa e acentos, mas a evidência salva conserva
o trecho original. O artigo tem precedência; o texto de PDF é consultado só
quando a regra não encontrou evidência no artigo. Para testar uma revisão de
regras sem alterar o arquivo padrão:

```powershell
npm run cli -- classify-tags --rules .\config\minhas-regras.json
```

Uma nova execução substitui somente tags automáticas (`article_rule` e
`pdf_rule`) de cada concurso. Tags manuais são preservadas. O `show <id> --json`
expõe `tags` com categoria, versão, origem, confiança e evidência.

Para reavaliar as tags depois do OCR ou de uma alteração de regras sem nenhuma
requisição remota, use `reprocess-tags`:

```powershell
npm run cli -- reprocess-tags
npm run cli -- reprocess-tags --rules .\config\minhas-regras.json
```

## Adaptadores-piloto de fomento e pós-graduação

Os pilotos integrados são estritamente de prévia: não entram no registro de
sementes, não são fonte padrão e não baixam documentos. Consulte o estado antes
de executá-los:

```powershell
npm run cli -- pilot list
npm run cli -- pilot preview faperj --dry-run
npm run cli -- pilot preview finep --dry-run
```

O piloto `faperj` usa a lista anual de editais/chamadas. Em toda execução, a
política central obtém o `robots.txt` atual antes da página anual; também aplica
allowlist, DNS/IP público fixado, timeout, tamanho, intervalo e concorrência.
Se `robots.txt` vedar a rota, a saída é `blocked_by_robots` e não há acesso à
página anual. O adaptador permanece `preview_only` até revisão manual da
amostra e manutenção do teste de contrato.

O piloto `finep` retorna explicitamente `blocked_by_robots` **sem fazer
requisição**. Em 13/08/2026, `https://www.finep.gov.br/robots.txt` continha
`Disallow: /`; portanto, não há scraping enquanto uma API/feed oficial ou
autorização expressa não for documentada. Como alternativa, o usuário pode
registrar uma semente `manual` com itens que já tenha obtido legitimamente.

Cada prévia produz `candidateCount`, itens filtrados, cobertura de documentos,
`blockedItemCount` e o estado da revisão manual. Para medir precisão e falsos
positivos de forma auditável, passe um JSON local a `--reviews`:

```json
{
  "reviews": [
    { "url": "https://fonte.exemplo/edital", "verdict": "relevant" },
    { "url": "https://fonte.exemplo/resultado", "verdict": "false_positive" }
  ]
}
```

Somente URLs presentes na mesma prévia podem ser revisadas, uma vez cada. Sem
vereditos humanos, `candidatePrecision` fica `null`; ela não é estimada pela
regra de coleta. A fixture de seleção de mestrado/doutorado usada na regressão
é genérica e não acessa uma universidade real.

## Editor de sementes na interface local

Inicie a interface com `npm run gui` e abra **Editor de sementes**. O formulário
guiado cria definições `seed/v1` de página de listagem, API, RSS/Atom ou sitemap
com URL, allowlist, seletores, padrões de inclusão/exclusão e limites. A entrada
passa pelo mesmo schema estrito usado pela CLI; seletores CSS malformados não
podem ser salvos.

**Testar sem salvar** valida a configuração e produz apenas candidatos leves.
Não cria ou atualiza registro no SQLite e nunca baixa PDFs. Quando há rede, a
prévia utiliza o cliente central: resolve/fixa IP público, consulta
`robots.txt` antes da rota, limita redirecionamentos, tamanho e timeout e mantém
intervalo/concorrência. Os diagnósticos traduzem bloqueio por `robots.txt`, host
fora da allowlist, destino privado, redirecionamento, seletor inválido, resposta
incompatível e baixa confiança (zero candidatos ou filtragem excessiva).

Após salvar, cada definição vira uma versão imutável em `seed_versions`. O
histórico permite restaurar qualquer versão; a restauração não apaga versões,
mas grava uma nova versão de rollback. Bancos que já tinham a migração 009 são
atualizados pela migração 011, que preserva a configuração então ativa como
versão 1.

Uma autorização de automação vale somente para a configuração revisada. Assim,
qualquer edição que crie nova versão ou restauração de versão revoga todas as
autorizações da semente na mesma transação. O usuário deve confirmar novamente
o perfil antes que uma automação futura possa considerar a nova configuração.

A seção **Downloads automáticos por perfil** pede um perfil salvo, uma caixa de
confirmação e confirmação final na interface. Ela registra a autorização
`(semente, perfil)` localmente. A seção **Execução autorizada** executa a T24 e
mostra os contadores persistidos; ela só baixa o caso `matched` inequívoco cuja
autorização ainda esteja válida. Alterações e rollbacks revogam a aprovação.

## Perfis de interesse e cache sob demanda

Para fontes declarativas, um perfil tambem aceita termos obrigatorios
(`--term`), desejaveis (`--optional-term`) e de exclusao (`--exclude-term`),
instituicoes, tipo de oportunidade, area, publico, localidade, situacao do
prazo, tipo de documento e sinonimos explicitos (`--synonym termo=variacao`).
As comparacoes ignoram caixa, acentos e espacos.

Use `target preview <perfil> --seed <semente>` ou
`sync --dry-run --profile <perfil> --seed <semente>` para avaliar somente os
candidatos leves. A saida mostra URL, prazo, evidencia e acao proposta; nao
busca detalhes nem baixa PDFs. Somente um `matched` com um unico documento
associado recebe `download`; candidatos `uncertain` recebem `manual_review` e
os demais `do_not_download`. A deduplicacao e por URL canonica e, quando
disponivel, hash - jamais por titulo isolado.

Crie um perfil nomeado com um ou mais critérios de metadados: UF, escolaridade
e termos encontrados no conteúdo descritivo (título, resumo e cargos) ou no
órgão, sem misturar esses dois contextos. Cada termo/frase precisa estar inteiro
em um campo, mas termos distintos podem estar em campos descritivos diferentes.
Termos, UFs e os demais critérios são combinados com **E**. Exemplo:

```powershell
npm run cli -- profile save "TI SP/MG superior" --uf SP --uf MG --education Superior --term analista --term sistemas
npm run cli -- profile list --json
npm run cli -- profile show "TI SP/MG superior"
```

`sync --source pci --profile "TI SP/MG superior"` continua gravando todos os
metadados válidos do MCP, permitindo saber o que ainda não entrou no cache. No
entanto, somente itens compatíveis capturam a notícia e tentam resolver PDFs.
O resumo retorna `eligibleCaptureCount`, `skippedCaptureCount` e `profileName`.
O modo seletivo não aceita `--metadata-only`, pois este já desativa toda a
captura.

O cache bruto de payloads e snapshots em `data/raw/` tem política recomendada
de retenção de 30 dias. O comando a seguir é uma prévia e não remove nada:

```powershell
npm run cli -- cache prune --older-than 30
```

Depois de conferir `paths`, `candidateCount` e `candidateBytes`, aplique a
remoção explicitamente. O comando toca somente `data/raw/`; não remove PDFs em
`data/documents/`, nem o banco SQLite, nem perfis.

```powershell
npm run cli -- cache prune --older-than 30 --apply
```

## Busca e filtros ampliados

`list --search <texto>` consulta o índice local FTS5 de título, órgão, cargos,
snapshots de artigo e texto extraído dos PDFs. A busca exige todos os termos
informados e ignora caixa e acentos. O índice é atualizado pelas migrações e
por alterações futuras nesses dados; não há consulta externa.

Os filtros são sempre uma interseção: UF, `--education`, prazo inclusivo
(`--deadline-after`/`--deadline-before`), `--has-pdf` e todas as ocorrências de
`--tag` devem ser satisfeitos. A ordenação padrão é `registration-end`, com
prazo desconhecido ao fim e desempates por órgão, título e ID. Use
`--sort relevance` apenas com `--search` para ordenar pelo ranking FTS5.

## Dados, backup e cache

`data/exam-finder.sqlite` contém o catálogo e as execuções. `data/raw/sync/`
guarda os payloads do MCP e `data/raw/<notice-id>/` os snapshots de notícia.
PDFs automáticos e manuais ficam em `data/documents/<notice-id>/`.

Antes de fazer um backup, encerre comandos da CLI e qualquer outro processo
que esteja usando o banco. Copie o diretório inteiro, pois SQLite em modo WAL
pode manter arquivos auxiliares `-wal` e `-shm` enquanto estiver aberto:

```powershell
New-Item -ItemType Directory -Force -Path .\backups | Out-Null
Copy-Item -LiteralPath .\data -Destination .\backups\data-2026-08-12 -Recurse
```

Para liberar apenas o cache bruto, primeiro faça o backup e então remova
somente `data/raw`. Isto não remove o catálogo SQLite nem PDFs arquivados:

```powershell
Remove-Item -LiteralPath .\data\raw -Recurse
```

## Limites e uso responsável

O PCI é um radar de descoberta. O programa não baixa automaticamente PDFs em
`pciconcursos.com.br` ou seus subdomínios, inclusive por redirecionamento, e
não contorna CAPTCHA, JavaScript, autenticação ou `robots.txt`. Um documento
sem fonte externa pública permitida fica `pending_manual`. Baixe-o de modo
legítimo no navegador e use `import-pdf` para associá-lo ao concurso e
calcular o hash.

Uma nova sincronização é segura: concursos e cargos são atualizados, snapshots
e PDFs são deduplicados por conteúdo e novas revisões são preservadas por
SHA-256. Rode `retry-documents` apenas para falhas remotas já registradas;
estados `pending_manual` e `rejected` não são reabertos automaticamente.

## Solução de problemas

| Situação                                                 | Ação                                                                                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `status: partial`                                        | Leia `errorSummary`; os registros válidos já foram salvos. Rode o sync novamente depois de corrigir conectividade ou dados de origem. |
| Documento `pending_manual`                               | Importe um PDF baixado legitimamente com `import-pdf`; não tente URL protegida do PCI.                                                |
| `private_host`, `pci_protected_host` ou `disallowed_url` | A URL foi bloqueada pela proteção SSRF ou pela política do PCI. Use uma URL pública da entidade/banca ou importação manual.           |
| Banco bloqueado                                          | Encerre outras instâncias da CLI antes de migrar, copiar ou restaurar `data/`.                                                        |
| Lista aberta parece diferente do último sync             | `list --open` recalcula o status no momento da consulta, em `America/Sao_Paulo`.                                                      |
