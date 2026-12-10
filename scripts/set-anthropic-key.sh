#!/bin/zsh
# Anthropic API anahtarını Vercel üretim ortamına (gizli değişken) ve yerel .env.local'a yazar.
# Anahtar ekranda görünmez, komut geçmişine ve günlüklere düşmez.
set -euo pipefail
cd "${0:A:h}/.."

printf "Claude Console anahtarını yapıştırıp Enter'a basın (görünmez): "
read -rs KEY
echo
KEY="${KEY//[[:space:]]/}"
if [[ "$KEY" != sk-ant-* ]]; then
  echo "Bu bir Anthropic API anahtarına benzemiyor (sk-ant- ile başlamalı). Hiçbir şey değişmedi."
  exit 1
fi

# Yerel geliştirme
touch .env.local
if grep -q '^ANTHROPIC_API_KEY=' .env.local; then
  grep -v '^ANTHROPIC_API_KEY=' .env.local > .env.local.tmp && mv .env.local.tmp .env.local
fi
printf 'ANTHROPIC_API_KEY=%s\n' "$KEY" >> .env.local
echo "✓ .env.local güncellendi"

# Vercel üretim (Secret olarak; panelde değeri görünmez). Değer stdin ile gider.
printf '%s' "$KEY" | vercel env add ANTHROPIC_API_KEY production --sensitive --force >/dev/null
echo "✓ Vercel production: ANTHROPIC_API_KEY eklendi"
unset KEY
