# travel-web-next

Next.js frontend for the standalone travel map service. This repo owns the travel UI that is being split out of `ted-yee-beer-house-web-next`.

> 이 파일이 본 레포의 canonical 가이드입니다. `AGENTS.md` 는 Codex CLI 호환용 stub 입니다.

- **Lifecycle**: DEPLOY
- **Status**: draft
- **Port**: 3043
- **Auth**: via `travel-api-fastapi` session — serviceKey `travel`
- **Icon letter**: T

위 헤더 값은 루트 `.workspace-registry.yaml` 과 일치해야 한다 (`.scripts/check-workspace.sh` 가 검증).

## 워크스페이스 대원칙 (canonical)

이 레포는 `../CLAUDE.md` 의 **DEVELOPMENT PRINCIPLES** 섹션을 따른다. 핵심 재진술:

1. **인증** — `auth-api-nest` 와 통합된 `travel-api-fastapi` session API 를 사용한다. 브라우저는 access token/refresh token/client secret/service credential 을 직접 저장하지 않는다.
2. **기능 단위 커밋** — 한 기능이 계획-구현-검토를 통과하면 즉시 1개의 Conventional Commit. 여러 기능을 묶지 않는다.
3. **Agent co-author 제외** — `Co-authored-by` trailer 를 추가하지 않는다.
4. **계획 → 구현 → 검토** — 계획 단계에서 검토 통과 기준(어떤 테스트/명령이 통과해야 "done"인지)을 명시한다.
5. **Docker 빌드 가능** — 실제 운영 배포 대상이다. 독립 배포를 위한 Dockerfile/env/deploy 문서 유지가 필수이며, root compose 앱 등록은 기본값이 아니다.
6. **Cross-repo 영향 보고** — 다른 repo/공통 계약/env/deploy/문서에 영향이 있으면 orchestrator 에 보고하거나 `../.idea/TRAVEL_WEB_NEXT_CROSS_REPO_IMPACT_{YYYYMMDD}.md` handoff 를 남긴다.
7. **사용자 결정 에스컬레이션** — 주요 사안은 임의 결정하지 않고 중단 후 orchestrator/사용자에게 전달한다.

## Auth 결정표 (원칙 2)

| 항목 | 결정 |
|------|------|
| `serviceKey` | `travel` |
| 권한등급 정의 | `visitor`, `user`, `admin`, `superadmin` |
| `visitor` (원칙 4 고정) | 접근/사용 신청 필요. 로그인은 가능하지만 protected travel UI/API 사용 불가 |
| `superadmin` (원칙 4 고정) | auth `is_super_admin` 에서 lazy 부여되는 최고 권한. travel UI/API 전체 사용 가능 |
| OIDC client 필요 여부 | frontend 직접 client 없음. `travel-api-fastapi`의 confidential OIDC client `travel-api` 사용 |
| redirect/callback URI | local `http://localhost:8010/api/session/oidc/callback`; production `https://map.lafamila.xyz/api/session/oidc/callback` |
| 로그인 시작/UX | `/login`에서 `POST /api/session/oidc/start` 호출 후 auth hosted login으로 이동 |
| token/session 검증·refresh 전략 | `travel-api-fastapi`가 HttpOnly session cookie와 auth refresh token을 소유·갱신. web은 `GET /api/session/me`로 상태 확인 |
| 권한 분기 지점 | `visitor`는 사용 신청 UI. `user`는 장소/코스 작성 및 import admin 권한 요청. `admin`/`superadmin`은 지도 링크 해석과 사진 import 검수/게시 사용 |
| access denied 동작 | 접근 신청 안내와 `POST /api/session/service-application` 요청 흐름 표시 |
| backend service credential | frontend에는 없음. `travel-api-fastapi`만 `account.search`, `permission.read` credential 보유 |
| local/prod env vars | `NEXT_PUBLIC_API_URL`, `PORT` |
| 비밀 노출 금지 보증 | client secret/service credential 은 프론트/브라우저/앱 번들에 절대 포함하지 않는다 |

## Project Direction

