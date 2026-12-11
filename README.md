# travel-web-next

`travel-api-fastapi`의 HttpOnly session을 사용하는 독립 Travel 지도 프론트엔드입니다. 내 장소를 관리하고, 친구의 공개 장소를 보거나 방문 후기를 남길 수 있습니다.

전체화면 지도와 검색·장소 패널의 동작 및 디자인 결정은 [지도 화면 결정 기록](docs/map-workspace.md)에 정리했습니다.

## 주요 기능

- OIDC hosted login 시작, session 복원, logout
- `visitor` 사용 신청 및 승인 안내
- 장소 지도/목록/상세, 이미지 업로드, 공개·비공개 설정
- 저장 장소 검색 및 페이지당 8개 목록, 지도에서 이름·주소 검색 후 장소 등록
- 새 장소 찾기에서 NOL 또는 OpenStreetMap을 선택합니다. NOL은 검색어를 제출하면 20곳씩 반환합니다.
- 빈 지도를 한 번 클릭하면 현재 줌 단계의 행정구역을 선택해 그 안의 저장 장소를 표시합니다. 더블클릭은 현재 탭을 유지한 채 지도를 확대합니다. 선택 후 ‘새 장소 찾기’로 전환하거나 ⌘+클릭(macOS)·Ctrl+클릭하면 해당 구역의 추천을 봅니다. ‘지역 추천’ 버튼을 누른 뒤 지도를 탭하거나 지도에 포커스를 두고 Enter를 눌러도 추천을 볼 수 있습니다.
- 추천에서 선택한 국가·광역·기초 행정구역별로 개인 Todo 메모를 한 개 연결해 지도 안에서 편집할 수 있습니다.
- 전 세계 벡터 지도 전환과 줌 단계별 행정 경계
- 지도 지명은 한글이 있으면 한글을 우선 표기하며, 국내 시·도와 시·군·구 이름은 행정 경계 표시와 함께 전환됩니다.
- 저장 장소 마커를 사진 또는 카테고리별 색·아이콘으로 표시할 수 있습니다.
- 장소 상세는 읽기 화면으로 열립니다. 사진을 누르면 크게 보고, 사진 아래 연필로 수정합니다. 사진은 캐러셀의 마지막 `+`, 드래그앤드롭, 이미지 붙여넣기로 추가할 수 있습니다.
- 상단과 편집 폼의 책갈피는 기존 장소 속성을 사용합니다. 예전의 ‘확신’은 켜짐, ‘평범’은 꺼짐에 해당하며 마이그레이션은 필요 없습니다.
- 모바일 지도는 현재 위치를 동네 단위 줌 14로 시작하고, 검색·포커스·저장/추천 상세 전환과 이후 위치 갱신 중에도 사용자가 핀치나 확대/축소로 고른 줌을 유지합니다. 왼쪽 **현재 위치**를 직접 누를 때만 최신 위치를 줌 14로 다시 맞추며 실제 위치 점과 추적은 계속 유지합니다. 검색창에 포커스를 주면 위쪽 지도와 아래쪽 검색·세로 목록이 열리고, 같은 시트에서 장소를 본 뒤 뒤로가기로 돌아갑니다. 임의 좌표에 장소를 입력하는 폼은 없지만, 미등록 추천·검색 장소는 **저장** 한 번으로 등록할 수 있습니다. 데스크톱 카메라 동작은 기존과 같습니다.
- 공항 표시를 켜면 정기편 공항이 줌에 따라 묶여 표시되고, 확대하면 다른 공항도 볼 수 있습니다.
- 개인 코스 export/import/조회/삭제 구현 보존. 현재 UI에는 표시하지 않음
- 사용자 검색, 친구 요청, 수락·거절, 요청 현황, 친구 삭제
- 친구 공개 장소 표시 및 후기 작성
- 장소 소유자 또는 `superadmin`에게만 원본 수정·삭제 UI 제공
- `admin`/`superadmin`에게만 Google/Kakao/Naver 지도 링크 해석 UI 제공
- `admin`/`superadmin` 여행 사진 가져오기 워크스페이스 (`/imports`): 촬영 위치 군집, 사진 역할/후기 초안, 장소 병합·분할, 검증·게시, manifest JSON
- `user`의 import admin 권한 요청 상태(`none`/`pending`/`rejected`/`approved`)와 승인 후 세션 강제 갱신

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

