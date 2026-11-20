// Limites do tutor, lidos do ambiente a cada chamada (mesma regra de `ai/config.ts`:
// `process.env` direto, valores de dev em `.env.development`).

/** Tamanho máximo da pergunta, em caracteres. */
export const MAX_QUESTION_CHARS = 2000

const positiveInt = (name: string, fallback: number) => {
  const n = Number(process.env[name]?.trim())
  return Number.isInteger(n) && n > 0 ? n : fallback
}

/** Perguntas por usuário a cada 24 h. */
export const dailyLimit = () => positiveInt('TUTOR_DAILY_LIMIT', 40)

/** Tokens de material por passe de resumo. */
export const contextBudget = () => positiveInt('TUTOR_CONTEXT_BUDGET', 24000)

/**
 * Cosseno mínimo para um trecho ir ao prompt. **Calibrado na Fase 25** (método e números no
 * handoff). `TUTOR_MIN_SCORE` sobrescreve; o padrão é o valor calibrado para o `bge-m3`.
 */
export const DEFAULT_MIN_SCORE = 0.45
export const minScore = () => {
  const n = Number(process.env['TUTOR_MIN_SCORE']?.trim())
  return Number.isFinite(n) && n > 0 && n < 1 ? n : DEFAULT_MIN_SCORE
}
