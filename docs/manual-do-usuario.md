# Manual do usuário — Civil Service Exam Finder

Este manual foi escrito para quem já abriu um terminal algumas vezes, mas prefere usar uma interface visual e receber instruções completas quando o terminal for necessário.

O aplicativo mantém um catálogo local de concursos e outros editais. Ele pode consultar o PCI Concursos, guardar metadados e documentos permitidos, pesquisar o conteúdo coletado e acompanhar páginas adicionais escolhidas por você — as **sementes**.

> Versão coberta: `0.1.0`, incluindo a interface local, perfis de interesse, sementes, sincronização autorizada e o executável Windows da T25. Este manual apresenta tanto a abertura pelo executável quanto pelo código-fonte.

## Começo rápido

Na maioria dos dias, o percurso é este:

1. Abra o aplicativo.
2. Clique em **Sincronizar** para atualizar o catálogo vindo do PCI Concursos.
3. Marque **Inscrições abertas** e, se quiser, escolha uma UF ou escreva uma busca.
4. Clique em **Aplicar filtros**.
5. Abra um resultado, confira o prazo e visite a página oficial antes de se inscrever.

As sementes são um segundo caminho: servem para acompanhar fontes específicas, como páginas de fomento, pós-graduação, bolsas ou outras instituições. Elas exigem configuração e uma autorização explícita antes da captura real.

## O rumo usual recomendado

A interface deve ser o ponto de partida. O terminal fica reservado a operações que ainda não têm formulário próprio, como criar um perfil de interesse ou importar um PDF baixado manualmente.

```mermaid
flowchart TD
    A["Abrir o aplicativo"] --> B["Sincronizar o PCI Concursos"]
    B --> C["Filtrar inscrições abertas, UF e palavras"]
    C --> D["Abrir um resultado"]
    D --> E["Confirmar prazo e regras na fonte oficial"]
    E --> F{"O documento está local?"}
    F -- "Sim" --> G["Abrir a pasta do edital"]
    F -- "Não" --> H["Usar a página oficial ou fazer importação manual permitida"]

    A --> I{"Quer acompanhar outra fonte?"}
    I -- "Sim" --> J["Criar um perfil de interesse"]
    J --> K["Cadastrar e testar uma semente"]
    K --> L["Revisar a prévia"]
    L --> M["Salvar e autorizar para o perfil"]
    M --> N["Sincronizar sementes autorizadas"]
    N --> C
```

Essa ordem foi escolhida por três motivos:

- **Primeiro encontrar, depois configurar:** a busca rápida resolve a consulta cotidiana sem exigir que você aprenda todos os recursos.
- **Prévia antes de captura:** uma semente pode ser testada sem salvar dados nem baixar documentos.
- **Autorização separada:** salvar uma fonte não autoriza automaticamente downloads. Você decide qual perfil pode usá-la.

### Frequência sugerida

| Quando                          | O que fazer                                                         |
| ------------------------------- | ------------------------------------------------------------------- |
| Ao consultar oportunidades      | Filtrar o catálogo e confirmar os dados na fonte oficial            |
| Uma ou duas vezes por semana    | Sincronizar o PCI e as sementes autorizadas                         |
| Quando seus interesses mudarem  | Criar ou atualizar um perfil                                        |
| Quando descobrir uma fonte útil | Cadastrar, testar, salvar e autorizar uma semente                   |
| Antes de mudanças importantes   | Fazer uma cópia de segurança dos dados                              |
| Somente quando houver erro      | Tentar novamente downloads que falharam e consultar os diagnósticos |

## 1. Como abrir e fechar o aplicativo

### Pelo executável Windows

Quando receber a versão portátil, abra o arquivo com nome semelhante a:

```text
CivilServiceExamFinder-0.1.0-win-x64.exe
```

O aplicativo abre sua própria janela. Não é necessário instalar Node.js nem manter um terminal aberto. Para encerrar, feche a janela normalmente.

O executável guarda os dados de uso em:

```text
%LOCALAPPDATA%\CivilServiceExamFinder
```

Você pode colar esse caminho na barra de endereços do Explorador de Arquivos. Não apague ou altere os arquivos dessa pasta enquanto o aplicativo estiver aberto.

### Pelo código-fonte

Use este caminho apenas se ainda não tiver o executável ou estiver colaborando no desenvolvimento.

Pré-requisitos:

- Node.js 22 ou superior;
- o projeto já baixado no computador;
- PowerShell ou outro terminal aberto na pasta do projeto.

Na primeira utilização, instale as dependências:

```powershell
npm install
```

Nas utilizações seguintes, inicie a interface:

