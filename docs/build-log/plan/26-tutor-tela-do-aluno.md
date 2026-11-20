# Fase 26 — Tutor IA: tela do aluno

> **Correções da Fase 25 (20/11/2026)** — leia o [handoff 25](../handoffs/25-tutor-chat-servidor.md),
> seção "Contrato pro próximo", antes de tudo. O que muda aqui:
>
> 1. **O servidor já está pronto e provado**; esta fase é só cliente + dois acréscimos pequenos de servidor (3 e 4).
> 2. **Formato do SSE**: frames `data: {json}` com `type` = `meta` · `delta` · `citations` · `done` · `error` (sem
>    `event:`). O tipo é `TutorEvent` (`src/server/tutor/chat.ts`) — importe o tipo, não redeclare. O parser do
>    cliente tem de juntar frame partido entre chunks (separador `\n\n`).
> 3. 🔴 **Falta o estado do tutor no DTO do curso.** Hoje só a rota do tutor sabe se o aluno pode (responde 403
>    com `code` = `TutorLockReason`). O botão "Tutor do curso" precisa do estado **antes** de abrir:
>    acrescentar `tutor: { enabled, allowed, lockReason? }` ao DTO de `src/server/content/courses.ts`
>    (`tutorAccess` já existe; `loadEnrolledCourseIds` já é chamado ali — zero query nova) e ao `lesson`.
>    Lembrar: `bun zero:generate` não existe mais; o DTO é TypeScript.
> 4. 🔴 **Falta a rota dos materiais resumíveis.** `POST messages` com `mode: 'summary'` exige
>    `target: { type: 'lesson' | 'document', id }`, e o aluno não conhece `documentId`. Acrescentar
>    `GET /api/tutor/<courseId>/materials` → documentos `ready` + `published` do curso (`id`, `title`; sem
>    `lesson-body`, que já é a aula), passando por `authorizeTutor` como as demais.
> 5. **Cota**: o 429 não traz "quando volta"; a janela é móvel de 24 h. A frase da tela é "amanhã", não um horário.
> 6. **Citação**: o tipo `TutorCitation` agora tem `snippet` e `cited`. Mostre **todas** as fontes consultadas, e
>    destaque as `cited: true`; `[n]` no texto sem fonte correspondente não vira marcador. `page` é `null` em
>    TXT/MD/aula (cai para o título). `lessonId` ≠ `null` → abre a aula.
> 7. **`noAnswer: true`** no `done` = resposta pronta "não encontrei" (sem fontes, LLM não chamado).
> 8. **O stream nunca foi lido por navegador, Caddy nem `expo/fetch`** — esta fase é a primeira a provar. Se o
>    navegador acumular o corpo, é a hora de descobrir (plano B: JSON no fim).
> 9. Ambiente de teste: o Assinante já está matriculado em `curso-aquisicao` (tutor ligado, plano Mensal, 5
>    aulas indexadas). `scripts/helpers/dev-restart.sh` reinicia o dev server (rota nova exige reinício).

**Status:** ✅ entregue em 20/11/2026 — ver o [handoff](../handoffs/26-tutor-tela-do-aluno.md) · **Pré-requisito humano:** — (build nativo novo só para provar no
celular) · **Depende de:** 25 (rotas e contrato SSE)

## Objetivo

O aluno abre o tutor pela página do curso ou de dentro de uma aula, conversa com resposta
em streaming, vê e abre as fontes citadas, pede resumo e procura referências — e quem não
tem direito vê o porquê e o caminho para ter.

## Por que esta fase existe

As rotas da 25 já respondem; falta o aluno ter onde clicar. É também a fase que transforma
o tutor em argumento de venda: o estado bloqueado (`needs-tutor-plan`) é um CTA para o
plano do tutor, no mesmo funil da Fase 13.

## Escopo

### 1. Rotas e entradas

- Tela `app/(app)/home/(tabs)/courses/[courseSlug]/tutor.tsx`. Na web, layout com
  `<Slot/>` (invariante 7); guard nunca devolve `null` (invariante 8).
- Entrada na página do curso (`[courseSlug]/index.tsx`): botão "Tutor do curso".
- Entrada na aula (`[courseSlug]/[lessonId].tsx`): "Perguntar ao tutor sobre esta aula",
  que abre o tutor com o `lessonId` (a Fase 25 dá peso à aula) e oferece "Resumir esta
  aula".
