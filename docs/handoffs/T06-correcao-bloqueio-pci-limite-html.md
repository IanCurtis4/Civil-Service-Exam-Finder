# Mini handoff — correção de segurança da T06

## Correções aplicadas

- O fluxo automático de documentos bloqueia `pciconcursos.com.br` e todos os seus subdomínios. A validação ocorre antes de cada requisição, portanto também impede um redirecionamento externo que tente levar a uma rota PDF do PCI.
- Um candidato direto do PCI é preservado como `pending_manual` com o código estável `pci_protected_document`, sem ser enviado ao downloader. Um destino PCI encontrado durante o download é rejeitado com `pci_protected_host`.
- `fetchOfficialPage()` não usa mais leitura integral do corpo: aplica `maxOfficialPageBytes` (2 MiB por padrão) por streaming antes do parsing. Um `Content-Length` acima do limite é rejeitado antecipadamente; a ausência desse cabeçalho continua protegida pelo contador de bytes efetivamente lidos.

## Cobertura adicionada

- URL direta em subdomínio do PCI não é baixada e fica pendente de importação manual.
- URL externa que redireciona ao PCI falha antes de requisitar o destino protegido.
- Página HTML de 1 MiB sem `Content-Length` é rejeitada quando excede o limite.
- Página com `Content-Length` acima do limite é rejeitada antes de ler o corpo.

## Matriz reexecutada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 48 aprovados; 1 teste de rede opt-in ignorado
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm run cli -- db migrate`
- `npm audit --audit-level=high` — 0 vulnerabilidades

## Estado para aceite

Os dois bloqueadores apontados pelo Sol foram corrigidos. A T06 está pronta para novo aceite; a próxima tarefa permanece T07.
