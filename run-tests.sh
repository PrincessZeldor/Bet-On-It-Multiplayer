#!/bin/sh
set -eu
python -m unittest discover -s tests -v
HOST=127.0.0.1 PORT=18731 python server/main.py &
pid=$!
trap 'kill "$pid"' EXIT
sleep 1
node tests/client.cjs http://127.0.0.1:18731/

node tests/studio-client.cjs
