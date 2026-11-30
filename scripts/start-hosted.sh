#!/bin/sh
set -eu

if [ "${DESYR_HOSTED_DEMO:-0}" != "1" ]; then
  echo 'This starter is only for the labelled hosted demonstration.' >&2
  exit 1
fi

python manage.py migrate --noinput
python manage.py seed_admin_demo
# One worker keeps the demo rate-limit cache coherent and fits the free tier.
exec gunicorn desyr_backend.wsgi:application --bind "0.0.0.0:${PORT:-8000}" --workers 1 --threads 2 --timeout 120 --access-logfile -
