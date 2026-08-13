# Civil Service Exam Finder

CLI local para descobrir e organizar concursos públicos, com catálogo SQLite e sincronização da fonte PCI.

## Requisitos

- Node.js 22 ou superior
- npm

## Linha de base de release

A linha de base versionada `0.1.0` cobre T00–T25; as notas, a matriz limpa e os
checksums dos seus artefatos estão em `docs/releases/`. Este workspace inclui o
pacote Windows local; somente as notificações permanecem planejadas para T26.
Dados SQLite, WAL, logs, PDFs, diretórios temporários, segredos locais e
artefatos de build são ignorados pelo Git.

## Uso local

```sh
npm install
npm run cli -- --help
npm run cli -- db migrate
npm run test
```

## Aplicativo para Windows

O pacote desktop reutiliza a interface local, mas inclui o runtime Electron: o
usuário final não precisa instalar Node.js. Em Windows x64, gere primeiro um
pacote de inspeção e, para entrega, o executável portátil com seu checksum:

```powershell
npm ci
npm run desktop:pack
npm run desktop:dist
npm run desktop:smoke -- ".\release\win-unpacked\Civil Service Exam Finder.exe"
Get-Content .\release\CivilServiceExamFinder-0.1.0-win-x64.exe.sha256
Get-FileHash .\release\CivilServiceExamFinder-0.1.0-win-x64.exe -Algorithm SHA256
```

`desktop:dist` gera um único `.exe` portátil em `release/`, o arquivo `.sha256`
adjacente e falha se o SHA-256 ou o binding x64 de SQLite não estiverem no
pacote. O arquivo é por usuário e não exige privilégio de administrador para
executar. Antes de disponibilizar publicamente, o binário e o instalador futuro
devem ser assinados com certificado de code signing e o checksum publicado por
um canal autenticado.

Ao abrir o executável, uma única janela é iniciada sobre um servidor em
`127.0.0.1` com porta efêmera. O servidor mantém CSP, validação de `Host` e
origem já usadas pela GUI; o processo renderer não recebe integração Node e
navega apenas dentro da mesma origem local. Uma segunda abertura foca a janela
existente. O encerramento fecha a conexão SQLite de forma limpa antes de sair.

Dados mutáveis — banco SQLite/WAL, PDFs, cache e temporários — ficam em
`%LOCALAPPDATA%\CivilServiceExamFinder`, nunca ao lado do executável. Atualizar
ou substituir o `.exe` preserva esse diretório; remover o executável também não
apaga os dados. Faça backup dessa pasta antes de uma desinstalação manual.

`desktop:smoke` abre o executável descompactado com uma janela oculta, sem Node
externo no `PATH`, confirma a criação/migração do SQLite em um
`%LOCALAPPDATA%` temporário e encerra o servidor normalmente. É uma checagem
automatizada complementar à instalação e atualização em VM Windows limpa.

Em uma VM Windows limpa, valide: primeira abertura sem Node.js, criação e
migração do banco, consulta, sincronização controlada, segunda abertura, troca
do executável e preservação do catálogo. A janela também informa se Poppler
(`pdftoppm`) e Tesseract não estiverem instalados: OCR permanece opcional e o
catálogo continua funcional.

## Configuração

O programa usa valores padrão (`dataDir: data`, `logLevel: info`) e aceita sobrescritas por ambiente:

```sh
EXAM_FINDER_DATA_DIR=data-local EXAM_FINDER_LOG_LEVEL=debug npm run cli -- config
```

Também é possível informar `EXAM_FINDER_CONFIG` com o caminho de um JSON local. Copie `config/local.example.json` para um arquivo ignorado pelo Git, como `config/local.json`.

`databasePath` define o arquivo SQLite; caso seja omitido, o padrão é `<dataDir>/exam-finder.sqlite`. A variável `EXAM_FINDER_DATABASE_PATH` tem precedência sobre o arquivo local.

O estado de inscrição é calculado localmente a partir das datas inclusivas, no fuso `America/Sao_Paulo`. O indicador recebido da fonte é armazenado separadamente e não substitui esse cálculo.

