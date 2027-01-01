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
DATABASE_URL=postgresql://postgres:<your-local-password>@localhost:5433/backend_mcp
REDIS_URL=redis://localhost:6379
POSTGRES_PASSWORD=<the-same-local-password>
NODE_ENV=development
MCP_DEV_USER_ID=00000000-0000-4000-8000-000000000001
```

Replace the placeholder values with your own local-only settings. Keep `.env` private; it is excluded from Git and the Docker build context. Do not paste its contents or an Inspector authentication URL into the README or a public issue.

Start the server:

```sh
pnpm dev
```

The server uses MCP over standard input/output, so start it through an MCP client rather than as an HTTP service. Its tools include PostgreSQL lookup tools, `postgres_update_user` and `postgres_delete_user`, plus Redis cache lookup tools. PostgreSQL update/delete tools are disabled by default. To enable them for local development and tool-selection testing, set `MCP_ENABLE_WRITE_TOOLS=true` in `.env` and restart the MCP server. This opt-in works only with `NODE_ENV=development`; the delete tool also requires `confirm: true` and permanently deletes the specified user row. Do not enable write tools in a production environment.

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

The Inspector opens its web UI (usually `http://localhost:6274`). It launches the container and connects to its standard input/output; `-T` disables Docker's pseudo-terminal so MCP messages stay clean. Compose starts PostgreSQL and Redis and waits for their health checks before starting the MCP server. Make sure `.env` has `POSTGRES_PASSWORD` set. In the Inspector, connect, open **Tools**, and use **List Tools** or call a tool. Keep the terminal running while you use the Inspector; press Ctrl+C in that terminal when finished.

## CI pipeline

GitHub Actions runs on pushes, pull requests, and manual workflow dispatches. The workflow installs locked dependencies, typechecks the project, validates the Compose configuration, then builds and runs the Docker Compose integration test.

## Start, stop, and restart the project

Use this sequence for a normal Docker-based session. It preserves the PostgreSQL and Redis data between sessions.

Start PostgreSQL and Redis and wait until they are healthy:

```sh
docker compose up -d --wait postgres redis
```

Start the Inspector in a terminal and leave it running while connected:

```sh
npx -y @modelcontextprotocol/inspector docker compose --profile mcp run --rm -T app
```

When finished, press Ctrl+C in the Inspector terminal, then stop the Compose services:

```sh
docker compose down
```

To start the project again later, repeat the `docker compose up -d --wait postgres redis` command and launch the Inspector again. You do not need to rebuild the image for a normal restart.

### Troubleshoot ports and saved database credentials

If startup reports that a port is already in use, inspect the project and Inspector ports before stopping anything:

```sh
ss -ltnp '( sport = :5433 or sport = :6379 or sport = :6274 or sport = :6277 )'
docker compose ps
```

Stop only a process you recognize. For example, if you intentionally want to stop a system-installed Redis service on Linux, use `sudo systemctl stop redis-server`; start it again later with `sudo systemctl start redis-server`. Alternatively, choose unused `POSTGRES_PORT` and/or `REDIS_PORT` values in `.env`. Those change the host-side ports; containers still communicate with each other on their standard internal ports. If the Inspector's port is occupied, close the older Inspector with Ctrl+C before starting another one.

### How the database volumes work

Compose stores PostgreSQL data in the `postgres-data` named volume and Redis data in `redis-data`. Stopping containers with `docker compose down` removes the containers but keeps both volumes, so the databases retain their users, databases, tables, passwords, and data. PostgreSQL's `POSTGRES_USER`, `POSTGRES_DB`, and `POSTGRES_PASSWORD` variables and the SQL initialization script are applied when the PostgreSQL volume is first created. Changing those settings later does **not** rename or create roles/databases, change an existing role's password, or rerun the initialization script.

If PostgreSQL becomes unhealthy with an error such as `role "mcp_reader" does not exist`, the current `.env` settings do not match the roles and database already stored in the volume. This project's existing default database is the `postgres` role and `backend_mcp` database. To keep and reuse that data, set these values in `.env`:

```env
POSTGRES_USER=postgres
POSTGRES_DB=backend_mcp
```

Also set `DATABASE_URL` to use that same user and database, and set `POSTGRES_PASSWORD` to a local password you choose. Do not put the password in the README. Recreate only the PostgreSQL container so it picks up the environment, then update the existing PostgreSQL role password from the container environment. This SQL reads the password without printing it:

```sh
docker compose up -d --force-recreate postgres
docker compose exec -T postgres psql -U postgres -d postgres <<'SQL'
\getenv new_password POSTGRES_PASSWORD
ALTER ROLE postgres PASSWORD :'new_password';
SQL
docker compose up -d --wait postgres redis
```

If you intentionally want to discard all PostgreSQL and Redis data and start from scratch, remove the containers **and volumes**. This permanently deletes local database contents; after confirming that is what you want, run:

```sh
docker compose down -v
docker compose up -d --wait postgres redis
```

With the volumes gone, PostgreSQL initializes a new database using the current `.env` values and runs the SQL initialization script again. Do not use this reset to fix a password or role mismatch if you need to keep existing data.
