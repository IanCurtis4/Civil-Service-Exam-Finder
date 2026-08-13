# Mini handoff — correção de aceite da T09

Data: 12/08/2026

## Correção do transporte DNS fixado

- `requestPinned` foi exposto para teste direto do transporte nativo e passou a
  responder corretamente também quando o Node solicita `lookup` com `all: true`.
- O novo teste usa servidores HTTP e HTTPS locais sem substituir o transporte.
  Ele conecta ao endereço fixado `127.0.0.1`, falha se a resolução DNS padrão
  for chamada, e confirma os cabeçalhos `Host` com o hostname original.
- No servidor HTTPS, o teste também confirma o SNI `documento.externo.example`.
  A exceção de certificado é limitada ao agente HTTPS do próprio teste; a
  validação TLS padrão de produção não foi alterada.
- O teste anterior com `requestFn` foi mantido para verificar a passagem do IP
  validado entre as camadas.

## Documentação corrigida

- `docs/validacao-mvp.md` agora aponta para `tests/sqlite.test.ts` e
  `tests/safe-pdf.test.ts`, que existem no repositório.
- `docs/operacao-mvp.md` não menciona mais o código inexistente
  `unsafe_redirect`; lista os códigos efetivos `private_host`,
  `pci_protected_host` e `disallowed_url`.

## Validação

Toda a matriz passou após a correção:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 65 passed, 1 skipped (teste de rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```
