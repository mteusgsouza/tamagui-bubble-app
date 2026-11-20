# Fase 24 — Tutor IA: ingestão do material (admin)

**Status:** 🟡 código escrito em 20/11/2026, provas de runtime pendentes ([handoff](../handoffs/24-tutor-ingestao.md);
divergência: a aula só vira documento com o tutor ligado) · **Pré-requisito humano:** o mesmo da 23 (Ollama com `bge-m3`
rodando) · **Depende de:** 23 (tabelas do tutor, `embed()`, pgvector)

> **Corrigido pela Fase 23 (20/11/2026) — leia antes de começar:**
>
> - `tutorChunk` tem `id bigint identity` e **unique `(documentId, ordinal)`**: o job que
>   regrava um documento apaga os chunks antigos **na mesma transação** em que insere os
>   novos, senão o unique estoura. `tsv` é coluna gerada — **nunca** entra num `INSERT`.
> - `embed(texts, signal?)` já faz lotes de 32 (`EMBED_BATCH_SIZE`) e devolve vetores **na
>   ordem da entrada**. Não reimplemente o lote. **Dimensão errada lança** (não devolve
>   `{ ok:false }`): deixe o job cair em `failed` com a mensagem, não engula.
> - O vetor entra no Drizzle como `number[]`; a constante da dimensão é
>   `TUTOR_EMBED_DIMENSIONS` em `schema-private.ts`.
> - `TUTOR_*` **não** passam por `env-server.ts`: são lidas por `src/server/ai/config.ts`
>   direto de `process.env` (o bloco `env` do `package.json` gravaria a chave vazia no
>   `.env` e duplicaria a variável — invariante 6). Para o mesmo lugar, `embedConfig()`
>   devolve `null` sem provedor.
> - **Validar `tutorEnabled` com `tutorPlanId` é desta fase** (a 23 só criou as colunas):
>   a escrita do curso no admin deve recusar ligar sem plano, e o plano tem que existir e
>   ser do criador. O gate já falha para o lado que fecha se isso escapar.
> - `tutorDocument` tem **unique parcial em `lessonId` onde `sourceType = 'lesson-body'`**:
>   dá para `INSERT ... ON CONFLICT (lessonId) WHERE "sourceType" = 'lesson-body'`.

## Objetivo

O tutor sobe PDF, TXT ou MD no curso, o texto das aulas entra sozinho, e tudo vira chunk
com embedding em `tutorChunk` — com status visível no admin.

## Por que esta fase existe

Sem material indexado o bot não tem o que responder. E hoje **o app recusa PDF**:
`src/constants/media.ts` só aceita foto, vídeo e áudio, e
`src/test/unit/media-constants.test.ts` garante que `application/pdf` é rejeitado.

O texto da aula já existe (`lesson.body`, texto puro, Fase 18) — só não está indexado.

## Escopo

### 1. Mídia do tipo `document`

- `MEDIA_KINDS` e `MediaKind` (`src/data/enums`) ganham `'document'`. `media.kind` é
  `text` no banco, então **não há migration** para o valor novo.
- `ALLOWED_MIME.document = ['application/pdf', 'text/plain', 'text/markdown']`,
  `MAX_UPLOAD_BYTES.document = 30 MB`, extensões `pdf`/`txt`/`md`.
- `media-constants.test.ts`: PDF passa a valer **só** como `document` (continua recusado
  como foto/vídeo/áudio).
- `app/api/media/upload-url+api.ts` e `complete+api.ts` aceitam o tipo novo. Quem sobe
  continua sendo `canUploadMedia` (admin ou `MASTER_USER_ID`).
- ⚠️ Documento do tutor **não vira portão** em `mediaAccess.collectGates` nesta fase: o
  aluno não baixa o PDF (ver "Não é desta fase"). Mídia sem portão é negada a quem não é
  dono — o default fecha, e é o que se quer.

### 2. O pipeline (`src/server/tutor/ingest/`)

- `extract.ts` — `unpdf` (dependência nova; roda em Node/Bun, sem binário nativo), texto
  **por página**. TXT/MD lidos direto. PDF sem texto (escaneado) → `failed` com
  "Este PDF é uma imagem escaneada — o tutor não consegue ler o texto dele."
- `chunk.ts` — ~800 tokens com ~100 de sobreposição (estimativa por caracteres, ~4 por
  token em pt-BR), quebrando em parágrafo e título antes de quebrar no meio; cada chunk
  guarda `page` e o `heading` mais próximo. Função **pura**, com teste.
- `job.ts` — `runTutorIngestJob()`:
  - **reivindica um documento por vez**: `UPDATE ... SET status = 'processing',
    claimedAt = now() WHERE id = (SELECT id ... WHERE status = 'pending' OR (status =
    'processing' AND claimedAt < now() - interval '15 minutes') LIMIT 1 FOR UPDATE SKIP
    LOCKED) RETURNING *`. Mesmo espírito da reivindicação de `announceJob.ts`
  - baixa → extrai → chunk → `embed()` em lotes → **numa transação**: apaga os chunks
    antigos do documento e insere os novos, grava `ready`, `chunkCount`,
    `embeddingModel`, `processedAt`
  - erro → `failed` com mensagem legível em `error`; nunca deixa chunk pela metade
  - processa um por vez e para quando não há mais pendentes (a máquina tem 1 GB)

