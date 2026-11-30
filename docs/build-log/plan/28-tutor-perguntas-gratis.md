# Fase 28 — Tutor IA: perguntas grátis para quem não tem o plano

**Status:** 📋 planejada em 30/11/2026 · **Pré-requisito humano:** subir o `bun dev`; em produção, um
acesso pelo celular (rede diferente) para provar a contagem por IP · **Depende de:** 27 (só pela
ordem das migrations; o código não depende)

**Como executar:** subagente **Sonnet** implementa; o agente principal avalia. Não começa sem pedido.

## Objetivo

Num curso com perguntas grátis ligadas (o curso de teste da Fase 30 terá **3**), quem tem acesso ao
curso mas não tem o plano do tutor pode perguntar N vezes. Passando disso, a tela mostra o convite
para assinar. A conta demo é compartilhada por qualquer pessoa, então nela a contagem é **por IP**.

## Decisões do usuário (30/11/2026)

- **Conta demo conta por IP; conta normal conta por conta** (pessoas na mesma rede não dividem a cota).
- **Para sempre, por curso** — não renova. O registro por IP **expira em 30 dias**: IP doméstico muda
  de dono, e o próximo não pode herdar o bloqueio.

## Desenho

1. **Config por curso:** `course.tutorFreeQuestions int not null default 0` (0 = sem amostra, como
   hoje). O tutor continua exigindo `tutorPlanId` para ligar: é o plano para o qual o convite aponta.
   Admin (`CourseTutor`): campo "Perguntas grátis para quem não tem o plano".
2. **Registro do uso:** tabela **privada** `tutorTrialUse(id, courseId, subject, createdAt)`, índice
   `(courseId, subject, createdAt)`. `subject` é `user:<id>` ou `ip:<hash>`.
3. **O IP:**
   - Produção: o app só é alcançado pelo Caddy (`expose: 8092`, sem `ports`), e o `reverse_proxy` grava
     o endereço do cliente no `X-Forwarded-For`. Usar a **última** entrada (a que o Caddy pôs). Sem o
     cabeçalho (dev local, sem proxy) → `ip:local`.
   - **IPv6 conta pelo /64**, IPv4 pelo endereço inteiro: cada casa recebe um /64 inteiro e o sistema
     troca o endereço de privacidade sozinho; contar o /128 seria contornável trocando de endereço.
   - Gravar só `HMAC-SHA256(segredo do servidor, prefixo)`, nunca o IP em claro (LGPD). Segredo: o já
     existente do Better Auth, ou uma chave nova em **um** arquivo (invariante 6) — decidir na fase.
   - 🔴 **Provar em produção antes de confiar:** o Docker em IPv6 pode entregar ao Caddy o endereço do
     gateway em vez do cliente (depende de `userland-proxy`/`ip6tables` do `daemon.json`). Se isso
     acontecer, **todo mundo vira um IP só** e a conta demo morre na terceira pergunta do dia de
     lançamento. Logar uma vez o endereço que o app vê, de duas redes diferentes, e comparar.
4. **O gate (invariante 3 — continua em `contentAccess.ts`):** `tutorAccess` segue **pura** e passa a
   receber `trial: { limit, used }`. Ordem: privilegiado → tutor desligado → acesso ao curso → tem o
   plano (libera, cota diária normal) → `used < limit` (libera, com `trialRemaining`) → senão
   `needs-tutor-plan`. Quem tem o plano nunca é contado.
5. **Contar sem corrida:** na rota `messages`, quando o acesso veio da amostra, uma transação com
   `pg_advisory_xact_lock` sobre `(courseId, subject)` reconta e insere **antes** de chamar o LLM. Cinco
   requisições paralelas na pergunta 2 → só uma passa. Conta chat **e** resumo; conta mesmo quando a
   resposta é "não encontrei" (a pergunta foi feita).
   - Demo é identificada pelo id/e-mail que `demoLogin.ts` já usa — nunca por algo que o cliente mande.
   - Por IP só os últimos 30 dias contam (`createdAt > now() - 30 days`); o cron `tutor-ingest` apaga as
     linhas `ip:` mais velhas que isso.
6. **DTO e tela:**
   - `CourseDTO.tutor` ganha `trial: { limit, remaining } | null`; o evento `meta` do SSE devolve o
     `remaining` atualizado.
   - Compositor: "Restam 2 perguntas grátis". Acabou: tela de bloqueio "Você usou as 3 perguntas grátis
     deste curso" + botão para `/assinar` com o plano do tutor.
   - 🔴 **Conta demo não pode assinar** (o servidor recusa checkout para ela). Nela o convite é "Crie sua
     conta para assinar" → cadastro. E a conta nova começa com as próprias 3 perguntas (conta por conta).
7. `TUTOR_DAILY_LIMIT` continua valendo por cima de tudo.

## Prova

- **Unit:** `tutorAccess` com amostra (cada ramo), prefixo /64 e IPv4, último item do
  `X-Forwarded-For`, a conta demo cai em `ip:` e a normal em `user:`.
- **Smoke** (Postgres real): 3 perguntas passam e a 4ª é 403 `needs-tutor-plan`; 5 paralelas na
  pergunta 2 → 1 passa; demo com dois `X-Forwarded-For` de /64 diferentes → contagens separadas; mesmo
  /64 com endereços diferentes → mesma contagem; linha `ip:` de 31 dias não conta; dar o plano ao aluno →
  liberado sem contar.
- **Navegador:** conta demo no curso de teste — 3 perguntas, contador descendo, bloqueio com "Crie sua
  conta"; Visitante (conta normal) — bloqueio com "Assinar".
- **Produção:** o teste de IP do item 3, com duas redes.

## Fora desta fase

Limite para quem não está logado (todas as rotas exigem sessão). Captcha/antifraude além do IP.
