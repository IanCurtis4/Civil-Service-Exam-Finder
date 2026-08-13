# Handoff — T00 concluída

## Entregáveis

- `docs/spike-captura.md`: procedimento MCP reproduzível, inspeção de 20 notícias, métricas e decisão explícita para o resolvedor.
- `tests/fixtures/mcp/listar-concursos.sample.json`: payload sanitizado com casos aberto, futuro (`source_open=true`) e encerrado.

## Decisão que deve ser preservada

O PCI é somente a fonte de descoberta. Cards `edital-pdf-link` protegidos por Turnstile devem virar `pending_manual`/`pci_protected_document`; não chamar `/noticias/link`, `/pdf/` ou `*.pdf` no host PCI. O download futuro só pode ocorrer a partir de fonte externa pública, diretamente ou em uma página externa a um salto com evidência de associação ao concurso.

## Próxima tarefa

T01 — Bootstrap do projeto. Pode criar o projeto TypeScript/Node e usar a fixture desta tarefa nos testes posteriores. Não há código de produção para migrar e não há dependência de rede em testes.

## Validação executada

- `initialize`, `notifications/initialized`, `tools/list` e `tools/call(listar_concursos)` no MCP público.
- 20 URLs públicas de notícia retornaram HTML.
- Nenhuma rota protegida ou proibida de PDF do PCI foi requisitada.
