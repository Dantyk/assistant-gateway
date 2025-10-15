#!/bin/bash

# Wrapper script pre Notes CLI viewer
cd /home/pi/assistant-gateway

if [ "$1" = "--help" ] || [ "$1" = "-h" ]; then
  node src/cli/show-all-notes.mjs --help
elif [ -n "$1" ]; then
  node src/cli/show-all-notes.mjs "$1"
else
  node src/cli/show-all-notes.mjs
fi