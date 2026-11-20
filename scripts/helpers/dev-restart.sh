#!/bin/bash
# Reinicia o dev server na WSL (ver CLAUDE.md). Uso, do Git Bash:
#   MSYS_NO_PATHCONV=1 wsl.exe -d Ubuntu-22.04 -- bash /mnt/f/apps/bubble-app/mobile-bubble-app/scripts/helpers/dev-restart.sh [1]
# O argumento `1` liga DB_LOG (cada statement do Drizzle vai para a saída).
# Roda `exec bun dev` em primeiro plano: chame em tarefa de background que fique viva.
pkill -f "Onejs:dev"
sleep 3
ss -ltn | grep -q ':8081 ' && { echo "8081 ainda ocupada"; exit 1; }
cd /mnt/f/apps/bubble-app/mobile-bubble-app || exit 1
if [ "$1" = "1" ]; then export DB_LOG=1; fi
exec /home/mateus/.bun/bin/bun dev
