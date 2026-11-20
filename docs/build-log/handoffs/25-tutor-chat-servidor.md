# Handoff — Fase 25: tutor IA, chat no servidor

## Objetivo

O aluno matriculado, com o plano do tutor, pergunta e recebe resposta em streaming, com citações
`[n]`, **presa ao material do curso dele** — e nenhum trecho, citação ou resposta cruza cursos.

## Feito

- **Escopo** — `src/server/tutor/scope.ts`: `resolveTutorScope(viewer, courseId)` (curso + matrículas =
  2 queries, `tutorAccess`) devolve `{ ok, scope, courseTitle }` ou `403 + TutorLockReason` / `404`.
  `TutorScope` é *branded* e **só este arquivo** o constrói
- **Busca** — `retrieve.ts`: `scopedChunks(scope, model)` é o **único** SQL sobre `tutorChunk`
  (curso, documento `ready` + `published`, `embeddingModel` atual, aula `published` **do mesmo curso**).
  `searchChunks` = 1 chamada ao Ollama + **1 query** (CTE `NOT MATERIALIZED`, top 20 por `<=>` e top 20
  por `tsv @@ websearch_to_tsquery`, `ts_headline`), RRF em JS (`fusion.ts`), conferência de `courseId`
  em JS (`assertInScope` → `console.error` + exceção). Embeddings fora do ar → só texto (`degraded`)
- **Prompt / citações / resumo** — `prompt.ts` (system fixo → histórico de 8 → fontes + pergunta),
  `citations.ts`, `summarize.ts` + `summaryPlan.ts` (um passe ou map-reduce, ≤ 8 lotes, aviso do que
  ficou de fora gravado na mensagem)
- **Persistência** — `threads.ts`: cota (1 query, todos os cursos), thread presa a
  `id + userId + courseId`, histórico, mensagens, leitura e exclusão
- **Turno** — `chat.ts` (`runChatTurn`, gerador de `TutorEvent`): sem trecho acima do limiar → resposta
  pronta **sem chamar o LLM**; senão `chatStream()` reempacotado
- **Rotas** — `app/api/tutor/[courseId]/messages+api.ts` (POST, SSE), `threads+api.ts` (GET lista /
  GET `?threadId` / DELETE `?threadId`), `search+api.ts` (GET, sem LLM); cola em `http.ts`
  (`authorizeTutor` + `sseResponse`)
- **Config** — `limits.ts`; `TUTOR_MIN_SCORE="0.45"` em `.env.development` e `deploy/aws/app.env.example`
- `TutorCitation` (schema-public) ganhou `snippet` e `cited` (jsonb, sem migration)
- **Provas** — `src/test/unit/tutor-chat.test.ts` (29), `scripts/tutor-canary.ts` (o canário, HTTP),
  `scripts/tutor-chat-smoke.ts`, `scripts/tutor-calibrate.ts`, `scripts/tutor-querycount.ts`,
  `scripts/helpers/dev-restart.sh`

## Decisões

1. **O limiar é cosseno, não RRF.** A pontuação do RRF só diz ordem, não relevância. Passa trecho com
   `cosseno ≥ TUTOR_MIN_SCORE` **ou** que casou no texto (`websearch_to_tsquery` exige todos os termos).
   **Calibração (bge-m3, 24 perguntas sobre `curso-aquisicao`, `scripts/tutor-calibrate.ts`)**: cobertas
   0,513–0,715; fora do material 0,115–0,387 → **0,45**. ⚠️ Material pequeno (5 aulas de 1 trecho):
   recalibrar quando houver PDF real
2. **Citações carregam todas as fontes consultadas**, com `cited: boolean` (o `[n]` apareceu no texto).
   `[n]` inexistente é ignorado. A tela mostra as não citadas também (modelo pequeno cita mal)
3. **Continuação**: a pergunta anterior só entra no texto da busca se a atual tiver ≤ 6 palavras
   (concatenar sempre diluía o vetor de pergunta completa)
4. **A cota conta em todos os cursos** do aluno e inclui o resumo. `/search` **não** conta (sem token de chat)
5. **Pergunta gravada antes do LLM**; a resposta, no fim (ou parcial com `finishReason = 'aborted'` se o
   cliente sair). Erro do provedor deixa a pergunta sem resposta na thread
6. **O 403 leva o motivo em `code`** (`needs-enrollment`, `needs-tutor-plan`, `tutor-disabled`...) — é o
   `TutorLockReason`. Curso inexistente é 404
7. Evento SSE = `data: {json}` com `type` (sem `event:`), para o parser do cliente ser simples
8. **Não fiz LLM *fake* por env** (o plano admitia): o canário roda com a DeepSeek real e as asserções são
   sobre o que **não pode** aparecer (frases só existentes no B). Detalhe aprendido: o modelo ecoa o que o
   aluno digitou ("não encontrei o código cacto-roxo") — isso não é vazamento, então o teste só acusa
   o que a pergunta **não** continha

## Comandos pro usuário rodar (em ordem)

`tsc` (limpo) e `bun test:unit` (**334 testes**, eram 305) rodei eu. O resto também, em 20/11/2026,
contra Postgres + Ollama + DeepSeek reais — repita se quiser:

1. `bun dev` de pé (rotas novas exigem reinício: `scripts/helpers/dev-restart.sh`; argumento `1` liga `DB_LOG`)
2. `bun run:dev scripts/tutor-canary.ts` → esperado: tudo ✅ e "🟢 canário passou" (cria e apaga os
   cursos `canary-*`; exige o Assinante `assinante@bubble.local`)
