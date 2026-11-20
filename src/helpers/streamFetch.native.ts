// No nativo, o corpo só chega como stream pelo `fetch` do `expo/fetch`.
//
// ⚠️ Nunca foi exercido num aparelho (a Fase 26 foi entregue sem build nativo novo).

import { fetch as expoFetch } from 'expo/fetch'

import type { StreamFetch } from './streamFetch'

export const streamFetch = expoFetch as unknown as StreamFetch
