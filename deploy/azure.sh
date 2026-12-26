#!/usr/bin/env bash
# Azure Cloud Shell (Bash). Run from the folder containing Twiggy-Genie-Azure.zip.
set -euo pipefail
ZIP=Twiggy-Genie-Azure.zip
test -s "$ZIP" || { echo "Upload $ZIP to this folder first."; exit 1; }
az account show --query '{Subscription:name,Account:user.name}' -o table
echo "Existing Linux plans with one worker"
az appservice plan list --query "[?reserved==\`true\` && sku.capacity==\`1\`].{Plan:name,ResourceGroup:resourceGroup,Region:location,Tier:sku.name,Apps:numberOfSites}" -o table
read -rp "Existing resource group: " RG
read -rp "Existing Linux plan name: " PLAN
[[ -n "$RG" && -n "$PLAN" ]] || exit 1
ID=$(az appservice plan show -g "$RG" -n "$PLAN" --query "id" -o tsv)
[[ $(az appservice plan show -g "$RG" -n "$PLAN" --query 'reserved' -o tsv | tr '[:upper:]' '[:lower:]') == true ]] || { echo "Linux required";exit 1; }
[[ $(az appservice plan show -g "$RG" -n "$PLAN" --query 'sku.capacity' -o tsv) == 1 ]] || { echo "Use a single worker for this SQLite demo.";exit 1; }
RUNTIME=$(az webapp list-runtimes --os linux -o json | jq -r '.[] | if type=="string" then . else .config end' | tr '|' ':' | grep -iE '^node:24(-?lts)?$' | head -1 || true)
[[ -n "$RUNTIME" ]] || { echo "Node 24 runtime unavailable. Check az webapp list-runtimes --os linux.";exit 1; }
APP="twiggy-genie-$(openssl rand -hex 5)"
echo "New site $APP on $ID. This shares resources and can affect other apps. Check your Azure quotas and charges first."
read -rp "Type CREATE to deploy a new site without changing the plan: " confirm
[[ "$confirm" == CREATE ]] || exit 1
az webapp create -g "$RG" -p "$ID" -n "$APP" --runtime "$RUNTIME" --startup-file 'node src/server.ts' --https-only true --basic-auth Disabled -o none
echo "Created $APP in $RG. If a later step fails, reuse this site."
az webapp config appsettings set -g "$RG" -n "$APP" --settings DB_PATH=/home/twiggy.sqlite SQLITE_JOURNAL=DELETE SCM_DO_BUILD_DURING_DEPLOYMENT=false -o none
az webapp deploy -g "$RG" -n "$APP" --src-path "$ZIP" --type zip --timeout 600000 -o none
URL="https://$(az webapp show -g "$RG" -n "$APP" --query defaultHostName -o tsv)"
echo "Site $URL"
curl -fsS --retry 8 --retry-delay 5 --retry-all-errors "$URL/health" | jq -e 'select(.ok==true and (.cities|length)==6)'
curl -fsS "$URL/" | grep -qi 'Twiggy Genie'
TOKEN=$(curl -fsS "$URL/api/eval/token" -H 'Content-Type: application/json' -d '{"diet":"veg","city":"Bengaluru","budget":500,"allergens":[]}' | jq -er .token)
curl -fsS "$URL/api/chat" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"text":"order dosa"}' | grep '"tool":"preview_order"'
echo "Health, web and MCP chat preview passed. Open $URL and select Try demo."
