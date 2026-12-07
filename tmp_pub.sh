#!/bin/bash
cd /tmp/qr || exit 1
start=$1
count=$2
n=0
while read -r slug; do
  n=$((n+1))
  if [ "$n" -lt "$start" ]; then continue; fi
  if [ "$n" -ge $((start+count)) ]; then break; fi
  if ! cp "public/img/articles/$slug.jpg" /tmp/h.jpg 2>/dev/null; then echo "NOHERO $slug"; continue; fi
  if ! cp "public/img/articles/$slug-og.jpg" /tmp/o.jpg 2>/dev/null; then echo "NOOG $slug"; continue; fi
  out=$(python3 scripts/publish_article.py --md "/downloads/links40/$slug.md" --hero /tmp/h.jpg --og /tmp/o.jpg 2>&1)
  echo "=== $slug"
  echo "$out" | grep -E "^PAGE|^IN-BODY|^built|^verify|Error|Traceback" | head -4
done < /tmp/changed.txt
