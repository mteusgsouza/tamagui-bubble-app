# Fase 27 — Apagar aula sem deixar lixo (R2 + RAG) e data nas conversas do tutor

**Status:** 📋 planejada em 29/11/2026 · **Pré-requisito humano:** subir o `bun dev` para a prova no
navegador · **Depende de:** materiais do tutor por aula (29/11/2026, ver `STATE.md`)

**Como executar (pedido do usuário):** um subagente **Sonnet** implementa; o agente principal avalia
diff, tipos, testes e smoke antes de reportar. Fase não começa sem o usuário pedir.

## Objetivo

Apagar uma aula, ou trocar o vídeo dela, não deixa arquivo no R2 nem trecho no RAG do tutor. E toda
pergunta e resposta do tutor mostra **quando** foi feita: o material muda, e a data é o que diz se a
resposta veio antes ou depois da mudança.

## O que já foi verificado no código (29/11/2026)

| Ao apagar uma aula | Hoje |
|---|---|
| `tutorDocument` da aula (texto + materiais) | ✅ sai — `lessonId` é `onDelete: cascade` |
| `tutorChunk` (os vetores do RAG) | ✅ sai — FK composta `(documentId, courseId)` em cascata |
| job indexando a aula no meio | ✅ não grava — a transação final não acha o documento → `superseded` |
| arquivos dos materiais no R2 | ✅ saem (`removeLesson` → `purgeUnusedMedia`) |
| **vídeo/áudio/foto da aula (`lesson.mediaId`)** | 🔴 fica no R2 e em `media` (`set null`) |
| **trocar ou tirar o vídeo da aula** | 🔴 o arquivo antigo fica no R2 |
| apagar **módulo** | não apaga aula (vão para "fora de módulo", `moduleId` é `set null`): nada a limpar |
| `tutorMessage.createdAt` | gravado e devolvido em `threads.ts` (`createdAt` epoch), **mas a tela não mostra**; e `useTutorChat` descarta o campo ao montar os itens |

**Decisão do usuário:** conversas antigas **mantêm o histórico** como está — citação com `snippet` de
material apagado continua aparecendo (o link de aula apagada cai no 404 da aula; aceitável). O que
muda é que a data passa a estar sempre visível.

## Entregas

1. **`removeLesson` leva o vídeo.** Uma query junta `lesson.mediaId` e os `mediaId` dos materiais
   (`lessonMaterialMediaIds`); apaga a aula; manda tudo para `purgeUnusedMedia` (que já recusa o que
   outra tabela usa — mesma mídia em post ou capa fica).
2. **`updateLesson` com `mediaId` apaga o antigo.** Ler o `mediaId` atual na transação (já há o
   `select` de `current` — acrescentar a coluna, zero query nova); depois do commit, se mudou (inclusive
   para `null`), `purgeUnusedMedia([antigo])`.
3. **Prova de que o RAG fica limpo.** Não há código novo para isso (é cascata), mas passa a ter teste:
   o smoke conta `tutorChunk` da aula antes (> 0) e depois (= 0).
4. **Data em toda mensagem do tutor.**
   - `useTutorChat`: o item ganha `createdAt: number` — da thread carregada vem do servidor; a pergunta
     e a resposta nascidas no stream usam `Date.now()` no envio (e o `meta`/`done` do SSE pode trazer o
     do servidor, se já tiver; não criar campo novo no SSE só para isso).
   - `MessageBubble`: linha discreta sob cada balão, **data e hora absolutas** em pt-BR, fuso local —
     `29/11/2026 às 14:32`. Nada de "há 3 dias": relativo não diz se foi antes ou depois de o material
     mudar. Formatador junto dos de `src/features/feed/formatDate.ts` (invariante 11: epoch ms em UTC).
   - Lista de conversas anteriores: mostrar a data da última mensagem, se ainda não mostra.

### Pontas soltas achadas na revisão (30/11/2026)

