# travel-web-next

`travel-api-fastapi`의 HttpOnly session을 사용하는 독립 Travel 지도 프론트엔드입니다. 내 장소와 개인 코스를 관리하고, 친구 관계가 성립된 사용자의 공개 장소를 보거나 방문 후기를 남길 수 있습니다.

## 주요 기능

- OIDC hosted login 시작, session 복원, logout
- `visitor` 사용 신청 및 승인 안내
- 장소 지도/목록/상세, 이미지 업로드, 공개·비공개 설정
- 개인 코스 export/import/조회/삭제
- 사용자 검색, 친구 요청, 수락·거절, 요청 현황, 친구 삭제
- 친구 공개 장소 표시 및 후기 작성
- 장소 소유자 또는 `superadmin`에게만 원본 수정·삭제 UI 제공
- `admin`/`superadmin`에게만 Google Maps 링크 해석 UI 제공

브라우저는 access token, refresh token, OIDC client secret 또는 auth service credential을 저장하지 않습니다. 모든 API 요청은 `credentials: "include"`로 travel API의 opaque session cookie를 사용합니다.

## Local development

요구사항: Node.js 24+

```bash
cp .env.example .env
npm install
npm run dev
```

- Web: `http://localhost:3043`
- 기본 API: `http://localhost:8010/api`
- OIDC callback은 web이 아니라 API의 `http://localhost:8010/api/session/oidc/callback`입니다.

검증 명령:

```bash
npm run lint
npx tsc --noEmit
npm run build
```

## Public environment contract

| 변수 | local | production | 설명 |
| --- | --- | --- | --- |
| `PORT` | `3043` | `3043` | Next server port |
| `TZ` | `Asia/Seoul` | `Asia/Seoul` | container timezone |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8010/api` | `/api` | browser가 호출할 travel API root |

MapLibre + OpenFreeMap을 사용하므로 브라우저 지도 API key는 필요하지 않습니다. `NEXT_PUBLIC_*` 값은 빌드 결과에 포함되는 공개 설정이며 secret을 넣으면 안 됩니다.

## API contract

Frontend가 사용하는 travel API 경로:

- Session: `/session/oidc/start`, `/session/me`, `/session/logout`, `/session/service-application`
- Places: `/places`, `/places/:id`, `/places/:id/reviews`, `/places/resolve-google-link`, `/uploads`
- Courses: `/courses`, `/courses/:id`, `/courses/export`, `/courses/import`
- Friends: `/friends/search`, `/friends`, `/friends/requests`, `/friends/requests/incoming`, `/friends/requests/outgoing`, `/friends/requests/:id/accept`, `/friends/requests/:id/reject`, `/friends/:accountId`

장소 목록 응답은 본인 장소와 친구의 공개 장소만 포함해야 하며, 코스 목록은 API에서 현재 계정 소유 데이터로 제한합니다.

## Docker deployment

`NEXT_PUBLIC_API_URL`은 public client 설정이라 image build 시점에 고정됩니다.

```bash
docker build \
  --build-arg NEXT_PUBLIC_API_URL=/api \
  -t travel-web-next .

docker run --rm \
  --name travel-web-next \
  -p 3043:3043 \
  -e PORT=3043 \
  -e TZ=Asia/Seoul \
  travel-web-next
```

- Production origin: `https://map.lafamila.xyz`
- Reverse proxy: same-origin `/api/*` → `travel-api-fastapi:8010/api/*`
- Healthcheck: `GET /`
- Database migration/seed: 없음 (`travel-api-fastapi` 소유)

Root compose는 infra 전용이므로 이 앱을 등록하지 않습니다.
