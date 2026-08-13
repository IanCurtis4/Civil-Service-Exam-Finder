# Mini handoff — correção de status de inscrição da T08

## Correção aplicada

- `QueryCatalogService` captura o relógio no início de `list()` e recalcula `registrationStatus` para cada registro por `calculateRegistrationStatusAt` da T04, no fuso `America/Sao_Paulo` por padrão.
- O filtro `--open` ocorre depois desse recálculo e a projeção recalculada também alimenta saída humana, JSON e `show`.
- O SQL deixou de filtrar por `notices.registration_status`, pois esse valor é um retrato do último sync e pode estar desatualizado. Ele continua armazenado para histórico, mas não define o resultado atual da consulta.

## Regressões cobertas

- Registro persistido como `upcoming` que já está no período é listado como `open`.
- Registro persistido como `open` cujo prazo passou é listado como `closed` e excluído de `--open`.
- Datas de início e encerramento são inclusivas.
- Às 02:59:59 UTC o fuso de São Paulo ainda usa o dia anterior; às 03:00:00 UTC passa ao novo dia e o filtro/saída mudam em conformidade.

## Validação reexecutada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 62 aprovados; 1 teste de rede opt-in ignorado
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm run cli -- db migrate`
- `npm audit --audit-level=high` — 0 vulnerabilidades
