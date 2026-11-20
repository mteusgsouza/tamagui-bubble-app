# Bubble App

Plataforma de conteúdo de **um criador só**: feed (texto/foto/vídeo/áudio), cursos,
conteúdo liberado por assinatura (mensal, anual ou compra avulsa, pelo Stripe), e um
admin web. Web + iOS + Android.

Stack: Takeout Free v2-beta (Tamagui 2.0-rc) · One (rotas por arquivo, `app/api/*+api.ts`)
· React Query · Better Auth · Drizzle + Postgres · **Stripe** · Bun.

## Documentação

`docs/build-log/` — leia **`STATE.md` primeiro**: ambiente, decisões acumuladas e
pendências. `INDEX.md` mapeia as 10 fases; `handoffs/NN-*.md` conta o que cada uma
entregou e por quê. Este arquivo é só o essencial que se repete; o detalhe está lá.

`deploy/` — produção. `fly-app.toml` (referência), `aws/` (banco, app e proxy). Topologia e as
armadilhas de deploy estão em **`STATE.md` → Produção**.

## Push e deploy — o CI não publica

Push na `main` só roda o CI (lint, tipos, testes). **Produção só muda com
`bash scripts/deploy.sh`.** CI verde não quer dizer site atualizado.

🔴 **Regra: depois de todo push, pergunte se é para fazer deploy.** Se sim, o caminho é o
script, **nunca passos soltos à mão** (`docker push` + `up -d app`). Ele faz, em ordem:
1. `migrate:build` + build com as `VITE_*` de produção;
2. imagem + push para o Docker Hub. Exige `docker login`: `authorization failed` é falta de
   login, não rede;
3. no servidor: `pull` → `backup.sh` → `docker compose run --rm migrate` → `up -d app`. Se a
   migration falhar, o app novo não sobe;
4. confere se a Lightsail roda o digest enviado.

Se o procedimento mudar (um serviço novo, um passo que hoje é manual), **atualize o script
em vez de fazer o passo à mão**: passo que só existe na conversa some no deploy seguinte.
Variável nova de runtime vai no `app.env` do servidor (com backup antes), não no script.

Por quê: em 19/11/2026 um deploy trocou só o app. O banco ficou 5 migrations atrás, e o
feed e os cursos quebraram **para todos** até a migration rodar à mão.

## Ambiente

O projeto vive em `F:\apps\bubble-app\mobile-bubble-app` e **roda da WSL**
(`/mnt/f/apps/bubble-app/mobile-bubble-app`). Portas: app **8081**, Postgres **5533**.

🔴 **`bun` é sempre o da WSL — nunca o do Windows.** Os binários nativos instalados
(`esbuild`, `rolldown`, `oxlint`...) são de Linux, então `bun install`, `bun test:unit`,
`drizzle-kit`, scripts e build só funcionam de lá. Do Windows/Git Bash, chame
`wsl.exe -d Ubuntu-22.04 -- bash -c 'cd /mnt/f/apps/bubble-app/mobile-bubble-app && PATH="/home/mateus/.bun/bin:/usr/local/bin:/usr/bin:/bin" bun <comando>'`
(o `PATH` é obrigatório: o `bun` chama `bun` por dentro). Só o `tsc` puro roda no
Windows: `node ./node_modules/typescript/lib/tsc.js --noEmit -p tsconfig.json`.
Agente pode rodar `bun install` por esse caminho; o que continua a cargo do usuário é
subir o `bun dev` e o build nativo.

```bash
bun backend    # docker: pgdb + migrate
bun dev        # app em :8081
```

🔴 **File watching NÃO funciona** (o projeto está em `/mnt/f`, disco Windows). Toda
edição exige reiniciar o `bun dev`. Sem isso o servidor continua servindo o módulo antigo
e você depura um fantasma.

### Reiniciar o dev server — três armadilhas que já custaram horas

1. **`pkill -f "one dev"` não mata nada.** O processo se chama `Onejs:dev`. O pkill
   falha, o novo `bun dev` morre com a porta ocupada, e **o servidor antigo continua
   servindo**. Use `pkill -f "Onejs:dev"` e confira com `ss -ltn | grep 8081`.