Durante a captura de notícias, somente URLs HTTPS públicas em `https://www.pciconcursos.com.br/noticias/` são aceitas. O cliente consulta `robots.txt`, usa um User-Agent identificável e arquiva cada versão do HTML em `data/raw/<id-do-concurso>/<sha256>.html`. Rotas de PDF do PCI continuam fora do escopo automático.

## Sincronização

```sh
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
npm run cli -- seed approve universidade-exemplo-editais "Mestrado TI" --confirm HABILITAR
npm run cli -- seed sync "Mestrado TI" --seed universidade-exemplo-editais
npm run cli -- cache prune --older-than 30
```

`sync` registra uma execução em `sync_runs`, arquiva o payload bruto do MCP em `data/raw/sync/pci/` e continua quando uma notícia individual falha. `--metadata-only` persiste somente os dados de descoberta. `retry-documents` tenta exclusivamente documentos remotos com estado `failed`; documentos `pending_manual` e `rejected` nunca são baixados automaticamente. Um `Ctrl+C` solicitado durante os comandos encerra a fila de forma limpa e fecha a execução como parcial.

`extract-text` processa somente PDFs já arquivados localmente. Ele guarda o texto,
seu SHA-256 e a versão do extrator; documentos sem camada textual recebem o estado
`needs_ocr`, sem OCR automático. Uma execução com a mesma versão não reprocessa o
mesmo documento; uma versão futura do extrator gera um novo registro.

`ocr` é uma ação **manual e local** para os registros `needs_ocr`. Requer que os
executáveis `pdftoppm` (Poppler) e `tesseract`, com o idioma `por`, estejam
instalados na máquina. Cada página PDF é rasterizada localmente em PNM temporário
antes de chegar ao Tesseract; o programa não instala dependências, não envia
arquivos a serviços externos e não baixa PDFs. Cada PDF é limitado por
`--max-pages` e `--max-cpu-seconds` (10 páginas e 60 s por padrão), e o maior
lado da imagem temporária é limitado a 2400 pixels sem distorcer a página.
`--document <id>` pode ser repetido para limitar ainda mais a seleção.

`classify-tags` aplica regras determinísticas de `config/tag-rules.v1.json` ao
artigo e, quando não houver evidência nele, ao texto extraído do PDF. As regras
são versionadas e podem ser substituídas com `--rules caminho/para/regras.json`.
Cada tag guarda origem, confiança e evidência; tags manuais não são removidas
quando as regras são reexecutadas.

`reprocess-tags` reaplica as mesmas regras aos snapshots e textos já salvos —
inclusive texto originado por OCR — sem iniciar sincronização ou download.

## Fontes e observabilidade

Além do PCI, `import-dou <xml-file>` importa uma edição XML do Diário Oficial da
União já obtida pelo usuário. O adaptador é compatível com artigos INLABS e não
faz login, download ou varredura remota. `metrics` mostra, por fonte, cobertura
do parser (`parsedCount/discoveredCount`), taxa de quebra do parser, cobertura de
persistência, data da última observação e idade dos dados locais.

## Sementes declarativas

Fontes adicionais usam o formato JSON estrito `seed/v1`. Há adaptadores separados
para `api`, `rss`, `sitemap`, `listing_page` e `manual`. A modalidade
`listing_page` aceita apenas URL inicial explícita, hosts permitidos, seletores
CSS declarativos para item/título/detalhe/data/documentos, padrões simples de
inclusão/exclusão e limites de páginas, profundidade, intervalo, concorrência e
bytes de resposta — não há JavaScript executável na configuração.

`seed validate` apenas valida o arquivo; `seed add` grava a versão, origem, data
da validação e estado inicial `active`; `seed pause` suspende a fonte. Os estados
persistidos também incluem `invalid` e `blocked_by_robots`. A política central
de acesso consulta `robots.txt` com o User-Agent real antes de cada listagem,
detalhe ou documento, inclusive após cada redirecionamento. Sua cache dura no
máximo cinco minutos; uma política indisponível é recusada de forma
conservadora e será consultada novamente na próxima tentativa.

