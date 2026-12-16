#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
scratch=$(mktemp -d)
trap 'if [ -n "${srv:-}" ]; then kill "$srv" 2>/dev/null || :; fi; rm -f "$scratch/key.pem" "$scratch/cert.pem" "$scratch/origin"; rmdir "$scratch"' EXIT
openssl req -new -newkey rsa:2048 -nodes -x509 -days 1 -subj '/CN=localhost' \
  -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' -keyout "$scratch/key.pem" -out "$scratch/cert.pem" 2>/dev/null
export FIXTURE_KEY="$scratch/key.pem" NODE_EXTRA_CA_CERTS="$scratch/cert.pem"
node --dns-result-order=ipv4first fixture/serve.mjs >"$scratch/origin" &
srv=$!
for i in $(seq 1 80); do test -s "$scratch/origin" && break; sleep .2; done
node --dns-result-order=ipv4first fixture/walk.mjs "$(cat "$scratch/origin")"
python fixture/browser.py "$(cat "$scratch/origin")" "$1"
