#!/bin/sh
set -e

python manage.py migrate --noinput
python manage.py collectstatic --noinput

if [ "${SEED_DEMO:-true}" = "true" ]; then
  python manage.py seed_demo
fi

if [ "${DOWNLOAD_FACE_MODELS:-true}" = "true" ]; then
  python manage.py download_face_models || echo "Face models could not be downloaded. Manual lookup remains available."
fi

exec gunicorn memory_assistant.wsgi:application --bind 0.0.0.0:8000 --workers ${GUNICORN_WORKERS:-2} --timeout 120
