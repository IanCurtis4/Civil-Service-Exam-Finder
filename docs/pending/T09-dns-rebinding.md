# Resolvida — endurecimento de DNS rebinding da T09

**Status:** resolvida em 12/08/2026 pela T09; mantida aqui apenas para
rastreabilidade histórica. Evidências:
`docs/handoffs/T09-endurecimento-documentacao.md` e
`docs/handoffs/T09-correcao-transporte-dns-documentacao.md`.

Origem: recomendação do Sol ao iniciar a T07, aprovada na revisão posterior.

A proteção SSRF da T06 classifica o literal de URL e cada endereço retornado pela resolução DNS, mas o cliente HTTP padrão pode realizar uma nova resolução ao abrir a conexão. Na T09, eliminar essa janela de DNS rebinding usando a mesma resolução validada para estabelecer a conexão HTTP (ou um transporte que fixe o IP já validado e preserve corretamente SNI/TLS).

Esta pendência não bloqueou a T07. A implementação da T09 inclui teste do
transporte nativo que fixa o endereço validado, impede nova resolução e confirma
`Host` e SNI/TLS para HTTPS.