## 지역별 Todo 메모

1. Travel과 같은 계정으로 [개발용 온라인 Todo](http://localhost:30334) 또는 [운영 Todo](https://todo.lafamila.xyz)에 로그인합니다. 프로젝트의 저장된 일반 메모에서 **외부 서비스와 연결**을 열고 서비스 키 `travel`로 1회용 등록 키를 발급합니다.
2. Travel 지도에서 원하는 지역을 선택하고 왼쪽 리모컨의 메모 버튼에 등록 키를 붙여 넣습니다. 이후 같은 구획을 다시 선택하면 키 없이 공용 편집기에서 Todo 원본을 열고 저장할 수 있습니다. 내 메모는 장소의 공개 여부와 관계없이 친구와 공유되지 않습니다.
3. Travel 쪽에서 연결을 지워도 Todo 원본 메모는 삭제되지 않습니다. 다른 메모로 바꾸거나 자격 자체를 폐기할 때는 Todo의 **외부 서비스와 연결** 목록에서 기존 연결을 해제한 뒤 새 키를 발급합니다.

구획은 국가 코드, 행정 단계, 원자료의 구획 코드로 구분합니다. 예를 들어 서울 중구와 부산 중구는 별개이며, 지역명이나 클릭 좌표로 대체하지 않습니다. 해외 경계 데이터 버전을 교체할 때에는 `shapeID` 변경 여부를 확인하고 기존 연결을 마이그레이션해야 합니다.

브라우저는 메모 본문·인라인 이미지 모두 같은 출처의 `/api/regions/:region/todo-memo` 아래에서만 요청합니다. 개발은 Next rewrite가 Travel API로 전달하고 운영은 기존 Nginx의 `/api/` 경로를 그대로 사용합니다. 등록 키 외의 연결 자격은 브라우저에서 보관하지 않으며 새 공개 환경변수는 없습니다. 서버 설정은 `travel-api-fastapi/.env.example`을 참조하세요.

편집기는 Todo Web 커밋 `5e6c8769d80a4025153c1f42b77a76533c87b3e2`의 `@lafamila/todo-memo-editor@0.1.0`입니다. 재배포 가능한 tarball은 `vendor/`에, 무결성 해시는 `package-lock.json`의 해당 패키지 `integrity`에 고정합니다. 업데이트 시 워크스페이스의 `.docs/TODO_EXTERNAL_MEMO_INTEGRATION.md`에 따라 고정된 커밋에서 다시 pack한 뒤 패키지·lockfile을 함께 갱신합니다.

MapLibre로 OpenFreeMap Dark 기반 지도와 대체 지도인 VersaTiles를 렌더링합니다. 행정 경계는 OpenFreeMap 타일을 사용하며 제공하는 경계 단계는 지역에 따라 다릅니다. 브라우저 지도 API key는 필요하지 않습니다. `NEXT_PUBLIC_*` 값은 빌드 결과에 포함되는 공개 설정이며 secret을 넣으면 안 됩니다.

`public/maps/korea-admin-labels.geojson`의 국내 지명은 통계청 SGIS 자료를 정리한 [vuski/admdongkor](https://github.com/vuski/admdongkor) 2026-07-01판과 [mapcn-kr의 시·도·시·군·구 폴리곤](https://github.com/DevMinGeonPark/mapcn-kr/tree/06c7a3456dd82965bd29042130441515717519ab/data)을 바탕으로 합니다. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)에 따라 폴리곤에서 `mapshaper -points inner`로 내부 표시점을 추출했고, 한글명과 단계만 남겼습니다.

공항 지도 레이어는 공개 [OurAirports 데이터](https://github.com/davidmegginson/ourairports-data)를 사용합니다. `python3 scripts/update-airports.py`로 스냅샷을 갱신할 수 있습니다. 브라우저는 공항 표시를 켰을 때 정기편 공항을 불러오고, 줌 8 이상에서 나머지 공항을 추가로 불러옵니다.

## API contract

지역 선택은 줌 4 미만에서 국가, 4 이상에서 광역, 7 이상에서 기초 행정구역을 사용합니다. 국내는 위 SGIS 기반 폴리곤을 사용하고, 해외는 [geoBoundaries gbOpen](https://www.geoboundaries.org/)의 고정 버전에서 필요한 국가와 단계만 불러옵니다. 국가별 원자료와 라이선스는 선택한 영역에 표시됩니다. 필요한 단계가 없는 지역에서는 선택할 수 없음을 표시합니다.

지역을 직접 선택하면 행정구역 안의 서로 떨어진 최대 5개 지점에서 주변 후보를 조회합니다. 지점별 검색 반경은 최대 50km이며, 지역명 검색 결과도 합쳐 중복을 제거합니다. 첫 페이지가 한 동네에 편중되지 않도록 지점별 후보를 번갈아 표시합니다.

지역 추천은 마지막으로 성공한 수집 시각부터 **30일간** Travel DB의 목록을 재사용합니다. 30일이 지나면 다음 조회 때 갱신하며, 지역 추천 패널의 **추천 목록 새로고침**으로 그 전에 직접 갱신할 수 있습니다. 갱신 실패 시 이전 목록이 있다면 그 목록과 원래의 수집 시각을 유지합니다. 저장 대상은 공개 추천 후보뿐이며, 내 장소·메모·검색 기록을 다른 계정과 공유하지 않습니다.

지역 추천이 열린 상태에서 직접 지도를 옮겨 이전 조회 중심에서 화면 폭 또는 높이의 40% 이상 벗어나거나, 줌이 한 단계 이상 바뀌거나 행정구역 단계가 바뀌면 이동이 멈춘 뒤 새 화면을 조회합니다. 작은 구획의 전체 목록은 클릭 위치와 무관하게 재사용합니다. 확대된 화면이나 넓은 구획은 화면 위치·크기를 일정 간격으로 맞춰 목록을 구분합니다. 따라서 작은 위치 차이마다 외부 검색이 생기지 않으며, 실질적으로 다른 범위를 처음 방문하면 새 후보를 수집합니다. 화면 이동 후에는 새 중심의 행정구역과 실제 화면 양쪽에 포함된 후보만 표시합니다. 장소 편집이나 프로그램에 의한 카메라 이동은 자동 조회를 시작하지 않습니다.

추천 후보는 지도에 표시하고 목록은 페이지당 8곳씩 보여줍니다. 지도 마커에는 순번과 함께 사진 또는 카테고리 핀이 표시됩니다. 후보 선택 시 데스크톱에서는 등록 양식, 모바일에서는 간편 저장이 가능한 상세가 열립니다. 데스크톱에서 주소가 없는 장소를 등록할 때는 좌표로 주소를 한 번 조회하며 사용자가 수정할 수 있습니다.

Frontend가 사용하는 travel API 경로:

- Session: `/session/oidc/start`, `/session/me`, `/session/logout`, `/session/service-application`
- Places: `/places`, `/places/discover`, `/places/reverse-address`, `GET /places/region-recommendations/snapshot`, `POST /places/region-recommendations/refresh`, `/places/:id`, `/places/:id/reviews`, `/places/resolve-map-link`, `/uploads`
- Courses: `/courses`, `/courses/:id`, `/courses/export`, `/courses/import`
- Friends: `/friends/search`, `/friends`, `/friends/requests`, `/friends/requests/incoming`, `/friends/requests/outgoing`, `/friends/requests/:id/accept`, `/friends/requests/:id/reject`, `/friends/:accountId`
- Imports: `/imports`, `/imports/:id`, `/imports/:id/files`, `/imports/:id/process`, asset/cluster PATCH, cluster merge/split, `/imports/:id/validate`, `/imports/:id/publish`, `/imports/:id/manifest`, asset preview

개발 빌드의 import source는 브라우저 파일 업로드가 아니라 서버 allowlist root 아래의 로컬 디렉터리입니다. 운영 빌드는 사진·영상 다중 선택과 ZIP drag/drop을 사용합니다. 배치에 표시되는 날짜는 생성일이 아닌 가장 오래된 사진의 `oldestCapturedAt`에서 계산합니다. 역지오코딩 상태 옆에는 public Nominatim 사용 정책에 맞춰 OpenStreetMap 기여자 표기를 노출합니다.

장소 목록 응답은 본인 장소와 친구의 공개 장소만 포함해야 하며, 코스 목록은 API에서 현재 계정 소유 데이터로 제한합니다.

## Docker deployment

The canonical Synology build, remove, run, and Nginx gateway commands are in
[`travel-api-fastapi/docs/synology-deployment.md`](https://github.com/lafamila/travel-api-fastapi/blob/main/docs/synology-deployment.md).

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
