import type { PoolClient } from 'pg'

// Habilita o pgvector (Fase 23, tutor IA).
//
// 🔴 **Precisa vir ANTES da migration que cria `tutorChunk`** (coluna `vector(1024)`): o
// runner ordena pelo nome, e este timestamp é anterior ao da gerada pelo drizzle-kit. O
// `drizzle-kit generate` não emite `CREATE EXTENSION`, e o `init.sql` só roda em volume
// novo — então a extensão tem que nascer aqui para valer também em banco que já existe.
//
// Em produção exige a imagem do Postgres com pgvector compilado (`deploy/aws/postgres/`);
// com a imagem antiga o erro é `extension "vector" is not available`.
const sql = `CREATE EXTENSION IF NOT EXISTS vector;`

export async function up(client: PoolClient) {
  await client.query(sql)
}
