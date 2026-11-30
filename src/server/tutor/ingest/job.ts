// O job de ingestão do tutor (Fase 24): documento `pending` → chunks com embedding.
//
// 🔴 **EXCEÇÃO NOMEADA à invariante 5 / decisão 12** ("bytes de mídia não passam pelo
// servidor do app"). Extrair texto de um PDF exige os bytes, então ESTE job — e só ele —
// baixa o arquivo do R2 para dentro do processo. Teto de 30 MB (`MAX_UPLOAD_BYTES.document`)
// por causa dos 1 GB de RAM, e um documento por vez. Upload e leitura pelo aluno seguem
// como sempre: PUT direto e 302.
//
// "Exatamente um dono" mora no `UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED)
// RETURNING`: dois jobs em paralelo (o disparo logo após o upload e o cron) nunca pegam o
// mesmo documento. Documento preso em `processing` há mais de 15 min é retomado — foi o
// processo que morreu no meio.
//
// Nunca deixa chunk pela metade: apagar os antigos e inserir os novos é **uma transação**,
// e só roda se o documento ainda for o que foi reivindicado (`contentHash` igual, ainda em
// `processing`) — senão um salvamento da aula no meio do caminho seria sobrescrito por
// texto velho.

import { and, eq, sql } from 'drizzle-orm'

import { MAX_UPLOAD_BYTES } from '~/constants/media'
import { getDb } from '~/database'
import { tutorChunk } from '~/database/schema-private'
import { lesson, media, tutorDocument } from '~/database/schema-public'
import { embed as defaultEmbed, embedConfigured } from '~/server/ai/embeddings'
import { embedConfig } from '~/server/ai/config'
import { getSignedPlaybackUrl } from '~/server/storage/r2'

import { chunkPages } from './chunk'
import { extractDocument } from './extract'

import type { SourcePage } from './chunk'

/** Documento em `processing` há mais que isto é de um processo que morreu. */
export const STALE_PROCESSING_MINUTES = 15
/** Rede de segurança contra laço infinito: documentos por execução. */
const MAX_PER_RUN = 200
/** Chunks por `INSERT` (8 colunas cada; o teto do protocolo é 65 535 parâmetros). */
const INSERT_BATCH = 100

export type IngestResult =
  | { ok: true; processed: number; ready: number; failed: number; superseded: number }
  | { ok: false; reason: 'no-provider' }

export type IngestDeps = {
  embed: typeof defaultEmbed
  /** Bytes do objeto no R2, ou a mensagem de por que não deu. */
  download: (storageKey: string, declaredBytes: number) => Promise<Uint8Array | { error: string }>
}

const DEFAULT_DEPS: IngestDeps = { embed: defaultEmbed, download: downloadFromR2 }

async function downloadFromR2(storageKey: string, declaredBytes: number) {
  const limit = MAX_UPLOAD_BYTES.document
  if (declaredBytes > limit) return { error: 'O arquivo passa do limite de 30 MB.' }
  try {
    const res = await fetch(getSignedPlaybackUrl(storageKey, 300).url)
    if (!res.ok) return { error: `Não consegui ler o arquivo no armazenamento (${res.status}).` }
    // confere de novo: o tamanho declarado veio do cliente
    if (Number(res.headers.get('content-length') ?? 0) > limit) {
      return { error: 'O arquivo passa do limite de 30 MB.' }
    }
    const bytes = new Uint8Array(await res.arrayBuffer())
    return bytes.byteLength > limit ? { error: 'O arquivo passa do limite de 30 MB.' } : bytes
  } catch {
    return { error: 'Não consegui ler o arquivo no armazenamento.' }
  }
}

type Claimed = {
  id: string
  courseId: string
  lessonId: string | null
  sourceType: 'upload' | 'lesson-body'
  mediaId: string | null
  contentHash: string | null
}

