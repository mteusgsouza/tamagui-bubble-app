# Fase 29 — Questionário no curso

**Status:** 📋 planejada em 30/11/2026 · **Pré-requisito humano:** subir o `bun dev` · **Depende de:**
28 (só pela ordem das migrations)

**Como executar:** subagente **Sonnet** implementa; o agente principal avalia. Não começa sem pedido.

## Objetivo

O criador põe um questionário de múltipla escolha no curso, no lugar que quiser da grade (o curso de
teste o terá no fim). O aluno responde, envia, vê a nota e o gabarito comentado, e pode refazer.

## Decisão do usuário (30/11/2026)

**Recurso novo, sem ligar ao certificado.** Passar no questionário não é regra de conclusão; enviar
conta como "aula vista" para o progresso, como abrir uma aula comum.

## Desenho

1. **O questionário é uma aula de outro tipo.** `lesson.kind text not null default 'content'` com
   `'content' | 'quiz'`. Assim ele herda de graça módulo, ordem, publicada/rascunho, aula grátis,
   `lessonAccess` e progresso — e aparece na grade onde o criador o puser.
2. **Tabelas:**
   - `quizQuestion(id, lessonId → lesson cascade, order, prompt, explanation)`
   - `quizOption(id, questionId → cascade, order, text, correct boolean)` — uma correta por pergunta
     na v1 (o servidor confere ao salvar).
   - `quizAttempt(id, lessonId, userId → userPublic, answers jsonb, score, total, createdAt)` — toda
     tentativa fica; a tela mostra a última e a melhor.
3. 🔴 **O gabarito nunca vai para o aluno antes do envio.** O DTO da aula `quiz` leva perguntas e
   opções **sem** `correct` nem `explanation`. A nota é calculada no servidor (`POST` da tentativa),
   que devolve então o gabarito e as explicações. Mesmo espírito da invariante 3: nada de decidir no
   cliente.
4. 🔴 **O tutor não pode entregar a resposta.** Aula `quiz` não vira `tutorDocument`
   (`syncLessonTutorDocument`/`syncCourseLessonDocuments` pulam `kind = 'quiz'`). Senão o aluno pede ao
   tutor o gabarito.
5. **Progresso:** enviar uma tentativa marca a aula como vista pelo mesmo caminho de `saveProgress`
   (a regra de conclusão e o certificado continuam contando aulas, e o questionário é uma delas).
6. **Admin:**
   - Grade do curso (`CourseCurriculumEditor`): "Adicionar questionário" ao lado de "Adicionar aula".
   - Editor da aula com `kind = 'quiz'`: no lugar de vídeo/materiais, a lista de perguntas — adicionar,
     tirar, reordenar, opções, marcar a correta, explicação. Rascunho local até o "Salvar" (mesmo padrão
     da aula: grava tudo de uma vez numa transação, número constante de queries — invariante 12).
   - Recusar salvar pergunta sem opção correta, ou com menos de 2 opções.
7. **Aluno** (web e nativo): uma pergunta por bloco, opções tocáveis, "Enviar" só com tudo respondido;
   depois, nota ("4 de 5"), cada pergunta marcada certa/errada com a explicação, e "Refazer".
8. Editar o questionário depois de haver tentativas: as tentativas antigas guardam o que foi respondido
   (`answers` com o texto da pergunta e da opção, não só ids) para não virar lixo quando a pergunta muda.

## Prova

- **Unit:** cálculo da nota; DTO sem `correct` (teste que falha se o campo aparecer); validação do
  salvar (sem correta, uma opção só).
- **Smoke** (Postgres): criar questionário, tentativa com 3/5, refazer com 5/5, progresso marcado,
  `syncCourseLessonDocuments` não cria documento para a aula `quiz`, apagar a aula leva perguntas e
  tentativas.
- **Navegador:** criar no admin, responder como Assinante, ver gabarito, refazer; conferir na aba de rede
  que a resposta da aula não traz `correct`.

## Fora desta fase

Questionário valendo certificado (nota mínima), tempo limite, pergunta aberta/dissertativa, banco de
questões sorteadas.
