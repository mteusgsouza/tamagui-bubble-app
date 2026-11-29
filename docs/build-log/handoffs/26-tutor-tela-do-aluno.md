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
- ⚠️ **Fora de escopo por decisão do usuário (27/11/2026): celular.** `expo/fetch` (`streamFetch.native.ts` só
  compila) e o layout em largura de celular não foram exercidos. Também sem prova: revogar a **matrícula** com a
  tela aberta (provei com o plano, mesmo caminho de erro)
- ⚠️ **Automação roda com `document.hidden = true`**: cliquei por `.click()`/`find`, então o `enterStyle` do
  Tamagui não foi testado em tela viva. Vale um clique humano
- ⚠️ `data-testid` não chega ao DOM em `<Link>` (os botões "Perguntar ao tutor…" e "Resumir esta aula" na aula
  não têm o id); Playwright deve achar por texto
- ⚠️ A aba "Referências" não deduplica trechos do mesmo documento; sem paginação
- ⚠️ Sem teste Playwright da tela; o canário da 25 (script HTTP) segue sendo a prova de isolamento
- 🔴 Seguem os de produção (23/25): imagem do banco com pgvector antes do deploy; stream no domínio real (TLS,
  máquina de produção); LGPD da DeepSeek com aluno real

## Segunda passada, só web (27/11/2026)

Com build de produção local (`one build` + `one serve`, Postgres/Ollama/DeepSeek reais):

- ✅ resumo de **documento** na tela, **429** (frase + pergunta devolvida ao campo), **"Parar"** no meio (o banco
  guarda exatamente o texto que ficou na tela, `finishReason = aborted`) e antes do primeiro texto
- ✅ **canário 31/31 contra o build de produção** (`CANARY_BASE=http://localhost:8092`)
- ✅ **atrás de um Caddy local** (`caddy:2-alpine`, HTTP puro): stream em 50 pedaços ao longo de 1,9 s e o abort
  atravessa o proxy
- 🔧 **Corrigido**: (a) o compositor `sticky` parava no meio da conversa — `flex={1}` com base zero deixava o
  painel da altura da janela; (b) Markdown cru na tela (`**`) → prompt pede texto puro e `plainText()` limpa o
  que escapar; (c) no cancelamento o servidor escrevia num stream fechado (`Controller is already closed`) e
  `gen.return()` podia pular a gravação parcial → agora esvazia o gerador; (d) resumo interrompido passa a gravar
  a parte que saiu; (e) "Parar" antes de o servidor responder mostrava "Algo deu errado" → "Resposta interrompida."
- ⚠️ **No `bun dev` o abort não chega ao servidor** (nem `request.signal`, nem o `cancel` do stream disparam):
  em desenvolvimento, "Parar" congela a tela mas o LLM termina e a resposta inteira é gravada. No build de
  produção chega em ~35 ms. **Testar cancelamento só no build de produção**
- **350 testes** (+2); tsc limpo

## Contrato pro próximo

Fim da série do tutor. Antes do deploy: `docker compose up -d --build db` (com `backup.sh`), conferir
`curl -N` do stream pelo domínio e `TUTOR_*` + `DEEPSEEK_API_KEY` no `app.env` do servidor. ⚠️ O `deploy.sh`
não envia o `docker-compose.yml` nem a pasta `postgres/` ao servidor e não reconstrói o banco, e o Ollama
(embeddings) **não existe** no `deploy/aws/docker-compose.yml`: onde os modelos rodam em produção segue em
aberto (`STATE`, pendências). Agendador para `tutor-ingest` e `expire-subscriptions` continua faltando.

## Terceira passada: pendências fechadas (28/11/2026)

`bun dev`, navegador embutido **visível** (sem `document.hidden`), conta Assinante, curso `aquisicao-sem-anuncio`:

- ✅ **Largura de celular (375×812, web)**: abas cabem, compositor acima da barra de baixo, resposta em stream
  e fontes legíveis. Celular *nativo* (`expo/fetch`) segue fora de escopo
- ✅ **Clique e digitação reais** (eventos de mouse/teclado, não `.click()`): enviar, Enter, trocar de aba,
  buscar referências, "Resumir esta aula" saindo da aula
- 🔧 **Corrigido: matrícula revogada com a tela aberta não trocava a tela para o estado bloqueado.** O 403 chegava
  certo ("Comece o curso para conversar com o tutor.", pergunta de volta ao campo), mas `useTutorChat` invalidava
  só `keys.courses()` (`['u', id, 'courses']`) e a tela lê `keys.course(slug)` (`['u', id, 'course', slug]`):
  prefixos diferentes, a tela nunca relia. Agora invalida os dois, e a tela vira "Comece o curso primeiro" + "Ir
  para o curso" sozinha. Valia também para o plano do tutor perdido (a prova de 20/11 viu só a mensagem de erro)
- 🔧 **Referências deduplicadas**: `toReferences` deixa um cartão por (documento, página), o mais relevante, na
  ordem da busca. Teste unitário; os dados locais não têm dois trechos no mesmo par, então na tela não aparece
- 🔧 **`data-testid` de "Perguntar ao tutor…" e "Resumir esta aula" saiu do `<Link>` para o `Button`**: conferido
  no DOM
- **358 testes**; tsc limpo

Segue aberto: `expo/fetch` e layout no app nativo (fora de escopo), `curl -N` pelo domínio real (depende de
ligar o tutor num curso em produção), Referências sem paginação, sem teste Playwright da tela. A pendência de LGPD
da DeepSeek perdeu o objeto: o chat de produção roda no Cloudflare Workers AI.
