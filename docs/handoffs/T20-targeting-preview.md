# Mini handoff — T20: motor de targeting e prévia

Data: 13/08/2026

## Entrega

- Criado o motor puro de targeting, que recebe somente candidatos leves das
  sementes e os classifica como `matched`, `uncertain` ou `rejected` sem buscar
  detalhes nem baixar documentos.
- Perfis persistidos agora aceitam termos obrigatórios (`--term`), opcionais,
  exclusões, instituição, tipo de oportunidade, área, público, localidade,
  situação do prazo, tipo de documento e sinônimos explícitos. A estrutura
  continua em `criteria_json`, portanto não exige nova migração.
- A normalização remove acentos, caixa e espaços equivalentes. Cada decisão
  retém evidência com regra, campo e trecho original. Há sinônimos internos
  para TI/tecnologia da informação/informática e suporte a sinônimos por perfil.
- Adicionados `target preview <perfil> --seed <semente>` e
  `sync --dry-run --profile <perfil> --seed <semente>`. Ambos imprimem URL,
  prazo, classificação, evidência e ação proposta.
- A ação automática é proposta exclusivamente para `matched` com exatamente um
  documento associado. `uncertain` recebe `manual_review`; itens rejeitados ou
  sem documento recebem `do_not_download`.
- A deduplicação é determinística por URL canônica (fragmentos e parâmetros de
  rastreamento removidos; consulta ordenada) e, quando a fonte informar
  `contentHash`, pelo hash. Títulos iguais sozinhos nunca fundem candidatos.
- O `sync --profile` do PCI continua conservador: se um perfil exige um tipo de
  documento ainda não associado no listing, salva metadados mas não inicia a
  captura automática.

## Regressões

- Inclusão combinando termos, instituição, tipo, área, localidade, prazo,
  sinônimo e tipo de documento; a evidência preserva o texto original.
- Exclusão vence termo positivo; ausência de termo opcional e documentos
  múltiplos viram `uncertain/manual_review`; ausência de documento não produz
  download falso.
- URL canônica e hash deduplicam entre sementes; mesmo título com URL diferente
  continua separado; a prévia é idempotente.
- Perfis normalizam regras e sinônimos, e uma regra de tipo de documento impede
  captura PCI prematura.
- Smoke local com semente `manual`: `target preview` e `sync --dry-run`
  retornaram um `matched/download` e um `rejected/do_not_download`, sem rede.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 127 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # banco ja atualizado
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/domain/targeting.ts`
- `src/application/target-preview.ts`
- `src/domain/interest-profile.ts`
- `src/application/manage-interest-profiles.ts`
- `src/cli.ts`
- `tests/targeting.test.ts`
