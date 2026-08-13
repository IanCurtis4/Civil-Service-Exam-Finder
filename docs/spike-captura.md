# T00 — Spike de captura e decisão do resolvedor

**Data da coleta:** 11/08/2026 (America/Sao_Paulo)  
**Escopo:** somente as APIs e páginas públicas; nenhum endpoint de PDF do PCI nem o endpoint de liberação de links foi chamado.

## Resultado

O MCP público é uma fonte viável de descoberta estruturada. O HTML de notícias é público e traz links para órgão/banca, porém os documentos hospedados pelo PCI são expostos como cards protegidos por Turnstile. A estratégia do MVP deve, portanto, usar o PCI para descoberta e somente baixar um documento quando a notícia apontar para uma URL pública externa, direta ou encontrada em uma única página externa claramente relacionada.

Na amostra, não houve documento externo diretamente verificável: todos os 20 artigos tinham cards de PDF do PCI protegidos. Alguns portais externos continham PDFs genéricos (cartilhas, relatórios e documentos antigos); eles não têm associação suficiente com o concurso e foram corretamente descartados como candidatos.

## Reprodução do MCP

Endpoint: `https://mcp.pciconcursos.com.br/mcp`.

1. Enviar `initialize` com `MCP-Protocol-Version: 2025-03-26`, `clientInfo` identificável e `capabilities: {}`.
2. O servidor negociou `protocolVersion: 2025-06-18`, identificou-se como `Concursos Públicos Brasil` `1.0.0` e informou suporte a `tools`.
3. Enviar a notificação `notifications/initialized` e então `tools/list` usando a versão negociada.
4. A lista continha `listar_concursos`, `pesquisar_concursos`, `buscar_por_cargo`, `buscar_por_cidade` e `buscar_apostilas`.
5. Chamar `tools/call` com `name: "listar_concursos"` e `arguments: {}`. O resultado vem em `result.content[0].text` como uma string JSON, não como objeto JSON-RPC aninhado.

Na execução, o payload informou `meta.total: 411` e `meta.data_atual: "2026-08-11"`. A fixture sanitizada de três casos está em `tests/fixtures/mcp/listar-concursos.sample.json`:

- inscrição aberta;
- inscrição futura com `datas.aberto: true`;
- inscrição encerrada.

O segundo caso é intencional: confirma que o booleano de origem não pode substituir o cálculo local de estado por intervalo de datas.

## Inspeção de notícias

A amostra foi determinística e não aleatória. Para o lote com 411 itens, o script usou exatamente os índices `i(k) = 21 × k` para `0 ≤ k ≤ 18` e `i(19) = 400`; portanto, o vetor completo foi `[0, 21, 42, 63, 84, 105, 126, 147, 168, 189, 210, 231, 252, 273, 294, 315, 336, 357, 378, 400]`. A seleção percorre o lote em intervalos de 21 e inclui um item próximo ao fim.

Todas as 20 URLs de notícia responderam com HTML público. Foram inspecionadas somente a página de notícia e as URLs externas de órgão/banca abaixo, sem seguir links de PDF do PCI:

