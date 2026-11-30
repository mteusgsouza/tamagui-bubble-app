// GET  /api/admin/tutor/<courseId> — config do tutor e lista de materiais
// POST /api/admin/tutor/<courseId> — ligar/desligar, esconder, reprocessar, apagar, descartar
//
// Material novo **não** entra por aqui: nasce no editor da aula e só vira documento no salvar
// dela (`updateLesson` → `syncLessonMaterials`).
//
// `requireContentAdmin` (admin ou dono) é conferido em cada função de `documents.ts`, com a
// role relida do Postgres por `loadViewer` — nunca da claim do JWT.

import { getAuthDataFromRequest } from '@take-out/better-auth-utils/server'

import { authServer } from '~/features/auth/server/authServer'
import { loadViewer } from '~/server/access/viewer'
import { fail, FAIL, pathParam, readJson } from '~/server/api/respond'
import { triggerTutorIngest } from '~/server/tutor/ingest/job'
import {
  deleteDocument,
  discardUnsavedUpload,
  loadTutorAdmin,
  reprocessDocument,
  setDocumentPublished,
  setTutorConfig,
} from '~/server/tutor/documents'

import type { Endpoint } from 'one'

const ID_FROM_PATH = /\/api\/admin\/tutor\/([^/]+)\/?$/

type Body = Record<string, unknown>
const str = (value: unknown) => (typeof value === 'string' ? value : '')
const orNull = (value: unknown) => (typeof value === 'string' && value ? value : null)

export const GET: Endpoint = async (request) => {
  const auth = await getAuthDataFromRequest(authServer, request)
  if (!auth?.id) return FAIL.unauthenticated()

  const courseId = pathParam(request, ID_FROM_PATH)
  if (!courseId) return fail(400, 'invalid-id', 'Curso inválido.')

  try {
    const viewer = await loadViewer(auth)
    const tutor = await loadTutorAdmin(viewer, courseId)
    if (tutor === 'forbidden') return FAIL.forbidden('Só o criador administra o tutor.')
    if (!tutor) return FAIL.notFound('Curso não encontrado.')
    return Response.json({ tutor })
  } catch (error) {
    console.error('[admin/tutor] listagem falhou', error)
    return fail(500, 'admin-tutor-failed', 'Não deu para carregar o tutor.')
  }
}

export const POST: Endpoint = async (request) => {
  const auth = await getAuthDataFromRequest(authServer, request)
  if (!auth?.id) return FAIL.unauthenticated()

  const courseId = pathParam(request, ID_FROM_PATH)
  if (!courseId) return fail(400, 'invalid-id', 'Curso inválido.')

  const p = await readJson<Body>(request)
  if (!p) return FAIL.invalidJson()

  try {
    const viewer = await loadViewer(auth)

    switch (p.action) {
      case 'setConfig': {
        const result = await setTutorConfig(viewer, {
          courseId,
          enabled: p.enabled === true,
          planId: orNull(p.planId),
        })
        if (!result.ok) return fail(result.status, result.code, result.message)
        // ligar cria os documentos das aulas: já manda indexar
        if (p.enabled === true) triggerTutorIngest()
        return Response.json({ ok: true })
      }

      // arquivo enviado no editor da aula e tirado antes de salvar: sai do R2 na hora
      case 'discardUpload': {
        const result = await discardUnsavedUpload(viewer, { mediaId: str(p.mediaId) })
        return result.ok
          ? Response.json({ ok: true })
          : fail(result.status, result.code, result.message)
      }

      case 'setPublished': {
        const result = await setDocumentPublished(viewer, {
          courseId,
          documentId: str(p.documentId),
          published: p.published === true,
        })
        return result.ok
          ? Response.json({ ok: true })
          : fail(result.status, result.code, result.message)
      }

      case 'reprocess': {
        const result = await reprocessDocument(viewer, {
          courseId,
          documentId: str(p.documentId),
        })
        if (!result.ok) return fail(result.status, result.code, result.message)
        triggerTutorIngest()
        return Response.json({ ok: true })
      }

      case 'deleteDocument': {
        const result = await deleteDocument(viewer, {
          courseId,
          documentId: str(p.documentId),
        })
        return result.ok
          ? Response.json({ ok: true })
          : fail(result.status, result.code, result.message)
      }

      default:
        return FAIL.unknownAction()
    }
  } catch (error) {
    console.error('[admin/tutor] ação falhou', error)
    return fail(500, 'admin-tutor-failed', 'Não deu para concluir.')
  }
}