- 지도 높이는 작업 화면의 높이로 제한하고, 저장 장소는 페이지당 8개를 표시한다.
- 빈 지도 일반 클릭은 클릭 시 줌에 맞는 행정구역을 선택하고 저장 목록만 경계 안으로 좁힌다. ⌘/Ctrl+클릭과 명시적인 지역 추천은 같은 구역을 선택한 뒤 ‘새 장소 찾기’로 전환하는 단축 동작이다. 구역 메모는 검색 결과 노출 여부와 무관하게 왼쪽 리모컨에서 접근한다. 화면 변경은 [지도 화면 결정 기록](docs/map-workspace.md)을 따른다.
- 새 장소 검색은 `GET /api/places/discover`로 검색 제출 시 호출한다. 결과 또는 지도 위 장소명을 선택하면 등록 양식을 채운다.
- 지역 추천의 Todo 메모는 **현재 계정 × 행정구역 코드**에 연결된 개인 원본이다. 친구 장소 공개 범위와 무관하며, [공용 메모 계약](../.docs/TODO_EXTERNAL_MEMO_INTEGRATION.md)에 따라 같은 출처의 Travel API와 고정된 편집기 패키지만 사용한다.
- API 호출은 `travel-api-fastapi` 를 직접 대상으로 한다. beer-house API를 거치지 않는다.
- session은 `travel-api-fastapi` 의 HttpOnly cookie 기반 endpoint를 사용한다.
- 장소는 공개/비공개를 선택할 수 있고 기본값은 공개다.
- 친구 관계가 성립된 사용자는 공개 장소를 볼 수 있고 방문 후기를 남길 수 있다.
- 친구는 공개 장소의 원본 데이터를 수정할 수 없다.
- 코스는 계정별 개인 데이터이며, UI와 초기 조회는 서비스 구체화 전까지 숨긴다.
- `/imports`는 `admin`/`superadmin` 전용 운영 화면이다. `user`는 admin 권한 신청 상태와 승인 후 세션 강제 갱신 UI만 본다.
- import 배치의 표시 날짜/제목은 반드시 `oldestCapturedAt`에서 계산하며 `createdAt`을 fallback으로 사용하지 않는다.
- 개발 source는 서버 allowlist root의 로컬 디렉터리, 운영 source는 multi-file/ZIP 업로드다.
- Nominatim 역지오코딩 상태 근처에 `© OpenStreetMap contributors` attribution을 유지한다.

## Expected Stack

- Next.js 16
- React 19
- Tailwind CSS v4
- TypeScript
- maplibre-gl + OpenFreeMap, 대체 지도 VersaTiles
- lucide-react

## Structure

```text
src/
├── app/
│   ├── login/
│   ├── page.tsx
│   └── _components/
├── components/
│   └── ui/
├── contexts/
│   └── AuthContext.tsx
└── lib/
    ├── api.ts
    ├── constants.ts
    └── types.ts
```

## Local Dev Commands

```bash
npm install
npm run dev          # http://localhost:3043
npm run build
npm run lint
```

## Review Criteria

- `npm run lint` passes.
- `npm run build` passes.
- 지도 브라우저 검증은 `scripts/map_qa_browser.py`를 통해 Playwright >=1.49의 전용 headless shell만 실행한다. 필요 시 테스트용 Python에서 `python -m playwright install --only-shell chromium`으로 설치한다. macOS Codex seatbelt에서는 실행하지 않고, 승인된 환경에서만 로컬 fixture 테스트를 실행한다. 개인 Chrome이나 일반 Chromium 앱으로 재시도하지 않는다.
- Login redirects through `travel-api-fastapi` session start and returns to the travel UI.
- `visitor` cannot access protected travel functions and can request access.
- `user` can create places/courses.
- `admin` can use Google/Kakao/Naver map-link resolution.
- Friends can view public places and add reviews but cannot edit the place.
- Import workspace remains admin-only, preserves optional review drafts while warning on incomplete reviews, and disables publish unless `publishEnabled` is true.

## Security

- Do not store auth-api access tokens or refresh tokens in localStorage/sessionStorage.
- Use `credentials: "include"` for session-backed API calls.
- Do not expose OIDC client secret or auth service credential in frontend code or public env.
- Treat `NEXT_PUBLIC_*` values as public.

## Build Artifact Retention

워크스페이스 루트 [CLAUDE.md 원칙 25](../CLAUDE.md)와 로컬 [.build-artifacts.json](./.build-artifacts.json)을 빌드 산출물 목록의 canonical 기준으로 삼는다. 공용 `$build-artifacts list|build|clean`을 사용하며 기본 동작은 `list`이고, 파일 수정 시각만으로 빌드 성공을 추정하지 않는다.

직전 성공 빌드는 다음 빌드와 산출물 검증이 모두 성공할 때까지 보존하고, 성공 후 같은 그룹에서 대체된 직전 산출물만 삭제한다. 실패하면 직전 성공본을 복구하며 플랫폼·아키텍처·dev/prod·flavor·배포 형식은 서로 보존한다. 소스·assets·DB·사용자 데이터·비밀·dependencies·cache와 실행 중인 runtime 또는 설치된 앱 복사본은 정리 대상이 아니다.
