# Handoff — Fase 26: tutor IA, tela do aluno

## Objetivo

O aluno abre o tutor pela página do curso ou de dentro de uma aula, conversa com resposta em streaming,
vê as fontes, pede resumo e procura referências — e quem não tem direito vê o porquê e o caminho.

## Feito

- **Servidor (os dois acréscimos que o plano 26 pedia)** — `CourseDTO.tutor` (`CourseTutorDTO`: `enabled`,
  `allowed`, `lockReason: TutorLockReason`, `plan`) montado em `courses.ts` por `tutorAccess`, com **1 query
  nova constante** (nome dos planos do tutor, `inArray`, ou nenhuma); `GET /api/tutor/<id>/materials`
  (`src/server/tutor/materials.ts`: documentos de upload `ready` + `published` + com texto)
- **Cliente de stream** — `src/helpers/apiStream.ts` (`apiStreamPost`, mesma sessão do `apiFetch`, mesmo
  `ApiError` antes do stream), `streamFetch.ts` (web) e `streamFetch.native.ts` (`expo/fetch`),
  parser puro `src/features/tutor/sse.ts`
- **Dados** — `api.ts` (threads, thread, apagar, materiais, busca), `keys.ts` (`tutor.threads/materials`,
  `STALE.tutor`), `hooks.ts` (`useTutorThreads`, `useTutorMaterials`), `messages.ts` (`TUTOR_MESSAGES`)
- **Telas** — `app/(app)/home/(tabs)/courses/[courseSlug]/tutor.tsx` (estados: carregando, curso
  indisponível, tutor desligado, bloqueado, liberado); botão "Tutor do curso" na página do curso (aparece com
  `tutor.enabled`, mesmo para quem ainda não pode); "Perguntar ao tutor sobre esta aula" e "Resumir esta aula"
  na aula (só com `tutor.allowed`)
- **Componentes** (`src/features/tutor/`) — `TutorPanel` (abas Perguntar · Resumir · Referências, lista de
  conversas, contexto de aula removível), `MessageBubble` (marcadores `[n]` tocáveis, fontes consultadas com
  as citadas em destaque, "Abrir a aula"), `TutorComposer` (pílula do composer de comentários; Enter envia,
  Shift+Enter quebra; "Parar" durante a resposta), `useTutorChat` (estado local do stream, aborta ao sair,
  devolve a pergunta ao compositor em erro), `citationText.ts` (só vira marcador o `[n]` que tem fonte)
- **Provas** — `src/test/unit/tutor-client.test.ts` (14: frame partido entre chunks, vários frames num pedaço,
  CRLF, não-JSON, realce de `[n]`)

## Decisões

1. **O botão do curso aparece para quem não pode usar**, e a tela do tutor é o CTA (`needs-tutor-plan` → "Assinar
   o plano X" para `/assinar`; os demais motivos → "Ir para o curso", que já trata matrícula/compra/assinatura).
   Na aula o botão só aparece com `allowed` (lá não há o que vender)
2. **Resumir lista aulas (do currículo já carregado) e documentos (`/materials`)**; a aula de origem sobe para o
   topo como "Resumir esta aula — …"
3. **Erro antes do stream devolve a pergunta ao compositor** e, se foi 403, invalida a lista de cursos (o estado
   do tutor na tela se corrige sozinho)
4. **Composer em fluxo, `sticky` na web** (acima do tab bar no celular), em vez da barra `fixed` dos
   comentários — a tela do tutor tem rolagem própria e a lista cresce para baixo
5. Enter no `<textarea>` da web é `onKeyDown`: `onKeyPress` **não dispara** com Enter lá (descoberto no navegador)

## Comandos pro usuário rodar

`tsc` (limpo) e `bun test:unit` (**348 testes**, +14) rodei eu. No navegador (Assinante, `curso-aquisicao`),
com o dev server reiniciado (rota nova exige reinício — `scripts/helpers/dev-restart.sh`; a primeira carga
reotimiza ~40 s):

1. Entrar como Assinante → Cursos → o curso → **Tutor do curso**
2. Perguntar "Como qualifico um lead antes de falar o preço?" → texto aos poucos, `[1]` tocável, fonte da aula
3. **Resumir** → uma aula → resumo em stream; **Referências** → "ancoragem desconto" → trecho da aula; **Conversas** → abrir/apagar
4. Da aula: "Resumir esta aula" abre o tutor já na aba certa

## Conhecido e NÃO resolvido

- ✅ **Provado no navegador (built-in, web desktop, 20/11/2026)**: botão no curso; conversa com stream
  incremental (amostrei o tamanho do texto: 32 → 98 → 154 → 435 caracteres), `[1]` abre a fonte certa; resumo de
  aula em stream; referências com trecho; lista de conversas; "Resumir esta aula" saindo da aula com a aba e o
  contexto certos; pergunta fora do material → "não encontrei" + dica; **plano do tutor trocado no banco com a
  tela aberta → a pergunta seguinte mostra "exige um plano" + "Ver planos" e devolve o texto ao campo**; tela
  bloqueada para `needs-tutor-plan` (CTA "Assinar o plano Anual") e para Visitante (`needs-subscription` → "Ir
  para o curso"); Enter envia
- ⚠️ **Nunca exercido**: celular/`expo/fetch` (`streamFetch.native.ts` só compila), layout `pinned` em largura de
  celular, documentos na aba Resumir (o único PDF do curso está escondido do tutor), revogar a **matrícula**
  com a tela aberta (provei com o plano, mesmo caminho de erro), 429 na tela, botão "Parar", e o stream atrás do
  Caddy (deploy)
- ⚠️ **Automação roda com `document.hidden = true`**: cliquei por `.click()`/`find`, então o `enterStyle` do
  Tamagui não foi testado em tela viva. Vale um clique humano
- ⚠️ `data-testid` não chega ao DOM em `<Link>` (os botões "Perguntar ao tutor…" e "Resumir esta aula" na aula
  não têm o id); Playwright deve achar por texto
- ⚠️ A aba "Referências" não deduplica trechos do mesmo documento; sem paginação
- ⚠️ Sem teste Playwright da tela; o canário da 25 (script HTTP) segue sendo a prova de isolamento
- 🔴 Seguem os de produção (23/25): imagem do banco com pgvector antes do deploy; stream atrás do Caddy;
  LGPD da DeepSeek com aluno real

## Contrato pro próximo

Fim da série do tutor. Antes do deploy: `docker compose up -d --build db` (com `backup.sh`), conferir
`curl -N` do stream pelo domínio, `TUTOR_*` e `DEEPSEEK_API_KEY` no `app.env` do servidor, e clicar o fluxo
no celular (APK novo). Agendador para `tutor-ingest` e `expire-subscriptions` continua faltando.
