# DB 테스트

Python 3과 PostgreSQL 17이 필요합니다. 저장소 루트에서 실행합니다.

```sh
python3 tests/db/test_chat.py
```

기본값은 `pg_config --bindir`입니다. 다른 PostgreSQL 버전이 기본값이면 17 바이너리 디렉터리를 지정합니다.

```sh
PG17_BIN="$(brew --prefix postgresql@17)/bin" python3 tests/db/test_chat.py
```

테스트는 임시 디렉터리에 클러스터를 만들고 전용 Unix 소켓에서만 실행합니다. 최소한의 Supabase 역할과 Auth·Storage 테이블을 준비하고 저장소의 마이그레이션을 순서대로 적용합니다. 종료 시 클러스터를 정리합니다. Supabase 환경 변수, Docker, 운영 DB 연결은 필요하지 않습니다.

세션·질문 한도, 동시 요청과 중복 제출, 워커 작업의 상태 전이, 만료 시 횟수 복구, DB 역할 권한을 검증합니다. 첨부 파일의 DB 참조는 세션과 함께 삭제됩니다. Storage 객체 삭제는 세션 삭제 API에서 처리합니다.
