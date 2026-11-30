<div align="center">

<img src="assets/logo.png" alt="Bubble" width="96" height="96">

# Bubble

**Plataforma de conteúdo por assinatura, de um criador só.** Feed com texto, foto, vídeo
e áudio · cursos com matrícula, venda avulsa e certificado · **tutor IA por curso** ·
conteúdo aberto ou trancado para assinantes · admin web para publicar tudo isso.

Web · iOS · Android — um código só.

`versão 1.1.0` · `MIT` · `pt-BR`

</div>

---

## O que é

Um app onde **um único criador publica e a audiência assina para ver**. Não é rede social:
não existe feed de terceiros, nem seguir, nem publicar de quem entra. Existe o criador
(`role = admin`), o conteúdo dele, e quem paga para acessar — por assinatura mensal,
anual ou compra avulsa, cobradas pelo **Stripe**.

A regra que organiza o produto inteiro é uma só: **cada peça de conteúdo é `public` ou
`subscribers`** — e, quando é de assinante, pode ainda exigir um **plano específico**
(ex.: um curso só no plano anual). Quem tem direito a quê é resolvido no servidor, por
join entre o conteúdo e a assinatura. No curso há um degrau a mais: o acesso é a
**matrícula** (`enrollment`), que pode vir da assinatura, de uma compra avulsa, de uma
cortesia do admin ou de um curso gratuito.

## Novidades da 1.1.0

| | |
|---|---|
| **Editor de aula** | Cada aula ganha mídia, texto, módulo e "grátis" em `/admin/lessons/<id>`; o curso ganha capa; currículo reordenável |
| **Matrícula** | Acesso a curso deixa de ser deduzido da assinatura e vira linha em `enrollment`, com regra de retroativo por curso |
| **Curso avulso** | Curso vendido fora da assinatura, pelo mesmo checkout do Stripe |
| **Certificado** | Emitido ao concluir o curso, com página pública verificável em `/certificado/<código>` |
| **Aviso de conteúdo novo** | E-mail quando sai post ou aula nova, com opt-out em Ajustes |
| **Tutor IA** | Assistente por curso que responde **só** com o material daquele curso, com fontes citadas |
| **Composer** | Prévia do post como o visitante vê, ponto focal da foto, proporção única por post e admin usável no celular |
| **Conta demo pública** | "Entrar com a conta demo" para testar em produção sem cadastro |

## Marca

<img src="public/brandmark.svg" alt="brandmark" width="28" height="28" align="left">

A marca é um quadrado arredondado no âmbar da casa com duas bolhas escuras dentro — a
"bubble". Vive em três formatos: [`src/interface/app/LogoIcon.tsx`](src/interface/app/LogoIcon.tsx)
(SVG no app, lendo tokens do tema), [`public/brandmark.svg`](public/brandmark.svg) (web) e
[`assets/logo.png`](assets/logo.png) (splash e ícone nativo).

| | |
|---|---|
| Âmbar (marca) | `#e5a33a` — `$accent9` / `$accentBackground` |
| Tinta sobre o âmbar | `#141414` — `$accentColor` |
| Rampa completa | `$accent1`–`$accent12`, claro e escuro, em [`src/tamagui/brandAccent.ts`](src/tamagui/brandAccent.ts) |

A cor da marca é **token**, definida num lugar só: todo componente referencia `$accent*`,
nunca o hex. Trocar a marca inteira é mexer na rampa.

## Funcionalidades

### Feed

- Posts de **texto, foto, vídeo e áudio**, com carrossel de até 9 fotos e indicador "1/3"
- Player próprio para vídeo e áudio (`<MediaView>`, web e nativo), com poster
- **Curtir**, **comentar** e **responder** comentário; apagar o próprio comentário
- Contadores desnormalizados (`likeCount`, `commentCount`) mantidos pelas mutations
- Detalhe do post em rota própria e paginação por limite crescente
- Tudo **reativo**: publicou no admin, aparece no feed já aberto sem recarregar
- **Proporção única por post** (entre 4:5 e 16:9), para o carrossel não pular de altura a
  cada swipe, e **ponto focal** por foto, que escolhe o que sobrevive ao recorte

### Cursos