/**
 * Reivindica **um** documento. `null` = nada para fazer.
 *
 * Só de curso com o tutor **ligado**: material anexado numa aula de curso sem tutor fica
 * `pending`, guardado, e entra quando o tutor for ligado (`setConfig` dispara o job). Indexar
 * antes gastaria embedding num tutor que ninguém usa.
 */
async function claimNext(): Promise<Claimed | null> {
  const db = getDb()
  const res = await db.execute(sql`
    UPDATE "tutorDocument"
    SET "status" = 'processing', "claimedAt" = now(), "error" = NULL
    WHERE "id" = (
      SELECT d."id" FROM "tutorDocument" d
      JOIN "course" c ON c."id" = d."courseId" AND c."tutorEnabled"
      WHERE d."status" = 'pending'
         OR (d."status" = 'processing'
             AND d."claimedAt" < now() - make_interval(mins => ${STALE_PROCESSING_MINUTES}))
      ORDER BY d."createdAt"
      LIMIT 1
      -- OF d: trava só o documento; travar o curso faria o outro job pular o curso inteiro
      FOR UPDATE OF d SKIP LOCKED
    )
    RETURNING "id", "courseId", "lessonId", "sourceType", "mediaId", "contentHash"
  `)
  return (res.rows[0] as Claimed | undefined) ?? null
}

type Outcome = 'ready' | 'failed' | 'superseded'

class IngestFailure extends Error {}

/** O texto a indexar, página a página. Lança `IngestFailure` com mensagem legível ao criador. */
async function loadPages(doc: Claimed, deps: IngestDeps): Promise<SourcePage[]> {
  const db = getDb()

  if (doc.sourceType === 'lesson-body') {
    const [row] = await db
      .select({ title: lesson.title, body: lesson.body })
      .from(lesson)
      .where(eq(lesson.id, doc.lessonId ?? ''))
      .limit(1)
    if (!row) throw new IngestFailure('A aula deste material não existe mais.')
    // corpo vazio = documento sem chunks (apaga os antigos); título sozinho não é material
    if (!row.body?.trim()) return []
    return [{ page: null, text: `${row.title}\n\n${row.body}` }]
  }

  const [file] = await db
    .select({ storageKey: media.storageKey, mime: media.mime, sizeBytes: media.sizeBytes })
    .from(media)
    .where(eq(media.id, doc.mediaId ?? ''))
    .limit(1)
  if (!file) throw new IngestFailure('O arquivo deste material foi apagado.')

  const bytes = await deps.download(file.storageKey, file.sizeBytes)
  if ('error' in bytes) throw new IngestFailure(bytes.error)

  const extracted = await extractDocument(bytes, file.mime)
  if (!extracted.ok) throw new IngestFailure(extracted.message)
  return extracted.pages
}

async function ingestOne(doc: Claimed, deps: IngestDeps): Promise<Outcome> {
  const db = getDb()
  try {
    const pages = await loadPages(doc, deps)
    const chunks = chunkPages(pages)

    let vectors: number[][] = []
    let model: string | null = null
    if (chunks.length > 0) {
      const embedded = await deps.embed(chunks.map((c) => c.content))
      if (!embedded.ok) {
        throw new IngestFailure(
          'O serviço de embeddings não respondeu — confira se o Ollama está no ar e reprocesse.',
        )
      }
      vectors = embedded.vectors
      model = embedded.model
    }

    return await db.transaction(async (tx) => {
      // ainda é o processamento que reivindiquei? (o texto não mudou, ninguém reprocessou)
      const [current] = await tx
        .select({ contentHash: tutorDocument.contentHash })
        .from(tutorDocument)
        .where(and(eq(tutorDocument.id, doc.id), eq(tutorDocument.status, 'processing')))
        .for('update')
      if (!current || current.contentHash !== doc.contentHash) return 'superseded' as const

      await tx.delete(tutorChunk).where(eq(tutorChunk.documentId, doc.id))
      for (let from = 0; from < chunks.length; from += INSERT_BATCH) {
        await tx.insert(tutorChunk).values(
          chunks.slice(from, from + INSERT_BATCH).map((c, i) => ({
            courseId: doc.courseId,
            documentId: doc.id,
            ordinal: c.ordinal,
            page: c.page,
            heading: c.heading,
            content: c.content,
            tokenCount: c.tokenCount,
            embedding: vectors[from + i]!,
            embeddingModel: model!,
          })),
        )
      }
      await tx
        .update(tutorDocument)
        .set({
          status: 'ready',
          error: null,
          chunkCount: chunks.length,
          embeddingModel: model,
          processedAt: sql`now()`,
        })
        .where(eq(tutorDocument.id, doc.id))
      return 'ready' as const
    })
  } catch (error) {
    // IngestFailure tem frase pronta; o resto é inesperado (dimensão do modelo, banco...)
    const message =
      error instanceof IngestFailure
        ? error.message
        : `Falha ao indexar: ${error instanceof Error ? error.message : 'erro desconhecido'}`.slice(0, 300)
    if (!(error instanceof IngestFailure)) console.error('[tutor-ingest] falhou', doc.id, error)
    await db
      .update(tutorDocument)
      .set({ status: 'failed', error: message })
      .where(and(eq(tutorDocument.id, doc.id), eq(tutorDocument.status, 'processing')))
    return 'failed'
  }
}

