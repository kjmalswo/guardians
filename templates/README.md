# 출시 양식

두 JSON 파일은 복사해서 쓰는 예시입니다. 실행 중인 게임은 `game-db.js`의 `window.GAME_DB`만 읽습니다.

## 수호신 등록

1. [guardian.json](guardian.json)을 복사해 `guardians` 배열 **맨 끝**에 붙입니다. 예시 금오는 여우의 전투 방식과 매의 모델을 사용합니다. 기존 수호신의 배열 순서는 대전에서, 각 수호신의 고유 `id`와 축복 순서는 저장 복원에서 사용하므로 유지하세요.
2. `id`에는 중복 없는 영문 소문자 이름을 씁니다. `name`, `type`, `style`, `desc`, `color`, `dark`를 채우고 `crest.box`에 SVG viewBox, `crest.fill`에 색상, `glyph`에 path의 d 값을 넣습니다. 금빛 눈이나 뿔처럼 색이 다른 부분은 `crest.accent`에 별도 경로를, `crest.accentFill`에 색상을 넣습니다. 타이틀, 전투 HUD, R 연출이 문장을 공유합니다.
3. `kit`은 전투 규칙, `model`은 모델 키입니다. 생략하면 각각 `id`를 사용합니다. 기존 전투 방식을 재사용할 때는 해당 수호신의 기본 공격, `tech`, `skills`, `tree`, 선택 속성(근접 공격의 `reach`, `claws` 등)을 한 세트로 복사합니다. 전용 궁극기 소리는 `rules.audio.crest.layers[id]`에 추가합니다. 생략하면 `kit`의 소리를 사용합니다.
4. `skills`는 Shift, E, R 순서로 [이름, 효과 키, 설명, 재사용 시간(초), 기술별 수치…]를 작성합니다. `branches`도 같은 순서입니다. `tree`는 각 계열 5개씩 총 15개로 [이름, 효과 항목, 효과 키, 기본 수치]를 채웁니다. 효과 항목은 숫자 없이 작성합니다. 수치의 기본 단위는 %이며, 필요에 따라 `rules.flatUnits`, `stackSeconds`, `stackPoints`, `reductions`에 키를 등록합니다. 중첩 한계가 필요한 비율은 `stackLimits`에 등록합니다. 새 동작과 효과 키를 만들 때는 `src/skills.js`, `src/combat.js`, `src/magic.js`, `src/art.js`와 대전 예측 코드 `src/online.js`에도 구현이 필요합니다.
5. `bodyScale`은 기본값 1에서 시작합니다. 같은 카메라 각도와 거리에서 여우의 어깨부터 골반까지 보이는 크기에 맞추고, 날개 끝과 꼬리는 제외합니다. 몸을 감는 형태는 감긴 몸통의 너비도 고려합니다. 일반 전투와 대전의 크기 및 LOD에 함께 적용됩니다.

### 새 GLB를 넣을 때

기존 모델을 사용하면 이 단계는 건너뜁니다. 새 모델은 +Z 정면, 단일 메시, 삼각형 인덱스(Uint32), 위치(Float32), 변환 적용 상태로 `<model>.glb`를 준비합니다. `tools/paint-guardians.py`에 색상과 부위 좌표를 추가하고 필요에 따라 `tools/pack-guardians.mjs`의 후광 좌표와 `src/guardian.js`의 동작을 작성합니다. Node.js 의존성과 Python NumPy 설치 후 `node tools/pack-guardians.mjs 원본폴더 출력폴더`로 채색하고 LOD를 만듭니다. 원본 폴더에 없는 기존 모델은 유지됩니다. 갱신된 `art/models.js`도 커밋합니다.

## 패치노트와 배포

1. [patch-note.json](patch-note.json) 양식으로 `releases.note` 객체를 통째로 교체합니다. 새 문자열 `id`와 제목, 이번 변경 내역만 작성합니다. 플레이어가 체감할 변경점만 한 줄씩 짧게 적습니다. 최신 ID가 바뀌면 브라우저별로 타이틀에서 한 번 자동으로 열립니다. 타이틀의 패치노트 버튼으로 최신 내용만 다시 열 수 있습니다.
2. Node.js 24에서 `npm ci` 후, 한글 문구가 바뀌었다면 Noto CJK와 fonttools가 있는 환경에서 `sh tools/font.sh`를 실행합니다. `npm run build`로 `game.js`와 `version.json`을 함께 생성합니다. `node --test tools/releases.test.mjs`로 복원과 알림, 양식을 확인합니다.
3. 소스와 생성 파일을 한 커밋으로 올립니다. 웹 버전은 보이는 탭에서 1분 간격으로 빌드 ID를 확인합니다. 알림을 누르면 같은 탭의 sessionStorage에 저장 후 새로고침하고, 복원 성공 후 임시 저장을 지웁니다. 파일로 직접 실행할 때는 배포를 확인하지 않습니다.
4. 저장 구조를 바꾸면 기존 `releases.saveSchema`에 맞는 변환을 `src/releases.js`에 먼저 구현합니다. 패치노트 추가나 일반 콘텐츠 수정 때는 스키마를 변경하지 않습니다.
