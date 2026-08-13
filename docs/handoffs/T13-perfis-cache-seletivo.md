# Handoff — T13: perfis de interesse e cache seletivo

Data: 12/08/2026

## Entregue

- Criada a migração `007-interest-profiles`, que persiste perfis nomeados e
  seus critérios em SQLite.
- Implementados perfis com UFs, escolaridade e termos presentes no conteúdo
  descritivo (título, resumo e cargos) ou no órgão, sem misturar esses dois
  contextos. Os critérios são combinados com **E**;
  UFs e termos repetidos são normalizados/deduplicados por caixa, acento e
  espaços. Termos respeitam limite de palavra, evitando que `TI` selecione,
  por exemplo, `administrativo`.
- Adicionados comandos:

```powershell
npm run cli -- profile save "TI SP/MG superior" --uf SP --uf MG --education Superior --term analista
npm run cli -- profile list --json
npm run cli -- profile show "TI SP/MG superior"
npm run cli -- profile delete "TI SP/MG superior"
```

- `sync --source pci --profile <nome>` continua arquivando o payload e
  persistindo todos os metadados válidos do MCP, mas captura notícia e resolve
  documentos apenas para itens compatíveis com o perfil. O resumo inclui
  `eligibleCaptureCount`, `skippedCaptureCount` e `profileName`.
- `--profile` e `--metadata-only` são incompatíveis; o segundo já desativa toda
  captura. Um perfil inexistente é erro explícito.
- Adicionado `cache prune --older-than <dias> [--apply]`. Sem `--apply`, ele só
  mostra a prévia (`paths`, quantidade e bytes). Com confirmação, remove
  exclusivamente arquivos antigos de `data/raw/`; banco, PDFs e perfis não são
  tocados. A retenção documentada recomendada é 30 dias.

## Cobertura

- Persistência/atualização/remoção de perfis e matching completo dos critérios;
- termos sem falso positivo parcial ou combinação entre campos distintos;
- deduplicação de termos equivalentes por caixa, acento e espaços;
- sync seletivo com todos os metadados persistidos, mas somente um item capturado;
- rejeição de perfil combinado a `metadata-only`;
- prévia e aplicação da limpeza de cache, sem remover arquivo recente;
- schema SQLite e ajuda da CLI atualizados.

## Revalidação após apontamento do Sol

- Corrigido o matching de múltiplos termos: todos precisam ocorrer no conteúdo
  descritivo (título, resumo e cargos) ou no órgão. Assim, `Analista` no título
  e `Sistemas` no órgão não selecionam indevidamente o concurso, enquanto a
  combinação legítima entre título e cargo continua elegível.
- A normalização usada no salvamento agora remove acentos, reduz caixa e colapsa
  espaços/quebras de linha antes de deduplicar; variantes equivalentes de um
  termo são persistidas uma única vez.
- Incluídas regressões para combinação indevida entre campos e para quatro
  variantes equivalentes de dois termos.

## Revalidação complementar após apontamento do Sol

- A incompatibilidade entre `--profile` e `--metadata-only` é validada antes de
  iniciar a sincronização: não cria fonte, execução, arquivo bruto nem gravação
  de metadados quando a chamada é inválida.
- O matching múltiplo preserva combinações legítimas entre título, resumo e
  cargos, mas não permite que termos sejam combinados entre esse conteúdo
  descritivo e o campo de órgão.
- Incluídas regressões para ausência de efeitos colaterais da opção inválida e
  para correspondência distribuída entre título e cargo.

## Revalidação final após apontamento do Sol

- Cada termo, incluindo uma frase com várias palavras, é comparado isoladamente
  contra um único campo. Portanto, `analista de sistemas` não é formado pela
  junção de `Analista` no título e `de Sistemas` no cargo.
- Termos distintos continuam podendo corresponder a campos descritivos
  diferentes; `analista` no título e `sistemas` no cargo seguem selecionando o
  concurso.
- Adicionada regressão para a frase atravessando título e cargo.

## Validação executada

Todos passaram:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 82 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # aplicada 007-interest-profiles
npm run cli -- profile save "TI SP" --uf SP --education Superior --term analista
npm run cli -- profile list --json
npm run cli -- cache prune --older-than 30
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/domain/interest-profile.ts`
- `src/application/manage-interest-profiles.ts`
- `src/application/prune-raw-cache.ts`
- `src/application/sync-pci.ts`
- `src/infrastructure/sqlite/migrations/007-interest-profiles.ts`
- `src/infrastructure/sqlite/repositories.ts`
- `tests/interest-profiles.test.ts`
- `tests/sync-pci.test.ts`