`seed test <id> --dry-run` gera uma prévia determinística: a rota proibida muda
a semente para `blocked_by_robots`, sem opção de forçar a coleta. As requisições
resolvem e fixam a conexão em um IP público, aplicam timeout e limite de bytes,
respeitam o intervalo e a concorrência configurados por origem, seguem somente
redirecionamentos que continuem na allowlist e sejam permitidos por `robots.txt`,
descartam links externos e não baixam documentos/PDFs. Cada decisão de acesso é
auditada localmente com URL, regra, data e resultado. Para novas fontes, a ordem
de preferência é API oficial, RSS/Atom, sitemap autorizado, HTML permitido e,
por último, importação manual.

### Sincronização autorizada

`seed approve <id> <perfil> --confirm HABILITAR` registra a confirmação
explícita para a configuração atual. `seed sync <perfil> [--seed <id>]` executa
somente sementes `active`, persiste a execução, os candidatos, a URL canônica,
hash quando disponível, evidências, classificação e todas as sementes de origem.
URLs equivalentes e hashes conhecidos são deduplicados; títulos iguais, sozinhos,
nunca unem candidatos.

O download acontece apenas quando o candidato é `matched`, possui exatamente um
documento e **todas** as sementes que contribuíram para ele continuam autorizadas
para o perfil. `uncertain`, `rejected`, candidatos ambíguos, sementes pausadas e
autorizações ausentes permanecem persistidos sem download. Antes de cada
documento, o transporte reavalia `robots.txt`, allowlist, SSRF/DNS fixado,
redirecionamentos, timeout, tamanho e tipo PDF; não existe opção de força.
Edição ou rollback da semente revoga sua autorização e exige novo `approve`.

## Adaptadores-piloto de fomento e pós-graduação

Os pilotos integrados ainda não são fontes padrão e nunca baixam documentos. Use
`pilot list` para consultar a política de cada um e `pilot preview` somente com
`--dry-run`:

```sh
npm run cli -- pilot list
npm run cli -- pilot preview faperj --dry-run
npm run cli -- pilot preview faperj --dry-run --reviews ./amostra-revisada.json
npm run cli -- pilot preview finep --dry-run
```

O piloto FAPERJ lê a página anual de editais/chamadas e, em **cada execução**,
passa primeiro pelo transporte central: resolução em IP público fixado,
`robots.txt` atual, allowlist, timeout, intervalo, concorrência e limite de
resposta. Se a política mudar para proibir a rota, o resultado será
`blocked_by_robots` e a página anual não será acessada.

O piloto FINEP é deliberadamente retornado como `blocked_by_robots`, sem abrir
conexão: a observação de 13/08/2026 registrou `Disallow: /` em seu
`robots.txt`. Ele só poderá evoluir com API/feed oficial documentado ou
autorização expressa. Enquanto isso, uma semente `manual` com URLs obtidas
legitimamente pelo usuário é a alternativa segura.

Toda prévia informa contagem de candidatos, itens filtrados, cobertura de
documentos e itens bloqueados. Para medir precisão e falsos positivos, o arquivo
passado a `--reviews` deve conter vereditos humanos para URLs mostradas na própria
prévia:

```json
{
  "reviews": [
    { "url": "https://fonte.exemplo/edital", "verdict": "relevant" },
    { "url": "https://fonte.exemplo/resultado", "verdict": "false_positive" }
  ]
}
```

Sem revisão, `candidatePrecision` é `null` e a saída informa quantos candidatos
ainda aguardam revisão; isso impede promover o piloto com uma precisão inferida.
Os contratos usam fixtures locais, inclusive uma seleção genérica de mestrado e
doutorado, sem depender de universidade ou rede real.

## Perfis e cache seletivo

Para targeting de sementes, o mesmo perfil tambem pode declarar termos
obrigatorios (`--term`), desejaveis (`--optional-term`) e de exclusao
(`--exclude-term`), instituicoes, tipo de oportunidade, area, publico,
localidade, situacao do prazo e tipo de documento. `--synonym termo=variacao`
registra uma equivalencia explicita; comparacoes tambem ignoram caixa, acentos e
espacos. `target preview <perfil> --seed <semente>` e
`sync --dry-run --profile <perfil> --seed <semente>` mostram somente candidatos
leves, com URL, prazo, evidencia e acao proposta. Nenhum detalhe ou PDF e
baixado nessa etapa.

