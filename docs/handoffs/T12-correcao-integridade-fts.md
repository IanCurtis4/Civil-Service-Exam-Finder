# Mini handoff — correção de aceite da T12

Data: 12/08/2026

## Correção

- Criada a migração `006-notice-search-deletion-integrity`; a migração 005 não
  foi alterada, preservando a evolução correta de bancos já existentes.
- A 006 substitui os triggers de extração e de concurso necessários, acrescenta
  triggers para exclusão e movimentação de documentos e remove a entrada FTS
  quando um concurso é excluído.
- Ao aplicar, ela limpa e reconstrói todo o `notice_search`, eliminando textos
  fantasmas que tenham sido produzidos pela versão 005 antes da atualização.
- Exclusão direta de extração reindexa pelo documento ainda existente. Exclusão
  de documento reindexa pelo `OLD.notice_id` depois da cascata, quando a
  extração já não existe. Alterar `documents.notice_id` reindexa origem e
  destino. Reinserir o mesmo ID de concurso não duplica a entrada FTS.

## Regressões

`tests/catalog-query.test.ts` cobre:

- exclusão direta da extração textual;
- exclusão de documento com extração removida por cascata;
- exclusão e reinserção do mesmo ID, sem entrada duplicada;
- mudança de `documents.notice_id`;
- banco simulado com migrações até a 005, texto fantasma e aplicação posterior
  da 006 para repará-lo.

## Validação

Todos passaram:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 77 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # aplicada 006-notice-search-deletion-integrity
npm audit --audit-level=high # 0 vulnerabilities
```
