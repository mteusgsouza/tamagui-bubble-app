# STATE — Bubble App

> Arquivo vivo. **Primeira leitura obrigatória de todo agente.**
> Mapa completo em [`INDEX.md`](./INDEX.md). Contexto comum em
> [`plan/00-contexto.md`](./plan/00-contexto.md). Depois leia **só** `plan/NN-<sua-fase>.md`.

## Onde estamos

| | |
|---|---|
| Última fase concluída | **Fase 26 — Tutor IA: tela do aluno** ([handoff](./handoffs/26-tutor-tela-do-aluno.md)), fecha a série 23–26, sobre a [25](./handoffs/25-tutor-chat-servidor.md) e a [24](./handoffs/24-tutor-ingestao.md) e a [23](./handoffs/23-tutor-fundacao.md) — provadas em runtime em 20/11/2026. Antes delas: Fase 22, parte e-mail ([handoff](./handoffs/22-aviso-de-conteudo-novo.md)) |
| Último trabalho entregue | **Tutor IA publicado em produção** (27–28/11/2026, último commit `39288b3`) — banco com pgvector, embeddings e chat pelo Cloudflare Workers AI, e três correções que só o build de produção mostrava: React #185 com sessão em `/` e `/auth/*`, 404 em rota com parâmetro (nomes NTFS na imagem) e romaji nas respostas. Detalhe em "Pendências abertas". Antes: composer, mídia e contas de teste (01/11/2026, [handoff](./handoffs/composer-midia.md)) |
| Produção | **No ar e atualizada** (`bash scripts/deploy.sh`; Lightsail IPv6-only com app + Postgres + Caddy, mídia no R2). ⚠️ O tutor **nunca foi usado de ponta a ponta no site**: não há curso com tutor ligado em produção, e o `curl -N` do stream pelo domínio real não foi feito |
| Próxima fase | Ligar o tutor num curso em produção e provar no site (é o que a demo precisa). Fora do tutor: Fase 14 (e-mail transacional) ou 15/16/17 — ver [`INDEX.md`](./INDEX.md) |
| Fases novas | **18 a 22** planejadas (a 18 está entregue) em 01/11/2026 — editor de aula, matrícula e acesso, curso avulso, certificado, aviso de conteúdo novo. Caminho crítico **18 → 19 → 20**; ver [`INDEX.md`](./INDEX.md) |
| Tutor IA | **23 a 26** planejadas em 18/11/2026 — tutor por curso com RAG, preso ao material do curso. Em série **23 → 24 → 25 → 26**, independente das 14–17. **A 23, 24, 25 e 26 estão prontas e provadas em runtime (20/11/2026)** ([23](./handoffs/23-tutor-fundacao.md), [24](./handoffs/24-tutor-ingestao.md), [25](./handoffs/25-tutor-chat-servidor.md), [26](./handoffs/26-tutor-tela-do-aluno.md)). Decisões 21–23 abaixo; [`INDEX.md`](./INDEX.md) |
| Validar no navegador | 11–13 nunca foram clicadas. **Ficou mais barato**: há 4 contas de teste (Criador, Admin, Assinante, Visitante) com atalho de um clique na tela de login |
| Fase 1 (Repositório) | ⏭️ **pulada por decisão do usuário** — ver "Pendências" |
| Em andamento | **APK Android** (Fase 15, item 4): abre desde o build `e1522615`; faltam a tela inicial sem sessão e o login com Google — [handoff](./handoffs/15-apk-android.md) |

**As fases 11–17 foram planejadas em 12/09/2026** a partir de uma varredura do código
contra este arquivo. Caminho crítico: 11 (gateway) → 12 (o post pago passa a existir para
quem não assina) → 13 (telas de assinar e de assinatura). **Até o fim da 13 não existe
como cobrar ninguém.** Ordem, paralelismo e os pré-requisitos humanos estão no
[`INDEX.md`](./INDEX.md).

Estado real da Fase 26:

- ✅ **tela do tutor** em `courses/[courseSlug]/tutor`: conversa em stream com `[n]` tocáveis e fontes, Resumir (aulas + documentos), Referências, conversas anteriores; entradas no curso e na aula; `CourseDTO.tutor` (estado por `tutorAccess`) e `GET /api/tutor/<id>/materials`
- ✅ **358 testes**; tsc limpo
- ✅ **28/11, pendências fechadas** ([handoff](./handoffs/26-tutor-tela-do-aluno.md), "Terceira passada"): largura de celular na web, clique real com o painel visível, Referências deduplicadas, `data-testid` na aula; **corrigido** o 403 que não trocava a tela para o estado bloqueado (invalidava `courses`, a tela lê `course`)
- ✅ **27/11, build de produção local**: canário 31/31, "Parar", 429, resumo de documento, stream e abort atrás de um Caddy local; corrigidos o compositor flutuante, o Markdown cru e o cancelamento do SSE. ⚠️ no `bun dev` o abort **não chega** ao servidor
- ✅ **provado no navegador web** (stream incremental, fonte certa, resumo, referências, "não encontrei", plano do tutor perdido com a tela aberta, bloqueios por plano e por visitante)
- ⚠️ não provado (celular nativo fora de escopo por ora): `expo/fetch` e layout no app nativo; stream no domínio real (depende de ligar o tutor num curso em produção)

Estado real da Fase 25:

- ✅ **chat do tutor no servidor**: `resolveTutorScope` (`TutorScope` *branded*, único construtor), `scopedChunks` (único SQL sobre `tutorChunk`), busca híbrida vetor + `tsv` numa query com RRF e conferência de `courseId` em JS, prompt com fontes `[n]`, citações, resumo (um passe ou map-reduce com aviso), rotas SSE em `app/api/tutor/[courseId]/` (`messages`, `threads`, `search`), cota `TUTOR_DAILY_LIMIT`
- ✅ `TUTOR_MIN_SCORE = 0.45` calibrado (cosseno do `bge-m3`: fora do material ≤ 0,39, coberto ≥ 0,51); abaixo disso, resposta pronta **sem chamar o LLM**
- ✅ **334 testes** (+29); tsc limpo
- ✅ **o canário passa** (`scripts/tutor-canary.ts`, 31 verificações, DeepSeek + Ollama + Postgres reais): nada cruza cursos, inclusive com injeção; 403 com o motivo certo a cada mensagem (matrícula revogada, plano do tutor, tutor desligado); 429 na cota
- ✅ `DB_LOG=1`: **11 queries por mensagem**, constantes com histórico de 2 e de 14
- ⚠️ não provado: abort do cliente no meio da resposta, stream por navegador/Caddy/`expo/fetch`, map-reduce com PDF longo real (só 12 trechos sintéticos), limiar com material grande; canário é script, não Playwright, e não roda no CI
- ⚠️ a 26 precisa de duas coisas que a 25 não entregou: o estado do tutor no DTO do curso e uma rota com os materiais resumíveis

Materiais do tutor por aula (29/11/2026, depois da 26):

- ✅ **arquivo do tutor entra pelo editor da aula** ("Materiais para o tutor IA"), não mais pela tela do curso. Sobe para o R2 na hora, mas só vira `tutorDocument` no **Salvar** da aula (`updateLesson` → `syncLessonMaterials`, mesma transação; recusa desfaz tudo). A tela do curso só lista, esconde, reprocessa e apaga
- ✅ **R2 limpo**: `src/server/media/purge.ts` (R2 primeiro, linha depois; confere todas as FKs para `media`). Apaga ao tirar arquivo não salvo, ao tirar um salvo e salvar, ao apagar o material e ao apagar a aula. Upload abandonado (aba fechada) sai pela varredura de 24 h (`sweepOrphanDocuments`, no cron `tutor-ingest` e a cada salvamento de aula)
- ✅ o job **só reivindica documento de curso com tutor ligado**: material de curso desligado fica `pending` e entra ao ligar
- ✅ `scripts/tutor-materials-smoke.ts` 10/10 com Postgres **e R2 reais** (HEAD confere que o objeto sumiu); `tutor-ingest-smoke` 21/21; 358 testes; tsc limpo
- ⚠️ **não clicado no navegador** (o `bun dev` não estava rodando). ⚠️ Mídia trocada fora do tutor (vídeo da aula, foto de post, capa) continua ficando no R2: a limpeza cobre só `kind = 'document'`
- 📋 **Fase 27 planejada** ([plano](./plan/27-limpeza-midia-aula.md)): vídeo da aula sai do R2 ao apagar/trocar, prova de chunks = 0 ao apagar aula, e data e hora em toda pergunta/resposta do tutor. Conversas antigas mantêm o histórico (decisão do usuário). Revista em 30/11: 🔴 `listMaterials` mostra título de material de aula em **rascunho** ao aluno (introduzido pela mudança acima), corrida sair×salvar no editor, upload `pending` abandonado de qualquer tipo, e provar que a chave do R2 de produção pode apagar
- 🟡 **Fase 27 implementada em 30/11** ([handoff](./handoffs/27-limpeza-midia-aula.md)): vídeo da aula sai do R2 ao apagar/trocar/tirar, `listMaterials` sem vazamento de rascunho, data e hora em cada mensagem e conversa do tutor, varredura leva upload não terminado de qualquer tipo. Smoke 25/25 com Postgres + R2, 362 testes, tsc limpo, **provado no navegador** (datas, editor, troca de mídia, apagar aula). ✅ **Publicada em 30/11/2026** (`bash scripts/deploy.sh`, digest `186d3838…` confere; migrations sem pendência). **DELETE no R2 de produção provado** dentro do container do app (PUT → HEAD existe → `deleteObject` true → HEAD ausente, numa chave `_deploy-check/`, sem tocar o banco). Achado (corrigido no mesmo dia, com confirmação): o "remover" da grade apaga a aula **sem confirmação** (e agora leva os arquivos do R2)
- ✅ **Currículo do admin com arrastar e soltar** (30/11/2026): alça `⋮⋮` à esquerda de aula e módulo no lugar das setas ↑↓ (`@dnd-kit`, só web); aula só se move dentro do próprio módulo; otimista com volta e aviso se o servidor recusar; teclado (espaço, setas, espaço). Apagar aula e remover módulo pedem confirmação. Provado no navegador com mouse e teclado, ordem mantida depois de recarregar. ⚠️ Não provado: **toque** no celular (atraso de 200 ms no `TouchSensor`) e o caminho de falha/volta na tela. Na primeira carga depois de instalar o pacote, o Vite refaz o pré-empacotamento e recarrega a página uma vez — normal
- 📋 **Fases 28–30 planejadas** em 30/11: 3 perguntas grátis no tutor ([28](./plan/28-tutor-perguntas-gratis.md)), questionário ([29](./plan/29-questionario.md)), curso de teste gratuito local + produção ([30](./plan/30-curso-de-teste.md)). Em série 27 → 30

Estado real da Fase 24:

- ✅ **mídia `document`** (PDF/TXT/MD, 30 MB); pipeline `extract` → `chunk` → `embed` → transação, com `unpdf`; job que reivindica um por vez, retoma `processing` velho e reindexa por troca de modelo
- ✅ a aula vira documento sozinha **se o curso tem tutor ligado** (hash de título + corpo; salvar sem mudar não reindexa); ligar o tutor faz o backfill
- ✅ admin: seção **Tutor IA** na tela do curso, rota `/api/admin/tutor/<courseId>`, cron `tutor-ingest`; ligar sem plano é recusado pelo servidor
- ✅ **305 testes** (+22); tsc limpo, incluindo `scripts/`
- ✅ **provado em runtime**: `tutor-ingest-smoke.ts` 21/21 no Postgres; no navegador, ligar o tutor, subir PDF com texto (R2 → `unpdf` → `bge-m3` → 1024 dims), PDF sem texto → "Falhou" legível, esconder/reprocessar/apagar, e editar a aula reindexa só quando o texto muda
- ⚠️ não provado: o diálogo de arquivo do SO (o `File` foi injetado no `<input>`), PDF real grande, e o número de queries com `DB_LOG=1`
- ⚠️ cron de ingestão sem agendador; falha transitória do Ollama vira `failed` (reprocessar à mão)

