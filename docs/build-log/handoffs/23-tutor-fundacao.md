# Handoff — Fase 23: tutor IA, fundação

## Objetivo

Deixar pronto o terreno do tutor: pgvector, tabelas, gate puro e adaptadores de LLM e
embeddings. **Não há IA visível ainda.**

## Feito

- **Schema** — `course.tutorEnabled | tutorPlanId`; `tutorDocument`, `tutorThread`,
  `tutorMessage` em `src/database/schema-public.ts`; `tutorChunk` (privada) em
  `schema-private.ts`, com FK composta `(documentId, courseId) → tutorDocument(id, courseId)`,
  `embedding vector(1024)`, `tsv` gerada (`to_tsvector('portuguese', content)`) e GIN. Sem HNSW
- **Migrations** — `20261120000000_pgvector_extension.ts` (à mão: `CREATE EXTENSION vector`,
  timestamp **anterior** de propósito) e `20261120200508_free_masked_marvel` (gerada pelo
  `drizzle-kit`, com o wrapper `.ts`). O runner ordena por nome, então a extensão roda antes
- **Gate** — `tutorAccess` em `src/server/access/contentAccess.ts`: dono/admin → tutor
  desligado ou sem plano nega (`tutor-disabled`) → `courseAccess` (o motivo dele sobe) →
  plano do tutor (`needs-tutor-plan`). 11 casos novos em `content-access.test.ts`
- **Adaptadores** (`src/server/ai/`) — `sse.ts` (parser puro), `chatStream.ts` (deltas +
  `usage`, ignora `reasoning_content`), `llm.ts` (`chat`, `chatStream`), `embeddings.ts`
  (`embed`, lotes de 32), `config.ts`. 19 testes em `tutor-ai.test.ts`
- **Infra** — `docker-compose.yml`: `pgvector/pgvector:pg17` + serviço `ollama` (volume
  `ollama_models`); `init.sql` habilita `vector`; `deploy/aws/postgres/Dockerfile`
  (`postgres:17-alpine` + pgvector v0.8.0, multi-stage) e `deploy/aws/docker-compose.yml`
  passa a construí-la
- **Variáveis** — `.env.development` (URLs, modelos, limites), `.env.local.example` (a chave),
  `deploy/aws/app.env.example`
- **Provas** — `scripts/tutor-smoke.ts` e a rota `app/api/dev/stream-test+api.ts` (404 fora de
  `development`)

## Decisões

1. **`TutorLockReason` é tipo à parte de `LockReason`.** O plano mandava alargar
   `LockReason`, mas ele viaja no DTO de post e de curso (`dto.ts`), onde os dois motivos novos
   nunca aparecem — alargar obrigaria cada `switch` de card a tratar um caso impossível. A rota
   do tutor devolve `TutorLockReason` (= `LockReason` + os dois)
2. **`TUTOR_*` não estão no bloco `env` do `package.json`.** O plano mandava, mas aquele bloco
   grava a chave **vazia** no `.env` gerado, e a mesma variável com valor em
   `.env.development` resolveria diferente conforme o carregador (invariante 6). Seguem o
   precedente de `RESEND_API_KEY`: `process.env` direto, em `src/server/ai/config.ts`
3. **Dimensão errada lança; provedor fora do ar devolve `{ ok:false }`.** Uma é configuração
   incoerente (gravar vetor torto corrompe a busca em silêncio), a outra é falha de rede
4. **`tutorEnabled` sem `tutorPlanId` nega a todos** (menos dono/admin). Validar na escrita do
   curso é da Fase 24
5. **Rota de teste em `app/api/dev/`**, não `app/api/tutor/_stream-test`: o prefixo `_` tem
   sentido especial nas rotas do One, e não consegui confirmar que ele serviria o arquivo
6. **Corpo das requisições nunca vai para o log** — só status. Ele leva pergunta de aluno e
   material do curso

## Comandos pro usuário rodar (em ordem)

O `tsc` (limpo) e `bun test:unit` (**282 testes**, eram 252) rodei eu. **Nada abaixo foi rodado.**

```powershell
# 1. banco novo em pg17 com pgvector — descarta o volume de pg16 (dev, nada que importe)
wsl --cd /mnt/f/apps/bubble-app/mobile-bubble-app bash -lc "bun backend:clean && bun backend"
```
Esperado: `migrate` sai 0. No psql (`:5533`, user/password): `\dx` lista `vector`;
`\d "tutorChunk"` mostra `embedding vector(1024)`, `tsv` gerada, a FK
`tutorChunk_document_course_fk` e o índice GIN.

```powershell
# 2. Ollama + modelo (o serviço já está no compose; ~1,2 GB na primeira vez)
wsl --cd /mnt/f/apps/bubble-app/mobile-bubble-app bash -lc "docker compose up -d ollama && docker compose exec ollama ollama pull bge-m3"
```

