# Dev-only toolbox image for compose.dev.yaml: Node + pnpm. The repo is bind-mounted at /repo.
FROM node:26-alpine
RUN npm install --global pnpm@11.20.0
WORKDIR /repo