5. 🔴 **Título de material de aula em rascunho vaza para o aluno.** `listMaterials`
   (`src/server/tutor/materials.ts`, a lista do "Resumir") filtra só o documento, não a aula. Desde que
   os arquivos passaram a ser da aula, material de aula **despublicada** aparece na lista; o resumo em si
   não vaza (passa por `scopedChunks`, que exige `l.published`), mas volta "não encontrei". Corrigir com
   `LEFT JOIN lesson` e a mesma regra de `scopedChunks` (`lessonId IS NULL OR l.published`). Teste: aula
   em rascunho com material `ready` → fora da lista; publicar → entra.
6. **"Resumir aula" agora inclui os materiais dela.** O alvo `lesson` casa por `s."lessonId"`, e os
   arquivos anexados têm `lessonId`. Fica assim (é o que o criador espera de "resumir a aula"), mas vai
   escrito no handoff e o teste do resumo cobre aula com texto + PDF.
7. **Corrida "sair da tela" × "Salvar".** O descarte ao desmontar o editor pode apagar do R2 um arquivo
   que o "Salvar" em voo está gravando (o purge apaga o objeto antes de conferir a linha). Corrigir no
   editor: "Voltar ao curso" desabilitado enquanto salva, e o descarte do desmonte espera o salvamento em
   voo e só descarta o que continuou `saved: false`.
8. **Material apagado na tela do curso com o editor da aula aberto.** O próximo "Salvar" da aula tenta
   recriar o documento de uma mídia que já não existe e recusa com "não existe mais". Corrigir: ao receber
   esse erro, o editor relê os materiais do servidor e avisa ("um material foi apagado em outra tela").
9. **Upload abandonado de qualquer tipo.** `media` com `status = 'pending'` (o PUT nunca terminou: aba
   fechada, rede caiu) fica para sempre, de qualquer `kind`. A varredura passa a levar também mídia **não
   `ready`** de qualquer tipo, sem referência, com mais de 24 h (o `purgeUnusedMedia` já confere as FKs).
10. **Produção: a chave do R2 apaga?** Nunca houve DELETE em produção. Depois do deploy, provar com uma
    aula descartável (criar, anexar arquivo, apagar a aula, conferir o objeto) e procurar
    `[r2] DELETE falhou` nos logs. Se o token for só leitura/escrita sem delete, trocar o token antes de
    considerar a fase pronta. A aula descartável pode ficar dentro do curso de teste (Fase 30), se já
    existir — nunca apagar as aulas do seed.

## Prova

- **Smoke** (`scripts/tutor-materials-smoke.ts`, Postgres + R2 reais):
  - aula com vídeo no R2 (PUT assinado), texto indexado e um material → chunks > 0;
  - trocar o vídeo → o antigo sai do bucket (HEAD), o novo fica;
  - tirar o vídeo (`mediaId: null`) → sai do bucket;
  - vídeo também usado como capa de curso → **não** é apagado;
  - apagar a aula → 0 documentos, 0 chunks, vídeo e material fora do bucket e de `media`;
  - apagar um módulo → aulas, chunks e arquivos intactos;
  - mídia `pending` velha e sem uso sai na varredura; mídia `pending` em uso fica.
- **Unit:** o formatador de data (fuso fixo no teste, virada de dia/ano); a regra de visibilidade de
  `listMaterials`.
- O smoke **nunca** usa o curso de teste da Fase 30: ele cria e apaga os próprios dados (é o que o torna
  seguro de rodar em qualquer banco). Pode reaproveitar os **arquivos** de `scripts/fixtures/curso-teste/`
  para ter PDF e vídeo reais.
- **Navegador:** apagar uma aula no admin; perguntar ao tutor sobre ela ("não encontrei"); abrir uma
  conversa antiga e ver a data em cada pergunta e resposta; mandar pergunta nova e ver a data na hora.
- `bun test:unit`, `tsc` limpo, `tutor-ingest-smoke` continua verde.

## Fora desta fase

Capa de curso trocada e foto/vídeo de post trocados ou apagados também deixam arquivo no R2 — mesmo
problema, outro plano. O texto das respostas antigas não é reescrito (decisão de manter o histórico).