- Curso → **módulos** → **aulas**, com aula podendo ficar solta fora de módulo; curso com
  **capa** e aula com vídeo/áudio e texto
- Lista com filtros **Todos / Em andamento / Concluídos**
- **Progresso por aula**: retoma de onde parou (`positionSec`) e conclui sozinho no fim
- **`freePreview`**: aula liberada mesmo num curso de assinantes — a amostra grátis
- Barra de progresso do curso calculada do progresso real do usuário

### Matrícula e venda de curso

- **Matrícula explícita** ("Começar o curso", `POST /api/enroll`) com origem
  `subscription` · `purchase` · `grant` · `free`. Assinar não abre o curso; matricular abre
  — na aula e nos bytes da mídia
- **`subscriberAccess`** por curso: `included` (todo assinante), `since-subscription` (só
  o que foi publicado depois que ele assinou) ou `none` (curso só se compra)
- Perder a assinatura revoga **só** as matrículas de origem `subscription`; compra e
  cortesia ficam
- **Curso avulso**: `course.priceCents`, botão "Comprar este curso — R$ X" e matrícula
  `purchase` gravada pelo webhook, idempotente
- **Certificado de conclusão**, opcional por curso, com regra de conclusão (todas as aulas
  ou um mínimo, para curso sem fim). É linha no banco com código público, emitida na mesma
  transação do progresso; a página `/certificado/<código>` abre sem login e imprime

### Tutor IA

Um assistente por curso, para quem está matriculado e tem o plano escolhido para o tutor.
Responde **só** com base no material daquele curso — aulas e documentos que o criador sobe.

- **Perguntar**: conversa em stream (SSE), com `[n]` tocáveis levando à fonte (documento +
  página, ou aula); abaixo de um limiar de relevância responde "não encontrei" sem chamar
  o modelo
- **Resumir** uma aula ou documento (map-reduce nos longos, avisando o que ficou de fora)
  e **Referências**: onde o material fala de um assunto
