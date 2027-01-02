.PHONY: dev build test lint docker migrate generate

dev:
	pnpm dev

build:
	pnpm build
	cd apps/server && blood build

test:
	pnpm test
	cd apps/server && blood test --engine vm

lint:
	pnpm lint
	cd apps/server && blood lint

generate:
	pnpm generate:api
	pnpm generate:client

docker:
	docker build -t slopstack .

migrate:
	cd apps/server && blood run -- migrate
