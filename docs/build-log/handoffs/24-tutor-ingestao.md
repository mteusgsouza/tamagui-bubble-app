# Handoff — Fase 24: tutor IA, ingestão do material

## Objetivo

O tutor sobe PDF, TXT ou MD no curso, o texto das aulas entra sozinho, e tudo vira chunk com
embedding em `tutorChunk` — com status visível no admin.

## Feito

- **Mídia `document`** — `media.kind` ganhou `'document'` (enum só de TypeScript: **sem
  migration**); `ALLOWED_MIME`/`MAX_UPLOAD_BYTES` (30 MB)/extensões em `src/constants/media.ts`.
  PDF passa a valer **só** como `document`. `attachMedia` (post) e `updateLesson` recusam
  documento (`document-not-attachable`)
- **Pipeline** (`src/server/tutor/ingest/`) — `chunk.ts` (puro: ~800 tokens, 100 de
  sobreposição, página + título), `extract.ts` (`unpdf`, TXT/MD; escaneado → mensagem legível),
  `job.ts` (`runTutorIngestJob`: reivindica um por vez com `FOR UPDATE SKIP LOCKED`, retoma
  `processing` de mais de 15 min, regrava numa transação, reindexa por troca de modelo)
- **Aula → documento** — `src/server/tutor/documents.ts` (`syncLessonTutorDocument`,
  `syncCourseLessonDocuments`) chamado de `addLesson` e `updateLesson` **dentro da transação**;
  regra pura em `lessonDocumentRules.ts` (hash sha256 de título + corpo)
- **Admin** — `app/api/admin/tutor/[courseId]+api.ts` (GET + POST: `setConfig`, `addDocument`,
  `setPublished`, `reprocess`, `deleteDocument`), `CourseTutor.tsx` na tela do curso,
  `useAdminTutor` com `refetchInterval` de 3 s **só enquanto houver pendente**
- **Cron** — `app/api/cron/tutor-ingest+api.ts` (`Bearer CRON_SECRET`), rede de segurança
- **Seletor** — `pickFile('document')`; `.md` sem `type` (Windows) tem o mime deduzido pela extensão
- **Dependência** — `unpdf@2.2.1`, instalada pela WSL
- **Provas** — `src/test/unit/tutor-ingest.test.ts` (22 testes) e `scripts/tutor-ingest-smoke.ts`
  (20 verificações no Postgres, com embedding e download falsos)

## Decisões

1. **A aula só vira documento se o curso tem o tutor ligado.** O plano mandava sincronizar
   sempre; indexar curso sem tutor gastaria embedding por nada. Ligar o tutor faz o backfill
   (`syncCourseLessonDocuments`: 2 queries, qualquer que seja o nº de aulas)
2. **Quem cria o documento de upload é a rota do tutor** (`addDocument`), não o `complete` da
   mídia: o `complete` não sabe de qual curso é o arquivo
3. **Documento de aula não se apaga pela tela do tutor** (`lesson-document`): o próximo
   salvamento da aula o recriaria. Para tirar do bot: esconder (`published = false`)
4. **O job só grava se o documento ainda for o que foi reivindicado** (`status = 'processing'`
   e mesmo `contentHash`). Sem isso, salvar a aula durante o embedding seria sobrescrito por
   texto velho. O resultado vira `superseded` e o documento já está `pending` de novo
5. **Sem provedor de embeddings o job não reivindica nada** (`no-provider`), como o de aviso
6. **Uma execução do job por processo**: chamadas concorrentes (disparo + cron) pegam a em
   curso e pedem uma volta extra
7. **Exceção nomeada à decisão 12** — o job baixa o PDF do R2 para dentro do processo (teto de
   30 MB). Está registrada no `STATE` e no cabeçalho de `job.ts`
8. **`plan` não tem dono** (criador único): validar `tutorPlanId` é só "o plano existe"

## Comandos pro usuário rodar (em ordem)

`tsc` (limpo) e `bun test:unit` (**305 testes**) rodei eu, pela WSL. **Nada de banco/Docker rodou.**

1. Abrir o **Docker Desktop** e esperar o engine (o ícone ficar verde). Abri o app, mas o engine
   não subiu sozinho — provavelmente está esperando um clique.
2. `bun backend:clean && bun backend` (pg17 + pgvector; aplica as migrations da 23)
3. `bun run:dev scripts/tutor-ingest-smoke.ts` → esperado: 20 ✅ e "tudo verde". Se recusar
   rodar por "documento pendente", é a trava de segurança: apague-os e rode de novo
4. **No navegador** (upload só se prova no navegador): `bun dev`, entrar como **Criador**, abrir
   um curso → seção **Tutor IA** → ligar, escolher o plano, **Salvar tutor** → enviar um `.md`
   e um `.pdf` → ver `Na fila` → `Pronto` com nº de trechos. Precisa do Ollama com `bge-m3`
5. Subir um PDF **escaneado** → `Falhou` com "imagem escaneada"
6. Editar o texto de uma aula → o documento dela volta a `Na fila` e reindexa; salvar sem mudar
   → continua `Pronto`
7. Conferir: `SELECT "courseId", count(*) FROM "tutorChunk" GROUP BY 1`

## Conhecido e NÃO resolvido

- 🔴 **Nada disto rodou contra o Postgres, o Ollama ou o R2.** O smoke existe, mas não foi
  executado. Pontos que só o runtime prova: `make_interval(mins => $1)` no claim (parâmetro
  tipado pelo Postgres), o `FOR UPDATE` do Drizzle na transação final, o `INSERT` com vetor
  como `number[]`, e o `unpdf` com um PDF real (só provei o caminho de erro e o de TXT/MD)
- 🔴 **O upload pelo navegador nunca foi clicado** — `CourseTutor.tsx` só passou no typecheck
- ⚠️ **O smoke usa um PDF "em branco" escrito à mão**; o `pdf.js` pode reconstruí-lo ou recusá-lo.
  A verificação aceita as duas mensagens (`escaneada` ou `abrir`)
- ⚠️ **PDF grande**: `extractText` carrega o documento inteiro na RAM (até 30 MB, numa máquina
  de 1 GB). Não medido
- ⚠️ **Falha transitória do Ollama vira `failed`**, não retry automático: o criador reprocessa
- ⚠️ Cron de ingestão sem agendador (mesma pendência de `expire-subscriptions`); o esqueleto
  de cron agora existe em **quatro** rotas
- ⚠️ Sem teste automatizado do número de queries do admin (`DB_LOG=1`): `loadTutorAdmin` faz 3,
  `syncCourseLessonDocuments` 3–4, por leitura do código

## Contrato pro próximo (Fase 25)

- `tutorChunk` com `courseId`, `page`, `heading`, `content`, `embedding` (1024) e `tsv`
  preenchidos para documentos `ready`; **sem HNSW** (KNN exato por curso)
- Regra de visibilidade: documento `published` **e**, se `sourceType = 'lesson-body'`,
  `lesson.published` — a publicação da aula **não** é copiada para o documento (despublicar tira o
  texto do bot na hora, sem reindexar)
- Só considerar documento `ready` **e** `embeddingModel = TUTOR_EMBED_MODEL` (o job reindexa em
  seguida, mas há uma janela)
- `page` é `null` para TXT, MD e aula: a citação cai para "título do documento / aula"
- `embed()` para a pergunta, `chatStream()` para a resposta (ver o plano 25)
