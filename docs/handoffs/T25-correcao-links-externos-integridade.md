# T25 — correção de links externos e manifesto de integridade

## Entregue

- A criação de janela externa no renderer continua sempre negada. Para um link
  com URL `http:` ou `https:` válida, o processo principal chama
  `shell.openExternal()` e abre o navegador padrão.
- Esquemas `javascript:`, `file:` e URLs inválidas continuam bloqueados e nunca
  chegam ao shell. A navegação da janela principal permanece restrita à origem
  local em loopback.
- Testes cobrem abertura HTTPS, retorno `deny` ao renderer e bloqueio de
  esquemas inseguros.
- `npm run release:manifest` passou a gerar
  `docs/releases/v0.1.0.sha256` após o build. Os scripts `desktop:pack` e
  `desktop:dist` o executam automaticamente.
- O manifesto agora cobre `package.json`, `package-lock.json`, `dist/cli.js`,
  `dist/gui.js`, `dist/web-server.js` e `dist/desktop/main.js`.
- A mensagem de checksum usa o escape Unicode `\u00e1`, produzindo `Checksum inválido` em runtime.

## Validação

- Regressao T25/P3: fonte e teste usam o escape Unicode `\u00e1`, com mensagem em runtime `Checksum inválido`.
- Testes focados de runtime desktop e manifesto de integridade.
- `npm run build` seguido de `npm run release:manifest`.
- Matriz completa: 165 testes aprovados, 1 ignorado, auditoria sem
  vulnerabilidades e 4 testes visuais aprovados.
- Novo pacote portátil e smoke do executável final; SHA-256
  `d9c4f254279d059c7ccc98360bda0c146d486864a1915359e2cae8879df66061`.
- Conferência independente dos 6 itens de `v0.1.0.sha256` contra o build final.
