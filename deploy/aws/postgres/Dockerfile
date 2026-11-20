# Postgres 17 (Alpine) + pgvector, para o tutor IA (Fase 23).
#
# 🔴 **Não troque para `pgvector/pgvector:pg17` (Debian).** Mudar de musl para glibc com o
# MESMO diretório de dados muda as collations do sistema e pode corromper os índices de
# texto que já existem. Aqui a base continua sendo `postgres:17-alpine`, e só o pgvector é
# acrescentado.
#
# Multi-stage: a toolchain (gcc, make, git) fica no primeiro estágio e não entra na imagem
# final — a máquina tem 1 GB e a imagem do banco não precisa carregar compilador.
#
# ⚠️ Versão do pgvector fixada de propósito. Subir é decisão consciente: o formato do
# índice pode mudar entre versões e `ALTER EXTENSION vector UPDATE` é um passo manual.

FROM postgres:17-alpine AS build
ARG PGVECTOR_VERSION=v0.8.0
RUN apk add --no-cache build-base git
RUN git clone --depth 1 --branch ${PGVECTOR_VERSION} https://github.com/pgvector/pgvector.git /pgvector \
  && cd /pgvector \
  # `with_llvm=no`: sem bitcode para JIT, que o Alpine do Postgres não traz o toolchain
  && make with_llvm=no \
  && make with_llvm=no install

FROM postgres:17-alpine
COPY --from=build /usr/local/lib/postgresql/vector.so /usr/local/lib/postgresql/
COPY --from=build /usr/local/share/postgresql/extension/vector* /usr/local/share/postgresql/extension/
