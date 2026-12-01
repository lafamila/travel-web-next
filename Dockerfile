# Next.js — standalone output 기준, HEALTHCHECK 포함.
# 주의: next.config 에 `output: 'standalone'` 필요. .env.build 는 빌드 시점 값 전달용 (원칙 7).
FROM node:24-alpine AS build
WORKDIR /app
ARG NEXT_PUBLIC_API_URL=/api
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
COPY package*.json ./
COPY vendor/ ./vendor/
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV TZ=Asia/Seoul
ENV PORT=3043
ENV HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
EXPOSE 3043
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3043/ || exit 1
CMD ["node", "server.js"]
