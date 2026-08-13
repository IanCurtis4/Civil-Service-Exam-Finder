# Handoff — T03 concluída

## Entregáveis

- Cliente MCP/JSON-RPC `PciMcpClient` com:
  - `initialize`, negociação de versão, `notifications/initialized` e descoberta dinâmica por `tools/list`;
  - chamada de `listar_concursos` somente depois de confirmar a ferramenta;
  - timeout, sessão MCP quando fornecida pelo servidor e erros tipados de rede/HTTP/protocolo/remotos;
  - leitura do JSON serializado em `result.content[].text`.
- Adaptador `PciDiscoveryAdapter` e schemas Zod estritos para lote e registros PCI.
- Mapeamento explícito dos campos PCI para `NoticeUpsertInput`, preservando cada item válido em `raw_json`.
- `ImportPciDiscoveryService`, que cria/atualiza a fonte PCI e importa item a item por meio da interface `CatalogRepository`.
- Falhas de validação ou persistência de um item são acumuladas e não interrompem os demais.
- Teste de contrato com rede real em `tests/pci-network.opt-in.test.ts`, desativado por padrão e acionado apenas com `RUN_PCI_NETWORK_TEST=1`.

## Comportamento importante

O estado local de inscrição é temporariamente persistido como `unknown`. A T04 é responsável por calcular `upcoming`, `open`, `closed` e `unknown` com o fuso configurado; `source_open_flag` já é preservado sem ser usado como regra local.

A funcionalidade ainda não expõe `sync` na CLI: a T07 fará a orquestração, `sync_runs`, arquivo do payload bruto e o resumo final. O adaptador e serviço de T03 existem para serem chamados por essa orquestração, mantendo a CLI e SQLite fora do adaptador MCP.

## Testes e validação

- Fixture completa: 3 concursos e 3 cargos importados no SQLite; segunda importação não duplica registros.
- Item inválido e campo externo inesperado: relatados por item, mantendo os registros válidos.
- Falha simulada de persistência: o lote continua nos itens seguintes.
- Sequência MCP simulada: initialize → initialized → tools/list → tools/call, com versão negociada e sessão.
- Timeout e erro JSON-RPC confirmados como erros tipados.
- Teste real opt-in executado com sucesso em 11/08/2026: `RUN_PCI_NETWORK_TEST=1 npm run test -- tests/pci-network.opt-in.test.ts`.
- Matriz padrão:
  - `npm run typecheck`
  - `npm run build`
  - `npm run lint`
  - `npm run format`
  - `npm run test` — 18 testes aprovados e 1 teste de rede intencionalmente ignorado
  - `npm audit --audit-level=high` — 0 vulnerabilidades

## Próxima tarefa

T04 — Estado das inscrições. Implementar serviço puro com relógio injetável e `America/Sao_Paulo`; T03 já conserva as datas e o booleano da fonte necessários para isso.
