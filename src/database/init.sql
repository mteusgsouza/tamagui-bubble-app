-- initialize postgresql extensions
-- pgvector (tutor IA, Fase 23) vem na imagem pgvector/pgvector; aqui só habilitamos
-- we just need to ensure pg_trgm is available for fuzzy text matching
CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- só roda em volume NOVO; a migration 20261120000000_pgvector_extension cobre banco existente
CREATE EXTENSION IF NOT EXISTS vector;

-- create zero databases
