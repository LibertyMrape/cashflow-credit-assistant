# Convenience targets (Git Bash / macOS / Linux). Windows users without make can run the commands directly.
PY ?= python
VENV := api/.venv
ifeq ($(OS),Windows_NT)
  BIN := $(VENV)/Scripts
else
  BIN := $(VENV)/bin
endif

.PHONY: setup api web test lint samples build docker screenshots

setup: ## Create the Python venv and install web dependencies
	$(PY) -m venv $(VENV)
	$(BIN)/python -m pip install -r api/requirements-dev.txt
	cd web && npm install

api: ## Run the API on :8100 with auto-reload
	cd api && .venv/$(notdir $(BIN))/python -m uvicorn app.main:app --reload --port 8100

web: ## Run the Next.js dev server on :3000
	cd web && npm run dev

test: ## Run the API test-suite
	cd api && .venv/$(notdir $(BIN))/python -m pytest

lint: ## Lint Python and TypeScript
	cd api && .venv/$(notdir $(BIN))/ruff check . && .venv/$(notdir $(BIN))/ruff format --check .
	cd web && npm run lint

samples: ## Regenerate the synthetic sample merchants
	$(BIN)/python api/scripts/generate_samples.py

build: ## Production build of the web app
	cd web && npm run build

docker: ## Build and run everything with Docker Compose
	docker compose up --build

screenshots: ## Capture README screenshots (API + web must be running)
	$(BIN)/python scripts/capture_screenshots.py --web http://localhost:3000
