---
status: COMPLETED
summary: "beer-house의 travel UI를 독립 Next 앱으로 이관하고 travel-api session 기반 로그인·친구 공유 UX를 구현한다."
completed_at: 2026-07-20
completion_reason: "독립 Next 앱과 로그인·권한 신청·친구·공개 장소·후기 UX를 구현하고 Docker 실행까지 검증했다."
---

# TRAVEL WEB SPLIT — travel-web-next execution plan

Canonical orchestration plan:

`../.idea/completed/TRAVEL_WEB_SPLIT_PLAN.md`

## Repo Responsibility
`travel-web-next`는 독립 travel frontend를 소유한다. 기존 beer-house `/travel` UI를 가져오되, API 대상은 beer-house BFF가 아니라 `travel-api-fastapi` 직접 호출로 바꾼다. auth token/secret은 브라우저에 두지 않고 travel API의 HttpOnly session을 사용한다.

## Inputs / Dependencies
- 기존 UI 원본: `../ted-yee-beer-house-web-next/src/app/travel`
- 기존 travel API client/types/constants: `../ted-yee-beer-house-web-next/src/lib/{api,types,constants}.ts`
- 기존 travel map CSS: `../ted-yee-beer-house-web-next/src/app/globals.css`의 `.travel-*`
- API target: local `http://localhost:8010/api`, production `/api` 또는 `https://map.lafamila.xyz/api`
- Auth/session owner: `travel-api-fastapi`
- 권한: `visitor`, `user`, `admin`, `superadmin`

## Work Items
1. Next.js 16 + React 19 + Tailwind v4 앱 scaffold를 완성한다.
   - `package.json`, `package-lock.json`, `next.config.ts`, `tsconfig.json`, lint 설정, Tailwind v4 설정, `src/app/layout.tsx`, `src/app/page.tsx`, global CSS를 만든다.
   - dev/start script는 `3043` 포트를 사용한다.
   - Dockerfile이 standalone output과 맞는지 확인한다.
2. 기존 beer-house travel 화면을 이관한다.
   - `TravelPlanner`, `TravelMapBoard`를 새 repo의 route-local component로 옮긴다.
   - 필요한 UI component와 `cn` helper만 의도적으로 복사한다.
   - travel-only API/type/constant를 새 repo에 분리한다.
   - travel map style만 가져오고 beer-house/bar/game 스타일은 가져오지 않는다.
3. session-aware frontend auth를 구현한다.
   - `AuthContext` 또는 동등한 local auth state를 만든다.
   - `/login`에서 `POST /api/session/oidc/start`를 호출하고 auth hosted login으로 이동한다.
   - 앱 진입 시 `GET /api/session/me`로 현재 사용자/permission을 확인한다.
   - logout은 `POST /api/session/logout`을 호출한다.
   - 모든 protected API 호출은 `credentials: "include"`를 사용한다.
4. permission별 UX를 구현한다.
   - `visitor`는 travel 화면 대신 사용 신청 안내와 신청 버튼을 본다.
   - 사용 신청은 `POST /api/session/service-application`으로 보낸다.
   - `user`는 장소/코스 조회 및 작성 기능을 사용한다.
   - `admin`/`superadmin`만 Google Maps 링크 해석/크롤링 UI를 사용할 수 있다.
5. 장소 공개/비공개 UX를 구현한다.
   - 장소 등록/수정 폼에 visibility 선택을 추가한다.
   - 기본값은 `public`이다.
   - 친구 공개 장소 detail에서는 후기 작성은 가능하지만 장소 원본 수정 버튼은 숨긴다.
6. 친구 기능 UX를 구현한다.
   - 유저 검색 모달 또는 탭을 만든다.
   - 친구 요청 보내기, 받은 요청 수락/거절, 보낸 요청 상태, 친구 목록, 친구 삭제를 제공한다.
   - 친구 목록에서 공개 장소 보기로 자연스럽게 이동할 수 있게 한다.
7. 공유 장소와 개인 코스의 경계를 UI에 반영한다.
   - 장소 목록은 본인 장소 + 친구 공개 장소를 표현한다.
   - 코스 목록은 본인 코스만 표현한다.
   - 코스 생성 시 본인 장소와 친구 공개 장소를 참조할 수 있게 하되, 코스 자체는 본인 소유로 저장한다.
8. `.env.example`, README, CLAUDE.md를 구현 결과에 맞춰 갱신한다.

## Acceptance Criteria
- `npm run lint` passes.
- `npm run build` passes.
- `http://localhost:3043`에서 앱이 실행된다.
- 로그인하지 않은 사용자는 `/login` 또는 로그인 CTA로 이동한다.
- `visitor`는 사용 신청 UI를 보고 travel 기능을 사용할 수 없다.
- `user`는 장소/코스 CRUD를 사용할 수 있다.
- `admin`/`superadmin`만 Google Maps link crawling UI를 사용할 수 있다.
- 친구 요청/수락 후 친구의 공개 장소가 보이고 후기를 남길 수 있다.
- 친구 공개 장소에서 장소 수정/삭제 UI는 노출되지 않는다.
- 코스는 친구에게 공유되지 않는다.
- frontend bundle/env에 OIDC client secret, auth service credential, refresh token이 포함되지 않는다.

## Report Back To Orchestrator
- travel API endpoint contract 변경이 필요한 부분
- beer-house에서 제거해야 할 남은 travel-only shared component/style
- auth onboarding JSON과 실제 local env 값의 mismatch
- 사용자 결정 필요사항이 새로 발견되면 즉시 보고

## Decision Escalation
사용자가 결정해야 하는 주요 사안은 임의로 판단하지 않는다. 작업을 중단하고 현재 orchestrator 에게 전달해 결정받은 뒤 진행한다. orchestrator 에 보고할 수 없으면 workspace root `.idea/` 에 handoff 문서를 남긴다.
