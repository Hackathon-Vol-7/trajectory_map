.PHONY: up down logs mobile test

up:
	docker compose up --build

mobile:
	docker compose --profile mobile up --build

down:
	docker compose --profile mobile down

logs:
	docker compose logs -f

test:
	docker compose run --rm api go test ./...

