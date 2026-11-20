// O que cada código de erro vira na tela, por área.
//
// Os códigos vêm de `src/server/api/respond.ts` e das rotas. Mensagem que não existe
// aqui cai no `error` do servidor, que já vem em português — o mapa serve para o texto
// ficar mais específico do que a rota consegue ser.

export const FEED_MESSAGES: Record<string, string> = {
  unauthenticated: 'Sua sessão expirou. Entre de novo.',
  'needs-subscription': 'Assine para abrir este post.',
  'needs-plan': 'Seu plano não inclui este post.',
  'not-found': 'Post indisponível.',
  'feed-failed': 'Não deu para carregar o feed. Tente de novo.',
}

export const COMMENT_MESSAGES: Record<string, string> = {
  unauthenticated: 'Sua sessão expirou. Entre de novo.',
  'needs-subscription': 'Assine para comentar.',
  'needs-plan': 'Seu plano não inclui este post.',
  'empty-body': 'Escreva algo antes de enviar.',
  'body-too-long': 'Comentário muito longo.',
  forbidden: 'Você só apaga os próprios comentários.',
}

export const COURSE_MESSAGES: Record<string, string> = {
  unauthenticated: 'Sua sessão expirou. Entre de novo.',
  'not-found': 'Curso indisponível.',
  'needs-subscription': 'Assine para abrir este curso.',
  'needs-plan': 'Seu plano não inclui este curso.',
  'needs-purchase': 'Este curso não está incluído na sua assinatura.',
  'course-not-for-sale': 'Este curso não está à venda no momento.',
  'enroll-failed': 'Não deu para abrir o curso. Tente de novo.',
  'courses-failed': 'Não deu para carregar os cursos.',
}

export const ADMIN_MESSAGES: Record<string, string> = {
  forbidden: 'Só o criador administra o conteúdo.',
  'slug-duplicado': 'Já existe outro item com esse endereço.',
  'invalid-kind': 'Tipo de post desconhecido.',
  'invalid-visibility': 'Visibilidade desconhecida.',
  'invalid-interval': 'Periodicidade desconhecida.',
  'invalid-price': 'Preço inválido. Use um valor maior que zero, ou deixe vazio para não vender.',
  'missing-fields': 'Faltam campos obrigatórios.',
  'not-found': 'Esse item não existe mais.',
  'ordem-desatualizada': 'O currículo mudou enquanto você editava. Recarregue a página.',
  'invalid-module': 'Esse módulo não é deste curso.',
  'missing-title': 'Falta o nome.',
}

export const TUTOR_MESSAGES: Record<string, string> = {
  unauthenticated: 'Sua sessão expirou. Entre de novo.',
  'tutor-disabled': 'Este curso não tem tutor.',
  'needs-tutor-plan': 'O tutor deste curso exige um plano que você ainda não tem.',
  'needs-enrollment': 'Comece o curso para conversar com o tutor.',
  'needs-subscription': 'Assine para conversar com o tutor deste curso.',
  'needs-plan': 'O seu plano não abre este curso.',
  'needs-purchase': 'Compre o curso para conversar com o tutor.',
  'daily-limit': 'Você chegou ao limite de perguntas de hoje. Volte amanhã.',
  'question-too-long': 'A pergunta está longa demais. Resuma e tente de novo.',
  'llm-unavailable': 'O tutor está indisponível no momento. Tente de novo mais tarde.',
  'llm-failed': 'O tutor não conseguiu responder agora. Tente de novo em instantes.',
  'not-found': 'Não achei isso neste curso.',
  'tutor-failed': 'O tutor não respondeu. Tente de novo.',
  internal: 'Algo deu errado. Tente de novo.',
}