3. A chave fica em `DEEPSEEK_API_KEY` no `.env.local` (já está; `TUTOR_LLM_API_KEY` também vale). O resto está em
   `.env.development`).

```powershell
# 4. provedores — 3 verificações de chat + 3 de embeddings
wsl --cd /mnt/f/apps/bubble-app/mobile-bubble-app bash -lc "bun run:dev scripts/tutor-smoke.ts"
```
Esperado: `·` aparecendo em pedaços, "chegou em pedaços" com mais de 1 delta, vetores de
1024 dimensões. Sem a chave ou sem o Ollama a ponta é **pulada** e o script sai com 1.

5. **Stream:** com `bun dev` de pé, `curl -N http://localhost:8081/api/dev/stream-test` e abrir
   a mesma URL no navegador. Esperado: **um evento por segundo**, o primeiro imediato. Se
   chegar tudo no fim, o One acumula — registrar aqui e a Fase 25 vai de JSON sem stream.
6. **Imagem de produção:** `docker build -t bubble-postgres:17-pgvector deploy/aws/postgres` e
   depois subir um container descartável e rodar `CREATE EXTENSION vector;`. Esperado: sem erro.

## Conhecido e NÃO resolvido

- ✅ **Provado em runtime (20/11/2026)**, com `bun backend:clean` em pg17: as duas migrations aplicam (`vector` 0.8.7, `tutorChunk` com `vector(1024)`, `tsv` gerada, GIN e a FK composta, as 4 tabelas e as 2 colunas do curso); `tutor-smoke.ts` verde com a DeepSeek e o `bge-m3` reais (29 deltas, o 1º em 706 ms, `usage` e `finish_reason` no fim, vetores de 1024); `curl -N` em `/api/dev/stream-test` recebe **um evento por segundo** do One
- ✅ **Imagem de produção construída e testada**: `deploy/aws/postgres/Dockerfile` compila (com `with_llvm=no`, sem ajuste), dá Postgres 17.12 sobre musl com pgvector 0.8.0, `CREATE EXTENSION vector` funciona e uma distância de cosseno foi calculada. 424 MB
- 🔴 **O stream atrás do Caddy NÃO foi testado** — só existe em produção. Vale repetir o `curl -N` contra o domínio depois do deploy. O Caddyfile não tem `encode`, e o Caddy dá flush sozinho em `text/event-stream`, mas isso é leitura, não prova. No nativo, o `expo/fetch` também não foi exercido (Fase 26)
- 🔴 **Produção precisa de `docker compose up -d --build db`** antes da próxima migration —
  e `bash scripts/deploy.sh` **não** reconstrói o banco. Sem a imagem nova, a migration
  `pgvector_extension` falha com `extension "vector" is not available` e **o app novo não sobe**
  (o script aborta antes do `up -d app`, que é o comportamento certo). ⚠️ Reiniciar o `db`
  derruba o site por alguns segundos; fazer depois de `backup.sh`
- ⚠️ A migration `pgvector_extension` exige a imagem nova **também no dev de quem já tem volume
  pg16**: `bun backend:clean` é obrigatório (volume de pg16 não sobe em pg17)
- ⚠️ `drizzle-kit generate` e o `sync-drizzle` rodei na WSL (geram arquivo, não tocam em banco),
  porque os binários do esbuild instalados são de Linux
- ⚠️ `TUTOR_MIN_SCORE` não está definida: é calibrada na Fase 25. `TUTOR_DAILY_LIMIT` e
  `TUTOR_CONTEXT_BUDGET` estão definidas e **ainda ninguém as lê**
- ⚠️ Com a DeepSeek, material e perguntas saem para um terceiro (decisão 22): material de
  teste, tudo bem; aluno real exige avaliar LGPD
- ⚠️ **Onde o modelo roda em produção continua em aberto** (`STATE`, pendências)

## Contrato pro próximo (Fase 24)

- Tabelas: `tutorDocument` (`status`, `claimedAt`, `contentHash`, `embeddingModel`),
  `tutorChunk` (privada; `INSERT` sem `tsv`), unique `(documentId, ordinal)`
- `embed(texts, signal?)` → `{ ok, vectors, model }` na ordem da entrada; **lança** em dimensão
  errada. `embedConfigured()` / `embedConfig()` para o `no-provider`
- `TUTOR_EMBED_DIMENSIONS` (1024) em `schema-private.ts`; `TutorCitation` em `schema-public.ts`
- `tutorAccess(viewer, course, enrolled)` e `TutorLockReason` para a 25
- Falta para a 24: validar `tutorEnabled` ⇒ `tutorPlanId` na escrita do curso, `lesson-body`
  indexado, admin do tutor. As correções ao plano 24 estão no topo dele
