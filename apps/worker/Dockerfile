FROM node:22-bookworm-slim
WORKDIR /app
RUN npm install -g pnpm@10.34.5
COPY . .
RUN pnpm install --frozen-lockfile
USER node
CMD ["pnpm","worker"]
