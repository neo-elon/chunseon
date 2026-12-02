# 강춘선 여사의 황도말 사전

충남 태안 황도말의 단어, 뜻, 용례와 가족 의견을 기록하는 웹 사전입니다.

`node scripts/build.mjs`로 `dist/server/index.js`를 빌드합니다. 운영 환경에는 Cloudflare Worker, D1 바인딩 `DB`가 필요합니다. D1 스키마는 `drizzle/`에 있습니다.

`main` 브랜치는 Cloudflare Workers에 자동 배포됩니다. 접속자는 로그인 없이 이름을 선택합니다. 이름은 작성자 표시와 편집 메뉴에 사용되며, 사전 주소를 아는 사람은 누구나 이름을 선택할 수 있습니다.