Um candidato `matched` recebe proposta `download` apenas quando ha exatamente
um documento associado; `uncertain` recebe `manual_review`; `rejected` e itens
sem documento recebem `do_not_download`. A deduplicacao usa URL canonica e,
quando um adaptador fornecer, hash de conteudo - nunca somente o titulo.

Perfis são consultas nomeadas persistidas no SQLite. Eles combinam UF,
escolaridade, termos e as regras de targeting acima. Para o catálogo PCI, os
critérios disponíveis na descoberta são UF, escolaridade e termos presentes no conteúdo descritivo do concurso
(título, resumo e cargos) ou no órgão, sem misturar esses dois contextos. Cada
termo/frase precisa estar inteiro em um campo; termos distintos podem estar em
campos descritivos diferentes. `sync --profile <nome>` sempre salva todos os
metadados válidos do MCP, mas captura notícias e documentos apenas para itens
compatíveis com o perfil. O resultado informa quantos itens foram elegíveis e
quantos foram poupados do cache. `--profile` não pode ser combinado com
`--metadata-only`.

```sh
npm run cli -- profile list --json
npm run cli -- profile show "TI SP/MG superior"
npm run cli -- profile delete "TI SP/MG superior"
```

O cache bruto (`data/raw/`) tem retenção recomendada de 30 dias. `cache prune`
é uma prévia sem alterações; use `--apply` somente depois de conferir os
caminhos e bytes retornados. PDFs arquivados e o banco SQLite não são apagados
por esse comando.

## API de aplicação local

A interface desktop/web local deve consumir a fachada `ExamFinderApplication`,
em vez de abrir o SQLite ou instanciar repositórios. Ela aplica as migrações ao
iniciar e expõe DTOs para catálogo, perfis, sincronização, documentos, tags e
cache.

```ts
import { createExamFinderApplication, loadConfig } from './src/index.js';

const application = createExamFinderApplication(loadConfig());
try {
  const notices = application.listNotices({ open: true, uf: 'SP' });
  const profile = application.saveProfile('TI SP', { terms: ['analista'], ufs: ['SP'] });
  await application.sync({ profileName: profile.name });
} finally {
  application.close();
}
```

Os métodos da fachada não aceitam conexão, SQL ou repositórios como argumento.
O comando `db migrate` continua disponível apenas para manutenção explícita.

## Interface local

Inicie a interface web local com:

```sh
npm run gui
```

Ela escuta somente em `http://127.0.0.1:4317` e oferece tabela com busca e
filtros, painel de detalhe com artigo/tags/arquivos/links, sincronização,
repetição de downloads e abertura da pasta de um edital local. Operações em
andamento exibem progresso e resultados ou falhas legíveis na própria tela.

O botão **Editor de sementes** cria configurações `seed/v1` guiadas para página
de listagem, API, RSS/Atom ou sitemap. Ele valida URL, allowlist, limites,
seletores e regras antes de salvar. **Testar sem salvar** executa uma prévia pelo
mesmo transporte seguro das sementes: consulta `robots.txt` atual, fixa DNS em
IP público, limita redirecionamentos/corpo/tempo e nunca baixa documentos nem
persiste a configuração.

O editor mostra candidatos leves e URLs de documentos associadas, diagnósticos
para `robots.txt`, seletor CSS, allowlist, redirecionamento e baixa confiança.
Cada alteração salva uma versão imutável; o painel de histórico restaura uma
versão anterior criando uma nova versão de rollback. A seção de automação exige
selecionar um perfil e marcar a confirmação explícita. A **Execução autorizada**
persiste descoberta, targeting e resultado por semente, e só baixa o candidato
`matched` com documento único e todas as aprovações válidas. Qualquer edição ou
rollback que criar nova versão revoga as autorizações daquela semente, exigindo
nova confirmação antes da próxima execução.

### Verificação automática da interface

