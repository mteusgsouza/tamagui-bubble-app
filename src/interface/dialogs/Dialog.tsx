import { useState, useEffect, type ReactNode } from 'react'
import { AlertDialog, Button, XStack, YStack } from 'tamagui'

type DialogState = {
  type: 'error' | 'confirm' | null
  title: string
  description: string
  /** texto do botão que confirma ("Apagar aula"); o padrão é "Confirmar" */
  confirmLabel?: string
  /** ação sem volta: o botão de confirmar fica vermelho */
  destructive?: boolean
  resolve?: (value: boolean) => void
}

let globalShowDialog:
  | ((
      state: Omit<DialogState, 'resolve'> & { resolve?: (value: boolean) => void },
    ) => void)
  | null = null

export function DialogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DialogState>({
    type: null,
    title: '',
    description: '',
  })

  const showDialog = (
    newState: Omit<DialogState, 'resolve'> & { resolve?: (value: boolean) => void },
  ) => {
    setState({ ...newState, resolve: newState.resolve } as DialogState)
  }

  useEffect(() => {
    globalShowDialog = showDialog
    return () => {
      globalShowDialog = null
    }
  }, [])

  const handleClose = (confirmed: boolean) => {
    // `showError` não passa `resolve` — só `dialogConfirm` passa. Sair cedo quando ele
    // falta deixava o diálogo de erro sem nunca fechar: o estado nunca era limpo.
    const { resolve } = state
    setState({ type: null, title: '', description: '' })
    resolve?.(confirmed)
  }

  return (
    <>
      {children}
      <AlertDialog
        open={state.type !== null}
        onOpenChange={(open) => {
          // only handle dismissal (backdrop tap / swipe), not button presses
          if (!open && state.type !== null) {
            handleClose(false)
          }
        }}
      >
        <AlertDialog.Portal>
          <AlertDialog.Overlay
            key="overlay"
            opacity={0.5}
            enterStyle={{ opacity: 0 }}
            exitStyle={{ opacity: 0 }}
          />
          <AlertDialog.Content
            bordered
            elevate
            key="content"
            enterStyle={{ x: 0, y: -20, opacity: 0, scale: 0.9 }}
            exitStyle={{ x: 0, y: 10, opacity: 0, scale: 0.95 }}
            x={0}
            scale={1}
            opacity={1}
            y={0}
            width="90%"
            maxW={400}
          >
            <YStack gap="$4">
              <AlertDialog.Title size="$6">{state.title}</AlertDialog.Title>
              <AlertDialog.Description size="$3" color="$color11">
                {state.description}
              </AlertDialog.Description>

              <XStack gap="$3" justify="flex-end">
                {state.type === 'confirm' ? (
                  <>
                    <Button onPress={() => handleClose(false)} data-testid="dialog-cancel">
                      Cancelar
                    </Button>
                    <Button
                      theme={state.destructive ? 'red' : 'blue'}
                      onPress={() => handleClose(true)}
                      data-testid="dialog-confirm"
                    >
                      {state.confirmLabel ?? 'Confirmar'}
                    </Button>
                  </>
                ) : (
                  <Button theme="blue" onPress={() => handleClose(false)}>
                    OK
                  </Button>
                )}
              </XStack>
            </YStack>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog>
    </>
  )
}

export const showError = (error: unknown, title = 'Erro') => {
  let description = 'Aconteceu um erro inesperado.'

  if (error instanceof Error) {
    description = error.message
  } else if (typeof error === 'string') {
    description = error
  } else if (error && typeof error === 'object' && 'message' in error) {
    description = String(error.message)
  }

  if (globalShowDialog) {
    globalShowDialog({ type: 'error', title, description })
  } else {
    console.error(`${title}: ${description}`)
  }
}

export const dialogConfirm = async (props: {
  title?: string
  description?: string
  confirmLabel?: string
  destructive?: boolean
}): Promise<boolean> => {
  const { title = 'Confirmar', description = 'Tem certeza?', confirmLabel, destructive } = props

  // sem o provider, recusar é o lado seguro: nada destrutivo roda sem a pessoa ver a pergunta
  if (!globalShowDialog) {
    console.warn('DialogProvider não montado: confirmação recusada')
    return false
  }

  return new Promise<boolean>((resolve) => {
    globalShowDialog!({
      type: 'confirm',
      title,
      description,
      confirmLabel,
      destructive,
      resolve,
    })
  })
}
