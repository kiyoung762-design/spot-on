# 스팟온 SPOT ON — 틀린그림찾기

두 장의 그림을 번갈아 보며 서로 다른 **10곳**을 찾아내는 힐링 두뇌 퍼즐 게임.
다온소프트(DAONSOFT) 세 번째 공식 게임 · 정적 웹앱(GitHub Pages) · 외부 CDN 0 · 광고 0 · 가입 0 · 100% 무료.

- 라이브: https://kiyoung762-design.github.io/spot-on/
- 다국어: 한국어 / English / 日本語
- 모드: **힐링**(시간 제한 없음) · **챌린지**(150초 · 하트 5개 · 오답 시 −1)
- 스테이지당 힌트 4개 · 확대 1×/2×/3× (핀치·휠·더블탭) · 두 그림 동기화 이동

## 구조

```
index.html          화면 마크업 (타이틀 / 스테이지 갤러리 / 플레이 / 결과 모달)
styles.css          UI 스타일 (모바일 세로 상하 2분할 · 데스크톱 좌우 2분할)
js/i18n.js          KO / EN / JA 문자열
js/audio.js         BGM(assets/bgm-spot.mp3) 페이드·덕킹·탭전환 일시정지 + Web Audio 합성 SFX
js/app.js           게임 로직 (스테이지, 판정, 줌/팬, 힌트, 타이머, 기록)
stages.json         스테이지 메타 + 정답 좌표 (스테이지 수는 코드에 하드코딩하지 않음)
assets/stages/      stage-N-a.jpg (원본) · stage-N-b.jpg (10곳만 바뀐 그림)
assets/thumbs/      갤러리 썸네일
assets/fonts/       Jua 서브셋 (로컬)
assets/bgm-spot.mp3 배경음악 (70초 · 128kbps)
```

## 정답 좌표가 100% 정확한 이유

`stage-N-b.jpg`는 AI 편집본을 통째로 쓰지 않고, 원본(`stage-N-a.jpg`)과 편집본의
픽셀 차이(absdiff)에서 **정확히 10개의 클러스터만 feather 마스크로 합성**한 그림입니다.
수정하지 않은 영역은 원본과 픽셀 단위로 동일하므로 "여기도 다른데 왜 오답?"이 없습니다.

`stages.json`의 각 spot은 정규화 좌표계(0~1)의 타원입니다.

```json
{ "x": 0.58854, "y": 0.68981, "rx": 0.03125, "ry": 0.03472,
  "label": { "ko": "라떼 아트", "en": "Latte art", "ja": "ラテアート" } }
```

- `x, y` : 이미지 기준 정규화 중심 (좌→우, 상→하)
- `rx, ry` : 이미지 너비/높이 기준 정규화 반지름 (터치 판정 타원)

## 스테이지 추가하기 (6 → 30 확장)

1. `assets/stages/` 에 `stage-<id>-a.jpg` / `stage-<id>-b.jpg` (4:3, 1152×864 권장) 와 `assets/thumbs/stage-<id>.jpg` 추가
2. `stages.json` 의 `stages` 배열에 같은 형식의 항목 추가 (spots 배열 길이 = 정답 개수)
3. 필요하면 `chapters` 에 새 챕터(`{ "id": 2, "title": {...}, "stages": [7, 8, ...] }`) 추가
4. `totalPlanned` 는 목표 스테이지 수(30)로 유지 — 갤러리 진행도는 자동으로 `클리어 수 / 현재 오픈 수` 로 표시됩니다.

코드는 스테이지 수·정답 개수를 `stages.json` 에서 읽으므로 수정할 곳이 없습니다.

## 개발 메모

- 실행: 아무 정적 서버에서 루트를 열면 됩니다 (예: `python3 -m http.server`).
- 디버그/검증: `window.__spoton.snapshot()` 으로 현재 상태(JSON)를 읽을 수 있습니다.

© DAONSOFT
