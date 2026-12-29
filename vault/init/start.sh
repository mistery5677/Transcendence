#!/bin/sh
# Vault container entrypoint: starts Vault in dev mode and seeds it.
# Dev mode keeps everything in memory, so the secrets have to be written again
# on every start (first run, a container restart, or a machine reboot).
set -e

# The image's own startup, in the background
docker-entrypoint.sh server -dev &
VAULT_PID=$!

# Forward docker stop to Vault so it shuts down cleanly
trap 'kill -TERM "$VAULT_PID" 2>/dev/null' TERM INT

until vault status > /dev/null 2>&1; do
  sleep 1
done

/bin/sh /vault-init/bootstrap.sh

wait "$VAULT_PID"
