COMPOSE      = docker compose
# Development: docker-compose.yaml + docker-compose.override.yaml (loaded automatically)
COMPOSE_DEV  = $(COMPOSE)
# Production: the override file is NOT loaded when -f is given explicitly
COMPOSE_PROD = $(COMPOSE) -f docker-compose.yaml -f docker-compose.prod.yaml
# Compose prefixes volumes with the project name, which defaults to the folder name
PROJECT      = $(shell basename "$(CURDIR)" | tr '[:upper:]' '[:lower:]')
# Containers are always recreated: after a reboot, Docker Desktop can restart
# them with empty bind mounts (frontend without package.json, WAF without its
# config), and only a new container mounts the folders again. Data lives in
# volumes, so nothing is lost.
UP_FLAGS     = up -d --build --force-recreate --remove-orphans

all: dev

install: install-backend install-frontend

install-frontend:
	cd frontend && npm ci

install-backend:
	cd backend && npm ci

# --- Development: source code is bind-mounted, backend and frontend hot reload ---

# Builds and starts everything, then follows the logs (Ctrl+C stops the logs, not the app).
# Also the command to run after rebooting the machine.
dev:
	$(COMPOSE_DEV) $(UP_FLAGS)
	$(COMPOSE_DEV) logs -f

# Same as dev, but gives the terminal back
dev-d:
	$(COMPOSE_DEV) $(UP_FLAGS)

# node_modules live in named volumes, which keep their old content after a
# dependency change. This recreates them from the freshly built images.
dev-fresh:
	$(COMPOSE_DEV) down
	docker volume rm -f $(PROJECT)_backend_modules $(PROJECT)_frontend_modules
	$(COMPOSE_DEV) $(UP_FLAGS)

# --- Production: compiled backend, static frontend served by nginx ---

prod:
	$(COMPOSE_PROD) $(UP_FLAGS)

prod-logs:
	$(COMPOSE_PROD) logs -f

# --- Common ---

down:
	$(COMPOSE_DEV) down --remove-orphans

logs:
	$(COMPOSE_DEV) logs -f

backend-restart:
	$(COMPOSE_DEV) restart backend

# Removes this project's containers, images and volumes (including the database data)
clean:
	$(COMPOSE_DEV) down -v --rmi all --remove-orphans
	$(COMPOSE_PROD) down -v --rmi all --remove-orphans

fclean: clean

re: fclean all

# --- Prisma (development) ---
# Database migrations are applied automatically on every backend start
# (docker-entrypoint.sh runs `prisma migrate deploy`).

# Creates a new migration after editing schema.prisma
migrate:
	$(COMPOSE_DEV) exec backend npx prisma migrate dev

# Regenerates the Prisma client after editing schema.prisma
generate:
	$(COMPOSE_DEV) exec backend npx prisma generate

# Visual database editor on http://localhost:5555
studio:
	$(COMPOSE_DEV) exec backend npx prisma studio --port 5555 --browser none

.PHONY: all install install-frontend install-backend dev dev-d dev-fresh \
	prod prod-logs down logs backend-restart clean fclean re migrate generate studio
