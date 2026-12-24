FROM node:20-alpine
WORKDIR /app
ARG NPM_REGISTRY=https://registry.npmmirror.com
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate && npm config set registry ${NPM_REGISTRY}
COPY shared /shared
COPY agent-runtime/package.json agent-runtime/pnpm-lock.yaml ./
RUN pnpm config set registry ${NPM_REGISTRY} && pnpm install --no-frozen-lockfile
COPY agent-runtime/tsconfig.json ./
COPY agent-runtime/src ./src
EXPOSE 18081
CMD ["pnpm", "start"]
