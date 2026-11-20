import { useEffect, useState } from 'react'
import { SizableText, Spinner, XStack, YStack } from 'tamagui'

import { formatBytes, MAX_UPLOAD_BYTES } from '~/constants/media'
import { adminTutor } from '~/data/client/api'
import { useAdminTutor } from '~/data/client/hooks'
import { useInvalidateAfterAdminWrite } from '~/data/client/mutations'
import { ApiError } from '~/helpers/apiFetch'
import { useMediaUpload } from '~/features/media/useMediaUpload'
import { Button } from '~/interface/buttons/Button'

import { AdminEmpty, AdminSection } from './AdminShell'
import { OptionRow } from './fields'
import { pickFile } from './pickFile'

import type { TutorDocumentDTO } from '~/server/tutor/documents'

const STATUS_LABEL: Record<TutorDocumentDTO['status'], string> = {
  pending: 'Na fila',
  processing: 'Indexando…',
  ready: 'Pronto',
  failed: 'Falhou',
}

const STATUS_COLOR = {
  pending: '$color10',
  processing: '$orange10',
  ready: '$green10',
  failed: '$red10',
} as const satisfies Record<TutorDocumentDTO['status'], string>

/** "Apostila final.pdf" → "Apostila final": o título que o criador pode trocar depois. */
const titleFromName = (name?: string) => (name ? name.replace(/\.[^.]+$/, '') : 'Material')

/**
 * O tutor IA de um curso: liga/desliga, escolhe o plano que o abre e gerencia o material.
 *
 * O texto das aulas entra sozinho (o servidor cria um documento por aula quando o tutor é
 * ligado); aqui o criador sobe PDF, TXT ou MD, esconde o que o bot não deve usar e manda
 * reindexar. 🔴 **Ligar sem plano é recusado pelo servidor** — a mensagem dele é mostrada.
 */
