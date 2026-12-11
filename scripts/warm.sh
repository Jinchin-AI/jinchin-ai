#!/usr/bin/env bash
# Keep the Modal backend warm before and during a demo (Modal scales to zero; a cold start is ~20 s).
# Usage: scripts/warm.sh [minutes=90] [site=https://jinchin-ai.vercel.app]
# Hits /api/health every 4 minutes. Stop with Ctrl+C.
set -u
MINUTES="${1:-90}"
SITE="${2:-https://jinchin-ai.vercel.app}"
END=$(( $(date +%s) + MINUTES * 60 ))
while [ "$(date +%s)" -lt "$END" ]; do
  OUT=$(curl -s -o /dev/null -m 120 -w "%{http_code} %{time_total}s" "$SITE/api/health")
  echo "$(date +%H:%M:%S) health $OUT"
  sleep 240
done
