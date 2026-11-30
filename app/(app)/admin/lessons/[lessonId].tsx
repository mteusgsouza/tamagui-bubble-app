import { createRoute, useParams, useRouter } from 'one'
import { memo, useEffect, useRef, useState } from 'react'
import { SizableText, Spinner, useMedia, XStack, YStack } from 'tamagui'

import { adminCourses } from '~/data/client/api'
import { useAdminCourses, useAdminTutor } from '~/data/client/hooks'
import { ADMIN_MESSAGES } from '~/data/client/messages'
import { useInvalidateAfterAdminWrite } from '~/data/client/mutations'
import { AdminActionBar, AdminSection } from '~/features/admin/AdminShell'
import { OptionRow, TextField } from '~/features/admin/fields'
import {
  discardUnsavedMaterial,
  LessonMaterialsField,
  type LessonMaterialDraft,
} from '~/features/admin/LessonMaterialsField'
import { LessonMediaField } from '~/features/admin/LessonMediaField'
import { ApiError } from '~/helpers/apiFetch'
import { apiMessage } from '~/helpers/apiMessage'
import { Button } from '~/interface/buttons/Button'
import { showToast } from '~/interface/toast/helpers'

const route = createRoute<'/(app)/admin/lessons/[lessonId]'>()

const NO_MODULE = ''

/**
 * A aula: vídeo (ou áudio, ou foto), título e texto.
 *
 * Rota **plana** (`/admin/lessons/<id>`), não aninhada em `courses/[courseId]/`: o id da
 * aula é único no banco, e uma pasta `[courseId]/` ao lado do arquivo `[courseId].tsx`
 * daria ao roteador dois nós com o mesmo nome de parâmetro. O caminho de volta sai da
 * própria aula (`courseId`).
 *
 * A mídia grava na hora em que o upload termina — como no composer de post. O resto
 * (título, texto, módulo, publicada, grátis **e os materiais do tutor**) é rascunho local
 * até o "Salvar". Material enviado e não salvo é descartado do R2 ao sair da tela.
 */
