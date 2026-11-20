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
  (21 verificações no Postgres, com embedding e download falsos)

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

`tsc` (limpo), `bun test:unit` (**305 testes**), o smoke e o navegador rodei eu (WSL + Docker), em 20/11/2026 — os passos abaixo ficam para repetir.

1. Abrir o **Docker Desktop** e esperar o engine (o ícone ficar verde). Abri o app, mas o engine
   não subiu sozinho — provavelmente está esperando um clique.
2. `bun backend:clean && bun backend` (pg17 + pgvector; aplica as migrations da 23)
3. `bun run:dev scripts/tutor-ingest-smoke.ts` → esperado: 21 ✅ e "tudo verde". Se recusar
   rodar por "documento pendente", é a trava de segurança: apague-os e rode de novo
4. **No navegador** (upload só se prova no navegador): `bun dev`, entrar como **Criador**, abrir
   um curso → seção **Tutor IA** → ligar, escolher o plano, **Salvar tutor** → enviar um `.md`
   e um `.pdf` → ver `Na fila` → `Pronto` com nº de trechos. Precisa do Ollama com `bge-m3`
5. Subir um PDF **escaneado** → `Falhou` com "imagem escaneada"
6. Editar o texto de uma aula → o documento dela volta a `Na fila` e reindexa; salvar sem mudar
   → continua `Pronto`
7. Conferir: `SELECT "courseId", count(*) FROM "tutorChunk" GROUP BY 1`

## Conhecido e NÃO resolvido

- ✅ **Provado em runtime (20/11/2026)**: `tutor-ingest-smoke.ts` **21/21 verde** no Postgres (inclusive o claim com `make_interval`, o `FOR UPDATE` da transação final e o vetor como `number[]`); e **no navegador**, como Criador, com `bge-m3` real: ligar o tutor (as 5 aulas foram de "Na fila" a "Pronto" sozinhas, pelo `refetchInterval`), subir um PDF **com texto** pelo botão (PUT no R2 por CORS → `complete` → documento → job baixa, `unpdf` extrai, página 1, vetor de 1024), subir um PDF **sem texto** (→ "Falhou", com a mensagem em vermelho), esconder, reprocessar, apagar, e editar a aula (mesmo texto: `processedAt` não muda; texto novo: `pending` → `ready` com o conteúdo novo)
- ⚠️ **O seletor de arquivo do sistema não foi clicado**: injetei o `File` no `<input type=file>` que o `pickFile` cria (o resto do caminho é o real). O diálogo do SO e a dedução de mime de `.md` sem `type` (Windows) seguem sem prova
- ⚠️ O PDF com texto era **mínimo, de uma página, gerado à mão**; PDF real (várias páginas, fontes embutidas, 30 MB) não foi medido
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

## Estado do ambiente de dev ao fim da sessão (20/11/2026)

Para o agente da Fase 25 não perder tempo redescobrindo:

- **Docker** (dados em `E:\DockerData`): `mobile-bubble-app-pgdb-1` (pgvector pg17, :5533) e
  `mobile-bubble-app-ollama-1` (:11434, com `bge-m3` baixado) no ar. Banco recriado do zero
  em 20/11 por `backend:clean` — as migrations estão todas aplicadas
- **Dados**: seeds rodados (`seed-courses`, `seed-posts`, `seed-dev-accounts`). Curso
  `curso-aquisicao` com **tutor ligado, plano Mensal**, 5 aulas indexadas (`ready`, 1 trecho
  cada) e o material "Apostila ZEBRA" (PDF, contém o marcador `ZEBRA-QUANTICA`, **escondido**
  do tutor — `published = false`). A aula `aula-pergunta` tem o marcador `ORQUIDEA-VERMELHA`.
  Há mais de um curso? Não: **a Fase 25 precisa criar um segundo curso com tutor** para o
  teste do canário (isolamento entre cursos)
- **Contas** (`src/constants/devAccounts.ts`): Criador, Admin, Assinante (plano mensal,
  **sem matrícula** no curso), Visitante. Para testar o tutor como aluno: matricular o
  Assinante (`POST /api/enroll` ou "Conceder acesso" no admin) — e o plano do tutor é o Mensal
- **Servidor**: `bun dev` foi subido em background pela sessão anterior e pode ou não ainda
  estar de pé (`curl -s localhost:8081/api/health`). O 1º carregamento reotimiza dependências
  (~40 s de tela em branco). Navegador de automação: entrar por
  `fetch('/api/auth/sign-in/email', ...)` na página, não pelo atalho de login (o
  `document.hidden` trava os botões animados)
- **Chaves**: `DEEPSEEK_API_KEY` no `.env.local` (a config aceita esse nome). Nunca em
  `.env.development`, que é versionado
- **Comandos de WSL**: ver `CLAUDE.md` (o `bun` é sempre o da WSL, com PATH explícito).
  Do Git Bash, script em arquivo + `MSYS_NO_PATHCONV=1`; heredoc longo com crases quebra, use
  a ferramenta Write para criar o script
- **Git**: tudo comitado até `5e6a017`; nenhum push, nenhum deploy
