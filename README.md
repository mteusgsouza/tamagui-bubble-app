<div align="center">

<img src="assets/logo.png" alt="Bubble" width="96" height="96">

# Bubble

Plataforma de conteúdo por assinatura para um único criador, com feed, cursos e tutor de
IA por curso. Web, iOS e Android a partir de uma única base de código.

`v1.1.0` · `MIT` · `pt-BR`

</div>

---

## Visão geral

O Bubble é um aplicativo em que um único criador publica conteúdo e a audiência paga
para acessá-lo, por assinatura mensal, anual ou compra avulsa, processadas pelo Stripe.
Não há conteúdo de terceiros: o criador publica, e os usuários consomem conforme o
direito de acesso que possuem.

O controle de acesso é decidido exclusivamente no servidor. Cada conteúdo é `public` ou
`subscribers` e pode exigir um plano específico. Nos cursos, o acesso é concedido por
matrícula, que pode ser originada por assinatura, compra avulsa, concessão administrativa
ou gratuidade.

## Funcionalidades

**Feed**
- Posts com texto, foto, vídeo e áudio, incluindo carrossel de imagens
- Player de vídeo e áudio próprio para web e nativo
- Curtidas, comentários e respostas

**Cursos**
- Estrutura em módulos e aulas, com vídeo, áudio e texto
- Progresso por aula, com retomada do ponto em que o usuário parou
- Aulas de pré-visualização gratuita em cursos pagos
- Certificado de conclusão com página pública de verificação

**Assinatura e pagamento**
- Planos mensais, anuais e avulsos, e venda de cursos individuais
- Checkout e portal do cliente hospedados pelo Stripe
- Conteúdo restrito exibido como prévia (título, capa e resumo) para não assinantes

**Tutor de IA**
- Assistente por curso que responde exclusivamente com base no material daquele curso
- Perguntas com respostas em streaming e citação das fontes (documento e página, ou aula)
- Resumo de aulas e documentos e busca de referências no material
- Indexação automática de PDFs, arquivos de texto e do conteúdo das aulas
- Isolamento entre cursos garantido no servidor e coberto por teste dedicado

**Notificações**
- Aviso por e-mail de novos posts e aulas, com preferências por usuário

**Conta**
- Cadastro e login por e-mail e senha, e login com Google
- Conta de demonstração pública, sem permissão de pagamento ou alteração de perfil
- Tema claro, escuro ou do sistema

**Administração (web)**
- Editor de posts com upload de mídia, rascunho, visibilidade e pré-visualização
- Editor de cursos e aulas, preço avulso, regras de acesso e certificado
- Gestão de matrículas, planos, usuários e assinaturas
- Configuração do tutor de IA e gestão dos documentos indexados

## Arquitetura

