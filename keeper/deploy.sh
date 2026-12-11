#!/usr/bin/env bash
# Sends the committed or staged keeper code to a server and restarts it. Usage: keeper/deploy.sh <ssh host>
# Never sends secrets: the server's ~/tug/repo/.env.local is set up once by hand.
set -euo pipefail
host=${1:?usage: keeper/deploy.sh <ssh host>}
cd "$(dirname "$0")/.."
git ls-files keeper | rsync -az --files-from=- ./ "$host:tug/repo/"
ssh "$host" 'set -e; export PATH=$HOME/tug/node/bin:$HOME/tug/tools/node_modules/.bin:$PATH; cd ~/tug/repo/keeper; npm ci --omit=dev --no-audit --no-fund --loglevel=error; pm2 startOrRestart ecosystem.config.cjs --update-env; pm2 save >/dev/null; pm2 ls'
