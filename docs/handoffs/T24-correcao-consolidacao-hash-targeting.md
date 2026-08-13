# T24 — correção de consolidação de hash no targeting

## Motivo

Na fusão de candidatos pela URL canônica, o `contentHash` era herdado apenas da
fonte escolhida como representante. Assim, um hash conhecido por outra semente
podia ser perdido e permitir um download redundante.

## Entregue

- A fusão agora consolida todos os hashes normalizados do grupo:
  - nenhum hash: `null`;
  - um único hash distinto: o hash é preservado;
  - hashes distintos: o hash não é escolhido arbitrariamente e o candidato é
    classificado como `uncertain` com ação `manual_review`.
- O resultado do targeting expõe `contentHash` e
  `hasConflictingContentHashes`, tornando a decisão auditável.
- A regressão integrada cobre um PDF já baixado com hash `H`, duas sementes que
  encontram outra URL canônica comum (uma sem hash e outra com `H`) e confirma
  que a segunda sincronização termina como `already_downloaded` sem nova
  requisição: contador total de downloads igual a 1.
- A suíte de domínio cobre a preservação de um único hash e o encaminhamento
  seguro de hashes conflitantes para revisão manual.

## Validação

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test`
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm run cli -- db migrate`
- `npm audit --audit-level=high`
- `npm run test:visual`

## Critério para aceite

O sincronizador deve receber o hash conhecido mesmo quando ele vier de uma
semente que não seja a representante da fusão. Hashes conflitantes nunca devem
gerar download automático.