```powershell
npm run gui
```

Deixe o terminal aberto enquanto usa o aplicativo. Se o navegador não abrir automaticamente, visite:

```text
http://127.0.0.1:4317
```

Para encerrar, volte ao terminal e pressione `Ctrl+C`.

> Não execute o programa como administrador. Ele foi projetado para trabalhar com os arquivos do usuário atual.

## 2. Primeira sincronização

Na tela principal, clique em **Sincronizar**. Essa ação consulta o PCI Concursos, atualiza o catálogo local e tenta obter somente documentos permitidos pelas regras de acesso do aplicativo.

Durante a sincronização:

- o aplicativo pode demorar alguns minutos;
- resultados já conhecidos são atualizados, não duplicados;
- dados obtidos antes de um erro são preservados;
- um resultado `partial` significa que parte do trabalho terminou e parte precisa de atenção; não significa perda total.

O PCI funciona como um **radar**. A notícia pode apontar para a página oficial da instituição, que continua sendo a referência para inscrição, datas, retificações e documentos.

### O botão “Tentar novamente”

Use **Tentar novamente** quando um download remoto aparecer como `failed`. O botão repete falhas transitórias, como uma indisponibilidade momentânea.

Ele não força downloads `rejected` e não substitui ações `pending_manual`. Essas situações são diferentes e estão explicadas adiante.

## 3. Encontrar editais no catálogo

Os filtros da tela principal são independentes. Você pode combinar vários deles:

- **Busca:** procura palavras no título, órgão, cargo e conteúdo indexado.
- **UF:** restringe os resultados a um estado.
- **Inscrições abertas:** mostra apenas oportunidades cujo período inclui a data atual.
- **Com PDF local:** mostra somente itens que já têm um documento guardado no computador.

Depois de preencher os campos, clique em **Aplicar filtros**.

### Um exemplo prático

Para procurar concursos de tecnologia no Rio de Janeiro:

1. Escreva `tecnologia` ou `analista de sistemas` em **Busca**.
2. Escolha `RJ` em **UF**.
3. Marque **Inscrições abertas**.
4. Clique em **Aplicar filtros**.

Se a pesquisa estiver vazia, simplifique-a: remova a UF ou experimente um termo menor, como `sistemas`.

### Abrir e conferir um resultado

Ao selecionar um edital, o painel de detalhes pode oferecer:

- **Abrir origem:** abre a notícia onde o item foi encontrado;
- **Site oficial:** abre a fonte oficial identificada;
- **Abrir pasta do edital:** abre a pasta do documento já guardado;
- tags, arquivos associados e informações extraídas do artigo.

Antes de tomar qualquer decisão, confira na fonte oficial:

1. a data final de inscrição;
2. eventuais retificações;
3. taxa, isenção e forma de inscrição;
4. requisitos do cargo, curso, bolsa ou projeto;
5. se o documento é realmente o edital principal, um anexo ou uma retificação.

O catálogo ajuda a encontrar e organizar oportunidades, mas não substitui o documento oficial.

## 4. Entender os estados exibidos

### Situação das inscrições

| Estado     | Significado                                                                           |
| ---------- | ------------------------------------------------------------------------------------- |
| `open`     | A data atual está dentro do período de inscrição, incluindo o primeiro e o último dia |
| `upcoming` | As inscrições ainda não começaram                                                     |
| `closed`   | O prazo informado já terminou                                                         |
| `unknown`  | Não foi possível determinar o período com segurança                                   |

Datas são interpretadas no fuso de São Paulo. Um item `unknown` merece consulta manual; ele não deve ser tratado automaticamente como aberto ou fechado.

### Situação de um documento

| Estado           | O que significa                                                     | O que fazer                                                               |
| ---------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `downloaded`     | O arquivo foi validado e está guardado localmente                   | Use **Abrir pasta do edital**                                             |
| `discovered`     | O endereço foi encontrado, mas o processamento ainda não terminou   | Aguarde a sincronização ou consulte novamente                             |
| `failed`         | Houve uma falha transitória                                         | Use **Tentar novamente**                                                  |
| `pending_manual` | O aplicativo não pode fazer a captura automática                    | Visite a fonte oficial e, se permitido, baixe e importe o PDF manualmente |
| `rejected`       | O arquivo ou acesso foi recusado por regra de segurança ou política | Não tente forçar; procure um canal oficial alternativo                    |

## 5. Perfis de interesse

Um **filtro rápido** muda apenas a lista que está na tela. Um **perfil** é uma regra nomeada e reutilizável, usada para decidir quais candidatos de uma semente interessam a você.

Exemplos de perfis:

