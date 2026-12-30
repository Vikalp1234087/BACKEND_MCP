# Backend MCP

A small MCP server that provides read-only user lookups through PostgreSQL and Redis.

## Requirements

- Node.js 20 or newer and pnpm (for running the app or tests on your machine)
- Docker with Docker Compose (for local PostgreSQL and Redis)

## Start PostgreSQL and Redis

From the project directory, start the services:

```sh
docker compose up -d --wait postgres redis
```

Wait for both services to become healthy before running the app or tests. The PostgreSQL health check verifies both that PostgreSQL accepts connections and that the `users` table has been initialized; this avoids the startup race during PostgreSQL's first-time initialization. Compose publishes PostgreSQL on `localhost:5433` and Redis on `localhost:6379`. On the first PostgreSQL start, the mounted initialization script creates `users` and adds a sample row. PostgreSQL data is kept in a named volume.

## Run the MCP server locally

Install dependencies:

```sh
pnpm install
```

Create a `.env` file in the project root:

```env
DATABASE_URL=postgresql://postgres:localdevpassword@localhost:5433/backend_mcp
REDIS_URL=redis://localhost:6379
POSTGRES_PASSWORD=localdevpassword
NODE_ENV=development
MCP_DEV_USER_ID=00000000-0000-4000-8000-000000000001
```

Start the server:

```sh
pnpm dev
```

The server uses MCP over standard input/output, so start it through an MCP client rather than as an HTTP service. Its tools are `postgres_get_user`, `postgres_list_users`, `postgres_find_user`, `redis_get_user_cache`, and `redis_get_user_cache_ttl`.

## Run the integration test

With PostgreSQL and Redis running, run:

```sh
pnpm test:integration
```

The test starts the MCP server as a child process, initializes the MCP stdio connection, and exercises all five tools against the real databases. It inserts a uniquely named PostgreSQL row and Redis cache entry, then removes them when the test finishes. It uses `DATABASE_URL` and `REDIS_URL` from `.env`, or the local defaults above.

To run the same end-to-end test entirely with Docker Compose (it will build the image and start PostgreSQL and Redis if needed), run:

```sh
docker compose --profile test run --build --rm integration-test
```

This test service connects to PostgreSQL and Redis over the Compose network and waits for both health checks before it runs. It is separate from the MCP server service below: this command runs the tests and exits with their result.

## Run the MCP server in Docker

The included Dockerfile builds the server image. With the Compose services running, launch the MCP process with its standard input/output attached:

```sh
docker compose --profile mcp run --rm -T app
```

This command is intended to be launched by an MCP client configured for stdio; it does not expose an HTTP port.

## Inspect the Docker MCP server

Install Node.js on the host and make sure Docker is running. From the project root, launch the MCP Inspector with the Compose command as its stdio server:

```sh
npx -y @modelcontextprotocol/inspector docker compose --profile mcp run --rm -T app
```

The Inspector opens its web UI (usually `http://localhost:6274`). It launches the container and connects to its standard input/output; `-T` disables Docker's pseudo-terminal so MCP messages stay clean. Compose starts PostgreSQL and Redis and waits for their health checks before starting the MCP server. Make sure `.env` has `POSTGRES_PASSWORD` set. In the Inspector, connect, open **Tools**, and use **List Tools** or call a tool. Stop the Inspector with Ctrl+C; the database and Redis containers may remain running, and can be stopped with `docker compose down`.

## CI pipeline

GitHub Actions runs on pushes, pull requests, and manual workflow dispatches. The workflow installs locked dependencies, typechecks the project, validates the Compose configuration, then builds and runs the Docker Compose integration test.

## Stop local services

```sh
docker compose down
```

This keeps the database volumes. To remove the local database and Redis data too, run `docker compose down -v` (this permanently deletes those local volumes).