export const CourseTutor = ({ courseId }: { courseId: string }) => {
  const { data, isPending } = useAdminTutor(courseId)
  const invalidate = useInvalidateAfterAdminWrite()
  const { upload, isUploading, progress, phase, error: uploadError, reset } = useMediaUpload()

  const tutor = data?.tutor
  const [enabled, setEnabled] = useState(false)
  const [planId, setPlanId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // o formulário parte do que o servidor tem; salvar e voltar traz o valor confirmado
  useEffect(() => {
    if (!tutor) return
    setEnabled(tutor.enabled)
    setPlanId(tutor.planId)
  }, [tutor?.enabled, tutor?.planId])

  const run = async (body: Record<string, unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await adminTutor(courseId, body)
      invalidate()
      return true
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não deu para salvar.')
      return false
    } finally {
      setBusy(false)
    }
  }

  const onUpload = async () => {
    setError(null)
    reset()
    const file = await pickFile('document')
    if (!file) return
    const mediaId = await upload({ blob: file.blob, mime: file.mime })
    if (mediaId) await run({ action: 'addDocument', mediaId, title: titleFromName(file.name) })
  }

  if (isPending) {
    return (
      <AdminSection title="Tutor IA">
        <Spinner size="small" color="$accent9" />
      </AdminSection>
    )
  }
  if (!tutor) return null

  const dirty = enabled !== tutor.enabled || planId !== tutor.planId
  const missingPlan = enabled && !planId
  const working = busy || isUploading
  const uploadStatus =
    phase === 'signing'
      ? 'Preparando…'
      : phase === 'finishing'
        ? 'Confirmando…'
        : isUploading
          ? `Enviando ${Math.round(progress * 100)}%`
          : null

  return (
    <AdminSection title="Tutor IA" detail={tutor.enabled ? 'Ligado' : 'Desligado'}>
      <YStack gap="$4" data-testid="course-tutor">
        <OptionRow
          label="Tutor neste curso"
          hint="O aluno matriculado, com o plano abaixo, conversa com um assistente que só conhece o material deste curso. Você sempre pode testar o seu."
          options={[
            { id: 'off', label: 'Desligado' },
            { id: 'on', label: 'Ligado' },
          ]}
          value={enabled ? 'on' : 'off'}
          onChange={(id) => setEnabled(id === 'on')}
        />

        {enabled ? (
          <OptionRow
            label="Plano que abre o tutor"
            hint="Matrícula no curso não basta: o aluno também precisa ter este plano ativo."
            options={tutor.plans.map((p) => ({ id: p.id, label: p.name }))}
            value={planId ?? ''}
            onChange={(id) => setPlanId(id || null)}
          />
        ) : null}

        {missingPlan ? (
          <SizableText size="$2" color="$orange10" data-testid="tutor-plan-missing">
            Escolha o plano que abre o tutor antes de salvar.
          </SizableText>
        ) : null}

        {dirty ? (
          <XStack>
            <Button
              size="$3"
              variant="accent"
              disabled={working || missingPlan}
              onPress={() => run({ action: 'setConfig', enabled, planId })}
              data-testid="tutor-save"
            >
              <SizableText size="$3" fontWeight="600" color="$accentColor">
                Salvar tutor
              </SizableText>
            </Button>
          </XStack>
        ) : null}

        <YStack gap="$2">
          <XStack gap="$3" items="center">
            <Button
              size="$3"
              variant="outlined"
              disabled={working}
              onPress={onUpload}
              data-testid="tutor-upload"
            >
              Enviar PDF, TXT ou MD
            </Button>
            <SizableText size="$2" color="$color10">
              {uploadStatus ?? `até ${formatBytes(MAX_UPLOAD_BYTES.document)}`}
            </SizableText>
          </XStack>
          <SizableText size="$1" color="$color10">
            PDF escaneado (só imagem) não funciona: o tutor precisa do texto.
          </SizableText>
        </YStack>

        {error || uploadError ? (
          <SizableText size="$2" color="$red10" data-testid="tutor-error">
            {error ?? uploadError?.message}
          </SizableText>
        ) : null}

        {tutor.documents.length === 0 ? (
          <AdminEmpty>
            {tutor.enabled
              ? 'Nenhum material ainda.'
              : 'Ligue o tutor para indexar o texto das aulas, ou envie um material.'}
          </AdminEmpty>
        ) : (
          <YStack gap="$3">
            {tutor.documents.map((doc) => (
              <YStack
                key={doc.id}
                gap="$1.5"
                opacity={doc.published ? 1 : 0.55}
                data-testid={`tutor-doc-${doc.id}`}
              >
                <XStack gap="$3" items="center">
                  <YStack flex={1}>
                    <SizableText size="$3" fontWeight="600">
                      {doc.title}
                    </SizableText>
                    <SizableText size="$1" color="$color10">
                      {doc.sourceType === 'upload' ? 'Arquivo' : 'Texto da aula'}
                      {doc.status === 'ready' ? ` · ${doc.chunkCount} trecho(s)` : ''}
                      {doc.published ? '' : ' · escondido do tutor'}
                    </SizableText>
                  </YStack>
                  <SizableText
                    size="$2"
                    fontWeight="600"
                    color={STATUS_COLOR[doc.status]}
                    data-testid={`tutor-doc-status-${doc.id}`}
                  >
                    {STATUS_LABEL[doc.status]}
                  </SizableText>
                </XStack>

                {doc.error ? (
                  <SizableText size="$2" color="$red10">
                    {doc.error}
                  </SizableText>
                ) : null}

                <XStack gap="$2">
                  <Button
                    size="$2"
                    variant="outlined"
                    disabled={working}
                    onPress={() =>
                      run({ action: 'setPublished', documentId: doc.id, published: !doc.published })
                    }
                  >
                    {doc.published ? 'Esconder' : 'Mostrar'}
                  </Button>
                  <Button
                    size="$2"
                    variant="outlined"
                    disabled={working || doc.status === 'processing'}
                    onPress={() => run({ action: 'reprocess', documentId: doc.id })}
                    data-testid={`tutor-doc-reprocess-${doc.id}`}
                  >
                    Reprocessar
                  </Button>
                  {doc.sourceType === 'upload' ? (
                    <Button
                      size="$2"
                      variant="outlined"
                      disabled={working}
                      onPress={() => run({ action: 'deleteDocument', documentId: doc.id })}
                    >
                      Apagar
                    </Button>
                  ) : null}
                </XStack>
              </YStack>
            ))}
          </YStack>
        )}
      </YStack>
    </AdminSection>
  )
}
