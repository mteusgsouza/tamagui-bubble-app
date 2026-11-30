# Fase 30 — Curso de teste gratuito (local e produção)

**Status:** 📋 planejada em 30/11/2026 · **Pré-requisito humano:** aprovar cada download de material
(nome, origem, tamanho) · acesso SSH à Lightsail para rodar em produção · **Depende de:** 27 (o seed
re-executado tem de apagar do R2 o arquivo que substituiu), 28 (3 perguntas grátis), 29 (questionário)

**Como executar:** subagente **Sonnet** implementa; o agente principal avalia. Não começa sem pedido.
A parte de **material** (escolher, conferir licença, baixar) pode começar antes das 27–29.

## Objetivo

Um curso **gratuito**, igual no ambiente local e em produção, que exibe **todo tipo de upload** que o
app aceita e termina num questionário. Serve para demonstrar o app e para validar telas no navegador.

## O curso

- **"Biologia celular — curso de teste"**, slug `biologia-celular-teste`, `visibility = 'public'`
  (qualquer conta logada entra, inclusive a demo), publicado, **1 módulo**, capa com foto.
- Tutor ligado, plano do tutor = Mensal, **`tutorFreeQuestions = 3`** (Fase 28).
- Aulas — cada tipo aparece pelo menos uma vez:

| # | Aula | Mídia da aula | Materiais do tutor |
|---|---|---|---|
| 1 | A célula | **foto** (micrografia) + texto | **PDF** com camada de texto |
| 2 | Divisão celular | **vídeo** (mp4, com capa) + texto | **TXT** |
| 3 | Uma leitura sobre evolução | **áudio** (mp3) + texto | **MD** |
| 4 | Só texto | — (aula só de texto) | — |
| 5 | Questionário final | — (`kind = 'quiz'`, ~5 perguntas) | — (questionário não é indexado) |

Tipos cobertos: foto, vídeo, áudio (mídia da aula), capa de curso, e os três documentos (PDF/TXT/MD).

## Material

- **Só licença livre e conferida:** domínio público, CC BY ou CC BY-SA. Fontes candidatas: Wikimedia
  Commons (foto, vídeo, áudio), Wikipédia em português (texto → PDF/TXT/MD, CC BY-SA), LibriVox e
  Project Gutenberg (áudio e texto em domínio público). **Português** sempre que der: o tutor responde em
  português e a demo fica melhor.
- Pequeno: total abaixo de ~25 MB (vídeo curto). O PDF precisa ter **texto** (não escaneado).
- Fica versionado em `scripts/fixtures/curso-teste/`, com `ATTRIBUTION.md` (arquivo, origem, autor,
  licença, alterações). Os créditos aparecem também no texto da aula. Local e produção usam **os mesmos
  bytes**, sem depender de site externo na hora de rodar.
- Cada download é **pedido ao usuário antes** (nome, origem, tamanho) — regra de segurança da sessão.

## O seed

`scripts/seed-test-course.ts`, idempotente por ids fixos (`course-teste-bio`, `lesson-teste-bio-1`…):

1. Cria/atualiza curso, módulo, aulas, questionário e planos que faltarem.
2. Mídia: sobe cada fixture para o R2 **do ambiente em que roda** por PUT assinado (como o app),
   com duração e dimensões. Guarda o hash do arquivo; na reexecução, arquivo igual não sobe de novo, e
   arquivo trocado sobe novo e o antigo sai por `purgeUnusedMedia` (por isso depende da 27 — senão
   cada reexecução deixa lixo no bucket).
3. Materiais: cria os `tutorDocument` e **roda o job de ingestão no próprio script** (o cron não está
   agendado em produção; o script tem as mesmas credenciais de R2 e de embeddings).
4. Trava: imprime banco e bucket de destino e pede confirmação quando não é local.

**Produção — como rodar (decidir na fase):** o Postgres não tem porta publicada. Opção preferida: rodar
o script **no servidor**, numa imagem com `scripts/` e as fixtures (`docker compose run --rm …`), para
usar o `app.env` de lá. Alternativa: túnel SSH até o container do banco. Em qualquer caso, `backup.sh`
antes, e conferir no site depois.

## Usar o curso nos testes de exclusão? — análise

**Para smoke automático, não.** O curso é compartilhado e vive em produção; um teste que apaga aulas
dele estragaria a demo e deixaria de ser seguro de rodar em qualquer banco. Os smokes (27, 28, 29)
continuam criando e apagando os **próprios** dados com prefixo `smoke-…`.

**O que vale aproveitar:**
- Os **arquivos** de `scripts/fixtures/curso-teste/` nos smokes: PDF, vídeo e áudio reais em vez de
  texto sintético (o smoke da 27 ganha um PDF de verdade passando pelo `unpdf`).
- O **curso** como palco das provas no navegador: perguntas grátis (28) com a conta demo, questionário
  (29), e a prova do DELETE em produção (27, item 10) feita numa **aula descartável** criada dentro dele
  e apagada em seguida — nunca nas aulas do seed.
- A idempotência do seed como rede de segurança: se alguém mexer no curso, rodar o seed de novo o
  devolve ao estado conhecido.

## Prova

- Local: seed do zero, seed de novo (nada muda, nada sobe), trocar uma fixture e rodar (o antigo some do
  bucket); todas as aulas abrem no navegador web (foto, vídeo com capa, áudio, texto, questionário); os 3
  materiais `ready` e o tutor responde citando cada um.
- Conta demo: entra no curso, faz 3 perguntas, vê o convite (Fase 28).
- Produção: mesmo roteiro no site.

## Fora desta fase

Curso de teste no app nativo (só depois do APK atual). Mais de um módulo.