2. **`export PATH=$HOME/.bun/bin:$PATH` quebra**: o PATH do Windows entra na WSL com
   espaços e o export sem aspas vira erro de sintaxe. Use o caminho completo
   (`/home/mateus/.bun/bin/bun`) ou `PATH="..." bun ...` numa linha só.
3. **`setsid nohup ... &` não segura o servidor**: se nenhum outro processo mantiver a
   distro WSL viva, ela encerra junto. Rode em tarefa de background que fique viva.

**Diagnóstico de módulo velho:** o mesmo arquivo pedido com query volta novo e sem query
volta antigo → é servidor zumbi.

```bash
curl -s "http://localhost:8081/src/features/app/AppNav.tsx" | grep -c AppBottomBar
```

### Comandos

| | |
|---|---|
| `bun check types` | typecheck. **`bun check` sozinho não roda nada**, e todo `bun check <x>` **sai com 0 mesmo falhando** — leia a saída, não o código |
| `bun check native-bundle` | bundle Android de release + Hermes, ~2 min. **Antes de todo build nativo** — pega em 2 min o que o EAS leva 30 para recusar |
| `eas build -p android --profile preview` | APK. Servidor e criador vêm do `eas.json` → `release-base`; o `app.config.ts` recusa sem eles |
| `bun test:unit` | 334 testes |
| `bun run:dev scripts/x.ts` | script com env. **Sem um segundo `bun`** — `bun run:dev` já embute |
| `bun env:update` | propaga o bloco `env` do package.json |
| ~~`bun check lint`~~ | **quebrado**: `panic: unknown rule` (versão do oxlint-tsgolint no starter) |

**Contas de teste: não digite senha.** A tela de login tem um bloco *Contas de teste* em
desenvolvimento — Criador, Admin, Assinante e Visitante, um clique cada. A lista (com as
senhas) está em `src/constants/devAccounts.ts`, e `bun run:dev
scripts/seed-dev-accounts.ts` faz o Admin nascer com `role = 'admin'` e o Assinante com
assinatura ativa. Os botões criam a conta que faltar, então funcionam logo depois de um
`backend:clean` — só a role e a assinatura é que dependem do seed.

**Conta demo pública (produção): outra coisa.** `DEMO_LOGIN_ENABLED=1` no servidor mostra
*Entrar com a conta demo* — `conta-demo@bubble.local`, visitante sem assinatura, para quem
testa sem cadastro. Não tem senha (entra só por `/api/auth/sign-in/demo`, plugin
`src/features/auth/server/demoLogin.ts`), e o servidor recusa para ela checkout, troca de
nome e listar/derrubar sessões. O botão pergunta ao servidor se aparece, então desligar
não exige rebuild. 🔴 Não confundir com o *Entrar como demonstração* do `VITE_DEMO_MODE=1`:
aquele entra como o **Criador** — nunca ligar em produção.

O Criador é `demo@takeout.tamagui.dev` (id `demo-user-id`, o `VITE_MASTER_USER_ID`), e a
role dele no banco é `user`: quem abre o `/admin` para ele é o `MASTER_USER_ID`
(`canManage`), e é por isso que as abas **Planos e Pessoas não aparecem** — elas exigem
`role = 'admin'` de verdade, que é o que a conta Admin existe para dar.

## Invariantes — quebrar qualquer uma vira bug silencioso

1. **`payment` é tabela privada** (`schema-private.ts`). Só o servidor a lê — nenhuma
   rota devolve pagamento para o cliente.
2. **FKs de conteúdo apontam para `userPublic`**, não para `user`. Conta sem `userPublic`
   não recebe assinatura — o hook `afterCreateUser` cria a linha.
3. **O gate de assinatura é decidido no servidor**, nunca por claim de JWT: o token dura
   3 anos. `src/server/access/contentAccess.ts` é o único lugar que decide, e
   `loadViewer` relê `user.role` do Postgres a cada requisição. **Acesso a curso é a
   matrícula** (`enrollment`), não a assinatura: `courseAccess` recebe o `Set` de cursos
   matriculados, e revogar por perda de assinatura mora em **um** lugar
   (`revokeEnrollmentsForSubscription`).
4. **Cor da marca é token** (`$accent*`, `$accentBackground`/`$accentColor`). Hex dentro
   de componente é bug — ver `src/tamagui/brandAccent.ts`.