Estado real da Fase 23:

- ✅ **schema do tutor**: `tutorDocument`, `tutorThread`, `tutorMessage` (públicas) e `tutorChunk` (privada, FK composta `(documentId, courseId)`, `vector(1024)`, `tsv` gerada); `course.tutorEnabled | tutorPlanId`. Migration da extensão à mão, com timestamp anterior
- ✅ `tutorAccess` pura em `contentAccess.ts` (chama `courseAccess`, não copia); `TutorLockReason` é tipo **à parte** de `LockReason`
- ✅ adaptadores `src/server/ai/` (`llm`, `embeddings`, parser de SSE); sem provedor devolvem `no-provider`, dimensão errada **lança**
- ✅ **282 testes** (+30); tsc limpo
- ✅ **provado em runtime**: migrations em pg17 (`vector` 0.8.7, `tutorChunk`, FK composta, `tsv` gerada); `tutor-smoke.ts` com DeepSeek e `bge-m3` reais; stream do One a 1 evento/s; **imagem de produção construída** (Postgres 17.12 musl + pgvector 0.8.0, `CREATE EXTENSION` e distância de cosseno ok)
- ⚠️ **stream atrás do Caddy**: provado num Caddy local em 27/11 e de dentro do container de produção (28/11); falta o `curl -N` pelo domínio real
- ~~🔴 **Produção: o `deploy.sh` não reconstrói o banco.**~~ **Resolvido em 27/11/2026**: o banco de produção já é `bubble-postgres:17-pgvector`, e o `deploy.sh` passou a rodar `docker compose up -d --wait db` antes das migrations (recria o `db` só se o serviço mudou no compose)
- ⚠️ `TUTOR_*` não estão no bloco `env` do `package.json` (de propósito, invariante 6) — lidas por `src/server/ai/config.ts`

Estado real da Fase 22:

- ✅ `announcedAt` em post e aula, reivindicado por `UPDATE ... WHERE announcedAt IS NULL RETURNING`; opt-out em `userState`; migration **com backfill**
- ✅ regras puras em `announce.ts` (o aviso nem recebe `body`), job + `/api/cron/announce-content`, transporte Resend mínimo
- ✅ `announce-smoke.ts` 10/10 no Postgres; **252 testes**; tsc limpo
- 🔴 tela de Ajustes validada no navegador (interruptor de post); nenhum e-mail real; cron sem agendador; push não feito

Estado real da Fase 21:

- ✅ **certificado é linha, não cálculo**: `certificate` (`code` público, único por `(userId, courseId)`, `lessonsTotal` fotografado); `course.certificateEnabled | completionRule | minLessons`
- ✅ regra pura em `completion.ts` (zero imports), usada pelo servidor e por `courseStats`; emissão na transação do `saveProgress`, idempotente pelo índice único; criador/admin não ganham
- ✅ provado no Postgres por `scripts/certificate-smoke.ts` (12 verificações); tsc limpo; **238 testes**
- ✅ página pública `app/certificado/[code].tsx` fora de `(app)`, com `@media print`; API sem sessão devolve só nome, curso, data e aulas
- ✅ **validado no navegador**: Assinante conclui 5/5 → certificado, página pública sem sessão, bloco do admin e aviso de mínimo 99; `@media print` não exercido
- ⚠️ sem backfill: quem concluiu antes de ligar o certificado só emite na próxima conclusão de aula

Estado real da Fase 20:

- ✅ **curso se vende avulso**: `course.priceCents`, `payment.courseId`, `courseProviderPrice`; checkout com `subject` (plano | curso) no mesmo caminho do plano avulso; webhook grava `payment` + matrícula `purchase` numa transação, idempotente
- ✅ validado no navegador com Stripe test mode: R$ 97,00 → matrícula `purchase`, `subscription` inalterada, aula abre, e revogar a assinatura **não** derruba a compra
- ⚠️ webhook entregue por `scripts/stripe-deliver-webhook.ts`, não pelo Stripe; mudar o preço exige rodar `stripe-sync-courses.ts`; sem teste automatizado da matrícula de compra
- 🔴 reembolso segue sem tratamento — agora há dois tipos de compra que o estorno não alcança

Estado real da Fase 19:

- ✅ **acesso a curso é matrícula**: tabela `enrollment` (`subscription` | `purchase` | `grant` | `free`),
  criada por ato explícito (`POST /api/enroll`, botão "Começar o curso"). Assinar **não** abre o
  curso; matricular abre — na aula e nos bytes (`mediaAccess`)
- ✅ `course.subscriberAccess` (`included` | `since-subscription` | `none`) + `publishedAt`; regra
  pura `subscriberAccessAllows`, 24 testes novos (**223** no total); typecheck limpo
- ✅ perder a assinatura revoga **só** as matrículas de `source = subscription`
  (`revokeEnrollmentsForSubscription`, chamado de `subscriptionActions`); concessão e compra ficam
- ✅ admin: "Quem tem acesso" e lista de **Inscritos** com conceder (por e-mail) e revogar
- ✅ **validado** no navegador/Postgres com as contas de teste — ver o handoff
- ~~`needs-purchase` mostra "Comprar este curso" desabilitado~~ **Vencido** pela Fase 20
- ⚠️ conceder/revogar na tela de inscritos foi exercido pela API, não por clique; bytes de aula por
  matrícula não foram exercidos em `/api/media/<id>/play`

Estado real da Fase 18:

- ✅ **a aula tem onde pôr o vídeo**: `/admin/lessons/<id>` com mídia, título, texto, módulo,
  situação e "grátis"; o curso tem **capa**; o currículo **reordena** (setas ↑ ↓) e
  **renomeia módulo** — tudo numa transação, sem buraco e sem empate em `lesson.order`
- ✅ `durationSec` agora sai da mídia (`media.durationSec ?? lesson.durationSec`); a coluna da
  aula é resíduo e nenhuma escrita nova a toca
- ✅ typecheck limpo; **199 testes** (+13 de `lesson-order`)
- ✅ **validado no navegador** com as contas de teste: upload no R2, `mediaId` e duração no
  Postgres, capa no card, reordenação e, como Assinante, o vídeo tocando e concluindo a aula
- ⚠️ `src/test/integration/lesson-editor.test.ts` foi escrito e **nunca executado**
- ⚠️ Retomada "de onde parou" não foi exercida (vídeo de teste de 1 s); sobra mídia órfã no
  R2 a cada troca; `app/routes.d.ts` editado à mão

Estado real da Fase 13:

- ✅ **o ciclo de receita fecha**: `/home/assinar` com a tabela de preços, card bloqueado
  com CTA, estado da assinatura em Ajustes e Customer Portal (que era pendência da 11)
- ✅ typecheck limpo; **121 testes**
- ✅ `mediaApi` virou `~/helpers/apiFetch` — ele nunca foi só de mídia, e a cobrança
  precisava do mesmo. `mediaApi.ts` ficou como apelido, então os 15 usos seguem valendo
- 🔴 **Nada foi clicado.** Nenhuma tela desta fase foi aberta. Junto com a compra que a
  Fase 11 nunca fez e a CVR que a 12 nunca leu, são três lacunas que o **mesmo roteiro**
  fecha — está no [handoff 13](./handoffs/13-funil-assinatura.md)
- ⚠️ `/home/assinar` foi acrescentada ao `app/routes.d.ts` **à mão** (o scanner de rotas
  depende do watcher, que não funciona em `/mnt/f`). O próximo `bun dev` regenera
- ⚠️ A tela não diz **qual** plano libera um post que exige plano específico

Estado real da Fase 12:

- ✅ `body` saiu de `post` para `postContent` (gated); `post` ganhou `teaser` e virou
  vitrine pública. **O sinal de bloqueado é a ausência de `content`** — `isPostLocked`
- ✅ o gate antigo virou `hasFullAccessToPost`; `canAccessPostMedia`, `canAccessComment` e
  `canAccessReaction` foram repontadas para ele. Relaxar sem trocar as três teria vazado
  `storageKey` e comentário de post pago
- ✅ `canWrite` de `comment` e `reaction` passou a exigir entitlement — a proteção antes
  era **acidental** (o post não chegava a quem não podia)
- ✅ typecheck limpo; **114 testes**; publication com **14 tabelas**; replica reconstruído
- 🔴 **O gate nunca rodou em runtime.** A prova é a CVR nos três estados, e falta cobaia:
  o `backend:clean` apagou `test-user-b`, e o `demo` é o criador. Roteiro no handoff
- ~~⚠️ **Curso não recebeu o mesmo tratamento** — `canAccessCourse` ainda filtra a linha
  inteira, então curso pago segue invisível para quem não assina~~ **Vencido:** a Fase 13
  fechou isso. `courses.ts` devolve `locked`/`lockReason`, o `CourseCard` mostra o
  cadeado, o detalhe oferece "Assinar para abrir as aulas" e o currículo continua visível
  — conferido no navegador em 01/11/2026
- ⚠️ Sem a Fase 13, o post bloqueado aparece mostrando só o teaser, **sem dizer que está
  bloqueado e sem CTA**. A conversão ainda não existe

Estado real da Fase 11:

- ✅ `providers/stripe.ts` no ar, `BILLING_PROVIDER=stripe`, `stripe@22.6.2`
- ✅ typecheck limpo; **111 testes** (era 92); publication seguiu com 13 tabelas
  (`billingCustomer` e `planProviderPrice` são privadas)
- ✅ catálogo ligado ao sandbox: `plan-trial` (avulso, R$ 10, 30 dias) e `plan-mensal`
  (R$ 10/mês). `plan-anual` saiu de venda
- ✅ **o bug de dinheiro foi fechado**: revogar pelo admin cancela no Stripe antes de tocar
  no banco (`revokeSubscription.ts`)
- 🔴 **Nada foi exercido em runtime contra o Stripe.** Nenhuma compra, nenhum webhook
  recebido, nenhum cancelamento real. Typecheck e teste de unidade não provam isso — é a
  mesma classe de buraco que o CORS do R2 na Fase 5
- 🔴 **O cron de expiração continua sem agendador**, e agora pesa mais: a compra avulsa
  depende dele para vencer. Sem ele, R$ 10 avulsos viram acesso permanente
- ⚠️ Customer Portal não foi escrito; a Fase 13 conta com ele
- ⚠️ **`bun zero:generate` trava** no `--after 'bun lint:fix'` (o oxlint entra em panic na
  regra da Fase 17). Use `bunx on-zero generate`

⚠️ Este arquivo tem trechos vencidos — `APP_NAME` já é `'Bubble'`, e a seção "Pendências
abertas" carrega itens fechados. Reconciliar é item da [Fase 17](./plan/17-higiene.md).

Estado real da Fase 10:

- ✅ **cadastro pela UI existe**: "Entrar com e-mail" e "Criar conta" são caminhos
  separados, o `intent` atravessa as telas, e o cadastro pede nome + senha
- ✅ **validado contra o servidor** com conta nova: as 4 linhas nascem
  (`user`, `userPublic`, `userState`, `account`), senha errada dá 401, e-mail repetido
  com senha certa cai para sign-in (200), senha curta dá `PASSWORD_TOO_SHORT`
