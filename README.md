# travel-web-next

Standalone Next.js frontend for the Teddy travel map service.

## 실행 (local)

```bash
npm install
npm run dev   # http://localhost:3043
```

필요 env: `.env.example` 을 `.env` 로 복사 후 값 채우기.

## 빌드 / 테스트

```bash
npm run build
npm run lint
```

## 배포

```bash
docker build -t travel-web-next .
docker run --env-file .env -p 3043:3043 travel-web-next
```

- healthcheck: `GET /`
- migration/seed: 없음. 데이터와 auth session은 `travel-api-fastapi`가 소유한다.

자세한 결정사항·아키텍처는 [`CLAUDE.md`](./CLAUDE.md) 참조.
