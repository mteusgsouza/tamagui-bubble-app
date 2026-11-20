# Fase 23 — Tutor IA: fundação (pgvector, schema, gate, provedores)

**Status:** ✅ pronta e provada em runtime em 20/11/2026 (falta só o stream atrás do Caddy, no deploy) ([handoff](../handoffs/23-tutor-fundacao.md);
duas divergências deste plano estão lá: `TutorLockReason` à parte e `TUTOR_*` fora do bloco `env`) ·
**Pré-requisito humano:** chave de API da DeepSeek (teste) e
Ollama instalado com `ollama pull bge-m3` · **Depende de:** 19 (matrícula) — nada da 20–22

> Planejada em 18/11/2026. As fases **23 → 24 → 25 → 26** constroem o tutor IA por curso,
> em série: cada uma consome o contrato da anterior. Esta não tem IA visível ainda — ela
> deixa pronto o banco, o gate e os dois adaptadores de provedor.

## Objetivo

Deixar o terreno do tutor IA pronto: pgvector em dev e produção, as tabelas do tutor, a
regra de acesso pura com teste, e adaptadores de LLM e embeddings que falam o protocolo
compatível com OpenAI.

## Por que esta fase existe

O produto ganha um **tutor por curso**: o aluno com o plano certo conversa com um
assistente que só conhece o material daquele curso — tira dúvida, resume aula, acha
referência (documento + página ou aula). O tutor é o criador (o app é de criador único).

🔴 **O risco central é vazamento entre cursos.** O bot de um curso não pode responder com
material de outro. As seis camadas de isolamento estão na seção "Isolamento" abaixo; três
delas nascem nesta fase (o tipo `TutorScope`, a FK composta, o gate).

Hoje não existe nada de IA: nenhum SDK, nenhuma variável, nenhuma coluna de embedding. O
`docker-compose.yml` de dev usa a imagem `pgvector/pgvector:pg16`, mas a extensão **nunca
foi habilitada** (`src/database/init.sql` só cria `pg_trgm`). Produção usa
`postgres:17-alpine`, que **não tem pgvector**, numa máquina de 1 GB de RAM.

## Decisões travadas (do usuário, 18/11/2026)

| Decisão | Escolha | Consequência |
|---|---|---|
| Quem usa o tutor | **Plano específico, escolhido por curso** | Regra: matrícula ativa no curso **e** assinatura ativa do plano do tutor |
| Material da v1 | PDF, TXT e MD enviados pelo tutor + `lesson.body` | Transcrição de vídeo/áudio fica fora |
| LLM | **DeepSeek (API) para testar; destino é LLM local** | Sem Claude. Código fala o protocolo **compatível com OpenAI** |
| Embeddings | **Ollama local com `bge-m3`** (1024 dim, multilíngue) | A DeepSeek não tem API de embeddings |
| Fidelidade | Só responde com base nas fontes, cita [n], diz "não encontrei" | Padrão; não foi perguntado ao usuário |

**Por que exigir a matrícula além do plano:** sem ela, um assinante do plano do tutor
leria pelo bot um curso vendido à parte (`subscriberAccess = 'none'`) que ele não
comprou. O tutor nunca pode abrir mais do que `courseAccess` já abre.

**Por que o protocolo compatível com OpenAI:** DeepSeek, Ollama, LM Studio, vLLM e
llama.cpp expõem `/v1/chat/completions` e `/v1/embeddings` no mesmo formato. Trocar de
provedor (inclusive para o LLM local) vira troca de variável de ambiente, sem código.

## Isolamento por curso — as seis camadas (vale para 23–26)

1. **O escopo nasce no servidor.** `courseId` vem da URL → `tutorAccess` →
   `resolveTutorScope()` devolve um `TutorScope` (tipo *branded*, sem outro construtor).
   Busca, resumo e thread só aceitam `TutorScope`, nunca `courseId` solto.
2. **`courseId` em toda linha, amarrado por FK composta** — `tutorChunk(documentId,
   courseId) → tutorDocument(id, courseId)`. Um chunk não consegue dizer que é de outro
   curso, nem por bug de ingestão.
3. **Uma única consulta lê `tutorChunk`** (Fase 25), com o filtro do escopo; o resultado
   ainda é conferido em JS e chunk de outro curso vira exceção + log.
4. **O modelo não tem ferramentas.** O servidor decide o que buscar; prompt injection não
   tem a quem pedir outro curso.
5. **Conversa presa ao curso** — `tutorThread(userId, courseId)`, acesso revalidado a cada
   mensagem.
6. **Teste com canário** (Fase 25): dois cursos com frases únicas; nunca cruzam.