- `293429`: notícia `https://www.pciconcursos.com.br/noticias/dataprev-abre-concurso-publico-com-vagas-de-nivel-superior-em-diversas-cidades-do-brasil`; externos `https://www.gov.br/dataprev/pt-br`, `https://conhecimento.fgv.br/concursos/dataprev26`.
- `294299`: notícia `https://www.pciconcursos.com.br/noticias/funcamp-sp-abre-vagas-para-nutricionista-clinica-e-auxiliar-de-farmacia-no-hc-e-hes`; externo `https://www.funcamp.unicamp.br/`.
- `293917`: notícia `https://www.pciconcursos.com.br/noticias/prefeitura-de-bebedouro-e-bebedouroprev-sp-lancam-editais-para-concurso-e-processo-seletivo`; externos `https://www.bebedouro.sp.gov.br/`, `https://www.bebedouroprev.sp.gov.br/`, `https://www.ibamsp-concursos.org.br/`.
- `293838`: notícia `https://www.pciconcursos.com.br/noticias/prefeitura-de-paulinia-sp-retifica-edital-de-processo-seletivo-com-salarios-de-ate-7350`; externos `https://www.paulinia.sp.gov.br/`, `https://www.avalia.org.br/`.
- `294067`: notícia `https://www.pciconcursos.com.br/noticias/prefeitura-de-casimiro-de-abreu-rj-abre-concurso-para-procurador-municipal`; externos `https://www.casimirodeabreu.rj.gov.br/`, `https://www.ibam-concursos.org.br/`.
- `293296`: notícia `https://www.pciconcursos.com.br/noticias/camara-de-itacarambi-mg-abre-concurso-publico-para-diversos-cargos`; externos `https://camaraitacarambi.mg.gov.br/`, `https://www.cotec.fadenor.com.br/`.
- `294256`: notícia `https://www.pciconcursos.com.br/noticias/prefeitura-de-alfenas-mg-abre-selecao-para-a-secretaria-de-obras-e-desenvolvimento-urbano`; externo `https://www.alfenas.mg.gov.br/`.
- `292014`: notícia `https://www.pciconcursos.com.br/noticias/prefeitura-de-corrego-fundo-mg-abre-concurso-para-auditor-fiscal-de-tributos-e-tecnico-em-informatica`; externos `https://corregofundo.mg.gov.br/`, `https://www.exameconsultores.com.br/`.
- `292380`: notícia `https://www.pciconcursos.com.br/noticias/prefeitura-de-nova-porteirinha-mg-abre-vagas-para-agentes-de-saude-e-de-endemias`; externos `https://novaporteirinha.mg.gov.br/`, `https://cotec-fadenor.selecao.net.br/`.
- `294212`: notícia `https://www.pciconcursos.com.br/noticias/prefeitura-de-ibiracu-es-abre-processo-seletivo-para-cadastro-de-reserva-em-diversos-cargos`; externo `https://www.ibiracu.es.gov.br/`.
- `294224`: notícia `https://www.pciconcursos.com.br/noticias/prefeitura-de-balsa-nova-pr-abre-processo-seletivo-para-auxiliar-em-farmacia`; externos `https://www.balsanova.pr.gov.br/`, `https://balsanova.oxy.elotech.com.br/protocolo/1/aberturaProcessoExterno`.
- `293873`: notícia `https://www.pciconcursos.com.br/noticias/prefeitura-de-umuarama-pr-abre-concurso-publico-para-agente-da-autoridade-de-transito`; externos `https://www.umuarama.pr.gov.br/concursos`, `https://www.unioeste.br/portal/cogeps/correntes`.
- `294283`: notícia `https://www.pciconcursos.com.br/noticias/prefeitura-de-paraiso-do-sul-rs-abre-vaga-em-processo-seletivo-para-instalador-hidraulico`; externo `https://www.paraisodosul.rs.gov.br/`.
- `294272`: notícia `https://www.pciconcursos.com.br/noticias/hospital-municipal-santo-antonio-de-lebon-regis-sc-abre-processo-seletivo-para-tecnico-em-enfermagem`; externo `https://www.aprendersc.srv.br/`.
- `293960`: notícia `https://www.pciconcursos.com.br/noticias/prefeitura-de-piratuba-sc-abre-processos-seletivos-com-salarios-de-ate-15332`; externos `https://piratuba.sc.gov.br/`, `https://amauc.selecao.net.br/`.
- `293779`: notícia `https://www.pciconcursos.com.br/noticias/camara-de-rio-verde-go-abre-concursos-publicos-com-salarios-de-ate-7241`; externos `https://www.rioverde.go.leg.br/`, `https://www.unirv.edu.br/`.
- `293686`: notícia `https://www.pciconcursos.com.br/noticias/prefeitura-de-primavera-do-leste-mt-abre-selecao-para-agentes-de-saude-e-de-endemias`; externo `https://www.primaveradoleste.mt.gov.br/`.
- `294094`: notícia `https://www.pciconcursos.com.br/noticias/policia-civil-ba-abre-concurso-publico-para-delegado-investigador-e-escrivao`; externos `http://www.saeb.ba.gov.br/`, `http://www.policiacivil.ba.gov.br/`, `http://www.institutoaocp.org.br/`.
- `294148`: notícia `https://www.pciconcursos.com.br/noticias/camara-de-tasso-fragoso-ma-abre-concurso-publico-com-salarios-de-ate-2800`; externos `https://www.cmtassofragoso.ma.gov.br/`, `https://www.icap-to.com.br/`.
- `293087`: notícia `https://www.pciconcursos.com.br/noticias/sead-e-pm-pi-retificam-concurso-publico-para-soldado-e-oficial-capelao`; externos `https://www.pm.pi.gov.br/`, `https://www.concursosfcc.com.br/`.