/**
 * Troca de modelo de embeddings = reindex: documento `ready` com outro `embeddingModel` volta
 * a `pending`. Vetores de modelos diferentes não se comparam — buscar com um modelo em chunks
 * de outro devolve lixo sem erro nenhum.
 */
async function requeueStaleModel(model: string) {
  await getDb()
    .update(tutorDocument)
    .set({ status: 'pending' })
    .where(
      and(
        eq(tutorDocument.status, 'ready'),
        sql`${tutorDocument.chunkCount} > 0`,
        sql`${tutorDocument.embeddingModel} IS NOT NULL`,
        sql`${tutorDocument.embeddingModel} <> ${model}`,
      ),
    )
}

let running: Promise<IngestResult> | null = null
let rerun = false

async function drain(deps: IngestDeps): Promise<IngestResult> {
  const config = embedConfig()
  const totals = { processed: 0, ready: 0, failed: 0, superseded: 0 }
  if (config) await requeueStaleModel(config.model)

  do {
    rerun = false
    while (totals.processed < MAX_PER_RUN) {
      const doc = await claimNext()
      if (!doc) break
      const outcome = await ingestOne(doc, deps)
      totals.processed += 1
      totals[outcome] += 1
      console.info(`[tutor-ingest] ${doc.id} → ${outcome}`)
    }
    // alguém pediu o job enquanto este rodava: mais uma volta, senão o documento novo
    // esperaria o cron
  } while (rerun && totals.processed < MAX_PER_RUN)

  return { ok: true, ...totals }
}

/**
 * Processa os documentos pendentes, um por vez, e para quando não há mais.
 *
 * **Uma execução por processo:** chamadas concorrentes (o disparo do upload e o cron) pegam a
 * execução em curso e pedem uma volta extra, em vez de abrir um segundo laço — a máquina tem
 * 1 GB e embedding em paralelo não ajuda.
 *
 * Sem provedor de embeddings **não reivindica nada**, como o job de aviso: marcar
 * `processing` sem poder embutir deixaria o documento preso por 15 minutos à toa.
 */
export function runTutorIngestJob(deps: IngestDeps = DEFAULT_DEPS): Promise<IngestResult> {
  if (deps === DEFAULT_DEPS && !embedConfigured()) {
    return Promise.resolve({ ok: false, reason: 'no-provider' })
  }
  if (running) {
    rerun = true
    return running
  }
  running = drain(deps).finally(() => {
    running = null
  })
  return running
}

/** Disparo "e esquece": o `await` não vale a espera, e erro aqui nunca pode derrubar a rota. */
export function triggerTutorIngest() {
  void runTutorIngestJob().catch((error) => console.error('[tutor-ingest] disparo falhou', error))
}