A GUI possui testes de navegador e regressão visual com Playwright. Na primeira
execução de uma máquina, instale o Chromium controlado pela versão fixada no
lockfile e rode a suíte:

```sh
npm run test:visual:install
npm run test:visual
```

A suíte usa bancos SQLite temporários, não acessa fontes externas e valida o
dashboard, filtros, detalhe e editor de sementes em `1440×900` e `390×844`.
Também verifica erros de navegador, falhas de transporte, overflow horizontal,
diagnósticos, histórico, rollback e autorização. Diferenças produzem relatório,
imagem e trace em `output/playwright/`. Consulte
[`docs/validacao-visual-playwright.md`](docs/validacao-visual-playwright.md) antes
de atualizar uma imagem de referência.

## Consulta

```sh
npm run cli -- list --open --uf SP
npm run cli -- list --json
npm run cli -- list --search "analista sistemas" --tag area-ti --has-pdf
npm run cli -- list --education Superior --deadline-before 2026-08-31
npm run cli -- show <id-local-do-concurso>
npm run cli -- show <id-local-do-concurso> --json
```

`list` ordena por prazo de encerramento crescente e mantém prazos desconhecidos no fim. `show` inclui cargos, documentos e falhas de captura.

`list --search` usa FTS5 para título, órgão, cargos, snapshots de artigo e texto
extraído de PDF. Todos os filtros são combinados com **E**: `--tag` pode ser
repetido e exige todas as tags informadas. `--has-pdf` exige PDF local baixado;
`--deadline-after` e `--deadline-before` são inclusivos. A ordenação padrão é
`registration-end`; `--sort relevance` só pode ser usada junto a `--search`.

## Importação manual de edital

Quando um edital só estiver disponível atrás da proteção do PCI, baixe-o legitimamente no navegador e importe o arquivo local de forma explícita:

```sh
npm run cli -- import-pdf <id-local-do-concurso> ./edital.pdf --label "Edital de abertura" --kind edital
```

O comando aceita apenas arquivos PDF regulares, valida a assinatura, calcula SHA-256 durante a cópia e guarda a proveniência como `manual`; o caminho local não é tratado como URL remota.

Downloads automáticos de documentos nunca seguem para `pciconcursos.com.br` ou seus subdomínios, inclusive após redirecionamentos. A proteção SSRF rejeita endereços IPv4 e IPv6 não públicos, tanto em literais de URL quanto na resolução DNS. A inspeção de uma página oficial externa também é limitada por streaming e tamanho, antes do parsing.

```sh
npm run cli -- config
```

## Scripts

- `npm run build`: gera `dist/`.
- `npm run typecheck`: verifica tipos sem gerar arquivos.
- `npm run lint`: verifica o código-fonte e os testes.
- `npm run format`: verifica a formatação.
- `npm run test`: executa os testes.
- `npm run test:visual:install`: instala o Chromium compatível com o Playwright.
- `npm run test:visual`: verifica os fluxos e as imagens de referência da GUI.
- `npm run test:visual:headed`: repete a suíte mostrando o navegador.
- `npm run test:visual:report`: abre o último relatório HTML.
- `npm run test:release`: executa a matriz local completa, inclusive a GUI.
- `npm run cli -- --help`: executa a CLI em TypeScript.

Os dados de execução ficarão em `data/`, que é ignorado pelo Git. Consulte `docs/spike-captura.md` para as limitações conhecidas da fonte PCI.

## Verificação opcional do MCP PCI

Os testes padrão não fazem chamadas de rede. Para confirmar manualmente o contrato MCP público, execute:

```sh
# Bash
RUN_PCI_NETWORK_TEST=1 npm run test -- tests/pci-network.opt-in.test.ts
```

No PowerShell:

```powershell
$env:RUN_PCI_NETWORK_TEST='1'; npm run test -- tests/pci-network.opt-in.test.ts
```

Consulte também o [guia de operação do MVP](docs/operacao-mvp.md), com backup,
limpeza do cache, captura manual, limites e solução de problemas, e o
[checklist de validação](docs/validacao-mvp.md), que relaciona os critérios de
aceite às evidências de teste e à amostra real controlada.
