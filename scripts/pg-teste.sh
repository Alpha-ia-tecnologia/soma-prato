#!/usr/bin/env bash
# Sobe o Postgres local de teste (porta 55432, dados em memória). Se já estiver de pé, não faz nada.
set -e
NOME=somaprato-pg-teste
if [ "$(docker ps -q -f name=^${NOME}$)" = "" ]; then
  docker run -d --rm --name "$NOME" -p 127.0.0.1:55432:5432 -e POSTGRES_PASSWORD=teste \
    --tmpfs /var/lib/postgresql postgres:18.7-alpine3.23 >/dev/null
fi
for i in $(seq 1 60); do
  if docker exec "$NOME" pg_isready -U postgres -h 127.0.0.1 >/dev/null 2>&1; then
    # o pg_isready responde durante a inicialização: confirma com uma consulta pela porta publicada
    if docker exec "$NOME" psql -U postgres -h 127.0.0.1 -tAc 'select 1' >/dev/null 2>&1; then
      echo "Postgres de teste pronto em 127.0.0.1:55432"
      exit 0
    fi
  fi
  sleep 1
done
echo "O Postgres de teste não ficou pronto a tempo." >&2
exit 1
