# Build log — Bubble App

Plano de construção fatiado em fases, uma por agente. Cada agente começa com contexto
limpo; o handoff é a única ponte entre eles.

As fases 2–10 construíram a fundação (schema, sync, mídia, feed, cursos, admin, auth) e
estão fechadas. As **11–17** levam o produto a faturar e a ser publicável — planejadas em
12/09/2026. As **18–22** fazem o curso virar produto (aula com vídeo, matrícula, venda
avulsa, certificado, aviso) — planejadas em 01/11/2026. As **23–26** dão a cada curso um
**tutor IA** que só conhece o material daquele curso — planejadas em 18/11/2026. Cada
bloco saiu de uma varredura do código contra este build log.

## Se você é o agente da vez, leia nesta ordem

1. **[`STATE.md`](./STATE.md)** — onde estamos, ambiente, decisões acumuladas, pendências
2. **[`plan/00-contexto.md`](./plan/00-contexto.md)** — produto, stack, contrato de execução
3. **`plan/NN-<sua-fase>.md`** — só a sua
4. **`handoffs/<fase anterior>.md`** — o que o agente anterior deixou

Não leia o plano das outras fases. Se precisar de algo que está lá, é sinal de que o
handoff anterior ficou incompleto — registre isso no seu.

## Fases