- Entradas no detalhe do curso ("Tutor do curso") e na aula ("Perguntar…", "Resumir esta
  aula"); conversas anteriores ficam salvas
- **Ingestão**: o criador sobe PDF, TXT ou MD (até 30 MB); o texto das aulas entra
  sozinho e só reindexa quando muda. Tudo vira trecho com embedding (`pgvector`)
- **Isolamento entre cursos** em várias camadas: escopo tipado, uma única query sobre os
  trechos, FK composta e conferência do curso depois da busca. Provado por um canário
  (`scripts/tutor-canary.ts`) que tenta, inclusive por injeção, puxar material de outro curso
- Cota diária por aluno (`TUTOR_DAILY_LIMIT`)
- Provedores pelo protocolo compatível com OpenAI: **Cloudflare Workers AI** em produção
  (chat e `bge-m3`), DeepSeek e Ollama para testar local

### Avisos

- **E-mail de conteúdo novo** quando sai post ou aula (Resend). Cada post e aula é avisado
  no máximo uma vez, e o aviso nunca leva o corpo do conteúdo pago
- Interruptores em Ajustes para post novo e aula nova

### Assinatura e paywall

- **`plan`** (nome, preço, moeda, intervalo mensal/anual/**avulso**, à venda ou fora) e
  **`subscription`** (status `trialing` · `active` · `past_due` · `canceled` · `expired`)
- Gate por **join de duas colunas** (`feedOwnerId`+`requiredPlanId` → `creatorId`+`planId`):
  post/curso sem plano exigido abre para qualquer assinatura ativa; com plano exigido, só
  para aquele plano
- 🔓 **Conteúdo trancado aparece.** Post e curso de assinante chegam a todo mundo como
  vitrine — título, capa, isca, e no curso o currículo inteiro. O que não chega é o
  produto: corpo do post, mídia e aula. Catálogo invisível não converte ninguém
- Tela **`/assinar`** com a tabela de preços, e o card bloqueado no feed levando a ela
- Concessão e revogação manual pelo admin, com histórico de pagamento

### Pagamento

- **[Stripe](https://stripe.com)** como gateway, por trás de um adapter
  ([`src/features/billing/providers/`](src/features/billing/providers/)) que também tem
  um `manual` para desenvolvimento — trocar é uma variável de ambiente
- **Checkout hospedado** (`ui_mode: 'hosted_page'`), nos dois modos: assinatura recorrente
  (`mode: 'subscription'`) e **compra avulsa** (`mode: 'payment'`), que dá acesso por um
  número fixo de dias em vez de renovar
- **Portal do cliente** do próprio Stripe para cancelar e trocar cartão — o que acontece
  lá volta pelo webhook, sem tela nossa
- Webhook com verificação de assinatura, **deduplicação de pagamento** e mapeamento de
  evento para status em [`stripeEvents.ts`](src/features/billing/providers/stripeEvents.ts),
  que é função pura e tem teste
- `scripts/stripe-sync-plans.ts` liga cada `plan` a um Price do Stripe. Price é imutável
  lá, então mudar preço cria um novo e o antigo continua valendo para quem já comprou

### Conta

- **Cadastro e login por e-mail e senha**, cada um no seu fluxo: entrar pede senha, criar
  conta pede nome e senha
- Login **Google** (OAuth 2.0), configurado por `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`
- **Conta demo pública** (`DEMO_LOGIN_ENABLED=1` no servidor): "Entrar com a conta demo"
  entra como visitante sem assinatura, sem senha. O servidor recusa para ela checkout,
  troca de nome e listar/derrubar sessões; desligar não exige rebuild
- **Contas de teste** de um clique em desenvolvimento: Criador, Admin, Assinante e Visitante
- Perfil editável, tema **claro / escuro / sistema**, preferências de aviso, sair

### Admin (web)

- **Posts**: composer com upload de mídia e progresso, rascunho vs. publicado,
  visibilidade, plano exigido, apagar; **prévia** do card como assinante e como visitante,
  e editor de ponto focal
- **Cursos**: editor de currículo — criar, renomear e reordenar módulos e aulas, capa,
  preço avulso, quem tem acesso, certificado; **editor de aula** com mídia, texto e
  `freePreview`
- **Inscritos**: lista de matriculados por curso, conceder por e-mail e revogar
- **Tutor IA**: ligar por curso com o plano que o libera, subir documentos, acompanhar a
  indexação, esconder, reprocessar e apagar
- Usável no **celular**: duas colunas viram abas Editar/Prévia, e Salvar/Publicar ficam fixos
- **Planos**: criar, editar e tirar de venda — o plano sai do catálogo mas continua
  existindo, porque é referência de posts antigos e de assinaturas já vendidas
- **Pessoas**: usuários, assinaturas e faturamento — lê `payment`, que é tabela privada,
  porque `payment` é tabela privada
- Dois níveis: `canManage` (criador ou admin) abre o admin de conteúdo; `canManagePeople`
  (só `role = admin`) abre Pessoas e Planos

### Mídia

- Upload **direto do navegador/app para o Cloudflare R2** com URL assinada — nenhum byte
  atravessa o servidor do app
- Leitura por **302** para URL assinada, com o gate de assinatura refeito antes de assinar
- Limites por tipo: foto 25 MB · áudio 200 MB · vídeo 1 GB · documento (PDF/TXT/MD,
  só para o tutor) 30 MB; allowlist de mime explícita
- Foto medida no cliente antes de subir (largura e altura), para o recorte respeitar a
  proporção real
- TTL da assinatura conforme o uso: 5 min para imagem, **4 h para vídeo e áudio** — a
  janela cobre uma sessão inteira de reprodução, já que o player revalida a assinatura a
  cada `Range`. A renovação acontece quando o player pede, não por relógio

## Ainda não pronto (mas no escopo)

| | Estado |
|---|---|
| **Agendar os crons** | ⏳ `/api/cron/expire-subscriptions`, `/api/cron/announce-content` e `/api/cron/tutor-ingest` existem e são protegidas por `CRON_SECRET`; falta um agendador chamando-as. 🔴 A expiração é a que mais importa: o Stripe não avisa o fim do plano avulso, e o gate olha só o status — sem o cron, o avulso vira acesso vitalício |
| **E-mail de verdade** | ⏳ Os avisos de conteúdo novo estão prontos, mas nenhum e-mail real saiu: faltam `RESEND_API_KEY`, `EMAIL_FROM` e domínio com SPF/DKIM. Push (Android) não foi feito |
| **Tutor IA de ponta a ponta no site** | ⏳ Publicado em produção (pgvector + Workers AI, stream provado de dentro do container), mas nenhum curso de produção tem o tutor ligado ainda. No app nativo, o stream (`expo/fetch`) não foi provado |
| **Reembolso** | ⏳ `charge.refunded` não é tratado: estorno não revoga assinatura nem matrícula de compra |
| **Recuperar senha / verificar e-mail** | ⏳ `magicLink` já está ligado no servidor; falta a UI |
| **Inglês (i18n)** | ⬜ Está no escopo, sem prioridade hoje. A UI é em português e ainda não há camada de tradução |

Detalhe de cada pendência em [`docs/build-log/STATE.md`](docs/build-log/STATE.md).

## Soluções usadas

| Peça | Escolha | Por quê |
|---|---|---|
| Framework | **[One](https://onestack.dev)** 1.14.2 | Rotas por arquivo para web **e** nativo, com API routes (`app/api/*+api.ts`) no mesmo repo |
| UI | **[Tamagui](https://tamagui.dev)** 2.0.0-rc.34 | Um componente que compila para DOM e para React Native, com tema e tokens de verdade |
| Auth | **[Better Auth](https://www.better-auth.com)** 1.3.32 | E-mail/senha + social + JWT, com hooks na criação de usuário |
| Dados no cliente | **[React Query](https://tanstack.com/query)** 5 | Cache em memória com stale-while-revalidate: a tela lê do cache e revalida por baixo |
| ORM / schema | **[Drizzle](https://orm.drizzle.team)** 1.0.0-beta.9 | Schema em TS, migrations versionadas |
| Banco | **Postgres 17** + pgvector | No mesmo host do app em produção — leitura sem viagem de rede |
| Mídia | **Cloudflare R2** | PUT assinado direto do cliente; sem egress e sem passar bytes pelo app |
| Pagamento | **[Stripe](https://stripe.com)** 22.6.0 | Checkout hospedado, assinatura e compra avulsa no mesmo adapter; o portal do cliente evita construir tela de cancelamento |
| Busca do tutor | **pgvector** no próprio Postgres | Vetor + texto completo (`tsv`) numa query só, sem banco vetorial à parte |
| LLM e embeddings | **Cloudflare Workers AI** (produção) · DeepSeek / Ollama (dev) | Protocolo compatível com OpenAI por `fetch` puro; o modelo não cabe na máquina de 1 GB de produção |
| Extração de PDF | **[unpdf](https://github.com/unjs/unpdf)** | Texto por página, para a citação apontar a página certa |
| E-mail | **[Resend](https://resend.com)** | Transporte mínimo para os avisos de conteúdo novo |
| Runtime | **Bun 1.3.9** · Node 24.3.0 | |
| Nativo | **Expo 55** · React Native 0.83.2 · React 19.2 | |
| Testes | **Vitest** (358 unitários) · **Playwright** (11 suítes de integração) · smokes e canário em `scripts/` | |

### As quatro decisões que explicam o resto

1. **Um endpoint por tela.** O feed é uma requisição, o post é uma requisição — e cada
   uma gasta um número **constante** de queries, nunca proporcional às linhas. CRUD
   genérico por tabela só transferiria o N+1 para o HTTP.
2. **O paywall é decidido no servidor.** As regras vivem em
   [`src/server/access/contentAccess.ts`](src/server/access/contentAccess.ts) como
   predicado puro sobre o entitlement já carregado, e o cliente recebe só o que passa. O
   JWT carrega identidade, não direito de acesso — ele dura 3 anos.
3. **Bytes de mídia não passam pelo servidor do app.** Ele assina a URL e decide quem
   pode; o R2 entrega. Por consequência, a tela nunca monta URL de R2 — tudo vai por
   `<MediaView>` ou `/api/media/[id]/play`.
4. **Os defaults fecham**: `visibility = 'subscribers'`, `published = false`. Publicar e
   abrir são atos explícitos, feitos no admin.

## Modelo de dados

**Público** ([`schema-public.ts`](src/database/schema-public.ts)) — o que as telas leem:
`userPublic` · `userState` · `plan` · `subscription` · `media` · `post` · `postContent` ·
`postMedia` · `comment` · `reaction` · `course` · `enrollment` · `courseModule` · `lesson` ·
`lessonProgress` · `certificate` · `tutorDocument` · `tutorThread` · `tutorMessage`

**Privado** ([`schema-private.ts`](src/database/schema-private.ts)) — só o servidor:
`user` · `account` · `session` · `jwks` · `verification` · **`payment`** · `billingCustomer` ·
`planProviderPrice` · `courseProviderPrice` · `tutorChunk`

A divisão é o que define o que pode chegar ao cliente: as FKs de conteúdo apontam para
**`userPublic`**, que é vitrine; `user` fica do lado privado, com e-mail, senha e papel, e
só o `payment` a referencia. Os trechos do tutor (`tutorChunk`) também ficam do lado
privado: o aluno recebe a citação, nunca o índice.

## Estrutura

```
app/
├── (app)/
│   ├── auth/                    login, senha, cadastro
│   ├── home/(tabs)/             feed · cursos (+ tutor do curso) · ajustes
│   └── admin/                   posts · cursos · aulas · planos · pessoas (web-only)
├── certificado/[code]           página pública do certificado, sem login
└── api/
    └── feed · post · courses · course · lesson · plans · me · reactions · comments
        progress · enroll · certificate(s) · notifications · tutor/ · auth/ · media/
        billing/ · admin/ · cron/ · health
src/
├── features/                    feed, courses, media, admin, auth, billing, tutor, theme
├── interface/                   componentes reutilizáveis (Logo, Button, MediaView…)
├── data/client/                 React Query: chaves, hooks, cache, mutations
├── server/access/               quem é o visitante e o que ele pode ver
├── server/content/              os montadores de cada endpoint
├── database/                    schema Drizzle + migrations
├── server/ai/                   adaptadores de LLM e embeddings, parser de SSE
├── server/tutor/                escopo, busca, prompt e ingestão do tutor
├── server/email/                envio de e-mail (avisos)
├── server/                      env, cliente R2, gate de mídia
└── tamagui/                     tema e a rampa da marca
docs/build-log/                  STATE.md, as 26 fases e seus handoffs
deploy/                          produção (AWS Lightsail, Caddy, Compose)
```

## Rodando

Requer **Bun**, **Docker** e **Git**.

```bash
bun install
bun backend    # docker: postgres (pgvector) :5533 + ollama + migrate
bun dev        # app em http://localhost:8081
```

Depois, para ter conteúdo na tela — nesta ordem, porque os posts referenciam um plano que
o primeiro script cria:

```bash
bun run:dev scripts/seed-courses.ts && bun run:dev scripts/seed-posts.ts
```

Contas de desenvolvimento: a tela de login tem o bloco **Contas de teste** — Criador,
Admin, Assinante e Visitante, um clique cada (lista em
[`src/constants/devAccounts.ts`](src/constants/devAccounts.ts)). Para o Admin nascer com
`role = admin` e o Assinante com assinatura ativa:

```bash
bun run:dev scripts/seed-dev-accounts.ts
```

O tutor IA em desenvolvimento usa o Ollama do compose (`bge-m3`) e uma chave da DeepSeek
(`DEEPSEEK_API_KEY`); as variáveis `TUTOR_*` estão descritas em
[`.env.local.example`](.env.local.example).

### Nativo

```bash
bun ios          # simulador iOS
bun android      # emulador Android
```

Builds pelo **EAS**, com três perfis em [`eas.json`](eas.json): `development`
(dev client), `preview` (interno; APK no Android) e `production` (`autoIncrement`).
O `app.config.ts` troca nome e bundle id por `APP_VARIANT`, então as três variantes
convivem no mesmo aparelho.

### Comandos

| | |
|---|---|
| `bun check types` | typecheck |
| `bun test:unit` | 358 testes de unidade |
| `bun test:integration` | Playwright |
| `bun check native-bundle` | bundle Android de release + Hermes em ~2 min — rode antes de todo build nativo |
| `bun run:dev scripts/tutor-canary.ts` | prova que o tutor não cruza cursos (exige Ollama e chave do LLM) |
| `bun run:dev scripts/x.ts` | roda um script com as variáveis de ambiente carregadas |
| `bun env:update` | propaga o bloco `env` do `package.json` |
| `bun migrate` | aplica as migrations |

## Versões

A versão do app é **1.1.0**, declarada em [`package.json`](package.json) — de onde o
`app.config.ts` lê — e em [`src/constants/app.ts`](src/constants/app.ts), de onde a tela
de Perfil lê. Ao subir a versão, mexa nos dois — o teste
`src/test/unit/app-version.test.ts` mantém os dois em sincronia. Ela também vira o
`runtimeVersion` do build nativo.

| | |
|---|---|
| App | **1.1.0** |
| Bundle id | `com.mteusgsouza.bubble` (`.dev` e `.preview` nas outras variantes) |
| EAS | projeto `bubble-app`, owner `mteusg` |
| iOS mínimo | 17.0 · Xcode 26.0 |
| Bun / Node | 1.3.9 / 24.3.0 |
| One / Tamagui / React Query | 1.14.2 / 2.0.0-rc.34 / 5.103.2 |
| Stripe | 22.6.0 |
| Expo / React Native / React | 55 / 0.83.2 / 19.2.0 |
| Postgres / pgvector | 17 / 0.8 |

## Produção

**Uma máquina e um bucket** (e a IA do tutor como serviço). Era três provedores até o Postgres sair do Neon em
setembro de 2026: o motor de sync mantinha um slot de replicação aberto, o autosuspend
nunca disparava e a cota do free tier morria todo mês. Detalhe em
[`STATE.md`](docs/build-log/STATE.md).

| Peça | Onde | Por quê |
|---|---|---|
| Postgres + app + Caddy | **AWS Lightsail** ([`deploy/aws/`](deploy/aws/)) | uma máquina, um domínio; a leitura não cruza a rede |
| Mídia e backup | **Cloudflare R2** | PUT direto do navegador com CORS por origem; o `pg_dump` diário vai para o mesmo bucket |
| Pagamento | **Stripe** | checkout e portal hospedados — nenhum dado de cartão passa por aqui |
| Tutor IA | **Cloudflare Workers AI** | chat e embeddings (`bge-m3`) fora da máquina; tem IPv6, que a produção exige |

O app roda em container: `Dockerfile` na raiz, Compose de produção em
[`deploy/aws/`](deploy/aws/), e o Caddy na frente terminando o TLS.

Publicar é um comando — [`scripts/deploy.sh`](scripts/deploy.sh) constrói, publica a
imagem, troca só o container do app (Caddy e o banco seguem de pé) e confere o digest
no ar antes de dar por feito:

```bash
bash scripts/deploy.sh
```

🔴 **O banco mora no volume `pgdata` desta máquina**, então o backup é por nossa conta:
[`deploy/aws/backup.sh`](deploy/aws/backup.sh) roda por cron, manda o dump para o R2 e
confere o tamanho do que chegou. Um `docker compose down -v` distraído apaga o produto.

Diagnóstico da instância: `GET /api/health?diag=<CRON_SECRET>` devolve um ping real no
banco e o estado de cada variável. O passo a passo da infraestrutura está em
[`deploy/aws/README.md`](deploy/aws/README.md).

## Documentação

- [`docs/build-log/STATE.md`](docs/build-log/STATE.md) — **leia primeiro**: estado do
  projeto e as decisões acumuladas
- [`docs/build-log/INDEX.md`](docs/build-log/INDEX.md) — as 26 fases de construção
- [`docs/build-log/handoffs/`](docs/build-log/handoffs/) — o que cada fase entregou e por quê
- [`deploy/aws/README.md`](deploy/aws/README.md) — a infraestrutura de produção
- [`CLAUDE.md`](CLAUDE.md) — as invariantes do projeto

## Idioma

Interface e comentários em **português**. Uma versão em inglês está no escopo, mas ainda
não é prioridade — não há camada de i18n, e algumas telas mais antigas ainda têm texto em
inglês. Ao mexer num arquivo, traduza o que tocar.

## Licença

MIT — ver [LICENSE](LICENSE). O Tamagui entra como base de UI, não como andaime: o
produto, o modelo de dados e as regras deste repo são próprios.