- ✅ **elo com a Fase 9 fechado**: a conta criada assim recebeu assinatura pelo
  `/api/admin/people`. O hook `afterCreateUser` está em `databaseHooks.user.create.after`,
  então **vale também para o OAuth**
- ✅ `EXTRA_TRUSTED_ORIGINS` — origem extra por env, que é o que faz o app abrir no
  **celular físico** (pelo IP, todo login voltava 403 `INVALID_ORIGIN`)
- ⚠️ **Google OAuth está escrito mas nunca foi exercido.** Sem `GOOGLE_CLIENT_ID` e
  `GOOGLE_CLIENT_SECRET`, o provider não é registrado e o botão avisa em vez de quebrar.
  Ligar é preencher as duas chaves no `.env.local` — receita no
  [handoff 10](./handoffs/10-auth.md)
- ⚠️ **Sem recuperação de senha e sem verificação de e-mail.**
- ⏳ **O clique pelas telas precisa de um humano** — ver a armadilha do `document.hidden`
  logo abaixo. Roteiro no handoff 10

Estado real da Fase 9:

- ✅ adapter de cobrança (`src/features/billing/`), webhook com HMAC, rota de checkout,
  job de expiração e **CRUD de planos** (`/admin/plans`) — os planos só existiam por
  `INSERT` à mão até aqui
- ✅ typecheck limpo; **92 testes** (era 65)
- ✅ **validado**: `scripts/billing-smoke.ts` com 12 casos verdes (assinatura inválida
  401, provider inexistente 404, cron sem token 401, criação de assinatura por webhook,
  e **pagamento reenviado devolvendo `duplicate`**). Job de expiração provado no banco:
  `currentPeriodEnd` recuado 2 dias → `{"expired":1}` → `status = expired`
- ⚠️ **`BILLING_PROVIDER=manual`: não há gateway real.** `POST /api/billing/checkout`
  devolve **501 `no-gateway`** de propósito — o `createCheckout` do manual concede na
  hora, então expor a rota daria assinatura de graça a qualquer um logado
- ⚠️ **Ninguém agenda o cron.** `/api/cron/expire-subscriptions` existe e é protegida por
  `CRON_SECRET`, mas nada a chama sozinho. Sem um agendador em produção, assinatura
  vencida continua liberando conteúdo
- ⚠️ **Não existe tela de assinar.** `activePlans` não é renderizada em lugar nenhum do
  app — o assinante não tem onde clicar
- ✅ **o criador virou `role = 'admin'`** (era pendência aberta; ver "Decisões", 14)

Estado real da Fase 5:

- ✅ 3 rotas (`upload-url`, `complete`, `[id]/play`), cliente R2 com SigV4 escrito à mão,
  `<MediaView>` web + nativo, hook de upload com progresso
- ✅ `bun install` feito (`expo-video`, `expo-audio`) e **typecheck limpo, zero erros**,
  incluindo o player nativo contra as APIs reais
- ✅ `.env.local` criado com as quatro chaves do R2 preenchidas
- ✅ **validado em runtime pelo usuário (2026-08-29).** Upload ponta a ponta funcionou
  (foto de 30 KB → R2, `status: 'ready'`) e o **teste do tier passou nos três estados**,
  com a mídia presa a `p-cac` (que exige `plan-anual`) e a cobaia `test-user-b`:

  | Estado da cobaia | `GET /api/media/<id>/play` |
  |---|---|
  | sem assinatura | **403** `needs-subscription` |
  | Mensal ativo (plano **errado**) | **403** `needs-plan` |
  | Anual ativo | **302** para a URL assinada do R2 |

  A linha do meio é a prova da fase: `canAccessMedia` (gate do Zero) teria entregado o
  `storageKey` a esse usuário; a rota de playback barrou os bytes.
- ℹ️ **sem migration e sem tabela nova.** O replica do zero-cache **não** precisa ser
  reconstruído nesta fase

Estado real da Fase 8:

- ✅ admin de conteúdo (posts com mídia, cursos com módulos/aulas) e de pessoas
  (usuários, assinaturas, faturamento)
- ✅ **validado no navegador**: criei um post pelo composer, publiquei, confirmei no
  Postgres (`published = t`, `publishedAt` preenchido) e apaguei
- ✅ typecheck limpo; **56 testes** passando
- ℹ️ **dois níveis de acesso**: `canManage` (admin **ou** criador) abre o admin de
  conteúdo; `canManagePeople` (só `role = 'admin'`) abre a aba Pessoas. O criador
  semeado tem `role = 'user'`, então a aba Pessoas não aparece para ele
- ℹ️ **as rotas de `/api/admin/` relêem a role do Postgres**, não do JWT — é o contorno
  do token de 3 anos que o plano avisava
- ⚠️ `admin` virou a **primeira rota do grupo `(app)`** em ordem alfabética, então o
  fallback do carregamento direto agora pisca em `/admin` antes do destino. O destino
  final não mudou (medido antes e depois)

Estado real da Fase 7:

- ✅ lista de cursos com filtros, currículo por módulo, player de aula com retomada e
  conclusão automática, aba nova no tab bar (web + nativo)
- ✅ o `<MediaView>` passou a expor `onProgress` / `startAtSec` / `onEnded` — a aula usa,
  o feed não passa nada e não mudou
- ✅ `scripts/seed-courses.ts` cria 2 planos, 1 curso, 2 módulos e 5 aulas
  (idempotente) — **resolve em parte a pendência do seed**; posts continuam de fora
- ✅ typecheck limpo; 22 testes de unidade novos (50 no total)
- ⏳ **nada rodado em runtime.** Roteiro em [`handoffs/07-cursos.md`](./handoffs/07-cursos.md)
- ⚠️ **o throttle do progresso não é estético.** `ZERO_PER_USER_MUTATION_LIMIT_MAX` é 30
  mutations/minuto e a web dispara `timeupdate` ~4x/s: sem throttle, 8 segundos de vídeo
  estouram a cota. `useLessonProgress` grava no máximo 1x a cada 10 s.

Estado real da Fase 6:

- ✅ detalhe do post (`feed/[postId].tsx`), carrossel com "1/3", curtir, comentar,
  responder, apagar comentário e paginação por botão
- ✅ typecheck limpo, zero erros
- ✅ testes escritos: 2 de unidade (funções puras) + 1 de integração (Playwright)
- ⏳ **nada rodado**: `bun test:unit` não roda do Windows (binários de `rolldown` são de
  Linux) e nada foi validado em runtime. Roteiro em
  [`handoffs/06-feed.md`](./handoffs/06-feed.md)
- ⚠️ **o seed tem `commentCount` mentindo**: `p-landing` diz 3, `p-funil` 2, `p-anuncio`
  1, e a tabela `comment` está **vazia**. Zere antes de testar comentário:
  `UPDATE post SET "commentCount" = 0`
- ℹ️ a rampa de acento (`src/tamagui/brandAccent.ts`) e o mock em `docs/design/` já
  existiam antes desta fase, feitos fora do fluxo de agentes

Estado real da Fase 4:

- ✅ `bun zero:generate` — 13 models, 12 queries, 44 mutations
- ✅ `bun check types` — limpo
- ✅ migration da Fase 3 aplicada: 20 tabelas, 13 na publication, **`payment` fora dela**
- ✅ `VITE_MASTER_USER_ID="demo-user-id"` (usuário semeado por
  `migrations/20260204022039_demo_user.ts`; senha `demopassword123`)
- ⚠️ **os posts de teste da Fase 4 (`post-aberto`, `post-assinante`, `post-anual`,
  `post-rascunho`) NÃO existem mais** — o banco foi resemeado com conteúdo realista.
  Seed atual (conferido em 2026-08-29): `p-anuncio` (video, subscribers) · `p-cac`
  (text, **exige `plan-anual`**) · `p-funil` (photo, subscribers) · `p-landing` e
  `p-preco` (public). Planos `plan-mensal`/`plan-anual` continuam. Nenhuma assinatura
  ativa. **Confira com `SELECT id, kind, visibility, "requiredPlanId" FROM post` antes de
  copiar id de qualquer roteiro.**
- ✅ **teste do gate em runtime: PASSOU.** Verificado no servidor, lendo
  `"zero_0/cvr".rows` no banco `zero_cvr` — que é onde dá para ver o que o zero-cache
  realmente entregou a cada cliente, sem depender de UI:

  | Estado da cobaia | Posts com `refCounts` preenchido |
  |---|---|
  | sem assinatura | `post-aberto` |
  | Mensal ativo | `+ post-assinante` · **`post-anual` barrado** |
  | Anual ativo | `+ post-anual` |
  | cancelada | volta a só `post-aberto` |

  A linha do Mensal é a prova do join de duas colunas respeitando `requiredPlanId`.
  ⚠️ **Ao ler a CVR, olhe `refCounts`, não a presença da linha:** a linha vira lápide
  (com `patchVersion` novo) e continua na tabela depois de revogada. `refCounts` vazio
  = fora da visão do cliente.

## Ambiente

- ℹ️ **Docker Desktop: a pasta de dados foi movida para `E:\DockerData`** (20/11/2026). O `docker_data.vhdx` tinha 31 GB no `C:`, que ficou com 3,6 GB livres, e o engine caiu com "Docker Desktop is unable to start" no meio do pull da imagem do Ollama. Se o sintoma voltar, confira o espaço livre antes de qualquer outra coisa.
- ℹ️ **Dev: o agente pode subir o `bun dev`** em background (`exec bun dev` por um script na WSL; no Git Bash use `MSYS_NO_PATHCONV=1`). O 1º carregamento depois de `backend:clean` reotimiza as dependências e recarrega duas vezes (~40 s de tela em branco).