| | Fase | Plano | Handoff | Pré-requisito humano |
|---|---|---|---|---|
| ⏭️ | 1 — Repositório | [plano](./plan/01-repositorio.md) | — | — |
| ✅ | 2 — Limpar demo + `id.ts` | [plano](./plan/02-limpar-demo.md) | [handoff](./handoffs/02-limpar-demo.md) | — |
| ✅ | 3 — Schema + migrations | [plano](./plan/03-modelo-de-dados.md) | [handoff](./handoffs/03-modelo-de-dados.md) | — |
| ✅ | 4 — Camada Zero | [plano](./plan/04-camada-zero.md) | [handoff](./handoffs/04-camada-zero.md) | — |
| ✅ | 5 — Mídia R2 | [plano](./plan/05-midia-r2.md) | [handoff](./handoffs/05-midia-r2.md) | ⚠️ conta Cloudflare R2 |
| ✅ | 6 — Feed UI | [plano](./plan/06-feed.md) | [handoff](./handoffs/06-feed.md) | — |
| ✅ | 7 — Cursos UI | [plano](./plan/07-cursos.md) | [handoff](./handoffs/07-cursos.md) | — |
| ✅ | 8 — Admin | [plano](./plan/08-admin.md) | [handoff](./handoffs/08-admin.md) | — |
| ✅ | 9 — Billing | [plano](./plan/09-billing.md) | [handoff](./handoffs/09-billing.md) | — |
| ✅ | 10 — Auth (cadastro + Google OAuth) | [plano](./plan/10-auth.md) | [handoff](./handoffs/10-auth.md) | ⚠️ credenciais Google Cloud (só para o Google; o cadastro por e-mail está pronto) |
| ✅ | 11 — Stripe (gateway) | [plano](./plan/11-stripe.md) | [handoff](./handoffs/11-stripe.md) | ⚠️ conta Stripe (test mode basta para construir) |
| ✅ | 12 — Paywall visível (dados) | [plano](./plan/12-paywall-visivel.md) | [handoff](./handoffs/12-paywall-visivel.md) | — |
| ✅ | 13 — Funil de assinatura (UI) | [plano](./plan/13-funil-assinatura.md) | [handoff](./handoffs/13-funil-assinatura.md) | — |
| ⬜ | 14 — E-mail transacional | [plano](./plan/14-email-transacional.md) | — | ⚠️ provedor de e-mail + domínio com SPF/DKIM |
| ⬜ | 15 — Publicar (web + Android) | [plano](./plan/15-publicar.md) | — | ⚠️ Google Play, US$ 25 |
| ⬜ | 16 — Operação do criador (moderação + agendamento) | [plano](./plan/16-operacao-criador.md) | — | — |
| ⬜ | 17 — Higiene e observabilidade | [plano](./plan/17-higiene.md) | — | — |
| ✅ | **18 — Editor de aula** | [plano](./plan/18-editor-de-aula.md) | [handoff](./handoffs/18-editor-de-aula.md) | — |
| ✅ | **19 — Matrícula e acesso ao curso** | [plano](./plan/19-matricula-e-acesso.md) | [handoff](./handoffs/19-matricula-e-acesso.md) | — |
| ✅ | **20 — Curso avulso** | [plano](./plan/20-curso-avulso.md) | [handoff](./handoffs/20-curso-avulso.md) | ⚠️ Stripe (a mesma conta da 11) |
| ✅ | **21 — Certificado de conclusão** | [plano](./plan/21-certificado.md) | — | [handoff](./handoffs/21-certificado.md) |
| 🟡 | **22 — Aviso de conteúdo novo** (e-mail ✅, push ⬜) | [plano](./plan/22-aviso-de-conteudo-novo.md) | [handoff](./handoffs/22-aviso-de-conteudo-novo.md) | ⚠️ provedor de e-mail · projeto Firebase (push Android, gratuito) |
| ✅ | **23 — Tutor IA: fundação** (pgvector, schema, gate, provedores) — só o stream atrás do Caddy fica para o deploy | [plano](./plan/23-tutor-fundacao.md) | [handoff](./handoffs/23-tutor-fundacao.md) | ⚠️ chave DeepSeek (teste) · Ollama com `bge-m3` · `bun backend:clean` (pg17) |
| ✅ | **24 — Tutor IA: ingestão** (PDF/TXT/MD + texto das aulas) | [plano](./plan/24-tutor-ingestao.md) | [handoff](./handoffs/24-tutor-ingestao.md) | — |
| ✅ | **25 — Tutor IA: chat no servidor** (busca, prompt, rotas) — canário passa; abort e stream por navegador/Caddy ficam sem prova | [plano](./plan/25-tutor-chat-servidor.md) | [handoff](./handoffs/25-tutor-chat-servidor.md) | — |
| ✅ | **26 — Tutor IA: tela do aluno** — provada no navegador web; celular e `expo/fetch` ficam sem prova | [plano](./plan/26-tutor-tela-do-aluno.md) | [handoff](./handoffs/26-tutor-tela-do-aluno.md) | — |
| 🟡 | **27 — Apagar aula sem lixo (vídeo no R2) + data nas conversas do tutor** — código, smokes (Postgres + R2) e navegador ✅ em 30/11; falta só o DELETE em produção (depois do deploy) | [plano](./plan/27-limpeza-midia-aula.md) | [handoff](./handoffs/27-limpeza-midia-aula.md) | `bun dev` para a prova no navegador |
| ⬜ | **28 — Tutor: 3 perguntas grátis** (demo conta por IP, conta normal por conta) | [plano](./plan/28-tutor-perguntas-gratis.md) | — | prova de IP em produção com duas redes |
| ⬜ | **29 — Questionário no curso** (aula do tipo `quiz`, gabarito só no servidor) | [plano](./plan/29-questionario.md) | — | — |
| ⬜ | **30 — Curso de teste gratuito** (biologia, todo tipo de upload, local + produção) | [plano](./plan/30-curso-de-teste.md) | — | aprovar downloads · SSH na Lightsail |

**27 → 28 → 29 → 30, em série** (as três primeiras criam migrations; a 30 usa as três). A escolha e o
download do material da 30 podem começar antes. Execução: Sonnet implementa, o agente principal avalia.

✅ concluída · ⬜ pendente · ⏭️ pulada

## Fases 23–26 — o tutor IA por curso

Planejadas em 18/11/2026. O aluno com o plano escolhido para o tutor daquele curso (e
matriculado nele) conversa com um assistente que responde **só** com base no material do
curso: tira dúvida, resume aula ou documento, acha referência (documento + página ou
aula).