5. **Bytes de mídia não passam pelo servidor do app**: PUT direto no R2 com URL assinada,
   leitura por 302. A tela nunca monta URL de R2. **Única exceção nomeada:** o job de
   ingestão do tutor (`src/server/tutor/ingest/job.ts`) baixa o PDF para extrair o texto
   (teto de 30 MB, um por vez).
6. **Uma variável de ambiente mora em UM arquivo só.** Os três carregadores (bun, vxrn,
   dotenvx) discordam da ordem, então chave repetida resolve diferente conforme o
   comando. Mapa completo em `.env.local.example`.
7. **Na web, layout usa `<Slot/>`** — nunca `Stack`/`Tabs` do react-navigation, que
   resetam a rota no carregamento direto de URL.
8. **Guard de rota nunca devolve `null`.** Desmontar a árvore faz o roteador
   reinicializar na primeira rota do grupo em ordem alfabética (hoje `/admin`). Pelo
   mesmo motivo, **nada de `key={userId}` no `QueryClientProvider`** — a separação por
   usuário vai na query key (`src/data/client/keys.ts`), não na árvore. Ver
   `app/(app)/_layout.tsx`.
9. **Campo de senha usa `type`, nunca `secureTextEntry`.** O `Input` **web** do Tamagui
   descarta `secureTextEntry` — a fonte dele lista a prop sob *"Native-only props
   (ignored on web)"*. O sintoma é senha digitada **em texto puro**, sem erro e sem
   typecheck reclamando. O nativo faz o inverso e deriva o mascaramento de `type`
   (`Input.native.tsx`, "Convert web type to native props"). Já quebrou uma vez.
10. 🔴 **Spinner só com `isPending`, nunca com `isFetching`.** É a linha que separa
   "instantâneo" de "pisca a cada volta": revalidação em segundo plano não pode aparecer
   na tela quando já existe dado em cache. Detalhe em `src/data/client/hooks.ts`.
11. 🔴 **Timestamp do banco chega como string sem fuso, e é UTC.** `src/database/pgTypes.ts`
   desliga o parser do `pg` de propósito: sem isso o driver interpreta como hora **local**
   do processo, e numa máquina fora do UTC todo `createdAt` volta deslocado — em produção
   (UTC) o defeito some por acaso. Converter é `toEpoch`, e o contrato com a tela é
   **epoch em milissegundos**.
12. **Endpoint gasta número constante de queries.** Busca os pais, `inArray` para cada
   coleção filha, costura com `Map` em JS. Query dentro de laço é regressão — foi o N+1
   do sync que a migração veio resolver. Confira com `DB_LOG=1`.
13. 🔴 **Arquivo que existe pelo efeito colateral vai no `sideEffects` do `package.json`.**
   Fora da lista, o build de produção apaga o `import './x'` sem aviso — o dev não faz
   tree-shaking e esconde o defeito. Já custou o `setupNative.ts` no APK (MMKV e setups do
   Tamagui) e o `pgTypes.ts` no servidor de produção (a invariante 11 sumia do build).
14. **O APK empacota pelo `react-native.config.cjs`, não pelo Vite.** Ele liga o
   Reanimated no compilador do vxrn antes do `bundle` (sem isso o app fica parado no
   splash), desliga o observador do `tamagui.build.ts` e encerra os processos filhos na
   saída. Processo filho órfão segura o pipe do Gradle, e o EAS corta o build em 45 min
   marcando *Canceled*. `bun check native-bundle` confere.

## Verificação

**Caminho de navegador só se prova no navegador.** Duas vezes nesta base um teste por
Node passou enquanto o app estava quebrado: o upload pro R2 (era CORS) e o cadastro. Se a
mudança envolve o navegador, abra o navegador.

Ao terminar uma fase: **comitar a versão funcionando**, com uma seção "Conhecido e NÃO
resolvido" na mensagem. Bug escrito é dívida; bug não escrito é armadilha.

## Idioma

Interface e comentários em **português**. O que veio do Takeout ainda está em inglês em
alguns cantos; ao mexer num arquivo, traduza o que tocar. Não há i18n — decisão em aberto
registrada no `STATE.md`.