## Escopo

### 1. pgvector em dev e em produção

- **Dev:** `docker-compose.yml` → `pgvector/pgvector:pg17`, alinhando com produção (hoje
  dev é 16 e produção 17). Exige `bun backend:clean` — volume de pg16 não sobe em pg17.
  Acrescentar `CREATE EXTENSION IF NOT EXISTS vector;` ao `init.sql`.
- **Dev:** serviço `ollama` (imagem `ollama/ollama`, volume para os modelos, porta 11434)
  no mesmo compose. Alternativa válida: Ollama nativo no Windows (usa a GPU); aí a URL da
  WSL muda — registrar no handoff qual foi usada.
- **Produção:** `deploy/aws/postgres/Dockerfile` partindo de `postgres:17-alpine` e
  compilando o pgvector; `deploy/aws/docker-compose.yml` passa a construir essa imagem.
  🔴 **Não trocar para a imagem Debian do pgvector**: mudar musl → glibc com o mesmo
  diretório de dados muda as collations e arrisca os índices de texto existentes.
- **A migration habilita a extensão**, porque o `init.sql` só roda em volume novo. O
  `drizzle-kit generate` não emite `CREATE EXTENSION`: escreva uma migration TS à mão com
  timestamp **anterior** à gerada (precedente:
  `src/database/migrations/20260923115502_publishedat_backfill.ts`). Confira em
  `scripts/migrate/sync-drizzle.ts` e no runner como a ordem é decidida antes de confiar
  no nome.

### 2. Schema

O Drizzle instalado já tem `vector` e `cosineDistance` em `drizzle-orm/pg-core`. Enums
são `text(..., { enum })` (decisão 6). FKs de usuário apontam para `userPublic`
(invariante 2).

```ts
// schema-public.ts
course {
  tutorEnabled: boolean().notNull().default(false),
  tutorPlanId: text().references(() => plan.id),   // obrigatório para ligar (validado na escrita)
}

tutorDocument {                       // id 'tdoc-…'
  courseId → course (cascade), lessonId? → lesson (cascade),
  sourceType: 'upload' | 'lesson-body', mediaId? → media, title,
  published: boolean default true,    // o tutor pode esconder do bot
  status: 'pending' | 'processing' | 'ready' | 'failed' default 'pending',
  error?, contentHash?, chunkCount default 0, embeddingModel?,
  claimedAt?, processedAt?, createdAt
  // unique (id, courseId) — alvo da FK composta
  // unique (lessonId) WHERE sourceType = 'lesson-body'
}

tutorThread  { userId → userPublic, courseId → course (cascade), title, createdAt, updatedAt }
             // índice (userId, courseId, updatedAt)
tutorMessage { threadId → tutorThread (cascade), role: 'user' | 'assistant',
               mode: 'chat' | 'summary', content, citations jsonb,
               inputTokens?, outputTokens?, model?, finishReason?, createdAt }
             // índice (threadId, createdAt)

// schema-private.ts — só o servidor lê
tutorChunk {
  courseId NOT NULL, documentId, ordinal, page?, heading?, content, tokenCount,
  embedding: vector({ dimensions: 1024 }), embeddingModel,
  tsv: tsvector GENERATED ALWAYS AS (to_tsvector('portuguese', content)) STORED,
  // FOREIGN KEY (documentId, courseId) → tutorDocument(id, courseId) ON DELETE CASCADE
  // btree (courseId) · GIN (tsv) · sem HNSW na v1 (KNN exato por curso)
}
```

`tsvector` não é tipo nativo do Drizzle: `customType`. Sem HNSW de propósito — um curso
tem poucos milhares de chunks, e o KNN exato sobre eles é rápido e tem recall perfeito
(o índice HNSW com filtro por `courseId` perde resultados sem `iterative_scan`).

### 3. O gate: `tutorAccess` em `contentAccess.ts`

**Uma regra, um lugar** (invariante 3): a função mora em
`src/server/access/contentAccess.ts`, é pura e chama `courseAccess` — não copia.

```
privilegiado (admin / dono)        → libera (o tutor testa o próprio bot)
!course.tutorEnabled               → nega 'tutor-disabled'
courseAccess(...) negou            → devolve o mesmo motivo (needs-enrollment etc.)
!viewer.plans.has(`${feedOwnerId}:${tutorPlanId}`) → nega 'needs-tutor-plan'
                                   → libera
```

`LockReason` ganha `'tutor-disabled' | 'needs-tutor-plan'` — confira os `switch` sobre
`LockReason` na tela para não deixar caso sem tratamento.

