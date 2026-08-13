# Mini handoff — T18: fila e ciclo de vida do stream da prévia

Data: 13/08/2026

## Correção aplicada

- O agendamento por origem foi unificado na ordem correta: a prévia adquire a
  vaga de concorrência, calcula/aguarda o intervalo, registra o início e chama
  o transporte imediatamente em seguida.
- A fila que controla o intervalo permanece protegida até o transporte iniciar.
  Assim, requisições que ficaram aguardando uma vaga não podem registrar o
  mesmo instante e partir juntas depois da liberação.
- A vaga de concorrência acompanha a resposta até o corpo ser inteiramente
  lido. Em erro de status, tipo de conteúdo ou leitura, o corpo é cancelado
  antes da vaga ser liberada.

## Regressão

- Três prévias simultâneas para a mesma origem, com `minIntervalMs: 30` e
  `concurrency: 1`, usam relógio e espera injetáveis.
- A primeira página devolve um stream cujo corpo fica suspenso. Enquanto ele
  não é consumido, apenas ela iniciou (`30`). Depois da liberação controlada,
  as páginas seguintes iniciam em `60` e `90`, nunca juntas nem durante o
  stream pendente.
- `robots.txt` continua compartilhado pela instância e é requisitado uma única
  vez no cenário concorrente.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 110 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/seeds/seed-preview.ts`
- `tests/seed-registry.test.ts`
