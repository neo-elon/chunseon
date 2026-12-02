# 강춘선 여사의 황도말 사전

충남 태안 황도말의 단어, 뜻, 용례와 가족 의견을 기록하는 웹 사전입니다.

`node scripts/build.mjs`로 `dist/server/index.js`를 빌드합니다. 운영 환경에는 Cloudflare Worker, D1 바인딩 `DB`, 비밀 환경 변수 `FAMILY_KEY`가 필요합니다. D1 스키마는 `drizzle/`에 있습니다.

이 저장소는 소스 코드 보관용입니다. 운영 사이트와 데이터베이스는 기존 Sites 환경에서 관리하며 GitHub 커밋은 운영 사이트에 자동으로 배포되지 않습니다.