- Projeto em `F:\apps\bubble-app\mobile-bubble-app\`, rodado do **WSL Ubuntu-22.04**
  em `/mnt/f/apps/bubble-app/mobile-bubble-app`.
- Abrir o WSL com `wsl --cd /mnt/f/apps/bubble-app` — lançar da pasta do projeto cai
  no bind mount do Docker (`/mnt/wsl/docker-desktop-bind-mounts/...`).
- 🔴 **Nunca rode `bun backend` de dentro do bind mount.** O Compose deriva o **nome do
  projeto do diretório**, então lá ele monta uma stack **paralela** (`6e1d6912...`) com
  rede e volumes próprios — e morre com:

  ```
  Bind for 0.0.0.0:5533 failed: port is already allocated
  ```

  A porta já é da stack de verdade. O erro engana: parece conflito de porta, é diretório
  errado. Confira com `docker compose ls -a` — se aparecer um projeto com nome de hash,
  é isso. Limpeza (**só a stack de hash**, os volumes `mobile-bubble-app_*` são os seus):

  ```bash
  P=<hash>
  docker rm -f "$P-zero-1" "$P-migrate-1" "$P-pgdb-1"
  docker volume rm "${P}_pgdb_data" "${P}_zero_data"
  docker network rm "${P}_default"
  ```

  Depois suba do lugar certo: `cd /mnt/f/apps/bubble-app/mobile-bubble-app && bun backend`.
- ℹ️ `docker compose up -d` às vezes deixa o **zero de fora** quando o `migrate` acabou de
  rodar. Suba explicitamente: `docker compose up -d zero`.
- Subir o backend: `bun backend` → pgdb **:5533**, zero-cache **:4948**, migrate (sai 0).
  `bun backend` roda `migrate:build` antes, então gera migration nova se o schema mudou.
- Subir o app: `bun dev` → web em **:8081**.
- ⚠️ O README diz Postgres na porta 5444. **Está errado, é 5533** (`docker-compose.yml:12`).
- ⚠️ `src/database/vite.config.ts:14` roda `execSync('git rev-parse HEAD')` ao carregar
  a config. Sem repo git **com pelo menos um commit**, `bun backend` morre no
  `migrate:build`. O repo já existe em `F:\apps\bubble-app\`.
- ⚠️ **Mudou o conjunto de tabelas publicadas? O replica do zero-cache tem que ser
  reconstruído.** Senão ele morre com `Unknown table <nome>` no primeiro INSERT na
  tabela nova: o replica (SQLite, no volume `mobile-bubble-app_zero_data`) foi criado a
  partir da publication antiga e não reconhece a tabela que chega pelo WAL.
  Aconteceu na Fase 4.
  - **Descartável** (banco sem nada que importe): `bun backend:clean && bun backend` —
    apaga os dois volumes, inclusive o Postgres. As migrations recriam o usuário demo.
  - **Preservando o Postgres:** `docker compose down` →
    `docker volume rm mobile-bubble-app_zero_data` → subir só o pgdb →
    dropar/recriar `zero_cvr` e `zero_cdb` → `pg_drop_replication_slot` nos slots
    `zero_%` → `bun backend`.
- `src/database/migrate.ts` usa `defaultTimeout: 30_000` (o runner vem com 5s). A
  migration da Fase 3 estoura 5s em banco recém-inicializado neste ambiente. Se uma
  migration futura for maior ainda, existe `export const timeout` por migration.
- 🔴 **O file watching NÃO funciona.** O projeto vive em `/mnt/f` (disco Windows visto
  da WSL) e nem o Vite nem o scanner de rotas do One percebem arquivo criado ou
  editado com o dev server no ar. Confirmado duas vezes na Fase 4: rota nova não entrou
  em `app/routes.d.ts`, e edição de rota existente continuou sendo servida com o
  conteúdo antigo (verificado buscando o módulo direto do dev server). **Toda edição
  exige reiniciar o `bun dev`**, e se persistir, apagar `node_modules/.vite`
  e `node_modules/.vite-temp`. Isso torna as Fases 6–8 (UI) muito mais lentas — vale
  considerar mover o repo para dentro do sistema de arquivos da WSL (`~/apps/...`),
  que é o que a Fase 1 já previa em outro contexto.
- ⚠️ **Abrir o app pelo IP de rede quebra o login.** `trustedOrigins` só confia em
  `localhost:8081`; pelo IP que o `bun dev` imprime como "Network" todo POST de auth
  volta 403 `INVALID_ORIGIN`. No desktop, use `http://localhost:8081`. Para celular
  físico, ver `plan/10-auth.md`.
- ⚠️ **`bun run:dev` já embute o `bun`** (`"run:dev": "bun env:dev bun"`). Então é
  `bun run:dev scripts/x.ts`, **sem** um segundo `bun`. Escrever
  `bun run:dev bun scripts/x.ts` vira `bun bun scripts/x.ts`, que aciona o bundler
  legado do Bun com target de browser e falha com
  `Browser build cannot require() Node.js builtin: "tls"`. O erro não tem nada a ver com
  o script.
- ✅ **Upload pelo navegador: RESOLVIDO e validado ponta a ponta (2026-08-31).**
  Estava bloqueado por CORS — o PUT assinado é cross-origin (app em `:8081`, bucket em
  `r2.cloudflarestorage.com`) e o preflight morria com
  `No 'Access-Control-Allow-Origin' header`.

  ⚠️ **Como isso escapou da verificação da Fase 5:** o `scripts/media-smoke.ts` sobe pelo
  **Node**, que não tem CORS. As imagens que já estavam no bucket vieram por ali. O
  caminho testado era incapaz de pegar o problema. **Lição: upload de navegador só se
  prova no navegador.**

  Conserto: `scripts/r2-cors.ts` aplica a política pela API S3 do R2 (SigV4 por
  cabeçalho, diferente do `r2.ts` que assina por query string e só serve para objeto).
  Exige token R2 com **Admin Read & Write** — token de objeto recebe `AccessDenied`.
  `--get` lê a política sem alterar nada.

  Validado: 3 fotos escolhidas de uma vez no composer → `status: 'ready'` com bytes
  reais no Postgres (o `complete` confere por HEAD no bucket) → `post.kind = photo`
  deduzido sozinho → post publicado aparece no feed com o carrossel e o indicador "1/3".

- 🔴 **Ferramenta automatizada não consegue clicar na UI animada — e a tela parece
  vazia.** O navegador de automação roda com `document.hidden === true`, e aí
  `requestAnimationFrame` **não dispara**. O Tamagui usa **duplo rAF** para remover o
  `enterStyle` (`@tamagui/web/src/createComponent.tsx`, "Animation enter state machine"),
  então todo componente com `enterStyle` fica parado em `opacity: 0` com a classe
  `t_unmounted` — na tela de login, isso é **todos os botões**.

  **Não é bug do app.** Antes de caçar fantasma numa tela "vazia", rode
  `document.hidden` no console. Telas sem `enterStyle` (todo o `/admin`) funcionam
  normalmente por ferramenta.

  Corolário: **fluxo de auth só se prova clicando de verdade**, como o upload de
  navegador da Fase 5. Roteiro no [handoff 10](./handoffs/10-auth.md).
- ✅ **DEEP LINK NA WEB: RESOLVIDO.** O sintoma era carregamento direto de URL terminando
  em outra rota — e, depois da Fase 8, terminando em `/admin`, inclusive logo após o
  login e no logout.

  **Causa:** o guard de `app/(app)/_layout.tsx` fazia `if (state === 'loading') return null`.
  Isso desmontava a árvore inteira — providers e roteador junto. Quando a sessão resolvia
  (~200ms depois do boot), tudo remontava e o roteador se reinicializava na **primeira
  rota do grupo em ordem alfabética**, que virou `/admin` quando a Fase 8 criou a pasta.

  **Medido**, instrumentando `history.pushState`/`replaceState` no navegador:

  | | antes | depois |
  |---|---|---|
  | `/home/feed` direto | `/home/feed` → **`/admin`** (1237ms) → `/home/feed` (1530ms) → `/auth/login` | `/home/feed` do começo ao fim |
  | estabilizou em | 1679ms | 573ms |

  **Conserto:** nunca devolver `null` do guard. Os providers ficam montados o tempo todo
  e só o conteúdo é trocado; o redirect passou a ser decidido depois que a sessão resolve.

  ⚠️ **Se voltar a acontecer, o alvo é a mesma classe de problema:** algo desmontando a
  árvore do roteador. E o destino do escorregão é sempre a primeira rota do grupo em
  ordem alfabética — hoje `/admin`.

  Verificado sem passar por `/admin`: `/home/feed` direto, `/home/courses` direto,
  `/home/settings` deslogado (→ `/auth/login`) e o login completo (→ `/home/feed`).