- O botão só aparece com `course.tutorEnabled`. O DTO do curso passa a trazer o estado do
  tutor para o visitante (`allowed` ou `lockReason`), decidido no servidor por
  `tutorAccess`.
- ⚠️ Rota nova não entra em `app/routes.d.ts` sem o dev server reiniciado (o watcher não
  funciona em `/mnt/f`).

### 2. Componentes (`src/features/tutor/`)

- `TutorChat` — lista de mensagens + compositor. O compositor reaproveita o padrão de
  `src/features/feed/CommentList.tsx` (pílula com `TextArea` que cresce, botão de enviar,
  barra presa acima do tab bar no web mobile) — **não reescrever**.
- `MessageBubble` — texto do aluno / texto do tutor; durante o stream, o texto cresce;
  os `[n]` viram marcadores tocáveis.
- `CitationChip` / painel de fontes — título, página ou aula, trecho. Fonte de aula abre a
  aula; fonte de documento mostra o trecho (baixar o PDF fica para depois da v1).
- `ModeBar` — **Perguntar · Resumir · Referências**. Resumir pede o alvo (aula ou
  documento do curso); Referências chama `/search` e lista resultados sem conversa.
- Lista de threads do curso (nova conversa, abrir, apagar).
- Cores só por token `$accent*` (invariante 4). Textos em português.

### 3. Cliente

- `src/helpers/apiStream.ts` — mesmo cookie e Bearer de `src/helpers/apiFetch.ts`, lendo
  o corpo como stream e entregando os eventos SSE já parseados. No nativo, `expo/fetch`
  (o `fetch` do React Native não expõe o corpo como stream). Aborta ao sair da tela.
- `src/data/client/api.ts` (uma função por endpoint), `keys.ts` (`qk(userId)` — separação
  por usuário na query key, invariante 8), `hooks.ts`. A mensagem em stream vive em estado
  local; ao `done`, invalida a thread.
- 🔴 Spinner só com `isPending`, nunca `isFetching` (invariante 10).

### 4. Estados

| Estado | Tela |
|---|---|
| `needs-tutor-plan` | o que o tutor faz + CTA do plano (reaproveitar `/home/assinar` da Fase 13, com o plano do tutor destacado) |
| `needs-enrollment` / outros de `courseAccess` | manda para a página do curso, que já sabe tratar |
| `tutor-disabled` | o botão nem aparece; acesso direto pela URL mostra "indisponível" |
| cota estourada (429) | a frase do servidor + quando volta |
| provedor fora do ar | erro legível, a pergunta fica no compositor para reenviar |
| "não encontrei no material" | resposta normal, sem fontes, com sugestão de reformular |

## Qualidade e teste

- Teste de unidade do parser de eventos do cliente (evento partido entre chunks) e do
  realce de `[n]` no texto.
- Teste de integração (Playwright) do fluxo feliz na web e do estado bloqueado.
  ⚠️ Lembrete do `STATE`: a automação roda com `document.hidden === true` e componente com
  `enterStyle` fica invisível — **o fluxo precisa ser clicado por humano também**.
- **Sem `any` em código novo.**

## Verificação

1. **No navegador**, como Assinante com o plano do tutor e matriculado: conversa com texto
   chegando aos poucos, `[n]` abrindo a fonte certa
2. De dentro de uma aula: "Resumir esta aula" funciona e cita a aula
3. Referências: lista com página, sem esperar o LLM
4. Como Visitante e como assinante **sem** o plano do tutor: CTA certo em cada caso
5. Revogar a matrícula com a tela aberta → próxima pergunta mostra o bloqueio
6. Celular (quando houver build): `bun check native-bundle` passa, e o stream funciona via
   `expo/fetch`
7. `bun check types` limpo · `bun test:unit` passando
8. **Comitar a versão funcionando**, com "Conhecido e NÃO resolvido"

## Não é desta fase

- Baixar o PDF citado (portão novo em `mediaAccess`)
- Transcrição de vídeo/áudio como material
- Painel de uso e custo para o criador; perguntas-ouro para medir qualidade
- Voz, imagens na pergunta, exportar conversa