export const AdminLessonEditPage = memo(() => {
  const router = useRouter()
  const { lessonId } = useParams<{ lessonId?: string }>()
  const invalidate = useInvalidateAfterAdminWrite()
  const wide = useMedia().md

  const coursesQuery = useAdminCourses()
  const courses = coursesQuery.data?.courses
  const course = courses?.find((item) => item.lessons.some((l) => l.id === lessonId))
  const lesson = course?.lessons.find((l) => l.id === lessonId)

  const [draft, setDraft] = useState({
    title: '',
    body: '',
    moduleId: NO_MODULE,
    published: false,
    freePreview: false,
  })
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)

  // materiais do tutor: o rascunho parte do que o servidor tem gravado para esta aula
  const tutorQuery = useAdminTutor(course?.id ?? '')
  const lessonDocs = (tutorQuery.data?.tutor.documents ?? []).filter(
    (d) => d.lessonId === lessonId && d.sourceType === 'upload',
  )
  const [materials, setMaterials] = useState<LessonMaterialDraft[] | null>(null)

  useEffect(() => {
    if (materials || !tutorQuery.data) return
    setMaterials(
      lessonDocs
        .filter((d) => d.mediaId)
        .map((d) => ({ mediaId: d.mediaId!, title: d.title, saved: true })),
    )
  }, [tutorQuery.data, materials])

  // sair da tela sem salvar: o que subiu e não foi salvo sai do R2 (a varredura de 24 h é a
  // rede de segurança para aba fechada, onde nada roda).
  //
  // 🔴 Corrida com o "Salvar": se a tela some com um salvamento em voo, o descarte espera esse
  // salvamento terminar e só leva o que continuou `saved: false`. Descartar na hora apagaria do
  // R2 (o purge apaga o objeto antes de conferir a linha) um arquivo que o servidor está
  // gravando como material. Por isso a lista vive também numa ref, que o `save` atualiza
  // **sem depender de re-render** (a tela já pode ter desmontado quando ele termina).
  const materialsRef = useRef<LessonMaterialDraft[] | null>(null)
  materialsRef.current = materials
  const courseIdRef = useRef('')
  courseIdRef.current = course?.id ?? ''
  const savingRef = useRef<Promise<unknown> | null>(null)
  useEffect(
    () => () => {
      const courseId = courseIdRef.current
      if (!courseId) return
      const inFlight = savingRef.current
      void (async () => {
        if (inFlight) await inFlight.catch(() => {})
        for (const m of materialsRef.current ?? []) {
          if (!m.saved) void discardUnsavedMaterial(courseId, m.mediaId)
        }
      })()
    },
    [],
  )

  useEffect(() => {
    if (loaded || !lesson) return
    setDraft({
      title: lesson.title,
      body: lesson.body ?? '',
      moduleId: lesson.moduleId ?? NO_MODULE,
      published: lesson.published,
      freePreview: lesson.freePreview,
    })
    setLoaded(true)
  }, [lesson, loaded])

  if (!lesson && coursesQuery.isPending) {
    return (
      <YStack py="$10" items="center">
        <Spinner size="small" color="$accent9" />
      </YStack>
    )
  }

  if (!lesson || !course) {
    return (
      <AdminSection title="Aula não encontrada">
        <SizableText size="$3" color="$color10">
          Ela pode ter sido removida, ou o id da URL está errado.
        </SizableText>
      </AdminSection>
    )
  }

  const back = () => router.push(`/admin/courses/${course.id}`)

  const setMedia = async (mediaId: string | null) => {
    await adminCourses({ action: 'updateLesson', lessonId: lesson.id, mediaId })
    invalidate()
  }

  const save = async () => {
    if (saving || !draft.title.trim()) return
    setSaving(true)
    try {
      const request = adminCourses({
        action: 'updateLesson',
        lessonId: lesson.id,
        title: draft.title.trim(),
        body: draft.body.trim() || null,
        moduleId: draft.moduleId || null,
        published: draft.published,
        freePreview: draft.freePreview,
        // a lista final; só vai quando já carregou, senão salvar apagaria os materiais
        ...(materials
          ? { materials: materials.map((m) => ({ mediaId: m.mediaId, title: m.title })) }
          : {}),
      })
      // o descarte do desmonte espera este salvamento (ver `savingRef`)
      savingRef.current = request
      await request
      if (materials) {
        const savedList = materials.map((m) => ({ ...m, saved: true }))
        materialsRef.current = savedList // vale mesmo se a tela já desmontou
        setMaterials(savedList)
      }
      invalidate()
      showToast('Aula salva', { type: 'success' })
    } catch (error) {
      if (materials && error instanceof ApiError && error.code === 'not-found') {
        // um material já salvo foi apagado na tela do curso: o servidor recusou o salvamento
        // inteiro. Relê os materiais do servidor (os novos, ainda não salvos, ficam) e avisa.
        const fresh = await tutorQuery.refetch()
        const serverDocs = (fresh.data?.tutor.documents ?? []).filter(
          (d) => d.lessonId === lesson.id && d.sourceType === 'upload' && d.mediaId,
        )
        if (fresh.data) {
          setMaterials([
            ...serverDocs.map((d) => ({ mediaId: d.mediaId!, title: d.title, saved: true })),
            ...materials.filter((m) => !m.saved),
          ])
        }
        showToast('Não deu para salvar', {
          type: 'error',
          message:
            'Um material foi apagado em outra tela. A lista foi atualizada: confira e salve de novo.',
        })
      } else {
        showToast('Não deu para salvar', {
          type: 'error',
          message: apiMessage(error, ADMIN_MESSAGES),
        })
      }
    } finally {
      savingRef.current = null
      setSaving(false)
    }
  }

  const actions = (
    <XStack gap="$2">
      <Button
        size="$3"
        variant="outlined"
        onPress={back}
        disabled={saving}
        data-testid="back-to-course"
      >
        Voltar ao curso
      </Button>
      <Button
        size="$3"
        variant="accent"
        onPress={save}
        disabled={saving || !draft.title.trim()}
        data-testid="save-lesson"
      >
        <SizableText size="$3" fontWeight="600" color="$accentColor">
          {saving ? 'Salvando…' : 'Salvar'}
        </SizableText>
      </Button>
    </XStack>
  )

  return (
    <>
      <AdminSection
        title="Editar aula"
        detail={`${course.title} · ${lesson.published ? 'Publicada' : 'Rascunho'}`}
        action={wide ? actions : null}
      >
        <YStack gap="$5" maxW={720}>
          {/* mídia primeiro: é o que define a aula */}
          <LessonMediaField
            label="Vídeo da aula"
            media={lesson.media}
            accept="any"
            emptyHint="vídeo, áudio ou foto — a duração sai do arquivo"
            onChange={setMedia}
          />

          <TextField
            label="Título"
            value={draft.title}
            onChange={(title) => setDraft((d) => ({ ...d, title }))}
            placeholder="O que esta aula ensina"
            testID="lesson-title"
            size="lg"
          />

          <TextField
            label="Texto"
            value={draft.body}
            onChange={(body) => setDraft((d) => ({ ...d, body }))}
            placeholder="Roteiro, resumo ou links da aula. Linha em branco separa parágrafos."
            multiline
            testID="lesson-body"
          />

          {materials && tutorQuery.data ? (
            <LessonMaterialsField
              courseId={course.id}
              items={materials}
              onChange={setMaterials}
              documents={lessonDocs}
              tutorEnabled={tutorQuery.data.tutor.enabled}
              disabled={saving}
              removedSavedCount={
                lessonDocs.filter((d) => !materials.some((m) => m.mediaId === d.mediaId)).length
              }
            />
          ) : null}

          <YStack
            gap="$4"
            p="$3"
            rounded="$6"
            borderWidth={1}
            borderColor="$borderColor"
            bg="$color1"
          >
            <SizableText size="$3" fontWeight="700">
              Publicação
            </SizableText>

            <OptionRow
              label="Módulo"
              hint="Mudar de módulo coloca a aula no fim do módulo novo."
              options={[
                ...course.modules.map((m) => ({ id: m.id, label: m.title })),
                { id: NO_MODULE, label: 'Sem módulo' },
              ]}
              value={draft.moduleId}
              onChange={(moduleId) => setDraft((d) => ({ ...d, moduleId }))}
            />

            <OptionRow
              label="Situação"
              options={[
                { id: 'rascunho', label: 'Rascunho' },
                { id: 'publicada', label: 'Publicada' },
              ]}
              value={draft.published ? 'publicada' : 'rascunho'}
              onChange={(value) =>
                setDraft((d) => ({ ...d, published: value === 'publicada' }))
              }
            />

            <OptionRow
              label="Aula grátis"
              hint="Abre mesmo para quem não assina — é a amostra do curso."
              options={[
                { id: 'nao', label: 'Só para quem tem acesso' },
                { id: 'sim', label: 'Grátis' },
              ]}
              value={draft.freePreview ? 'sim' : 'nao'}
              onChange={(value) => setDraft((d) => ({ ...d, freePreview: value === 'sim' }))}
            />
          </YStack>
        </YStack>
      </AdminSection>

      {!wide ? <AdminActionBar>{actions}</AdminActionBar> : null}
    </>
  )
})
