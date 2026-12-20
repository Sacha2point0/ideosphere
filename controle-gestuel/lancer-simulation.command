#!/bin/bash
# Double-cliquer pour lancer le contrôle gestuel Idéosphère.
cd "$(dirname "$0")"
~/.venvs/ideosphere-gestes/bin/python -u main.py --simulation "$@" 2>&1 | grep -v -E "^(INFO|W0000|I0000)|LiteRT|XNNPACK|accelerator|Flatbuffer"
echo
read -n 1 -s -r -p "Appuyez sur une touche pour fermer cette fenêtre."
