FROM node:22-alpine

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.8.1 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY src ./src
COPY tests ./tests

ENV NODE_ENV=development

USER node

CMD ["node", "--import", "tsx", "src/index.ts"]
