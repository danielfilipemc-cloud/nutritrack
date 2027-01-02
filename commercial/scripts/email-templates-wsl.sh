#!/usr/bin/env bash
# Disposable local Auth with the Portuguese emails. Separate from every other local runtime; holds no AURA schema or data.
set -euo pipefail
umask 077
action=${1:-}
case "$action" in start|stop) ;; *) printf '%s\n' 'Use start or stop' >&2; exit 1;; esac
grep -qx AURA-Dev /etc/aura-development-runtime || { printf '%s\n' 'Dedicated AURA-Dev runtime marker required' >&2; exit 1; }
export PATH=/opt/aura/node-v22.23.3-linux-x64/bin:$PATH
test "$(node -p process.versions.node)" = 22.23.3
test "${DOCKER_HOST:-unix:///var/run/docker.sock}" = unix:///var/run/docker.sock
test "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" = unix:///var/run/docker.sock
commercial_root=$(cd -- "$(dirname -- "$0")/.." && pwd)
runtime="$commercial_root/.aura-integration/local-runtime/emails"
network=aura-foundations-loopback-emails
mkdir -p "$runtime"
cli() { npm exec --cache /var/cache/aura-npm --yes --package=supabase@2.120.0 -- supabase --workdir "$runtime" "$@"; }
if test "$action" = stop; then
 # Only this project's containers and volumes are removed.
 cli stop --project-id aura-emails-local --no-backup > "$runtime/stop.private.log" 2>&1
 if test -n "$(docker network ls --filter "name=^$network$" --format '{{.Name}}')"; then docker network rm "$network" >/dev/null; fi
 rm -f "$runtime/status.private.json"
 printf '%s\n' 'Local emails runtime removed.'
 exit 0
fi
if test -n "$(docker ps -aq --filter name=_aura-emails-local)"; then printf '%s\n' 'Already present: stop it first, so the current templates are loaded' >&2; exit 1; fi
host_storage=$(cat /etc/aura-development-storage)
[[ "$host_storage" =~ ^/mnt/[a-z]$ ]]
available_kib=$(df -Pk -- "$host_storage" | awk 'NR==2 {print $4}')
test "$available_kib" -ge 10485760 || { printf '%s\n' 'At least 10 GiB free is required' >&2; exit 1; }
if test -z "$(docker network ls --filter "name=^$network$" --format '{{.Name}}')"; then
 docker network create --label com.aura.synthetic=true -o com.docker.network.bridge.host_binding_ipv4=127.0.0.1 "$network" >/dev/null
fi
test "$(docker network inspect --format '{{.Driver}} {{ index .Labels "com.aura.synthetic" }}' "$network")" = 'bridge true'
test "$(docker network inspect --format '{{ index .Options "com.docker.network.bridge.host_binding_ipv4" }}' "$network")" = 127.0.0.1
mkdir -p "$runtime/supabase/templates"
cp "$commercial_root/supabase/email-templates/config.toml" "$runtime/supabase/config.toml"
cp "$commercial_root/supabase/email-templates/confirmation.html" "$commercial_root/supabase/email-templates/recovery.html" "$runtime/supabase/templates/"
chmod 644 "$runtime"/supabase/templates/*.html
cli --network-id "$network" start --exclude studio,postgres-meta,realtime,storage-api,imgproxy,edge-runtime,logflare,vector,supavisor > "$runtime/start.private.log" 2>&1
cli status --output json > "$runtime/status.private.json" 2> "$runtime/status.private.log"
printf '%s\n' 'Local emails runtime started. Private startup output is ignored by Git.'
