# Resolvida — pendências de captura da T06

**Status:** resolvida em 12/08/2026 pela T06; mantida aqui apenas para
rastreabilidade histórica. Evidências: `docs/spike-captura.md`,
`docs/handoffs/T06-resolucao-download-seguro.md`,
`docs/handoffs/T06-correcao-bloqueio-pci-limite-html.md` e
`docs/handoffs/T06-correcao-ssrf-ipv6.md`.

Origem: aceite do Sol da T00 em 11/08/2026.

## Conclusão: evidência da spike completada

Antes de iniciar T06, ampliar `docs/spike-captura.md` para que a tabela da amostra registre, para cada um dos 20 itens:

- URL integral da notícia;
- todos os links externos de órgão/banca que foram inspecionados;
- fórmula exata de amostragem e os índices selecionados.

Preservar a conclusão atual: a cobertura automática observada foi 0%, pois PDFs genéricos em páginas iniciais externas não contam como edital associado. A atualização deve continuar sem requisitar rota protegida/proibida do PCI.

## Conclusão: importação manual segura entregue

Além do downloader de fonte oficial, T06 deve permitir importar um PDF que o próprio usuário já tenha baixado e associá-lo a um concurso. Requisitos mínimos:

- CLI explícita (não automática) que receba o ID local do concurso, caminho local e rótulo/tipo opcional;
- aceitar somente arquivo regular local; limitar tamanho e validar `%PDF-`;
- calcular SHA-256 durante a cópia e gravar no mesmo armazenamento determinístico e atômico dos downloads;
- reutilizar a deduplicação por `(notice_id, content_sha256)` sem apagar revisões;
- persistir a proveniência como importação manual, sem transformar o caminho local em URL remota;
- testes para sucesso, arquivo não PDF, tamanho excedido, duplicata e nova revisão.

Motivo histórico: a amostra de T00 mostrou muitos casos `pending_manual`; sem
esse fluxo o MVP poderia não arquivar editais apesar de o usuário já ter acesso
legítimo ao arquivo. O fluxo `import-pdf` foi entregue e testado na T06.
