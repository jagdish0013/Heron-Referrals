FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json ./
RUN npm install

COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY .sequelizerc ./
COPY src/config/sequelize.cjs ./src/config/sequelize.cjs
COPY src/database/migrations ./src/database/migrations
COPY src/database/seeders ./src/database/seeders

USER node

EXPOSE 4000

CMD ["node", "dist/server.js"]
