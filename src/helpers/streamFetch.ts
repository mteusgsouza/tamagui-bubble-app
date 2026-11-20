// `fetch` que entrega o corpo como stream.
//
// Na web o `fetch` global já faz isso. No nativo o do React Native **não** expõe o corpo
// como stream — lá é o `expo/fetch` (ver `streamFetch.native.ts`, que o Metro/vxrn escolhe
// no lugar deste arquivo).

export type StreamFetch = (input: string, init?: RequestInit) => Promise<Response>

export const streamFetch: StreamFetch = (input, init) => fetch(input, init)