- concursos de nível superior no RJ;
- oportunidades de fomento em cultura;
- mestrado ou bolsa em ciência de dados;
- editais de uma universidade específica.

No momento, o perfil é criado pelo terminal. Abra o terminal na pasta do projeto e use um comando como:

```powershell
npm run cli -- profile save "Concursos de TI no RJ" --uf RJ --education Superior --term tecnologia --deadline-status open
```

Um perfil voltado a pós-graduação e bolsas pode ser criado assim:

```powershell
npm run cli -- profile save "Pós e bolsas em dados" --term dados --optional-term mestrado --optional-term bolsa --opportunity-type mestrado --opportunity-type bolsa --exclude-term encerrado
```

Regras importantes:

- opções como `--uf`, `--term` e `--opportunity-type` podem ser repetidas;
- todos os `--term` são obrigatórios;
- quando houver vários `--optional-term`, pelo menos um deles precisa aparecer;
- qualquer `--exclude-term` encontrado elimina o candidato;
- valores de `--opportunity-type` são `concurso`, `fomento`, `mestrado`, `doutorado` ou `bolsa`;
- valores de `--deadline-status` são `open`, `upcoming`, `closed` ou `unknown`.

Para conferir os perfis existentes:

```powershell
npm run cli -- profile list
```

Para ver os detalhes de um perfil:

```powershell
npm run cli -- profile show "Pós e bolsas em dados"
```

Se o editor de sementes disser **Crie um perfil primeiro**, crie-o com um dos comandos acima e reabra ou atualize a interface.

## 6. Sementes: acompanhar fontes escolhidas por você

Uma **semente** descreve onde e como procurar oportunidades em uma página específica. Ela não é uma autorização genérica para varrer um site inteiro.

Exemplos de fontes adequadas:

- uma página de chamadas abertas da FAPERJ;
- um feed RSS de uma universidade;
- uma API pública de editais;
- uma página de seleção de mestrado;
- um sitemap limitado à área de chamadas ou concursos.

### A sequência de segurança

Há quatro passos separados:

```text
Testar → Salvar → Autorizar para um perfil → Sincronizar
```

- **Testar** produz uma prévia; não baixa documentos e não grava candidatos.
- **Salvar** registra a definição da fonte.
- **Autorizar** liga uma versão exata da semente a um perfil de interesse.
- **Sincronizar** faz a captura real apenas para candidatos aprovados pelo perfil.

Essa separação é intencional. Uma alteração na semente ou a restauração de uma versão antiga revoga a autorização anterior. Faça uma nova prévia e autorize novamente.

### Escolher o tipo de fonte

Prefira, nesta ordem, o formato mais estruturado oferecido oficialmente:

1. **API JSON**, quando a instituição publica uma API aberta;
2. **RSS/Atom**, quando existe um feed de notícias ou chamadas;
3. **Sitemap XML**, quando ele cobre a seção desejada;
4. **Página de listagem**, quando é necessário selecionar elementos do HTML.

Uma fonte estruturada costuma quebrar menos quando o visual do site muda.

### Cadastrar pelo editor visual

Clique em **Editor de sementes** e preencha:

1. **Identificador:** um nome técnico curto, sem depender do título da página, por exemplo `faperj-chamadas`.
2. **Nome:** uma descrição fácil de reconhecer, como `Chamadas abertas da FAPERJ`.
3. **Tipo:** página de listagem, API JSON, RSS/Atom ou Sitemap XML.
4. **Endpoint:** o endereço exato da página, feed ou API.
5. **Hosts permitidos:** os domínios que a semente pode acessar, sem `https://` e sem caminhos. Exemplo: `www.faperj.br`.
6. **Intervalo mínimo:** tempo de espera entre acessos ao mesmo host.
7. **Concorrência:** quantidade de solicitações simultâneas.
8. **Limite de resposta:** tamanho máximo aceito para uma resposta.

Para uma primeira tentativa, use valores conservadores:

- concorrência `1`;
- intervalo mínimo de pelo menos `1000` ms;
- máximo de `1` página;
- profundidade `0`;
- somente o host estritamente necessário.

O aplicativo ainda consulta `robots.txt` e aplica seus próprios limites. Esses valores não substituem a política do site.

### Página de listagem e seletores CSS

Uma página de listagem precisa de seletores CSS para indicar onde estão os dados. Pense neles como “endereços” de partes da página.

Se cada oportunidade estiver em um elemento como:

```html
<article class="edital">
  <a class="titulo" href="/chamada/123">Chamada 123</a>
  <time>30/09/2026</time>
</article>
```

seletores possíveis seriam:

```text
Item: article.edital
Título: .titulo
Detalhe: .titulo
Data: time
```

Sites diferentes usam estruturas diferentes. Se a prévia não encontrar itens, abra a página no navegador, use `F12` para inspecionar um resultado e ajuste os seletores. Comece pelo seletor do item; título, link e data são procurados dentro dele.

Termos de inclusão e exclusão no formulário são separados por vírgula. Use-os para reduzir ruído, mas deixe a decisão principal com o perfil.

### Validar e testar sem salvar

Depois de preencher o formulário:

1. Clique em **Validar** para verificar o formato da configuração.
2. Clique em **Testar sem salvar**.
3. Leia a prévia: candidatos encontrados, links de documentos, itens ignorados e diagnósticos.
4. Confirme se os resultados pertencem à seção pretendida e se os endereços oficiais estão corretos.

Uma prévia com muitos itens irrelevantes indica que o endpoint, os seletores ou os termos precisam ser restringidos. Uma prévia vazia pode significar seletor incorreto, bloqueio por `robots.txt`, página dependente de JavaScript ou simplesmente ausência de oportunidades naquele momento.

### Salvar, autorizar e sincronizar

Quando a prévia estiver correta:

1. Clique em **Salvar semente**.
2. Selecione a semente salva.
3. Escolha o perfil que representa o seu interesse.
4. Marque a confirmação explícita.
5. Clique em **Registrar autorização** e confirme o diálogo.
6. Clique em **Sincronizar sementes autorizadas**.

O aplicativo só baixa um documento quando o candidato corresponde ao perfil, o documento é único e todas as autorizações continuam válidas. A sincronização exibe contagens de itens vistos, aceitos, rejeitados, deduplicados, baixados e pendentes.

### Estados de uma semente

| Estado              | Significado                                                     |
| ------------------- | --------------------------------------------------------------- |
| `active`            | Pode participar de uma sincronização autorizada                 |
| `paused`            | Foi pausada e será ignorada                                     |
| `blocked_by_robots` | A política publicada pelo site não permite o acesso configurado |
| `invalid`           | A definição precisa ser corrigida                               |

Não existe opção de “forçar apesar do robots”. Se uma página estiver bloqueada, procure uma API, feed, repositório oficial, página alternativa permitida ou faça apenas a consulta manual no navegador.

### Histórico e restauração

O editor mantém versões da semente. Use **Ver histórico** para comparar ou restaurar uma definição anterior.

Restaurar não apaga a história: cria uma nova versão baseada na antiga. Como o conteúdo autorizado mudou, faça uma nova prévia e registre outra autorização antes de sincronizar.

## 7. Quando o PDF precisa ser baixado manualmente

Alguns sites não permitem captura automática, exigem navegação humana ou hospedam o documento de uma forma que o aplicativo rejeita. Nesses casos, o estado pode ser `pending_manual`.

Faça o seguinte:

1. Abra a fonte oficial no navegador.
2. Confirme que o download é oferecido legitimamente ao público.
3. Baixe o PDF pelo navegador, sem contornar CAPTCHA, autenticação ou bloqueios.
4. Descubra o identificador do item no catálogo:

```powershell
npm run cli -- list --json
```

5. Importe o arquivo, substituindo os valores do exemplo:

```powershell
npm run cli -- import-pdf "ID-DO-EDITAL" "C:\Users\Seu Nome\Downloads\edital.pdf" --label "Edital oficial" --kind edital
```

Use aspas ao redor de caminhos ou nomes que contenham espaços. Depois, atualize a interface e confira os arquivos no painel de detalhes.

Os tipos aceitos em `--kind` são `edital`, `retificacao`, `anexo` e `unknown`.

## 8. Terminal sem medo

Estas regras evitam a maioria dos problemas:

- abra o terminal na pasta do projeto antes de usar `npm run cli -- ...`;
- copie o comando inteiro e altere somente os valores indicados;
- coloque nomes e caminhos com espaços entre aspas;
- a seta para cima recupera o último comando;
- `Ctrl+C` encerra um servidor local sem apagar os dados;
- `--help` mostra as opções de qualquer grupo.

Exemplos:

```powershell
npm run cli -- --help
npm run cli -- profile --help
npm run cli -- seed --help
npm run cli -- list --help
```

O terminal pode mostrar uma mensagem técnica extensa. Leia primeiro a última linha e procure palavras como `blocked_by_robots`, `timeout`, `failed`, `rejected` ou `invalid`.

## 9. Cópia de segurança e espaço em disco

### Fazer backup

Feche completamente o aplicativo e qualquer terminal que esteja executando a interface ou a CLI. Depois, copie a pasta de dados inteira para outro local.

