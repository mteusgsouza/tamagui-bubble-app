import { Link, useParams, useRouter, createRoute } from 'one'
import { memo } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { isWeb, ScrollView, SizableText, Spinner, XStack, YStack } from 'tamagui'

import { useCourse } from '~/data/client/hooks'
import { TutorPanel } from '~/features/tutor/TutorPanel'
import { Button } from '~/interface/buttons/Button'
import { Pressable } from '~/interface/buttons/Pressable'
import { CaretLeftIcon } from '~/interface/icons/phosphor/CaretLeftIcon'

import type { Course } from '~/features/courses/types'

const route = createRoute<'/(app)/home/(tabs)/courses/[courseSlug]/tutor'>()

/**
 * O tutor do curso. Quem pode abrir é decidido no servidor (`course.tutor`, de
 * `tutorAccess`); esta tela só traduz o motivo em texto e em caminho. O servidor
 * revalida a cada pergunta — o estado aqui é só para não oferecer o que daria 403.
 */
export const TutorPage = memo(() => {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { courseSlug, lessonId, tab } = useParams<{
    courseSlug?: string
    lessonId?: string
    tab?: string
  }>()
  const { data, isPending } = useCourse(courseSlug || '')
  const course = data?.course as Course | undefined

  const content = (
    <YStack bg="$background" flex={1} width="100%" maxW={720} mx="auto" px="$4">
      <XStack items="center" gap="$3" py="$3">
        <Pressable onPress={() => router.back()} role="button" aria-label="Voltar">
          <CaretLeftIcon size={24} />
        </Pressable>
        <YStack flex={1}>
          <SizableText size="$5" fontWeight="700">
            Tutor do curso
          </SizableText>
          {course ? (
            <SizableText size="$2" color="$color10" numberOfLines={1}>
              {course.title}
            </SizableText>
          ) : null}
        </YStack>
      </XStack>

      {isPending ? (
        <YStack flex={1} items="center" justify="center" py="$10">
          <Spinner size="small" color="$accent9" />
        </YStack>
      ) : !course ? (
        <Notice title="Curso indisponível" text="Ele pode ter sido removido." />
      ) : !course.tutor?.enabled ? (
        <Notice
          title="Tutor indisponível"
          text="Este curso não tem tutor no momento."
          back={`/home/courses/${course.slug}`}
        />
      ) : !course.tutor.allowed ? (
        <Locked course={course} />
      ) : (
        <TutorPanel
          course={course}
          lessonId={lessonId || null}
          initialMode={tab === 'summary' ? 'summary' : 'ask'}
        />
      )}
    </YStack>
  )

  if (isWeb) {
    return (
      <YStack bg="$background" flex={1} {...({ minHeight: '100vh' } as any)}>
        {content}
      </YStack>
    )
  }

  return (
    <ScrollView flex={1} bg="$background" pt={insets.top}>
      {content}
      <YStack height={insets.bottom + 40} />
    </ScrollView>
  )
})

const Notice = ({ title, text, back }: { title: string; text: string; back?: string }) => (
  <YStack flex={1} gap="$2" items="center" justify="center" py="$10" data-testid="tutor-notice">
    <SizableText size="$6" fontWeight="700">
      {title}
    </SizableText>
    <SizableText size="$4" color="$color10" text="center">
      {text}
    </SizableText>
    {back ? (
      <Link href={back as any}>
        <SizableText size="$3" fontWeight="600" color="$accent11">
          Voltar ao curso
        </SizableText>
      </Link>
    ) : null}
  </YStack>
)

/** O estado bloqueado é argumento de venda: diz o que o tutor faz e o caminho para ter. */
const Locked = ({ course }: { course: Course }) => {
  const reason = course.tutor?.lockReason
  const planName = course.tutor?.plan?.name

  if (reason === 'needs-tutor-plan') {
    return (
      <YStack gap="$3" py="$6" items="center" data-testid="tutor-locked">
        <SizableText size="$7" fontWeight="700" text="center">
          Converse com o tutor deste curso
        </SizableText>
        <SizableText size="$4" color="$color11" text="center" lineHeight={24}>
          Tire dúvidas sobre as aulas e os documentos, peça resumos e encontre onde cada assunto
          aparece — com a fonte de cada resposta.
        </SizableText>
        <Link href="/assinar" style={{ width: '100%' }} asChild>
          <Button size="$4" variant="accent" width="100%" data-testid="tutor-cta-plan">
            <SizableText size="$4" fontWeight="600" color="$accentColor">
              {planName ? `Assinar o plano ${planName}` : 'Ver planos'}
            </SizableText>
          </Button>
        </Link>
        <SizableText size="$2" color="$color10" text="center">
          O tutor faz parte {planName ? `do plano ${planName}` : 'de um plano específico'}.
        </SizableText>
      </YStack>
    )
  }

  // matrícula, assinatura, plano do curso ou compra: a página do curso já sabe tratar cada um
  return (
    <YStack gap="$3" py="$6" items="center" data-testid="tutor-locked">
      <SizableText size="$6" fontWeight="700" text="center">
        {reason === 'needs-enrollment' ? 'Comece o curso primeiro' : 'Abra o curso para usar o tutor'}
      </SizableText>
      <SizableText size="$4" color="$color10" text="center">
        O tutor conversa com quem está dentro do curso.
      </SizableText>
      <Link href={`/home/courses/${course.slug}` as any} style={{ width: '100%' }} asChild>
        <Button size="$4" variant="accent" width="100%" data-testid="tutor-cta-course">
          <SizableText size="$4" fontWeight="600" color="$accentColor">
            Ir para o curso
          </SizableText>
        </Button>
      </Link>
    </YStack>
  )
}
