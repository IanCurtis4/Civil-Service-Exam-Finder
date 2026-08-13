# Mini handoff — T22: revogação de autorização por versão de semente

Data: 13/08/2026

## Correção

- A autorização de download automático não permanece mais válida apenas porque
  `seed_id` e `profile_id` continuam os mesmos.
- Quando `save` detecta uma alteração que cria nova versão imutável — definição
  ou origem — remove todas as autorizações da semente na mesma transação.
- `restoreVersion` também cria uma nova versão de rollback e revoga todas as
  autorizações antes de concluir. Restaurar a versão atualmente ativa, que não
  cria versão, não altera aprovações porque a configuração não mudou.
- Não foi necessária migração: as aprovações existentes continuam no esquema da
  T22, mas passam a ser removidas no momento exato da mudança de configuração.

## Regressões

- Cria perfil e autorização válidos; editar a definição reduz as aprovações de
  uma para zero.
- Após nova aprovação, rollback para a versão inicial reduz novamente de uma
  para zero.
- A versão e o rollback continuam cobertos pelos testes da fachada e da API.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 139 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # banco já atualizado
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/sqlite/repositories.ts`
- `tests/seed-registry.test.ts`
