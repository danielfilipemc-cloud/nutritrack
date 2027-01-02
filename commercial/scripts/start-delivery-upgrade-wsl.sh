#!/usr/bin/env bash
# Recreates the dedicated empty local stack for scripts/delivery-upgrade-local.ts. Installs nothing from AURA and never touches another stack.
set -euo pipefail
umask 077
grep -qx AURA-Dev /etc/aura-development-runtime || { printf '%s\n' 'Dedicated AURA-Dev runtime marker required' >&2; exit 1; }
host_storage=$(cat /etc/aura-development-storage)
[[ "$host_storage" =~ ^/mnt/[a-z]$ ]] || { printf '%s\n' 'Verified Windows backing volume marker required' >&2; exit 1; }
test "$(df -Pk -- "$host_storage" | awk 'NR==2 {print $4}')" -ge 10485760 || { printf '%s\n' 'At least 10 GiB free is required' >&2; exit 1; }
export PATH=/opt/aura/node-v22.23.3-linux-x64/bin:$PATH
test "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" = unix:///var/run/docker.sock
network=aura-foundations-loopback-upgrade
if test -z "$(docker network ls --filter "name=^$network$" --format '{{.Name}}')"; then
 docker network create --label com.aura.synthetic=true -o com.docker.network.bridge.host_binding_ipv4=127.0.0.1 "$network" >/dev/null
fi
test "$(docker network inspect --format '{{ index .Options "com.docker.network.bridge.host_binding_ipv4" }}' "$network")" = 127.0.0.1
root=$(cd -- "$(dirname -- "$0")/.." && pwd);runtime="$root/.aura-integration/local-runtime/upgrade"
mkdir -p "$runtime/supabase/migrations"
test -z "$(find "$runtime/supabase/migrations" -maxdepth 1 -type f -print -quit)"
sed -e 's/aura-foundations-local/aura-delivery-upgrade-local/g' -e 's/573/643/g' "$root/supabase/local-validation/config.toml" > "$runtime/supabase/config.toml"
cli() { npm exec --cache /var/cache/aura-npm --yes --package=supabase@2.120.0 -- supabase --workdir "$runtime" "$@"; }
# Only this disposable copy is recreated: its project id is fixed above and exists for nothing else.
cli stop --no-backup --project-id aura-delivery-upgrade-local >/dev/null 2>&1 || true
cli --network-id "$network" start --exclude studio,postgres-meta,realtime,storage-api,imgproxy,edge-runtime,logflare,vector,supavisor > "$runtime/start.private.log" 2>&1
cli status --output json > "$runtime/status.private.json" 2> "$runtime/status.private.log"
printf '%s\n' 'Local upgrade runtime started. No AURA migrations applied by this script.'