### 3. Disparo — sem fila, três gatilhos

1. **Fire-and-forget** depois de criar o documento (no `complete` do upload e ao salvar
   aula): `void runTutorIngestJob().catch(log)`. Funciona porque produção é um processo
   Node de vida longa (`bun one serve`)
2. **`app/api/cron/tutor-ingest+api.ts`**, com `Bearer CRON_SECRET` — rede de segurança.
   ⚠️ É o quarto cron: se a duplicação incomodar, extraia o esqueleto comum (a Fase 22 já
   pedia isso). E ninguém agenda cron em produção ainda — pendência do `STATE`
3. **Botão "reprocessar"** no admin

### 4. Leitura do arquivo pelo servidor — exceção consciente

O job baixa o PDF do R2 com GET assinado (`getSignedPlaybackUrl` de
`src/server/storage/r2.ts` + `fetch`). 🔴 **Isto contraria a invariante 5 / decisão 12**
("bytes de mídia não passam pelo servidor do app"). A exceção é necessária — extrair texto
exige os bytes — e tem de ser **registrada no `STATE`** como exceção nomeada, restrita ao
job de ingestão. Teto de 30 MB por causa dos 1 GB de RAM.

### 5. Aula → documento

Em `src/server/content/adminCourses.ts`, no insert da aula (~l.369) e no update (~l.449),
`syncLessonTutorDocument(tx, lesson)`: upsert do `tutorDocument` com `sourceType =
'lesson-body'` e `contentHash = sha256(título + body)`. Hash mudou → `pending`. Body vazio
→ documento sem chunks (apaga os antigos). Aula apagada → cascade leva tudo.

A publicação **não** é copiada para o documento: a busca (Fase 25) junta `lesson` e exige
`lesson.published`. Assim despublicar a aula tira o texto do bot na hora, sem reindexar.

### 6. Troca de modelo de embeddings = reindex

Documento `ready` com `embeddingModel <> TUTOR_EMBED_MODEL` volta para `pending` (o job
confere ao começar). Trocar Ollama por outra coisa, ou `bge-m3` por outro modelo, reindexa
sozinho. Se a dimensão mudar, é migration — registrar no handoff.

### 7. Admin

- Seção **"Tutor"** em `app/(app)/admin/courses/[courseId].tsx`: ligar/desligar, escolher
  o plano (ligar sem plano é recusado pelo servidor), subir material (reaproveitar
  `useMediaUpload` + `pickFile`), lista com título, origem (upload/aula), status, erro,
  nº de chunks, publicar/esconder, reprocessar, apagar.
- Rota `app/api/admin/tutor/[courseId]+api.ts` (GET lista + config, POST ações), com
  `requireContentAdmin` relendo a role do Postgres. Cliente em `src/data/client/api.ts`.
- Status `pending`/`processing` atualiza por `refetchInterval` enquanto houver pendente.
  Spinner só com `isPending` (invariante 10).

## Qualidade e teste

- Testes de unidade: `chunk.ts` (sobreposição, página preservada, parágrafo gigante,
  texto vazio), detecção de PDF sem texto, `syncLessonTutorDocument` decidindo pelo hash.
- **Prova no Postgres** (script, como `announce-smoke.ts`): rodar o job duas vezes não
  duplica chunk; documento em `processing` velho é retomado; FK composta recusa um chunk
  com `courseId` diferente do documento.
- Número constante de queries nas rotas do admin (invariante 12, `DB_LOG=1`).
- **Sem `any` em código novo.**

## Verificação

1. **No navegador** (upload só se prova no navegador — lição da Fase 5): subir um PDF no
   admin → `pending` → `ready`, com nº de chunks
2. Salvar uma aula com texto → documento `lesson-body` aparece e fica `ready`
3. `SELECT "courseId", count(*) FROM "tutorChunk" GROUP BY 1` bate com o esperado
4. Subir um PDF escaneado → `failed` com a mensagem clara
5. Editar o texto da aula → reindexa; salvar sem mudar → não reindexa
6. Trocar `TUTOR_EMBED_MODEL` → documentos voltam a `pending` e reindexam
7. `bun check types` limpo · `bun test:unit` passando
8. **Comitar a versão funcionando**, com "Conhecido e NÃO resolvido"

## Contrato pro próximo (Fase 25)

Chunks com `courseId`, `page`, `heading`, `embedding` e `tsv` preenchidos para documentos
`ready`; regra de visibilidade: documento `published` **e**, se vier de aula,
`lesson.published`.

## Não é desta fase

- **O aluno baixar o PDF citado** — exige um portão novo em `mediaAccess.collectGates`
  (documento do tutor → curso, só matrícula). Fica para depois da v1
- Transcrição de vídeo/áudio
- OCR de PDF escaneado
- DOCX/PPTX