| Camada | Tecnologia | Função |
|---|---|---|
| Framework | [One](https://onestack.dev) 1.14.2 | Roteamento por arquivo para web e nativo, com rotas de API no mesmo projeto |
| Interface | [Tamagui](https://tamagui.dev) 2.0.0-rc.34 | Componentes compartilhados entre DOM e React Native, com sistema de temas e tokens |
| Autenticação | [Better Auth](https://www.better-auth.com) 1.5.6 | E-mail e senha, OAuth e JWT |
| Dados no cliente | [React Query](https://tanstack.com/query) 5 | Cache com revalidação em segundo plano |
| Banco de dados | PostgreSQL 17 + pgvector | Dados da aplicação e busca vetorial do tutor |
| ORM | [Drizzle](https://orm.drizzle.team) 1.0.0-beta.9 | Schema em TypeScript e migrations versionadas |
| Armazenamento de mídia | Cloudflare R2 | Upload e leitura por URL assinada, sem tráfego pelo servidor da aplicação |
| Pagamento | [Stripe](https://stripe.com) 22.6.2 | Assinaturas, compras avulsas e webhooks |
| IA | Cloudflare Workers AI | Geração de respostas e embeddings (`bge-m3`) por API compatível com OpenAI |
| E-mail | [Resend](https://resend.com) | Envio das notificações |
| Nativo | Expo 55 · React Native 0.83.2 · React 19.2 | Builds iOS e Android via EAS |
| Runtime | Bun 1.3.9 · Node 24.3.0 | |
| Testes | Vitest · Playwright | Testes unitários e de integração |

### Princípios de design

1. **Um endpoint por tela**, com número constante de consultas ao banco por requisição.
2. **Autorização no servidor.** As regras de acesso ficam centralizadas em
   [`src/server/access/contentAccess.ts`](src/server/access/contentAccess.ts); o cliente
   recebe apenas o conteúdo autorizado.
3. **Mídia servida diretamente pelo R2** por URLs assinadas, emitidas após a verificação
   de acesso.
4. **Padrões restritivos**: conteúdo é criado como não publicado e restrito a assinantes.

### Modelo de dados

O schema é dividido entre tabelas acessíveis às telas
([`schema-public.ts`](src/database/schema-public.ts)) e tabelas de uso exclusivo do
servidor ([`schema-private.ts`](src/database/schema-private.ts)), como credenciais,
pagamentos e o índice vetorial do tutor.

## Estrutura do projeto

```
app/
├── (app)/
│   ├── auth/            autenticação
│   ├── home/(tabs)/     feed, cursos e ajustes
│   └── admin/           administração (web)
├── certificado/         verificação pública de certificados
└── api/                 rotas de API
src/
├── features/            módulos de domínio (feed, cursos, billing, tutor, ...)
├── interface/           componentes reutilizáveis
├── data/client/         hooks e cache do React Query
├── server/              acesso, conteúdo, IA, tutor e e-mail
├── database/            schema e migrations
└── tamagui/             tema e tokens da marca
deploy/                  infraestrutura de produção
docs/                    documentação técnica
```

## Desenvolvimento

Pré-requisitos: **Bun**, **Docker** e **Git**.

```bash
bun install
bun backend    # PostgreSQL (com pgvector), Ollama e migrations
bun dev        # aplicação em http://localhost:8081
```

Dados de exemplo e contas de teste:

```bash
bun run:dev scripts/seed-courses.ts && bun run:dev scripts/seed-posts.ts
bun run:dev scripts/seed-dev-accounts.ts
```

Em desenvolvimento, a tela de login oferece acesso direto às contas de teste (Criador,
Admin, Assinante e Visitante). As variáveis de ambiente estão documentadas em
[`.env.local.example`](.env.local.example).

### Nativo

```bash
bun ios
bun android
```

Os builds são feitos pelo EAS com os perfis `development`, `preview` e `production`,
definidos em [`eas.json`](eas.json).

### Comandos

| Comando | Descrição |
|---|---|
| `bun check types` | Verificação de tipos |
| `bun test:unit` | Testes unitários |
| `bun test:integration` | Testes de integração (Playwright) |
| `bun check native-bundle` | Validação do bundle Android de release |
| `bun migrate` | Aplicação das migrations |
| `bun run:dev <script>` | Execução de script com as variáveis de ambiente carregadas |

## Versionamento

A versão é declarada em [`package.json`](package.json) e em
[`src/constants/app.ts`](src/constants/app.ts), mantidas em sincronia por teste. Ela é
usada também como `runtimeVersion` dos builds nativos.

| | |
|---|---|
| Aplicativo | 1.1.0 |
| Bundle ID | `com.mteusgsouza.bubble` |
| iOS mínimo | 17.0 |

### 1.1.0

- Editor de aulas e capa de curso
- Matrícula como modelo de acesso aos cursos
- Venda avulsa de cursos
- Certificado de conclusão
- Notificação de novos conteúdos por e-mail
- Tutor de IA por curso
- Pré-visualização de posts e ponto focal de imagens no editor
- Conta de demonstração pública

## Produção

| Componente | Serviço |
|---|---|
| Aplicação, PostgreSQL e proxy (Caddy) | AWS Lightsail |
| Mídia e backups | Cloudflare R2 |
| Pagamento | Stripe |
| IA do tutor | Cloudflare Workers AI |

A aplicação é distribuída como imagem Docker. O processo de deploy realiza backup do
banco, aplica as migrations e substitui apenas o container da aplicação. O banco possui
backup diário enviado ao R2. Detalhes da infraestrutura em
[`deploy/aws/README.md`](deploy/aws/README.md).

## Roadmap

- Agendamento das rotinas de expiração, notificação e indexação
- Envio de e-mail por domínio próprio e notificações push
- Tratamento de reembolsos
- Recuperação de senha e verificação de e-mail
- Internacionalização (inglês)

## Documentação

- [`docs/build-log/STATE.md`](docs/build-log/STATE.md): estado do projeto e decisões técnicas
- [`docs/build-log/INDEX.md`](docs/build-log/INDEX.md): planejamento por fases
- [`deploy/aws/README.md`](deploy/aws/README.md): infraestrutura de produção
- [`CLAUDE.md`](CLAUDE.md): convenções e invariantes do projeto

## Licença

Distribuído sob a licença MIT. Consulte [LICENSE](LICENSE).
