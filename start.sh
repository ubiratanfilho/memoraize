#!/bin/sh
set -eu
cd "$(dirname "$0")"

if [ ! -d .env.docker ]; then
    umask 077
    admin=$(openssl rand -hex 32)
    password=$(openssl rand -hex 32)
    secret=$(openssl rand -hex 48)
    invite=$(openssl rand -hex 32)
    digest=$(printf %s "$invite" | openssl dgst -sha256 -r)
    mkdir .env.docker
    printf 'POSTGRES_PASSWORD=%s\nMEMORAIZE_PASSWORD=%s\n' "$admin" "$password" > .env.docker/db
    printf 'DATABASE_URL=postgresql://memoraize:%s@db/memoraize\nAPP_SECRET=%s\nINVITE_DIGEST=%s\n' \
        "$password" "$secret" "${digest%% *}" > .env.docker/app
    printf '%s\n' "$invite" > .env.docker/invitation
fi

docker compose up --build --wait
echo 'Open http://127.0.0.1:8000 and use the code in .env.docker/invitation for first access.'
