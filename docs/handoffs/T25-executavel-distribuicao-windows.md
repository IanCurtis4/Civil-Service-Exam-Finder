# T25 — executável e distribuição para Windows

## Entregue

- Shell Electron para Windows x64 que reutiliza a GUI e a API locais existentes.
- Servidor preso a `127.0.0.1` em porta efêmera; CSP, validação de `Host` e
  origem permanecem no servidor local. O renderer usa isolamento de contexto,
  sandbox, sem integração Node e bloqueia abertura/navegação para origem externa.
- Instância única: uma segunda execução restaura e foca a janela existente.
- Dados mutáveis em `%LOCALAPPDATA%\CivilServiceExamFinder`, com SQLite, WAL,
  documentos e cache fora da pasta do executável. Encerramento fecha o servidor
  e o SQLite antes de sair.
- Indicador na GUI para disponibilidade opcional de Poppler (`pdftoppm`) e
  Tesseract. A ausência deles não bloqueia catálogo, sincronização ou importação.
- Scripts reprodutíveis com versões fixadas no lockfile:
  - `npm run desktop:pack` cria o pacote descompactado x64;
  - `npm run desktop:dist` cria o `.exe` portátil, o `.sha256` e verifica o
    binding nativo x64 de SQLite;
  - `npm run desktop:smoke -- <executável>` inicia o artefato sem Node externo
    no `PATH`, cria/migra o banco em `LOCALAPPDATA` temporário e encerra limpo.

## Evidências executadas em 13/08/2026

- `npm run desktop:dist` gerou
  `release/CivilServiceExamFinder-0.1.0-win-x64.exe` (111.228.891 bytes) e seu
  SHA-256 `d9c4f254279d059c7ccc98360bda0c146d486864a1915359e2cae8879df66061`.
- `npm run desktop:verify -- release` confirmou checksum e
  `better-sqlite3/prebuilds/win32-x64.node` no pacote.
- O smoke passou para o executável descompactado e para o portátil, ambos sem
  Node externo no `PATH` e com banco migrado em diretório temporário do usuário.

## Segurança e distribuição

- O artefato atual está `NotSigned`. Assinatura de código com certificado válido
  e publicação do checksum por canal autenticado são obrigatórias antes de
  distribuição pública ampla.
- A instalação, atualização e remoção em VM Windows limpa permanecem checklist
  manual de release. A atualização do `.exe` deve preservar
  `%LOCALAPPDATA%\CivilServiceExamFinder`; remover o portátil não remove dados.

## Validação

- Testes de runtime, dependências OCR e verificação do pacote.
- Matriz completa: typecheck, build, lint, formatação, testes, CLI, migração,
  auditoria `npm audit --audit-level=high` e Playwright visual.
