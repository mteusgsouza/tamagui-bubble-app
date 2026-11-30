// POST /api/cron/tutor-ingest — indexa os materiais do tutor que ficaram pendentes (Fase 24).
//
// Rede de segurança: o caminho normal é o disparo logo depois do upload ou do salvamento da
// aula. Este cron pega o que o disparo perdeu (processo reiniciado no meio) e retoma
// documento preso em `processing` há mais de 15 minutos.
//
// Mesmo padrão de `announce-content`: `Authorization: Bearer $CRON_SECRET`; sem `CRON_SECRET`
// a rota fica fechada. ⚠️ É o quarto cron com este esqueleto copiado, e ninguém agenda cron em
// produção ainda — a pendência é a mesma de `expire-subscriptions`.

import { CRON_SECRET } from '~/server/env-server'
import { sweepOrphanMedia } from '~/server/media/purge'
import { runTutorIngestJob } from '~/server/tutor/ingest/job'

import type { Endpoint } from 'one'

const authorized = (request: Request) => {
  if (!CRON_SECRET) return false
  const header = request.headers.get('authorization') || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : header
  return token === CRON_SECRET
}

const run = async (request: Request) => {
  if (!authorized(request)) {
    return Response.json(
      {
        error: CRON_SECRET
          ? 'Token inválido.'
          : 'CRON_SECRET não está definido — a rota fica fechada até ter segredo.',
        code: 'unauthorized',
      },
      { status: 401 },
    )
  }

  try {
    // upload nunca salvo ou nunca terminado (qualquer tipo): sai do R2 depois de 24 h
    const orphansRemoved = await sweepOrphanMedia()
    if (orphansRemoved) console.info(`[cron] tutor-ingest: ${orphansRemoved} upload(s) órfão(s) apagado(s)`)

    const result = await runTutorIngestJob()
    if (result.ok) {
      console.info(
        `[cron] tutor-ingest: ${result.ready} pronto(s), ${result.failed} com falha, ${result.superseded} substituído(s)`,
      )
    }
    return Response.json(result)
  } catch (error) {
    console.error('[cron] tutor-ingest falhou', error)
    return Response.json({ ok: false, code: 'tutor-ingest-failed' }, { status: 500 })
  }
}

export const POST: Endpoint = run
export const GET: Endpoint = run