- Executável Windows: `%LOCALAPPDATA%\CivilServiceExamFinder`
- Execução pelo código-fonte, na configuração padrão: a pasta `data` dentro do projeto

Copie a pasta inteira, não apenas o arquivo `.sqlite`. O banco pode usar arquivos auxiliares durante uma operação.

### Limpar cache antigo

Para visualizar o que seria removido do cache bruto com mais de 30 dias:

```powershell
npm run cli -- cache prune --older-than 30
```

Se a prévia estiver correta, aplique a limpeza:

```powershell
npm run cli -- cache prune --older-than 30 --apply
```

Essa operação limpa o cache de respostas brutas; não deve apagar os PDFs catalogados nem o banco de dados. Ainda assim, faça backup antes de uma manutenção importante.

## 10. Recursos opcionais e avançados

O aplicativo também oferece ferramentas de terminal para:

- extrair texto de PDFs;
- executar OCR em documentos digitalizados;
- recalcular tags;
- importar uma edição do Diário Oficial da União;
- consultar métricas e diagnósticos;
- testar adaptadores piloto.

Veja os comandos disponíveis com:

```powershell
npm run cli -- --help
```

OCR requer programas externos compatíveis, como Poppler e Tesseract com o idioma português instalado. Ele só é necessário para PDFs compostos por imagens; não instale esses componentes se a extração de texto normal já funcionar.

## 11. Problemas comuns

| Situação                                 | Verificação recomendada                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------ |
| A interface não abre pelo código-fonte   | Confirme Node.js 22+, execute `npm install` e depois `npm run gui`                         |
| O endereço `127.0.0.1:4317` não responde | Verifique se o terminal continua aberto e se não há erro no processo                       |
| A lista está vazia                       | Clique em **Sincronizar**, remova alguns filtros e tente uma palavra mais simples          |
| “Abrir pasta do edital” falha            | O item ainda não tem arquivo local; confira o estado do documento                          |
| O download está `failed`                 | Use **Tentar novamente**                                                                   |
| O download está `pending_manual`         | Baixe legitimamente na fonte oficial e use `import-pdf`                                    |
| O download está `rejected`               | Não force; confira o motivo e procure outra fonte oficial                                  |
| A semente não encontra itens             | Revise endpoint e seletores, reduza a configuração e teste novamente                       |
| A semente está `blocked_by_robots`       | Use API, feed ou outra página permitida; não há liberação forçada                          |
| A autorização sumiu depois de uma edição | Isso é esperado; teste a nova versão e autorize-a novamente                                |
| O perfil não aparece no editor           | Crie-o pela CLI e reabra ou atualize a interface                                           |
| A sincronização terminou como `partial`  | Os dados concluídos foram preservados; leia os erros e tente novamente apenas o necessário |

Para uma verificação técnica mais detalhada, consulte [Operação do MVP](./operacao-mvp.md). Para validar uma versão antes de distribuí-la, consulte [Validação do MVP](./validacao-mvp.md) e [Validação visual com Playwright](./validacao-visual-playwright.md).

## 12. Limites que protegem você e as fontes

O aplicativo não deve:

- ignorar `robots.txt`;
- contornar CAPTCHA, login, paywall ou bloqueio de acesso;
- fingir ser um navegador humano para obter conteúdo proibido;
- seguir redirecionamentos para hosts não autorizados;
- baixar arquivos sem validar endereço, tipo, tamanho e assinatura;
- tratar a cópia local como substituta da publicação oficial.

Esses limites não são falhas do programa. Eles evitam coleta indevida e reduzem o risco de guardar arquivos maliciosos ou provenientes de um endereço inesperado.

## Checklist de uso

Antes de encerrar uma consulta, confirme:

- [ ] Sincronizei as fontes que realmente preciso consultar.
- [ ] Filtrei por inscrições abertas quando essa era a intenção.
- [ ] Abri a página oficial do resultado escolhido.
- [ ] Conferi prazo, retificações e requisitos no documento oficial.
- [ ] Não tentei contornar um bloqueio de acesso.
- [ ] Fiz backup antes de uma manutenção importante.

## Nota editorial para o fechamento da T25

Quando o empacotamento Windows for aceito, este manual precisa de uma última conferência curta:

1. validar o nome final do arquivo distribuído;
2. confirmar em uma máquina limpa que o executável dispensa Node.js;
3. confirmar o diretório de dados `%LOCALAPPDATA%\CivilServiceExamFinder`;
4. registrar o procedimento definitivo de atualização e remoção;
5. remover do início do manual o aviso de que T25 está em andamento.