| | |
|---|---|
| 23 | pgvector em dev e produção, tabelas do tutor, `tutorAccess` puro, adaptadores de LLM e embeddings |
| 24 | o tutor sobe PDF/TXT/MD, o texto da aula entra sozinho, tudo vira chunk com embedding |
| 25 | busca híbrida presa ao curso, prompt com fontes [n], rotas em streaming, **teste do canário** |
| 26 | a tela: conversa, fontes clicáveis, resumir, referências, CTA do plano |

**Em série: 23 → 24 → 25 → 26.** Nenhuma depende das 14–17 nem da 20–22; o bloco pode
andar em paralelo a elas. 🔴 O requisito que atravessa as quatro é o **isolamento entre
cursos** — as seis camadas estão no plano da 23 e valem para todas.

LLM: DeepSeek para testar, LLM local como destino, pelo protocolo compatível com OpenAI.
Embeddings: Ollama com `bge-m3`. **Onde o modelo roda em produção ainda não foi
decidido** (a máquina de 1 GB não aguenta modelo nenhum) — está nas pendências do
`STATE`.

## Fases 18–22 — o curso vira produto

Planejadas em 01/11/2026, depois de uma varredura das telas de curso. O que elas resolvem,
em uma linha cada:

| | |
|---|---|
| 18 | 🔴 **não existe onde pôr o vídeo da aula** — o currículo cria título e mais nada |
| 19 | acesso a curso vira **matrícula**: retroativo, cortesia e "desde quando" |
| 20 | vender curso **fora da assinatura** |
| 21 | **certificado** por curso, com mínimo de aulas para curso sem fim |
| 22 | avisar post **e aula** nova — um sistema só (absorveu o item 2 da Fase 16) |

**Caminho crítico: 18 → 19 → 20.** A 21 precisa da 19 (matrícula) e da 18 (aula com
conteúdo); a 22 precisa da 14 (e-mail) e da 19 (quem recebe aviso de aula). A 18 não
depende de ninguém e é a que destrava o resto — sem ela, as outras quatro decoram um curso
vazio.

## Ordem e paralelismo das fases 11–17

Não é uma fila única. **11 → 12 → 13** é o caminho crítico (é o que faz alguém conseguir
pagar); **14** e **17** não dependem de ninguém e podem ir em paralelo; **15** exige
11–13 prontas (não se publica app que não vende) e **16** exige 12 e 14.

O ciclo de receita só fecha no fim da 13. Antes disso, o produto não tem como cobrar.

## Ao terminar sua fase

1. Escrever `handoffs/NN-<fase>.md` no formato de `plan/00-contexto.md`
2. Atualizar `STATE.md`
3. **Corrigir `plan/NN+1`** com o que você descobriu — o plano é documento vivo, não
   contrato imutável. Se você achou arquivos, APIs ou obstáculos que a próxima fase não
   previa, escreva lá antes de parar
4. Marcar a linha desta tabela como ✅ e linkar o handoff
5. 🔴 **COMITAR A VERSÃO FUNCIONANDO.** Obrigatório, antes de parar.
   - Pré-condições, todas verdes: `bun check types` limpo, `bun test:unit` passando, e
     o app subindo (`bun dev`) sem erro novo no console.
   - Mensagem no formato do commit da Fase 7: o que a fase entregou, as correções que
     saíram no caminho, e uma seção **"Conhecido e NÃO resolvido"** com o que ficou
     quebrado. Bug conhecido e escrito é dívida; bug não escrito é armadilha.
   - Se algo está quebrado e sem conserto à vista, **comite mesmo assim** — o valor é
     ter um ponto de retorno. Reverta o que piorou antes de comitar (foi o que aconteceu
     na Fase 7: uma tentativa de corrigir o deep link tornou o comportamento
     intermitente e foi revertida ao original do starter antes do commit).
   - *Por que isso virou regra:* as Fases 2 a 6 ficaram **inteiras** sem commit. Um
     `bun backend:clean` ou um experimento malsucedido teria levado tudo junto.
6. Parar. Não avançar para a próxima fase

## Quem roda os comandos

**O usuário.** Nenhum agente executa `bun install`, `backend`, `dev`, `migrate`,
`zero:generate` ou build nativo — cada handoff entrega a lista exata de comandos, em
ordem, com o resultado esperado de cada um.
