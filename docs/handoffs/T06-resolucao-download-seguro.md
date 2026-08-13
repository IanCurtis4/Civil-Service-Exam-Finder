# Handoff — T06 concluída

## Entregáveis

- `SafePdfDownloader`: valida URL HTTP(S), bloqueia hosts/IPs privados e `pciconcursos.com.br` (incluindo subdomínios) antes de cada destino e de cada redirecionamento, consulta DNS, limita redirects e timeout, exige `Content-Type: application/pdf`, valida `%PDF-`, limita bytes e grava por streaming em arquivo temporário antes do rename atômico. A página oficial é lida por streaming com limite próprio antes do parsing.
- PDFs ficam em `data/documents/<notice-id>/<sha256>.pdf`; conteúdo igual é deduplicado e uma revisão de conteúdo diferente preserva ambos os arquivos.
- `DocumentResolver`: limita a descoberta ao candidato direto do artigo e aos links relacionados na única página oficial indicada; classifica `edital`, `retificacao`, `anexo` e `unknown`; registra falhas estáveis e marca documentos PCI protegidos como `pending_manual`/`pci_protected_document` sem acessá-los.
- Migrações de documento: proveniência `remote|manual` e remoção da unicidade por URL para permitir revisões diferentes na mesma URL, mantendo deduplicação por hash.
- `ManualPdfImportService` e CLI `import-pdf <notice-id> <file-path>`, com validação e proveniência manual.
- A spike foi completada com fórmula exata da amostra, as 20 URLs de notícia e os links externos inspecionados.

## Testes

Servidor HTTP local cobre PDF válido, HTML anunciado como PDF, arquivo grande, redirect, duplicata, revisão, bloqueio de host privado, candidato PCI direto e redirect externo para PCI. A página oficial cobre limite por streaming sem `Content-Length` e rejeição antecipada por `Content-Length` excedente. A importação manual cobre sucesso, não-PDF, arquivo grande, duplicata e revisão.

## Validação executada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 51 testes aprovados; 1 teste de rede opt-in ignorado
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm run cli -- db migrate`
- `npm audit --audit-level=high` — 0 vulnerabilidades

## Próxima tarefa

T07 — orquestração: conectar descoberta, captura e resolvedor, abrir/fechar `sync_runs`, salvar payload bruto e oferecer `sync`/`retry-documents`.
