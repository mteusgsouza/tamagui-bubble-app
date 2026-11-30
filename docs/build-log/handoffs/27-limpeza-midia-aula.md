# Handoff — Fase 27: apagar aula sem deixar lixo (R2 + RAG) e data nas conversas do tutor

## Objetivo

Apagar uma aula, ou trocar/tirar o vídeo dela, não deixa arquivo no R2 nem trecho no RAG do tutor. E toda
pergunta e resposta do tutor mostra **quando** foi feita (data e hora absolutas). Mais as pontas soltas da
revisão de 30/11/2026 (itens 5 a 9 do plano).

## Feito

- **1. `removeLesson` leva o vídeo** — `adminCourses.ts`: lê `lesson.mediaId` e os materiais
  (`lessonMaterialMediaIds`) em paralelo, apaga a aula e manda tudo para `purgeUnusedMedia` (que recusa o que
  outra tabela usa).
- **2. `updateLesson` com `mediaId` apaga o antigo** — o `select` de `current` ganhou `mediaId` (zero query nova);
  se `args.mediaId !== current.mediaId` (inclusive para `null`), o antigo entra na mesma chamada de
  `purgeUnusedMedia` que já levava os materiais removidos, **depois do commit** (recusa/rollback não apaga nada).
- **3. Prova do RAG** — só smoke (é cascata): chunks da aula > 0 antes, = 0 depois.
- **4. Data em toda mensagem** — `dateTimeAbsolute` em `src/features/feed/formatDate.ts` (`29/11/2026 às 14:32`,
  pt-BR, fuso local, `hourCycle: 'h23'`; parâmetro `timeZone` só para o teste). `ChatItem.createdAt: number | null`
  (da thread vem do servidor; no stream é `Date.now()` do envio, igual para pergunta e resposta). `MessageBubble`
  mostra a linha sob cada balão (`data-testid="tutor-message-time"`). A lista de conversas passa a mostrar
  `updatedAt` (o servidor o move a cada mensagem, então é a data da última) com `tutor-thread-time`.
- **5. `listMaterials`** — `LEFT JOIN lesson` (mesmo curso) e `lessonId IS NULL OR lesson.published`, a regra de
  `scopedChunks`. Constante em queries (1).
- **6. "Resumir aula" inclui os materiais anexados** — só documentado (nenhum código): o alvo `lesson` casa por
  `s."lessonId"`, e os arquivos anexados têm `lessonId`. É o comportamento desejado.
- **7. Corrida "sair da tela" × "Salvar"** — "Voltar ao curso" fica `disabled` enquanto salva; o descarte do
  desmonte espera a promessa do salvamento em voo (`savingRef`) e só descarta o que continuou `saved: false`
  numa `materialsRef` que o `save` atualiza sem depender de re-render (a tela pode já ter desmontado).
- **8. Material apagado em outra tela** — `save` captura `ApiError` com `code === 'not-found'`, relê
  `tutorQuery.refetch()`, refaz o rascunho (materiais salvos = os que o servidor tem; os novos ainda não salvos
  ficam) e avisa "Um material foi apagado em outra tela…".
- **9. Varredura de mídia órfã** — `sweepOrphanDocuments` virou `sweepOrphanMedia` (alias antigo mantido
  exportado): documento sem `tutorDocument` **ou qualquer mídia com `status <> 'ready'`**, com mais de 24 h; o
  `purgeUnusedMedia` confere as FKs. O predicado foi extraído em `orphanMediaCandidates(limit)` (usado pelo
  smoke para saber se há órfão alheio antes de rodar a varredura real). Cron (`tutor-ingest+api.ts`) e
  comentários atualizados.

## Decisões

1. `createdAt` do `ChatItem` é `number | null` (e não `number`): `MessageDto.createdAt` já é `number | null`
   (`toEpoch`); o formatador devolve `''` para `null`.
2. O vídeo antigo vai na **mesma** chamada de `purgeUnusedMedia` dos materiais removidos (1 round de queries).
3. Item 8 trata todo `not-found` do `updateLesson` com materiais como "material apagado". A outra causa possível
   (a própria aula apagada) cai na tela "Aula não encontrada" assim que a lista do curso revalida, então o aviso
   enganoso, se aparecer, dura pouco.
4. Sem migration, sem SSE novo.

## Provado

- `tsc` limpo; `bun test:unit` **362 testes** (+4, `dateTimeAbsolute`: vazio, formato, fuso decidindo o dia,
  virada de ano/meia-noite).
- `scripts/tutor-materials-smoke.ts` (Postgres + R2 reais), verde, com os casos novos: chunks da aula > 0 → 0 ao
  apagar; trocar vídeo (antigo some no HEAD e em `media`, novo fica); salvar com o mesmo vídeo não apaga; tirar
  vídeo some; vídeo também capa de outro curso **não** some (nem ao tirar da aula nem ao apagar a aula); apagar
  módulo mantém aula, chunks e arquivos; apagar aula → 0 documentos, 0 chunks, vídeo e material fora do bucket e de
  `media`; `listMaterials` (rascunho fora, publicada dentro, despublicar tira); varredura: `pending` velho sem uso
  sai, `pending` em uso (vídeo de aula) fica, foto `ready` sem vínculo não é levada. A varredura **real**
  rodou (não havia órfão alheio no banco local); se houver, o smoke imprime o aviso e usa `purgeUnusedMedia`
  nos ids do próprio smoke.
- `scripts/tutor-ingest-smoke.ts` continua verde.

## NÃO provado

- 🔴 **Navegador não foi testado.** Nada de tela foi aberto: a data nas mensagens e na lista de conversas, "Voltar
  ao curso" desabilitado, o descarte esperando o salvamento e o aviso de material apagado (itens 4, 7 e 8) só
  passaram por `tsc`; os itens 7 e 8 não têm teste automatizado (são lógica de componente).
- A linha de data na lista de conversas está dentro do mesmo `Pressable` do título; o layout não foi visto.
- A regra de `listMaterials` é provada no smoke (banco real), não em teste unitário.
- 🔴 **Item 10 (produção) PENDENTE.** Nunca houve DELETE em produção. Depois do deploy: aula descartável (criar,
  anexar arquivo e vídeo, apagar a aula, conferir os objetos), procurar `[r2] DELETE falhou` nos logs; se o token
  do R2 não tiver delete, trocar o token antes de dar a fase por pronta. Nada foi feito em produção nem deploy.
## Revisão (agente principal, 30/11/2026)

Implementado por subagente Sonnet; revisado o diff inteiro contra o plano e rodados de novo tsc, `bun test:unit`
(362) e os dois smokes. Uma mudança na revisão: `orphanMediaCandidates` passou a excluir na própria query o que
está em uso (`postMedia`, capa, `lesson.mediaId`, `tutorDocument`) — antes, um `pending` vinculado voltaria a cada
rodada e ocuparia vaga do limite de 100. Conferida a ordem no descarte do desmonte: o `save` registra o `await` da
requisição antes do desmonte, então marca `saved: true` na ref antes de o descarte ler a lista.

## Conhecido e NÃO resolvido

- Item 8 trata todo `not-found` do salvar com materiais como "material apagado em outra tela"; se a causa for a
  própria aula apagada, o aviso engana até a tela cair em "Aula não encontrada".
- A resposta nascida no stream leva a hora do **envio** da pergunta, não a da resposta (diferença de segundos);
  ao reabrir a conversa vale a hora gravada no servidor.
- Fora do escopo (já no plano): capa de curso trocada e foto/vídeo de post trocados ou apagados continuam
  deixando arquivo no R2.