| ID     | UF       | Concurso                                        | Classificação         | Fonte externa indicada          |
| ------ | -------- | ----------------------------------------------- | --------------------- | ------------------------------- |
| 293429 | nacional | DATAPREV                                        | somente PCI protegido | DATAPREV; FGV                   |
| 294299 | SP       | FUNCAMP                                         | somente PCI protegido | FUNCAMP                         |
| 293917 | SP       | Prefeitura de Bebedouro e BebedouroPrev         | somente PCI protegido | Prefeitura; BebedouroPrev; IBAM |
| 293838 | SP       | Prefeitura de Paulínia                          | somente PCI protegido | Prefeitura; Avalia              |
| 294067 | RJ       | Prefeitura de Casimiro de Abreu                 | somente PCI protegido | Prefeitura; IBAM                |
| 293296 | MG       | Câmara de Itacarambi                            | somente PCI protegido | Câmara; COTEC/FADENOR           |
| 294256 | MG       | Prefeitura de Alfenas                           | somente PCI protegido | Prefeitura                      |
| 292014 | MG       | Prefeitura de Córrego Fundo                     | somente PCI protegido | Prefeitura; Exame Consultores   |
| 292380 | MG       | Prefeitura de Nova Porteirinha                  | somente PCI protegido | Prefeitura; COTEC/FADENOR       |
| 294212 | ES       | Prefeitura de Ibiraçu                           | somente PCI protegido | Prefeitura                      |
| 294224 | PR       | Prefeitura de Balsa Nova                        | somente PCI protegido | Prefeitura; Elotech             |
| 293873 | PR       | Prefeitura de Umuarama                          | somente PCI protegido | Prefeitura; UNIOESTE/COGEPS     |
| 294283 | RS       | Prefeitura de Paraíso do Sul                    | somente PCI protegido | Prefeitura                      |
| 294272 | SC       | Hospital Municipal Santo Antônio de Lebon Régis | somente PCI protegido | Aprender SC                     |
| 293960 | SC       | Prefeitura de Piratuba                          | somente PCI protegido | Prefeitura; AMAUc               |
| 293779 | GO       | Câmara de Rio Verde                             | somente PCI protegido | Câmara; UniRV                   |
| 293686 | MT       | Prefeitura de Primavera do Leste                | somente PCI protegido | Prefeitura                      |
| 294094 | BA       | Polícia Civil da Bahia                          | somente PCI protegido | SAEB; PCBA; Instituto AOCP      |
| 294148 | MA       | Câmara de Tasso Fragoso                         | somente PCI protegido | Câmara; ICAP                    |
| 293087 | PI       | PMPI                                            | somente PCI protegido | PMPI; FCC                       |

As URLs de notícia são determinísticas pelo slug exposto pelo MCP; por exemplo, a primeira é `https://www.pciconcursos.com.br/noticias/dataprev-abre-concurso-publico-com-vagas-de-nivel-superior-em-diversas-cidades-do-brasil`. A coleta deve guardar a URL integral recebida do MCP, e não reconstruí-la.

### Cobertura observada

| Categoria                                     | Quantidade | Cobertura |
| --------------------------------------------- | ---------: | --------: |
| PDF direto em fonte oficial                   |          0 |        0% |
| Página oficial, um salto, com PDF relacionado |          0 |        0% |
| Somente arquivo protegido do PCI              |         20 |      100% |
| Sem link identificável                        |          0 |        0% |

Esse número é uma fotografia da amostra, não uma estimativa da cobertura nacional. As 20 notícias também apontaram para pelo menos uma página de órgão/banca, mas páginas iniciais que contêm um PDF não relacionado não contam como cobertura de edital.

## Evidência da proteção do PCI

Nos 20 artigos, cada documento apareceu como um item `li.pdf` contendo `a.edital-pdf-link`, com `href="javascript:void(0)"` e atributos `data-code`/`data-link`. O JavaScript da página solicita `https://www.pciconcursos.com.br/noticias/link` após obter uma resposta do Cloudflare Turnstile e só então escreve a URL no `href`.

Isso confirma que o URL de documento não está disponível no HTML público e que automação dessa rota seria evasão da proteção. O MVP não deve fazer essa solicitação nem tentar resolver os atributos do card.

## Decisão para T06 — resolvedor do MVP

1. O parser de artigo deve registrar os cards `edital-pdf-link` do PCI como evidência e criar um documento `pending_manual` com código estável `pci_protected_document`; não deve fazer requisição para `/noticias/link`, `/pdf/` ou URL `*.pdf` no host PCI.
2. O parser deve guardar links HTTP(S) externos indicados no corpo do artigo como candidatos a fonte oficial, com rótulo e URL de origem.
3. O resolvedor pode baixar somente:
   - um PDF externo diretamente ligado no artigo, cujo URL ou rótulo indique documento; ou
   - um PDF encontrado na página externa indicada, a no máximo um salto, quando o próprio link/contêiner trouxer evidência de associação ao concurso (`edital`, `retificação`, `anexo` ou identificador/título correspondente).
4. PDFs genéricos de uma página inicial, sem essa evidência, devem permanecer fora do fluxo. A página pode ser registrada como inspecionada, mas não é uma descoberta de edital.
5. Antes do download, T06 ainda deve aplicar allowlist de esquema, bloqueio de IP/host privado, poucos redirecionamentos, limite de bytes, timeout, assinatura `%PDF-`, `Content-Type`, SHA-256 e escrita atômica.

Essa regra privilegia precisão e conformidade. A consequência esperada é haver muitos `pending_manual` no início; isso é preferível a baixar documentos errados ou tentar contornar a proteção do PCI.

## Limitações da spike

- A inspeção de portais externos foi limitada à página diretamente indicada, sem crawling, e não baixou nenhum PDF.
- A amostra é transversal ao lote de uma única execução; deve ser refeita se a estrutura do PCI mudar.
- A descoberta de links de artigo na futura implementação deve usar parser HTML, e não os padrões exploratórios desta investigação.