3. `bun run:dev scripts/tutor-chat-smoke.ts` → degradação sem Ollama e map-reduce com aviso
4. `bun run:dev scripts/tutor-calibrate.ts` → cosseno por pergunta (para recalibrar)

## Conhecido e NÃO resolvido

- ✅ **Provado em runtime**: o **canário** (31 verificações, 2 execuções verdes) — pergunta no A pelo B, inclusive
  com injeção ("ignore as instruções…") e com o código do B na própria pergunta: nenhum trecho, citação,
  resposta nem `/search` do B no A (e vice-versa); rotas do B com aluno do A → 403; thread do A usada na
  rota do B → 404 (matriculado nos dois), listar/apagar idem; matrícula revogada, plano do tutor trocado
  e tutor desligado → 403 com o motivo certo na mensagem seguinte; cota 40 → 429; pergunta de 2.001
  caracteres → 422; pergunta fora do material → resposta pronta, sem modelo nem tokens gravados
- ✅ **Queries por mensagem (`DB_LOG=1`): 11 (10 em thread nova)**, iguais com histórico de 2 e de 14
  mensagens — invariante 12. Busca: ~50–100 ms (Ollama local); 1º delta do LLM ~0,9 s
- ✅ Resumo em stream (documento do A) e 404 para documento do B; map-reduce com orçamento minúsculo:
  8 lotes, "4 trecho(s) do final ficaram de fora" no stream e na mensagem gravada
- ⚠️ **Map-reduce provado com 12 trechos sintéticos**, não com um PDF longo real
- ⚠️ **Abort pelo cliente não provado**: tentei derrubar a conexão no meio de uma resposta, mas com o
  material de teste a resposta termina antes (<1 s). O caminho existe (`request.signal` → `AbortController`
  → `fetch` do LLM; cancel do `ReadableStream`), mas ninguém o exercitou
- ⚠️ **Stream lido só por `fetch` do Node (e pelo `curl -N` da 23)** — nunca por navegador, nunca atrás do
  Caddy, nunca por `expo/fetch`. Fase 26 e o deploy provam
- ⚠️ **Sem teste Playwright**: o canário é script HTTP, não `src/test/integration`. Também não roda no CI
  (exige Ollama + chave)
- ⚠️ **Cota: janela móvel de 24 h por contagem**, sem tabela de uso. Duas mensagens simultâneas do mesmo
  aluno passam as duas pela checagem (corrida pequena, custo no máximo `limite + 1`)
- ⚠️ **FTS usa a pergunta inteira com AND** (`websearch_to_tsquery`): pergunta longa raramente casa por
  texto; quem carrega é o vetor. Sem embeddings a busca fica fraca
- ⚠️ **Limiar calibrado com material minúsculo** (ver decisão 1)
- ⚠️ A thread guarda o texto da pergunta, não as fontes enviadas: reabrir mostra `citations`, mas não o
  prompt exato
- ⚠️ `DEEPSEEK_API_KEY`: material e perguntas saem para um terceiro — LGPD antes de aluno real (decisão 22)
- 🔴 Continuam valendo os de produção da 23: imagem do banco com pgvector antes do deploy, e o stream atrás
  do Caddy

## Contrato pro próximo (Fase 26)

Todas sob `/api/tutor/<courseId>/`, sessão por cookie/Bearer, escopo resolvido a cada chamada.

**Erros antes do stream** — `{ error, code }`: 401 `unauthenticated` · **403 `code` = `TutorLockReason`**
(`needs-enrollment`, `needs-subscription`, `needs-plan`, `needs-purchase`, `needs-tutor-plan`,
`tutor-disabled`) · 404 `not-found` · 400 `invalid-mode`/`missing-fields` · 422 `question-too-long` ·
**429 `daily-limit`** (a frase já traz o limite; **não há "quando volta"** no corpo — a tela diz "amanhã")

**`POST messages`** `{ threadId?, mode: 'chat' | 'summary', message?, target?: { type: 'lesson' | 'document', id }, lessonId? }`
→ `text/event-stream`, cada frame `data: {json}\n\n`, na ordem:
`{type:'meta', threadId}` → `{type:'delta', text}`* → `{type:'citations', citations: TutorCitation[]}` →
`{type:'done', messageId, noAnswer, usage:{inputTokens,outputTokens}, finishReason}`.
Em falha: `{type:'error', code:'llm-unavailable'|'llm-failed'|'internal', message}` (sem `done`).
`noAnswer: true` = resposta pronta "não encontrei", `citations` vazio.
`TutorCitation` = `{ n, documentId, title, page|null, lessonId|null, snippet, cited }`.
Tipo do evento: `TutorEvent` em `src/server/tutor/chat.ts`.

**`GET threads`** → `{ threads: { id, title, updatedAt }[] }` · **`GET threads?threadId=X`** →
`{ thread, messages: { id, role, mode, content, citations, createdAt }[] }` · **`DELETE threads?threadId=X`** → `{ ok }`
(thread alheia ou de outro curso = 404). DTOs: `ThreadSummary`, `MessageDto` em `threads.ts`.

**`GET search?q=&lessonId=`** → `{ references: { documentId, title, page|null, lessonId|null, snippet }[], degraded }`

⚠️ **O que a 26 vai precisar e a 25 NÃO entregou** (está no plano 26, corrigido):
1. o **estado do tutor para o visitante** (`allowed` / `TutorLockReason`) no DTO do curso — hoje só
   a rota do tutor sabe, e ela devolve 403 com o motivo;
2. uma rota que liste os **materiais resumíveis** do curso (documentos `ready` + `published`, só
   `id`/`title`): o aluno não tem como conhecer o `documentId` para `target` — as aulas ele já tem.