### 4. Adaptadores de provedor (`src/server/ai/`)

`fetch` puro, no padrão de `src/server/email/send.ts` — sem SDK.

- `llm.ts` — `chat({ messages, stream, signal })` contra `${TUTOR_LLM_BASE_URL}/chat/completions`.
  Com `stream: true`, parser de SSE devolvendo um `AsyncIterable` de deltas de texto e,
  no fim, `usage` e `finish_reason`. **Ignora `reasoning_content`** (o `deepseek-reasoner`
  manda o raciocínio nesse campo).
- `embeddings.ts` — `embed(texts[])` contra `${TUTOR_EMBED_BASE_URL}/embeddings`, em lotes;
  confere que a dimensão devolvida é `TUTOR_EMBED_DIM` e falha alto se não for.
- Sem provedor configurado: as funções devolvem um resultado `{ ok: false, reason:
  'no-provider' }` em vez de lançar — igual ao `emailConfigured()` da Fase 22.

### 5. Variáveis de ambiente

No bloco `env` do `package.json` → `bun env:update` (gera `src/server/env-server.ts`);
mapa em `.env.local.example`. **Uma variável mora em um arquivo só** (invariante 6): as
URLs e modelos de dev vão em `.env.development`, as chaves em `.env.local`.

| Variável | Dev (exemplo) |
|---|---|
| `TUTOR_LLM_BASE_URL` | `https://api.deepseek.com/v1` |
| `TUTOR_LLM_API_KEY` | chave DeepSeek (`.env.local`) |
| `TUTOR_LLM_MODEL` | `deepseek-chat` |
| `TUTOR_EMBED_BASE_URL` | `http://localhost:11434/v1` |
| `TUTOR_EMBED_API_KEY` | vazio (Ollama não pede) |
| `TUTOR_EMBED_MODEL` | `bge-m3` |
| `TUTOR_EMBED_DIM` | `1024` |
| `TUTOR_DAILY_LIMIT` | `40` |
| `TUTOR_MIN_SCORE` | calibrado na Fase 25 |
| `TUTOR_CONTEXT_BUDGET` | `24000` (tokens por lote de resumo) |

### 6. Prova dos provedores e do streaming

- `scripts/tutor-smoke.ts` (`bun run:dev scripts/tutor-smoke.ts`): uma resposta da
  DeepSeek em stream e um embedding do Ollama com 1024 dimensões.
- **Rota de teste de stream** (`app/api/tutor/_stream-test+api.ts` ou similar, só em dev):
  devolve um `text/event-stream` com um evento por segundo. Provar que **One + Caddy +
  navegador** entregam aos poucos, não tudo no fim. No nativo, o cliente usa `expo/fetch`
  (lê o corpo como stream no SDK 55). 🔴 Se o One acumular a resposta, registrar no
  handoff: o plano B da Fase 25 é JSON sem stream.

## Qualidade e teste

- **Tabela-verdade de `tutorAccess`** em `src/test/unit/content-access.test.ts`: tutor
  desligado; sem matrícula com plano; matrícula sem plano; plano errado; matrícula
  revogada; curso público sem plano; admin e dono passando com tutor desligado.
- Teste de unidade do parser de SSE (evento partido em dois chunks, `[DONE]`, linha de
  comentário, `reasoning_content` ignorado).
- **Sem `any` em código novo.**

## Verificação

1. `bun backend:clean && bun backend` → migrations aplicadas; `\dx` no psql mostra `vector`
2. `\d "tutorChunk"` mostra a FK composta, `embedding vector(1024)` e `tsv` gerada
3. Build da imagem de produção do Postgres → `CREATE EXTENSION vector` funciona nela
4. `bun run:dev scripts/tutor-smoke.ts` → texto da DeepSeek chegando em pedaços + vetor de 1024
5. Rota de teste de stream aberta no navegador → eventos chegam **um por segundo**
6. `bun check types` limpo (ler a saída) · `bun test:unit` passando
7. **Comitar a versão funcionando**, com "Conhecido e NÃO resolvido"

## Contrato pro próximo (Fase 24)

`tutorDocument`/`tutorChunk` prontos, `embed()` funcionando, `TUTOR_EMBED_*` lidas de
`env-server.ts`. A Fase 24 não deve precisar mexer em schema além de ajustes.

## Não é desta fase

- Ingestão, upload de PDF, admin do tutor → Fase 24
- Busca, prompt, rotas do chat → Fase 25
- Qualquer tela do aluno → Fase 26
- **Onde roda o modelo em produção** — decisão em aberto no `STATE` (a máquina de 1 GB não
  aguenta modelo nenhum)
