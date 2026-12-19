.PHONY: up down logs build reset test shell migrate seed models

up:
	docker compose up --build -d

build:
	docker compose build

down:
	docker compose down

logs:
	docker compose logs -f

reset:
	docker compose down -v
	docker compose up --build -d

test:
	docker compose exec backend python manage.py test

shell:
	docker compose exec backend python manage.py shell

migrate:
	docker compose exec backend python manage.py migrate

seed:
	docker compose exec backend python manage.py seed_demo

models:
	docker compose exec backend python manage.py download_face_models