- ✅ **Corrigido no caminho:** `ONE_SUSPEND_ROUTES=1` estava no `.env.development` e o
  One deixa isso **off por padrão na web** ("suspense causes flickers on web during nav
  since react navigation doesn't properly respect startTransition"). Com ele ligado, o
  trajeto ganhava um passo a mais por `/`. Desligado.
- ✅ **Corrigido no caminho:** `process.env.VITE_PLATFORM` é usada em 4 layouts para
  escolher `<Slot>` (web) vs `<Stack>` (nativo) e **nunca é definida** — nem pelo
  projeto, nem pelo One/vxrn. Na web os quatro caíam no ramo nativo. Trocado por `isWeb`
  do Tamagui. (Bug real e separado; **não** era a causa do deep link.)
- ⚠️ **Query nova exige `bun zero:generate`.** As synced queries são registradas em
  `src/data/generated/syncedQueries.ts`; sem regenerar, a query nem existe para o
  servidor e a tela fica vazia sem erro óbvio. Aconteceu com a `courseBySlug` da Fase 7.
- 🔴 **`pkill -f "one dev"` NÃO mata o dev server.** O processo se renomeia para
  `Onejs:dev > /mnt/f/...`, então o padrão não casa. O que acontece é pior que nada: o
  `pkill` não mata, o novo `bun dev` morre porque a porta 8081 está ocupada, e **o
  servidor antigo continua servindo** — com o cache em memória de antes das suas
  edições. O sintoma engana: você edita, reinicia, e a tela não muda; limpa
  `node_modules/.vite`, reinicia, e continua não mudando.

  **Diagnóstico rápido:** o módulo pedido com query volta novo e sem query volta velho.

  ```bash
  curl -s "http://localhost:8081/src/features/app/MainHeader.tsx"        # velho
  curl -s "http://localhost:8081/src/features/app/MainHeader.tsx?t=1"    # novo
  ```

  **Matar de verdade:** `pkill -f "Onejs:dev"; pkill -f "bun dev"`, e conferir com
  `ps -eo pid,args | grep -i onejs` e `ss -ltn | grep 8081` antes de subir de novo.
  Ao subir depois de apagar `node_modules/.vxrn/compiler-cache`, o Vite reotimiza as
  dependências e recarrega **duas vezes** — espere ~60 s antes de olhar a tela.
- ℹ️ **Dá para reiniciar o dev server sem o usuário**, do Windows:
  `wsl.exe -d Ubuntu-22.04 -- bash -c "cd /mnt/f/apps/bubble-app/mobile-bubble-app && exec /home/mateus/.bun/bin/bun dev"`,
  **em tarefa de background que fica viva**. Três armadilhas juntas aqui:
  1. **`export PATH=$HOME/.bun/bin:$PATH` quebra**: o PATH do Windows entra na sessão WSL
     com espaços (`/mnt/c/Program Files/...`) e o `export` sem aspas vira erro de sintaxe,
     deixando o `bun` fora do PATH. Use o **caminho completo**, ou `PATH="..." bun ...`
     numa linha só, com aspas.
  2. **`setsid nohup ... &` não basta**: se nenhum outro processo estiver rodando na
     distro, a sessão do WSL encerra junto com o comando e leva o servidor. Manter a
     tarefa em background é o que segura a distro de pé.
  3. Matar: `pkill -f "Onejs:dev"` (ver acima), não `pkill -f "one dev"`.
- Typecheck é **`bun check types`**. `bun check` sozinho só lista os sub-scripts do
  `tko` (`lint`, `types`) e não roda nada.
- ⚠️ **`bun check lint` / `bun lint:fix` quebram** com `panic: unknown rule:
  no-unnecessary-type-conversion`. É descasamento de versão do starter:
  `.oxlintrc.json:64` liga uma regra que o `oxlint-tsgolint` 0.11.5 instalado não
  conhece. Não tem a ver com o código do app. Saídas: apagar aquela linha do
  `.oxlintrc.json`, ou subir o `oxlint-tsgolint`. **Ainda não decidido.**
  Efeito colateral: o `bun zero:generate` sai com código 1 mesmo tendo gerado tudo —
  o `--after 'bun lint:fix'` é que falha, e o `oxfmt` roda antes, então a formatação
  é aplicada.
- ⚠️ Os binários nativos de `oxfmt`/`oxlint` instalados são de Linux (install feito do
  WSL). Formatar/lintar **só funciona de dentro do WSL**, não do PowerShell/Git Bash.
- Validação é feita **pelo usuário**, em web + celular físico. Nenhum agente roda
  `install`, `backend`, `dev`, `migrate` ou build nativo.
- ℹ️ **Dá para rodar o typecheck do Windows**, sem WSL e sem bun:
  `node ./node_modules/typescript/lib/tsc.js --noEmit -p tsconfig.json`. É o `tsc` normal
  (o `bun check types` usa tsgo, mais rápido), mas roda e é a única checagem que um agente
  consegue fazer sozinho neste ambiente. Levou ~2 min na Fase 5.
- ⚠️ **Onde fica cada variável, e por que os arquivos pareciam arbitrários.**

  | arquivo | o que vai nele | versionado? |
  |---|---|---|
  | `.env` | igual em toda máquina e em produção (versão do Zero, tuning, `BILLING_PROVIDER`) | **não** — é gerado |
  | `.env.development` | configuração de dev **sem segredo real** (URLs, bancos locais, ids) | sim |
  | `.env.local` | segredo de verdade: R2, Google, chaves de API | **não** |

  O `.env` **não é versionado**: nasce no `postinstall` e é regravado por
  `bun env:update` a partir do bloco `env` do `package.json` — que é a fonte de verdade e
  também alimenta `src/server/env-server.ts` e `.github/workflows/ci.yml`. Só o miolo
  entre os marcadores `AUTO-GENERATED` é reescrito; comentário fora deles sobrevive.

  🔴 **Uma variável mora em UM arquivo só.** Não é preferência: os três carregadores
  discordam da ordem, então chave repetida resolve **diferente conforme o comando**.

  | carregador | ordem | quem vence |
  |---|---|---|
  | `bun <script>` | `.env` → `.env.development` → `.env.local` | `.env.local` |
  | `bun dev` (vxrn `loadEnv`) | `.env` → `.env.local` → `.env.development` → `.env.development.local` | `.env.development` |
  | `dotenvx` (`env:dev`) | só `.env` e `.env.development` | não sobrescreve o que o bun já pôs |

  ⚠️ **Correção de uma nota anterior deste arquivo:** dizia que os scripts com dotenvx
  "não leem `.env.local`". Eles leem — não pelo dotenvx, mas porque o **próprio `bun`
  carrega `.env`, `.env.development` e `.env.local` sozinho**, antes de qualquer coisa.
  Verificado rodando um script sem dotenvx nenhum: as chaves do R2 chegam igual.

  Mapa completo do que é opcional e onde preencher: `.env.local.example`.

## Migração: o Zero saiu (23/09/2026)

🔴 **O que motivou.** O zero-cache mantinha um slot de replicação lógica permanente no
Postgres. Isso impedia o autosuspend do Neon e queimou a cota inteira do free tier: 24 h
por dia de compute com **2 requisições em 9 dias**. Medido — containers de pé em 14/09
02:11 UTC, cota estourada em 20/09 12:20 UTC, e depois disso ~99 mil erros `53000` por
dia. Somado a isso: queries de 5 a 9 s, e um vazamento de conteúdo pago causado por
permission que não era aplicada nas relações.

O domínio é **um escreve, muitos leem**. Não há edição colaborativa nem estado mutável
compartilhado — os casos que pagam um motor de sync. E metade do app já não usava o Zero:
pagamento, mídia, auth, cron e admin/people sempre foram REST com Drizzle.

**O que entrou no lugar:** um endpoint por tela (`app/api/{feed,post,courses,course,
lesson,plans,me}`), `@tanstack/react-query` no cliente, e as permissions como predicado
puro em `src/server/access/contentAccess.ts`.

| | antes | depois |
|---|---|---|
| carga do feed | WebSocket + replica local | `GET /api/feed` em **22 ms** |
| queries por página | proporcional aos posts | **7, constante** |
| permissions | 230 linhas de `exists` aninhado | ~90 de predicado puro, **testável sem banco** |
| cobertura do paywall | nenhuma | 20 casos unitários |
| dependências | `@rocicorp/zero` + `on-zero` | — |
| containers | app + zero-cache + Caddy | app + db + Caddy |

⚠️ **Três defeitos apareceram durante a migração e não tinham a ver com ela:**

1. **Todo timestamp lido do banco estava deslocado fora do UTC.** O `pg` interpreta
   `timestamp` sem fuso como hora **local** do processo; as colunas guardam UTC. Em
   produção (container em UTC) o defeito sumia por acaso — na WSL daqui eram 3 horas.
   Fechado em `src/database/pgTypes.ts`.
2. **Slug duplicado devolvia 500.** O Drizzle embrulha o erro do Postgres em `cause`,
   então checar `error.code` no topo nunca via o `23505`. Agora é 422 com frase legível.
3. **`ZERO_VERSION` estava em `REQUIRED` do `/api/health`.** Tirar a variável sem editar
   a lista faria o health responder 503 com o app inteiro funcionando.

ℹ️ **Curso bloqueado passou a existir.** Era o último lugar onde o paywall escondia a
existência do conteúdo: `canAccessCourse` filtrava a linha inteira, e quem não assinava
via "Nenhum curso por aqui" — a própria tela admitia a mentira num comentário. Agora o
curso fechado chega com capa, descrição e currículo; `body` e `media` da aula não. A
amostra grátis continua abrindo.

⚠️ **Correção de um engano registrado em dois commits.** As mensagens de
`feat(feed): o feed sai do Zero` e do merge afirmam, em "Conhecido e NÃO resolvido", que
carregar rota aninhada direto pela URL (`/home/feed/<id>`) cai no pai. **Não cai.**
Verificado depois, com o dev server estável: `/home/feed/post-que-nao-existe` e
`/home/courses/curso-que-nao-existe` carregam na própria URL e mostram o estado de
indisponível.

O que eu vi na hora foi bundle velho logo após reiniciar o dev server — o mesmo
`504 Outdated Optimize Dep` que aparece depois de mexer em dependência. Confundir isso
com comportamento de rota custou uma pendência falsa em dois commits.

🔴 **Banco que já rodou o Zero não sobe com `wal_level=replica`.** O Postgres recusa:

```
FATAL: logical replication slot "zero_0_..." exists, but wal_level < logical
```

O slot não some quando o container do zero-cache some — ele vive **no banco**. Volume de
desenvolvimento antigo, ou um dump restaurado de antes da migração, trava no boot com o
compose de hoje. Duas saídas:

```bash
# descartável (dev): apaga o volume e recria
docker compose down -v && bun backend

# com dados que importam: sobe uma vez em logical, derruba o slot, volta ao normal
docker compose run --rm pgdb postgres -c wal_level=logical &
psql ... -c "SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots;"
```

Em produção isso não apareceu porque o banco nasceu vazio. Apareceu no dev local, e
custou um diagnóstico — o erro fala de `wal_level`, não de "sobrou coisa do Zero".

ℹ️ **`DATABASE_URL` é o nome oficial da conexão.** `ZERO_UPSTREAM_DB` ficou como alias
depreciado, com o fallback **invertido** — a nova ganha — para que tirar o nome antigo das
máquinas não cause outage.

## Build nativo — Android (07/10/2026)

O APK de preview estava parado desde 07/09. Retomado depois da saída do Zero.

✅ **Primeiro APK de release gerado.** Build `a3ecc4c1` do EAS (perfil `preview`, commit
8c7ea1a): `BUILD SUCCESSFUL in 11m 9s`, `app-release.apk` de **36,3 MB**, só arm64.
Do envio ao APK, **~12 min** (criado 00:22:58, pronto 00:34:40). ⚠️ Uma versão anterior
deste parágrafo dizia "fila de ~1,5 h": era o `buildQueueTime` lido como segundos — o
campo vem em **milissegundos**, a fila foi de 5 s.

🔴 **Instalado no celular, ele não passou do splash — sem erro na tela.** Duas causas,
achadas no bundle (sem log do aparelho) e conferidas no bytecode do próprio APK:

1. **As worklets do Reanimated não eram transformadas.** 513 funções `"worklet"` cruas,
   inclusive as do `@tamagui/animations-reanimated` (todo componente animado do Tamagui) e
   as do próprio runtime do `react-native-worklets`, que roda ao carregar o bundle. O
   compilador do vxrn nasce com `enableReanimated: false`; quem o liga é o One, **depois
   de varrer as dependências no dev server** — coisa que o build de release nunca faz. E
   o vxrn 1.25.16 traz **a própria cópia** do `@vxrn/compiler`: o One 1.14.2 configura a
   cópia dele, não a que empacota o APK. É o preço do 630f04d ter subido só o vxrn.
2. **O `setupNative.ts` não entrava no bundle.** O `setupFile` chega ao vxrn certo — o
   `bundle` dele chama o `resolveConfig` do Vite, que roda a função `one()` — mas o
   `"sideEffects": false` do `package.json` fazia o tree-shaking apagar o
   `import "setupNative.ts"`. Sem ele: sem MMKV (a sessão não persiste), sem os setups do
   Tamagui.

Por que **nada** aparecia: o splash do Expo segura o desenho da tela inteira até o
primeiro conteúdo do React (`SplashScreenManager.kt`, `CONTENT_APPEARED`). Erro antes
disso fica escondido atrás dele, para sempre. O `RootErrorBoundary` do One mostraria
"Something went wrong" para erro de render — não ter aparecido nem isso aponta para falha
**antes** do React, o que bate com o runtime de worklets.

**Conserto:** o `react-native.config.cjs` agora embrulha o `bundle` do vxrn e liga o
`enableReanimated` na instância do compilador que o vxrn importa. O `sideEffects` virou
lista explícita. Medido no bundle: **0 worklets cruas** (593 transformadas),
`setupNative.ts`, MMKV, polyfill de crypto e os cinco setups do `@tamagui/native`
presentes. O `bun check native-bundle` passou a falhar nos dois casos.

🔴 **Depois do conserto, dois builds bateram no teto de 45 min** e o EAS os marcou como
*Canceled* (`125ca5b1` e `960bb1f4`). *Canceled* aqui **não é cancelamento manual nem cota
mensal**: no plano gratuito cada build pode durar no máximo 45 min, e quem passa é parado
e marcado assim ([pricing](https://expo.dev/pricing),
[limitations](https://docs.expo.dev/build-reference/limitations/)). Os dois duraram
45,00 min cravados — o mesmo dos dois de 07/09.

Nos dois, a tarefa `:app:createBundleReleaseJsAndAssets` imprimiu `Exiting process` e
nunca fechou; o Gradle executa as tarefas de um módulo em série, então o `:app` inteiro
parou atrás dela. No build que terminou, ela fechava 50 s depois.

**Causa, reproduzida na WSL** com os três comandos do `BundleHermesCTask` (bundle com
`--sourcemap-output`, `hermesc -O -output-source-map`, `compose-source-maps.js`) e a
saída num pipe: o node saiu, mas o pipe ficou **10 min** aberto, preso por um esbuild
órfão (`@tamagui/static/.../esbuild --service --ping`). Matando o órfão, o pipe fechou na
hora, o `hermesc` levou 3 s e o `compose` 5 s.

O órfão é o **observador do config do Tamagui**. O `bundle` do vxrn chama o
`resolveConfig` do Vite (para ver se o projeto usa Metro); isso roda o hook `config` do
plugin do Tamagui, que abre um `watchTamaguiConfig` (esbuild em processo filho, herdando o
stderr). Quem o fecha é o hook `buildEnd`, que esse caminho nunca chama. É uma **corrida**:
o observador nasce durante o bundle. Antes do conserto o bundle era curto e terminava
antes dele; com 593 worklets passando pelo Babel ficou longo o bastante para perder. Na
WSL travou 1 vez em 4; no EAS, 2 em 2.

**Conserto, em duas camadas:**
- `tamagui.build.ts` → `disableWatchTamaguiConfig` quando `BUBBLE_NATIVE_BUNDLE=1`, que o
  `react-native.config.cjs` define. Medido: durante o bundle nasce 1 esbuild em vez de 2.
- rede de segurança no `react-native.config.cjs`: na saída, `pkill -P` nos filhos
  diretos. Medido com o observador **religado de propósito**: `encerrando 2 processo(s)
  filho(s)`, zero esbuild vivo depois, pipe fechando junto com o node.

⚠️ Dois enganos meus no caminho, registrados no histórico: o 67e19b8 carregava o
`vite.config.ts` no embrulho (redundante — o vxrn já o resolve — e criava um segundo
plugin do Tamagui), e o 524bebf tirou esse carregamento concluindo "por diferença" que
era a causa. Não era: o observador nasce do carregamento do próprio vxrn.

✅ **Confirmado no EAS:** o build `e1522615` (commit `cf4cb3f`, 12/10) terminou em 8,9 min
e o APK **abre** no aparelho do usuário. Ficaram dois defeitos de comportamento — abre na
home em vez do login sem sessão, e o Google não loga — no
[handoff 15-apk-android](./handoffs/15-apk-android.md).

⚠️ O `bun check native-bundle` agora empacota com os argumentos do Gradle e falha se a
saída ficar aberta 15 s depois do node sair. Mas como o defeito é corrida, **passar não
prova a ausência dele** — com o observador religado, a checagem passou nas vezes em que
a corrida não aconteceu.

🔴 **O mesmo `sideEffects: false` apagava o `pgTypes.ts` do servidor de produção.** O
build de 24/09 em `dist/` não tem o `setTypeParser(TIMESTAMP, ...)`; o de agora tem. A
invariante 11 simplesmente não existia em produção — as datas saíam certas só porque o
container roda em UTC, o "certo por acaso" que ela mesma descreve. Entra no próximo
`deploy.sh`; o `toEpoch` já trata os dois formatos (texto e `Date`).

⚠️ A causa ainda é **inferida**, não lida no log do aparelho. Se o build novo também
parar no splash, o próximo passo é `adb logcat` com o celular no USB — não há
emulador nesta máquina, por decisão do usuário.

⚠️ O `expo doctor` falha no EAS com `EOVERRIDE` — `react-native-reanimated` está em
`overrides` (`4.3.0`) e em `dependencies` (`^4.3.0`), e o npm acusa conflito. Não derruba
o build (o EAS só registra), mas esconde qualquer outro aviso do doctor. Alinhar as duas
entradas resolve.

⚠️ **O One não saiu do projeto — quem saiu foi o Zero.** O One continua sendo o roteador
e o servidor (`one dev`, `one build`, rotas em `app/`), e o bundle nativo continua saindo
pelo vxrn. O que a migração tirou do caminho nativo foi o `@rocicorp/logger` (o `use
strict` do 630f04d) e o `expo-sqlite`, que era a persistência do Zero no aparelho.

🔴 **O bloqueio era um `import()` dinâmico de pacote não instalado.** O último build
(`fa305ea1`, commit 251a6cc) morreu no hermesc:

```
index.android.bundle:119896:6: error: Invalid expression encountered
  import("expo-network").then((param) => {
```

O `@better-auth/expo` pede o `expo-network` (peer opcional) para saber se há rede. O
rolldown não acha o pacote, trata como externo, deixa o `import()` cru e **só avisa**
(`UNRESOLVED_IMPORT`); quem recusa é o Hermes, que não aceita `import()`. Instalado o
`expo-network` da versão do SDK 55. O `postinstall.ts` já remenda um caso da mesma classe
no `@take-out/helpers`.

✅ **`bun check native-bundle`** (`scripts/check/native-bundle.ts`) reproduz o
`:app:createBundleReleaseJsAndAssets` fora do Gradle — bundle de release pelo vxrn +
`hermesc` — em **~1m40s, da WSL**, contra ~30 min de EAS mais a fila. Falha em módulo não
resolvido, em bundle que o Hermes recusa e em bundle sem o servidor ou o criador de
produção. Provado nos dois sentidos: passa hoje, e escondendo o `expo-network` devolve o
erro idêntico ao do EAS. **Rode antes de todo build nativo.**

⚠️ **Todo `bun check <x>` sai com código 0 mesmo falhando** — medido no `native-bundle` e
no `types`: o bun imprime `script "check" exited with code 1` e o `$?` vem 0. Leia a
saída, não o código, e não encadeie com `&&`. O próprio `native-bundle.ts` entrou no
8c7ea1a com um erro de tipo (o typecheck não foi rodado de novo depois de escrevê-lo);
apareceu no commit seguinte, lendo a saída.

ℹ️ **De onde o APK tira o servidor.** Num build de release não há `.env` no aparelho:
`ONE_SERVER_URL` é gravada no prelúdio do bundle pelo vxrn e lida pelo `getURL()` do One;
`VITE_MASTER_USER_ID` é embutida como qualquer `VITE_*`. As duas moram no
`eas.json` → `release-base`, de que `preview` e `production` herdam, e o `app.config.ts`
recusa build de release sem elas — exigindo `https`, porque o Expo CLI carrega o
`.env.development` sozinho e o `localhost` de lá passaria por uma checagem de presença.

🔴 **Correção de um exagero no commit fdb75a1.** A mensagem diz que o APK "falaria com o
servidor da Tamagui" e "abriria o feed vazio". **No EAS, não:** o projeto já tinha
`ONE_SERVER_URL` e `VITE_MASTER_USER_ID` cadastradas **no painel do EAS** (ambientes
`preview` e `production`, visibilidade *sensitive*), com os valores certos — conferido
comparando com os do `eas.json` sem imprimi-los. O risco era real para build **local**, e
o fallback para `takeout.tamagui.dev` em `src/constants/urls.ts` era real e saiu. O que o
`eas.json` resolve é a configuração estar num painel invisível ao repositório.

⚠️ **Hoje a mesma configuração existe em três lugares:** `eas.json` (vence), o painel do
EAS e `scripts/deploy.sh`. O painel ainda tem quatro resquícios: `VITE_SERVER` (ninguém lê
mais), `VITE_NATIVE` e `VITE_ZERO_HOSTNAME` (do Zero) e `VITE_WEB_HOSTNAME`. Apagar as
seis de lá é decisão do dono da conta — não foi feito.

🔴 **O retorno do checkout do Stripe para o app não funciona.** Dois defeitos:

1. O cliente manda a URL **inteira** como `returnUrl`
   (`bubble://home/feed?checkout=success`) e o `providers/stripe.ts` a trata como **base**,
   acrescentando `/home/feed?checkout=...`. Sai
   `.../home/feed?checkout=success/home/feed?checkout=success&session_id=...`. Na web é
   inofensivo por acaso: ninguém lê o parâmetro `checkout`, e o caminho está certo.
2. No nativo, a base é `bubble://`. O Stripe documenta o `success_url` como link
   universal / **https**, com o esquema próprio só como botão de volta na página de sucesso
   (`docs.stripe.com/mobile/digital-goods/checkout`). O desenho certo é uma rota pública
   `https://<domínio>/checkout/retorno` que tenta abrir `bubble://` e mostra o botão.

Não foi corrigido: é desenho de produto (Fase 15, item 4 — "CTA de assinar"), não
bloqueio de build.

## Produção

Topologia atual (desde a saída do Zero, 23/09/2026; detalhe em `deploy/aws/README.md`):

| peça | onde | por quê |
|---|---|---|
| app + Postgres 17 com pgvector + Caddy | **AWS Lightsail** (`deploy/aws/`), **IPv6-only** | uma máquina; o banco não sai para a internet; backup por `backup.sh` (local + R2) |
| mídia | **Cloudflare R2** | PUT direto do navegador, com CORS por origem |
| tutor IA (embeddings e chat) | **Cloudflare Workers AI** | tem IPv6; o `bge-m3` não cabe na máquina de 1 GB |

- ~~🔴 **Reconstruir o replica do zero-cache derruba os clientes já abertos.**~~ **Histórico
  (14/09/2026):** vale só para quem ainda tiver estado velho do Zero em `replicache-dbs-v0`
  no navegador; o Zero saiu do app. O React #185 de 28/11/2026 é **outra causa** (guarda de
  rota, ver "Pendências abertas").
- ~~Postgres no **Neon**, URL sem `-pooler`, replicação lógica, `ZERO_UPSTREAM_DB`~~ —
  **histórico**: o Neon e o zero-cache saíram em 23/09/2026 (ver "Migração: o Zero saiu").

- 🔴 **O Fly saiu.** O trial dura 7 dias e não deixa cadastrar domínio próprio — e sem
  domínio não existe login com Google. `deploy/fly-*.toml` ficam no repo como referência.

- 🔴 **A Vercel não serve para o app server.** As funções serverless que o One gera não
  levam `node_modules` — o builder copia só o `react`, e tudo externo estoura em runtime
  com `Cannot find package 'better-auth'`. Medido em produção: `/api/health` respondia
  200 (não importa nada) e toda rota com auth ou banco dava 500. E `@rocicorp/zero` e
  `on-zero` **precisam** ser externos (compartilham um Symbol que tem que ser a mesma
  instância). Por isso `vite.config.ts` fica no alvo Node e o app roda em container.
- ⚠️ **As `VITE_*` são embutidas no build**, não lidas em runtime (`VITE_MASTER_USER_ID`
  inclusive, que o `deploy.sh` injeta). Trocar uma exige reconstruir **e** republicar a
  imagem, não só mexer no `app.env`.
- ⚠️ **A imagem do app é construída na máquina de desenvolvimento**, não na instância: o
  `Dockerfile` roda `bun install`, que não cabe em 1 GB de RAM. Vai pelo **Docker Hub**
  (o `deploy.sh` faz tudo).
- ⚠️ **O build sai na WSL sobre NTFS**, que grava `:` como U+F03A; o `Dockerfile` roda
  `scripts/restore-ntfs-names.mjs` para as rotas com parâmetro não darem 404. Servir o
  build pela própria WSL não reproduz o defeito: prove na imagem.
- Diagnóstico em produção: `GET /api/health?diag=<CRON_SECRET>` — devolve ping real no
  banco e o estado de cada variável, com timeout de 4s para não pendurar o health check.
- Migrations fora do `bun dev`: `bun migrate` **não funciona** (`import.meta.glob is not a
  function`). Use `bun migrate:build` e depois, de `src/database`,
  `RUN=1 ALLOW_MISSING_ENV=1 node migrate-dist.js`.
- **Acesso de teste: `DEMO_LOGIN_ENABLED="1"` no `app.env`** mostra *Entrar com a conta
  demo* no login. Entra como `conta-demo@bubble.local`: visitante, sem assinatura, sem
  admin. A conta nasce no primeiro clique e **não tem senha** — só entra pelo plugin
  `demoLogin` (`/api/auth/sign-in/demo`), então ninguém a tranca trocando a senha. O
  `apiHandler.ts` recusa para ela `update-user`, `link-social`, `list-sessions` e
  `revoke-session(s)`, o checkout recusa com `demo-account`, o cadastro recusa o e-mail,
  e o `announceJob` não manda aviso para ela.
  - Lida em **runtime**: desligar é apagar a variável e reiniciar o container. O botão
    pergunta `/api/auth/demo-login/status`, então some também do APK instalado.
  - 🔴 A recusa mora no `apiHandler.ts`, **não** num `hooks.before` do plugin. O Better
    Auth entrega a cada hook o contexto original, sem o bearer convertido em cookie: a
    primeira versão deixava `update-user` e `revoke-sessions` passarem pelo app nativo.
  - Corte de emergência sem mexer no servidor: banir a conta em Admin → Pessoas.
  - Não é o *Entrar como demonstração* do `VITE_DEMO_MODE=1`, que entra como o Criador.
- 🔴 **O CI não faz deploy.** Ele só roda lint, tipos e testes. Publicar é
  `bash scripts/deploy.sh`: `migrate:build` + build na WSL → imagem no Docker Hub → na
  Lightsail, `pull` → `backup.sh` → `run --rm migrate` → `up -d app` → confere o digest.
  A regra (perguntar do deploy depois de todo push) está no CLAUDE.md.
- 🔴 **19/11/2026: deploy sem migration derrubou o feed.** O script trocava só o app; o
  banco estava em `20260923115502_publishedat_backfill`, 5 migrations atrás das Fases
  18–22, e feed e cursos respondiam erro (`announcedAt`, `certificate`, `notifyNewPost`
  inexistentes) para todos. Resolvido com backup (`bubble-2026-11-19-0222.dump`, no R2) +
  `docker compose run --rm migrate`. A conta demo nasceu pela metade nesse intervalo (sem
  `userPublic`/`userState`); foi completada à mão, e o `signInDemo` passou a chamar o
  `afterCreateUser` (idempotente) a cada entrada.
- **CI de integração com seed.** `scripts/integration.ts` roda `seed-courses` e
  `seed-posts` depois das migrations e passa `VITE_MASTER_USER_ID=demo-user-id`
  (`TEST_CREATOR_ID`) ao `bun run build`. Antes, feed, cursos e editor de aula pulavam
  no CI: sem dado nenhum, e sem o id do criador no build (o build de produção só lê
  `.env`/`.env.production`), o feed procurava posts do dono `''`.

## Decisões acumuladas

1. **Repo único, sem monorepo.** O backend é `app/api/` + `src/data/server/` + Zero.
   Separar num serviço próprio quebraria a convergência client/server das mutations.
2. **Ids são gerados no cliente**, sempre via `newId()` de `src/helpers/id.ts`.
   Nunca `crypto.randomUUID()` direto, nunca id gerado dentro da mutation.
3. **Gate de assinatura é join server-side**, não claim de JWT — o token do Takeout dura
   3 anos (`src/features/auth/server/authServer.ts:50`).
4. **Pagamento abstraído** (`plan`/`subscription` agnósticos + adapter). Gateway real
   ainda não escolhido; o MVP usa concessão manual pelo admin.
5. **Vídeo em R2 direto**, sem transcoding/HLS. `media.provider` existe pra migrar depois.
6. **Enums são colunas `text`**, nunca `pgEnum` — `text('kind', { enum: [...] })` no
   Drizzle, `enumeration<...>()` no Zero. Evita `ALTER TYPE` e mapeamento incerto na
   replicação.
7. **FKs de conteúdo apontam pra `userPublic`**, não pra `user`. `user` é privada e não
   é replicada: uma FK pra ela seria invisível no cliente. Só `payment` referencia `user`.
8. **Defaults fecham, não abrem**: `visibility='subscribers'`, `published=false`.
   Conteúdo esquecido no default fica trancado.
9. **Permission de leitura ≠ permission de escrita.** `mutations()` recebe a de
   escrita; a de leitura vive em `src/data/where/canAccessContent.ts` e é aplicada nas
   queries com `.where(...)`. Admin não é checado em permission nenhuma — o
   `defaultAllowAdminRole: 'all'` de `src/zero/server.ts` já cobre.
10. **`requiredPlanId` é respeitado por join de duas colunas**
   (`['feedOwnerId','requiredPlanId'] → ['creatorId','planId']`), porque permission do
   Zero não compara coluna com coluna. Vale para `post` e `course`.
11. **Cor primária é token, definido ANTES do primeiro componente.** O Tamagui v5 já
   expõe `$accentBackground`, `$accentColor` e `$accent1`–`$accent12` (hoje em escala de
   cinza, default do Takeout). A Fase 6 sobrescreve essa rampa uma vez em
   `src/tamagui/tamagui.config.ts` e daí todo componente de `src/features/` e
   `src/interface/` referencia `$accent*`. **Hex de acento dentro de componente é bug.**
   Cores semânticas (sucesso, erro, aviso) são independentes e não seguem o acento.
   *Motivo:* o mock de design nasceu com o âmbar repetido em ~80 pontos e trocar a cor
   depois não funcionou direito. Decisão do usuário: token primeiro, componente depois.
12. **Bytes de mídia nunca passam pelo servidor do app.** Upload é PUT direto no R2 com
   URL assinada; leitura é 302 para URL assinada. O servidor só assina e decide.
   Corolário: **a tela nunca monta URL de R2** — o `storageKey` que chega pelo sync não
   abre arquivo nenhum. Tudo passa por `<MediaView>` ou `/api/media/[id]/play`.
13. **TTL da URL assinada de vídeo/áudio é longo (4 h), não curto.** O player revalida a
   assinatura a cada `Range`, e renovar por timer trocaria o `src` e reiniciaria a
   reprodução. Renovação acontece no `onError`, não no relógio. Foto e poster ficam em
   5 min. Ver decisão 6 do [handoff 05](./handoffs/05-midia-r2.md).
14. **O criador (`demo-user-id`) é `role = 'admin'`.** Pendência resolvida na Fase 9,
   por necessidade: sem nenhum admin no banco, **ninguém** abria as abas Planos e
   Pessoas. O `get-session` passa a reportar `admin` sem re-login; a claim do **JWT do
   Zero** continua congelada por 3 anos, e é por isso que as rotas `/api/admin/*` releem
   a role do Postgres.
15. **As escritas de assinatura e pagamento moram em
   `src/features/billing/server/subscriptionActions.ts`.** Três chamadores mexem em
   `subscription` (admin, webhook, cron); se cada um escrevesse do seu jeito, o gate da
   Fase 4 passaria a depender de qual caminho gravou por último.
16. **Plano nunca é apagado, só sai de venda.** É o `requiredPlanId` de posts antigos e o
   `planId` de assinaturas vendidas.
17. **Entrar e criar conta são caminhos separados na UI.** Um campo só que decide
   sozinho exigiria perguntar ao servidor se o e-mail existe — o que entrega a lista de
   cadastrados a quem testar um por um. E `signUp` primeiro faria e-mail com typo virar
   conta nova em vez de "senha incorreta".
18. **Provider social só é registrado quando as credenciais existem.** Registrar sem
   `clientId` faz o Better Auth responder 500: botão que existe e quebra é pior que botão
   que avisa. Quem decide é o servidor, nunca uma flag duplicada no cliente.
19. **O gateway é Stripe, e a web é o canal principal de venda** (decisão do usuário,
   12/09/2026). Encerra a pendência "escolher o gateway" da decisão 4.
   *Por que web e não IAP das lojas:* no Brasil, desde 18/06/2026, a Apple permite link
   externo de pagamento — e cobra 10–15% mesmo assim; o Google Play cobra 15% em
   assinatura recorrente. A web cobra só o gateway (~4%). Somando, IAP no iOS sai ~15% e
   link externo ~14%: quase empate entre eles, e os dois perdem feio da web.
   *Por que Stripe:* aceita pessoa física com **CPF** (sem CNPJ nem MEI), e o **test mode
   funciona antes de qualquer verificação de conta** — a Fase 11 se constrói e se prova
   com custo zero. ⚠️ O tipo de conta e o CPF/CNPJ **não podem ser trocados depois de
   verificados**: abrir como empresa é decisão de agora, não de depois.
   *Consequência:* iOS sai do caminho crítico (US$ 99/ano contra US$ 25 uma vez no
   Android) e vira a Fase 15 → "Não é desta fase".
20. ⬜ **O paywall é sobre o conteúdo, não sobre a existência do conteúdo** — decidido,
   **ainda não executado** (é a [Fase 12](./plan/12-paywall-visivel.md); o código de hoje
   ainda faz o contrário).
   Hoje `canAccessPost` filtra a linha inteira, então quem não assina vê feed vazio e não
   tem por que pagar. As permissions do Zero são por linha, não por coluna — não existe
   "sincroniza sem o `body`". Então `body` sai de `post` para uma `postContent` gated,
   `post` ganha `teaser` e passa a sincronizar para todo mundo.
   ⚠️ Ao mexer em `canAccessContent.ts` antes da Fase 12, saiba que
   `canAccessPostMedia`, `canAccessComment` e `canAccessReaction` **delegam ao
   `postGate`** — relaxar o `postGate` sem trocar as três primeiro vaza `storageKey` e
   comentário de post pago.
21. ⬜ **Tutor IA: quem usa é matriculado + plano do tutor** (decisão do usuário,
   18/11/2026 — Fases 23–26, nada executado ainda). Cada curso escolhe um plano
   (`course.tutorPlanId`); o tutor abre para quem tem **matrícula ativa no curso e**
   assinatura ativa desse plano. A matrícula não é opcional: sem ela, um assinante do
   plano leria pelo bot um curso vendido à parte que não comprou. A regra é
   `tutorAccess` em `contentAccess.ts`, chamando `courseAccess` — não copiando.
22. ⬜ **Tutor IA: provedor pelo protocolo compatível com OpenAI, sem Claude** (decisão do
   usuário, 18/11/2026). DeepSeek (API) para testar, LLM local como destino; embeddings no
   Ollama com `bge-m3` (a DeepSeek não tem embeddings). Trocar de provedor é trocar
   `TUTOR_LLM_*` / `TUTOR_EMBED_*`. ⚠️ Com a DeepSeek, material do curso e perguntas de
   aluno saem para um terceiro: tudo bem com material de teste; com aluno real, avaliar
   LGPD e termos antes.
23. ✅ **Tutor IA: exceção nomeada à decisão 12** (em vigor desde a Fase 24, 20/11/2026). O
   job de ingestão (`src/server/tutor/ingest/job.ts`) baixa o PDF do R2 no servidor para
   extrair o texto — é o único caminho autorizado a trazer bytes de mídia para o app, com
   teto de 30 MB por causa dos 1 GB de RAM e um documento por vez. Upload e leitura pelo
   aluno continuam como sempre.


## Pendências abertas

- ✅ **404 no carregamento direto de rota com parâmetro (28/11/2026), corrigido e
  publicado** (`35b035e`; no site: rotas com parâmetro 200, admin do curso e página de curso
  abrem na tela; 3 perguntas em japonês sem romaji). Build na WSL sobre NTFS grava `:` como U+F03A; o Docker do Windows
  copia assim, e o One não acha `:courseSlug.html`. `scripts/restore-ntfs-names.mjs` roda
  no `Dockerfile`. ⚠️ Build servido pela própria WSL **não reproduz**: prove na imagem.
  No mesmo pacote, o prompt manda copiar o japonês na escrita original (Gemma, 7
  perguntas: kana/kanji 40 → 212, romaji 25 → 1).

- ✅ **React #185 em produção, corrigido e publicado (28/11/2026, `874304d`)**: com sessão,
  abrir `/` ou `/auth/*` dava tela de erro, porque o guarda trocava o `<Slot>` pelo
  `<Redirect>`. ⚠️ **O `bun dev` não reproduz** (nem o Playwright, que roda nele): mexeu em
  guarda de rota ou redirecionamento, prove num build de produção local (`one build` +
  `one serve`). Sem teste automatizado para o caso.

- ✅ **Tutor IA em produção: tudo pelo Workers AI** (decisão do usuário, confirmada em
  28/11/2026; DeepSeek e Ollama são **só para teste local** — substitui a parte de
  produção da decisão 22). Publicado (commit `ba80d7d`); sem `TUTOR_LLM_API_KEY`: no mesmo
  endereço o app usa `TUTOR_EMBED_API_KEY`. De dentro do container: stream 200, 1º texto
  0,7 s. ⚠️ Falta a prova de ponta a ponta no site (não há curso com tutor em produção).
  `@cf/google/gemma-4-26b-a4b-it` com `TUTOR_LLM_EXTRA_BODY`
  (raciocínio desligado): canário 31/31; 1º texto 0,2–0,5 s; ~26 neurônios por pergunta
  (estimativa de ~380/dia na cota grátis de 10 mil, dividida com embeddings; amostra de 5).
  Descartados: `qwen3-30b` (HTTP 410), `glm-4.7-flash` (timeout 45–90 s), `llama-4-scout`
  e `llama-3.3-70b` (completam com conhecimento próprio), Gemma com raciocínio (11–60 s).
  Ressalvas do Gemma: às vezes deixa de citar `[n]`; o romaji caiu de 25 para 1 em 7
  perguntas com o prompt de `35b035e`, mas não zerou.

- ℹ️ **Produção é IPv6-only por decisão do usuário (custo mínimo: teste e portfólio). Não
  proponha dual-stack como correção.** Todo provedor chamado pelo servidor precisa de IPv6;
  detalhes em `deploy/aws/README.md` → Máquina.

- **Tutor IA publicado em 27/11/2026** (código do commit `33e207e`): banco trocado para
  `bubble-postgres:17-pgvector` (mesmo volume; backup antes, local e R2), migration
  `20261120200508` aplicada, site 200, rotas do tutor 401 sem sessão, nenhum erro no log.
  `TUTOR_*` no `app.env` do servidor. (O chat direto na DeepSeek não saía: IPv6-only;
  resolvido com o Workers AI, acima.)

- **Tutor IA: embeddings em produção = Cloudflare Workers AI, `@cf/baai/bge-m3`**
  (decisão do usuário, 27/11/2026; o chat também foi para o Workers AI, acima; o desenvolvimento segue no
  Ollama). Motivo: medido, o bge-m3 ocupa ~1,36 GB (a máquina tem 1 GB) e, em 2 vCPUs,
  indexa ~7,5 s por trecho. Cota grátis ~9,3 M tokens/dia; a Cloudflare declara não reter
  nem treinar com o conteúdo. ✅ **Provado contra a API real (27/11/2026)**, token de
  Workers AI em `TUTOR_EMBED_API_KEY` (`.env.local`): `tutor-embed-check.ts` — rota
  compatível com OpenAI, 1024 dims, lote de 32 × 3200 em 2,6 s, cosseno contra o Ollama
  1,0000 no mesmo texto, `TUTOR_MIN_SCORE=0.45` continua valendo. Com o dev server
  apontado para a Cloudflare (temporário): reindex automático 6/6, calibragem (coberta
  ≥ 0,514 · fora ≤ 0,387) e canário 31/31. O token já está no `app.env` do servidor
  (publicado em 28/11/2026, ver o item do Workers AI acima).

- ~~**Produção: o que falta para o app funcionar de ponta a ponta.**~~ **Vencido**: a lista
  (Neon, replicação lógica, zero-cache, imagem no ghcr.io, `VITE_MASTER_USER_ID` vazio) é
  de antes de 23/09/2026. Produção roda na Lightsail com o banco local, a imagem vai pelo
  Docker Hub e o `deploy.sh` injeta o `VITE_MASTER_USER_ID`. Sobra uma coisa: **a senha
  do Neon foi exposta em texto** — se o projeto antigo do Neon ainda existir, apagá-lo ou
  trocar a senha (não foi conferido).
- ~~**`VITE_MASTER_USER_ID` está vazio.**~~ **Preenchido** em `.env.development`
  (`demo-user-id`) desde a Fase 4 — a pendência estava obsoleta. Fica o aviso: **com ele
  vazio o feed abre vazio**, e isso é o comportamento correto, não bug.
- ~~**Não existe cadastro pela UI.**~~ **Resolvido na Fase 10** — telas separadas de
  entrar e criar conta, validadas contra o servidor. O texto original ficou abaixo porque
  descreve o mecanismo que continua valendo (o fallback do servidor para sign-in):

  ~~O Takeout Free nunca chama `authClient.signUp.email`
  fora do botão de demo: a rota `/auth/signup/email` só coleta o e-mail e manda para a
  tela de senha, que chama `passwordLogin` → `signIn.email`. Com e-mail novo dá
  `INVALID_EMAIL_OR_PASSWORD`. O servidor **já suporta** cadastro
  (`app/api/auth/...`, e `src/features/auth/server/apiHandler.ts` intercepta o 422 de
  e-mail existente e cai para sign-in) — falta o cliente chamar. O conserto é espelhar
  `signInAsDemo.ts` dentro de `passwordLogin`. **Não feito: decisão pendente**, porque
  signUp-primeiro faz e-mail com typo virar conta nova. O certo mesmo é separar as telas
  de login e cadastro numa fase de auth.~~
- ~~**Contas existentes hoje:** `demo@takeout.tamagui.dev` e `teste@bubble.local`
  (id `test-user-b`, cobaia do paywall, criada à mão no banco).~~ **Desatualizado:** o
  `test-user-b` sumiu num `backend:clean` e a cobaia do paywall voltou a não existir —
  que é metade da razão de 11–13 nunca terem sido clicadas. Agora são **quatro contas de
  teste**, declaradas em `src/constants/devAccounts.ts` e com atalho de um clique na tela
  de login (só em `NODE_ENV=development`): Criador (`demo@takeout.tamagui.dev`, id
  `demo-user-id`), Admin (`role = 'admin'`, destrava Planos e Pessoas), Assinante
  (`plan-mensal` ativo) e Visitante (bate no paywall). `bun run:dev
  scripts/seed-dev-accounts.ts` cria e reconverge as quatro — é idempotente e cadastra
  pelo servidor, porque o hash de senha é do Better Auth.
- ~~**Seed: metade resolvida.**~~ **Fechado.** `scripts/seed-courses.ts` recria planos,
  curso, módulos e aulas; `scripts/seed-posts.ts` recria os 5 posts. Os dois são
  idempotentes e leem o dono de `VITE_MASTER_USER_ID`, o que é o ponto: em produção o
  criador é outra conta, e copiar as linhas do dev com `feedOwnerId = demo-user-id`
  deixaria o feed vazio. Ordem: `seed-courses` antes, que `p-cac` referencia `plan-anual`.
  ⚠️ A foto do `p-funil` é uma linha de `media` apontando para uma `storageKey` no R2 —
  se o objeto não estiver no bucket, o post aparece sem imagem e o resto não é afetado.
- **`exists` dentro de `exists` não foi validado em runtime** (`canAccessLesson`,
  `canAccessComment`). Se o zero-cache reclamar, o plano B é desnormalizar
  `feedOwnerId`/`visibility` na `lesson`.
- ~~**`canAccessMedia` ignora `requiredPlanId`** de propósito.~~ **Fechado na Fase 5:**
  `src/server/media/mediaAccess.ts` refaz o gate com o tier antes de assinar a URL do R2.
  Falta o usuário provar em runtime (roteiro no handoff 05).
- ~~**Promover o criador a `role = 'admin'`?**~~ **Feito na Fase 9.** Sem admin nenhum
  no banco, as abas Planos e Pessoas eram inalcançáveis. `canUploadMedia()` continua
  aceitando `admin` **ou** `MASTER_USER_ID`; nada mais mudou.
- **Conta Cloudflare R2 e `.env.local`** continuam pendentes — sem eles as rotas de mídia
  respondem 503 e o resto do app funciona normalmente.
- **Fase 1 (Repositório) não foi executada.** O app continua na subpasta
  `mobile-bubble-app/` e o `package.json` ainda se chama `my-bubble-app`. Nada depende
  disso para as fases seguintes, mas continua no plano.
- **Auth: falta recuperação de senha e verificação de e-mail** → [Fase
  14](./plan/14-email-transacional.md). ⚠️ E a causa raiz é mais funda do que "falta a
  UI": **o projeto não envia e-mail nenhum**. O `sendMagicLink` do `authServer` é um
  `console.info` e não há dependência de e-mail no `package.json` — o `magicLink` está
  registrado e mudo, que é exatamente o que a decisão 18 proíbe. `emailVerified` nasce
  `false` e ninguém olha.
- **`APP_NAME` ainda é `'Takeout'`** (`src/constants/app.ts`), então a tela de login diz
  "Entrar no Takeout". Trocar é uma linha — mas **não mexa em `DOMAIN`** junto:
  `DEMO_EMAIL` deriva dele e a conta demo do banco é `demo@takeout.tamagui.dev`.
- **Idioma da UI — ainda aberto, e agora meio a meio.** Tudo que as Fases 5 e 6
  escreveram (feed, detalhe, comentários, mensagens de mídia) é **português literal**;
  o que veio do Takeout (auth, settings) segue em inglês. Ninguém decidiu entre traduzir
  o resto ou adotar i18n. **Cada fase de UI encarece essa decisão** — decidir antes da
  Fase 7 é mais barato que depois.
- ~~**Cobrança: falta escolher o gateway.**~~ **Decidido: Stripe** (decisão 19). O resto
  virou plano: `providers/stripe.ts`, agendar `/api/cron/expire-subscriptions` e chamar
  `provider.cancel()` ao revogar são a [Fase 11](./plan/11-stripe.md); a tabela de preços
  e a tela de assinatura são a [Fase 13](./plan/13-funil-assinatura.md).
  🔴 O `provider.cancel()` continua sendo o item mais urgente da lista: hoje
  `cancelSubscription` só marca `canceled` no nosso banco, então no dia em que houver
  gateway, revogar pelo admin **corta o acesso e segue cobrando o cliente**.
- **Build nativo nunca validado em aparelho.** O JS empacotava desde 07/09/2026, mas o
  Hermes o recusava (`expo-network`, ver "Build nativo — Android"); destravado em
  07/10/2026. Falta rodar em device. Roteiro de validação e o que falta para publicar —
  exclusão de conta, páginas legais, landing pública — na
  [Fase 15](./plan/15-publicar.md).
- ~~**Sintaxe de permission do Zero** (`q.or`, operador `IN`) não confirmada.~~
  **Resolvido na Fase 3:** o expression builder do `@rocicorp/zero` 0.26.2 tem
  `or`, `and`, `not`, `cmp`, `cmpLit` e `exists`, e os operadores `IN` / `NOT IN` são
  válidos (`zero-protocol/src/ast.d.ts:21`). `_.or` já é usado em
  `src/data/models/user.ts`.

## Handoffs

- [`handoffs/02-limpar-demo.md`](./handoffs/02-limpar-demo.md)
- [`handoffs/03-modelo-de-dados.md`](./handoffs/03-modelo-de-dados.md)
- [`handoffs/04-camada-zero.md`](./handoffs/04-camada-zero.md)
- [`handoffs/05-midia-r2.md`](./handoffs/05-midia-r2.md)
- [`handoffs/06-feed.md`](./handoffs/06-feed.md)
- [`handoffs/07-cursos.md`](./handoffs/07-cursos.md)
- [`handoffs/08-admin.md`](./handoffs/08-admin.md)
- [`handoffs/09-billing.md`](./handoffs/09-billing.md)
- [`handoffs/10-auth.md`](./handoffs/10-auth.md)
- [`handoffs/24-tutor-ingestao.md`](./handoffs/24-tutor-ingestao.md) — tutor IA, ingestão (20/11/2026; provado em runtime)
- [`handoffs/23-tutor-fundacao.md`](./handoffs/23-tutor-fundacao.md) — tutor IA, fundação (20/11/2026; provado em runtime, falta o `curl -N` pelo domínio real)
- [`handoffs/15-apk-android.md`](./handoffs/15-apk-android.md) — em andamento
- [`handoffs/composer-midia.md`](./handoffs/composer-midia.md) — composer, mídia e contas
  de teste (01/11/2026, commit `6616078`). **Leia antes da Fase 18**: é o "Contrato pro
  próximo" dele que diz o que reaproveitar em vez de reescrever
