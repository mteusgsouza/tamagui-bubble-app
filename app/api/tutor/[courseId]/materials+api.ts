// GET /api/tutor/<courseId>/materials — os documentos que o aluno pode pedir para resumir.
//
// Mesmo acesso das outras rotas do tutor (`authorizeTutor`, a cada requisição).

import { fail } from '~/server/api/respond'
import { authorizeTutor } from '~/server/tutor/http'
import { listMaterials } from '~/server/tutor/materials'

import type { Endpoint } from 'one'

const ID_FROM_PATH = /\/api\/tutor\/([^/]+)\/materials\/?$/

export const GET: Endpoint = async (request) => {
  try {
    const ctx = await authorizeTutor(request, ID_FROM_PATH)
    if (!ctx.ok) return ctx.response
    return Response.json({ materials: await listMaterials(ctx.scope.scope) })
  } catch (error) {
    console.error('[tutor] materials falhou', error)
    return fail(500, 'tutor-failed', 'Não deu para listar os materiais.')
  }
}
