# GUARDIANS

수호신과 함께 원형 제단을 지키는 무한 웨이브 액션 로그라이크입니다. 저장소를 내려받아 압축을 풀고 최신 WebGL 2 지원 브라우저에서 `index.html`을 여세요. 로컬 서버나 패키지 설치 없이 실행됩니다.

WASD로 무사를 움직이고, 마우스로 조준한 뒤 왼쪽 버튼으로 공격합니다. Space는 대시, Shift · E · R은 수호신 스킬, Esc는 일시 정지입니다. 전투 전에 스킬에 마우스를 올리거나 성장 트리를 열어 상세 정보를 확인할 수 있습니다. 터치 화면에서는 왼쪽 조이스틱과 오른쪽 버튼을 사용하며 가까운 적을 조준합니다.

처치 경험치로 레벨을 올리고 세 계열에서 축복을 조합하세요. 모든 축복을 모은 뒤에는 숙련으로 성장합니다. 보스가 반복 등장하며 마지막으로 돌파한 웨이브를 브라우저에 기록합니다.

## 개발

- 게임 콘텐츠와 밸런스는 `game-db.js`의 `window.GAME_DB`에서 관리합니다.
- Node.js 24에서 `npm ci` 후 `npm run build`로 `src/` 소스를 `game.js`에 묶습니다. `npm test`는 수호신 데이터와 스킬 연결 및 모델 형식을 확인합니다.
- `npm run offline`으로 리소스를 포함한 단일 파일 `Guardians.html`을 생성합니다.
- 모델은 Python과 NumPy, sculta-3d@0.4.7을 설치한 뒤 `python tools/sculpt.py`로 다시 생성합니다. 무사와 수호신은 `tools/spirits.py`에서 Sculta로 만든 단면 메시를 관절별로 배치합니다. 공유 메시와 각 부품의 변환 정보, 적과 경기장의 GLB 정점 데이터를 `art/models.js`에 저장합니다.
- 한글 제목 글꼴은 Debian의 fonts-noto-cjk와 fonttools를 설치하고 `sh tools/font.sh`로 갱신합니다. Three.js 및 Noto Serif CJK 라이선스는 `art/`에 있습니다.
