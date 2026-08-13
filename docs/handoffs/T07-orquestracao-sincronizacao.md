# Handoff — T07 concluída

## Entregáveis

- `sync --source pci` conecta o cliente MCP, importa a descoberta, captura as notícias permitidas, resolve documentos e grava uma linha em `sync_runs` desde o início até o término.
- `sync --metadata-only` preserva descoberta e payload bruto, sem requisitar notícias nem documentos.
- Cada resposta MCP é arquivada atomicamente por hash em `data/raw/sync/pci/<sha256>.json`, e o caminho fica associado à execução de sincronização.
- Contadores de descobertos, salvos, downloads e falhas são persistidos com `started_at`, `finished_at`, status (`succeeded`, `partial` ou `failed`) e resumo limitado de erros. Qualquer falha de item/documento ou cancelamento torna a execução `partial`.
- A captura usa no máximo duas unidades de trabalho concorrentes; erros de uma notícia não interrompem as demais.
- `Ctrl+C` interrompe o agendamento de novos itens, aguarda o trabalho em curso e fecha a execução como `partial` antes de encerrar a CLI.
- `retry-documents` seleciona somente documentos `remote` em estado `failed` e com URL de origem. Registros `pending_manual` e `rejected` não são tentados automaticamente; uma repetição bem-sucedida atualiza o mesmo registro.
- A documentação da CLI foi atualizada com os comandos e seus limites.

## Testes de aceite

O teste integrado usa `PciMcpClient` e `PciArticleHttpClient` com transportes falsos. Ele confirma que:

- a primeira sincronização persiste três concursos, snapshots, documentos, payload bruto e uma execução bem-sucedida;
- a segunda sincronização não duplica esses registros;
- falha de uma notícia resulta em execução `partial` sem impedir as outras;
- `--metadata-only` não faz chamada HTTP de artigo;
- cancelamento anterior ao processamento fecha `sync_runs` como `partial`;
- a repetição ignora itens manuais e rejeitados, atualizando apenas o documento remoto falho.
- uma falha de documento torna a execução parcial e a recuperação posterior preserva o ID do registro, remove sua elegibilidade de retry e incrementa o contador de downloads.
- o instante usado para calcular inscrições é congelado no começo do lote, mesmo se a execução cruzar meia-noite.

## Validação executada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 57 testes aprovados; 1 teste de rede opt-in ignorado
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm run cli -- db migrate`
- `npm audit --audit-level=high` — 0 vulnerabilidades

## Pendência já registrada para T09

`docs/pending/T09-dns-rebinding.md` registra o endurecimento recomendado pelo Sol: fixar a conexão HTTP no mesmo IP validado para eliminar a janela de DNS rebinding. Não bloqueia a T07.

## Próxima tarefa

T08 — consulta e filtro do MVP.
