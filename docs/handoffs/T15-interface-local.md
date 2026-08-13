# Handoff — T15: interface desktop/web local

Data: 12/08/2026

## Entregue

- Adicionada interface web local, iniciada por `npm run gui`, limitada a
  `http://127.0.0.1:4317`.
- Dashboard com tabela de concursos, busca textual, filtro de UF, inscrições
  abertas, presença de PDF local, prazo e estado de inscrição.
- Painel de detalhe com artigo capturado, tags, documentos, falhas legíveis e
  links de origem/oficial.
- Botões para sincronizar, repetir downloads falhos e abrir a pasta local de um
  edital. A abertura só recebe diretório calculado a partir de documento local
  validado dentro de `data/`.
- Indicador modal de operação durante sincronização/retry e retorno do resultado
  ou da falha na tela.
- Estendida a fachada T14 com snapshots públicos de artigo e resolução segura da
  pasta de documentos, sem expor SQLite/repositórios à interface.

## Cobertura

- Teste HTTP do servidor local: dashboard, filtro de catálogo e DTO de detalhe;
- regressões da fachada/API e CLI preservadas;
- servidor ligado exclusivamente a loopback.

## Revalidação após comentário do Sol

- A barra de operações foi convertida para progresso indeterminado: não há mais
  percentual fictício enquanto sync/retry não publicam avanço granular.
- O servidor valida o `Host` exato de `127.0.0.1:<porta>` em todas as rotas,
  recusando cabeçalhos de host arbitrários.
- Ações mutáveis exigem `Origin` igual à origem local; origens cruzadas e a
  ausência de `Origin` são rejeitadas.
- A tabela passou a mostrar `downloadStatus` real (`downloaded`,
  `pending_manual`, `failed`, etc.), calculado a partir dos documentos locais.
- Adicionadas regressões HTTP para host inesperado, origem cruzada/ausente,
  progresso indeterminado e estado de download.

## Revalidação complementar após comentário do Sol

- URLs de artigo, origem oficial, documentos e snapshots agora passam por uma
  allowlist de protocolo na fachada pública. Somente `http:` e `https:` são
  entregues à interface; `javascript:`, `data:` e URLs inválidas tornam-se
  `null` e não geram link clicável.
- A listagem no navegador valida o status e o formato da resposta antes de
  iterar os resultados. Um filtro inválido passa a exibir a mensagem retornada
  pelo servidor na tabela, em vez de quebrar a renderização com `data.map`.
- Incluídas regressões para DTOs com URLs perigosas e resposta HTTP `400` de
  filtro inválido.

## Correção do segundo apontamento do Sol

- Removido integralmente o script original da página e o mecanismo de override.
  A interface agora entrega um único script, sem `innerHTML` para compor links
  externos; links são criados por DOM somente depois da validação local de
  protocolo `http/https` e recebem `noopener noreferrer`.
- O teste de filtro inválido passou a executar o JavaScript que o servidor
  entrega, com DOM mínimo e `fetch` simulado retornando `400`. Ele comprova que
  a mensagem aparece no resumo e na célula da tabela, sem tentativa de iterar o
  objeto de erro.

## Correção final de cabeçalho HTML

- A resposta HTML agora inclui CSP restritiva: recursos por padrão só do
  próprio servidor local, sem `base`, formulários, frames ou objetos; conexões
  limitadas a `self`. Também inclui `X-Content-Type-Options: nosniff`.
- O teste HTTP verifica os dois cabeçalhos na resposta do dashboard.

## Endurecimento CSP após auditoria visual indisponível

- `unsafe-inline` foi removido de `script-src` e `style-src`. Cada resposta
  HTML gera nonce criptográfico próprio, aplicado ao estilo e ao único script
  inline e declarado na CSP correspondente.
- O teste valida o formato do nonce, sua correspondência entre cabeçalho e DOM,
  e a ausência explícita de `unsafe-inline`.

## Validação executada

Todos passaram:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 87 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```

O teste de abertura de `npm run gui` em processo externo foi bloqueado pela
política deste ambiente antes de iniciar. O teste `web-server.test.ts` inicia o
mesmo servidor em porta efêmera e valida HTML e API.

## Arquivos principais

- `src/web-server.ts`
- `src/gui.ts`
- `src/application/exam-finder-application.ts`
- `tests/web-server.test.ts`
- `README.md`
