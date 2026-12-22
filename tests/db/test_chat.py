import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import tempfile
from threading import Barrier
import unittest
from uuid import uuid4


ROOT = Path(__file__).resolve().parents[2]
WORKER = "test-worker"


def run(*args):
    return subprocess.run(args, capture_output=True, text=True, timeout=45)


def require_success(result):
    if result.returncode:
        raise RuntimeError(result.stdout + result.stderr)
    return result.stdout.strip()


class ChatDatabaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        pg_bin = os.environ.get("PG17_BIN") or require_success(run("pg_config", "--bindir"))
        cls.pg_bin = Path(pg_bin)
        version = require_success(run(cls.pg_bin / "postgres", "--version"))
        if "PostgreSQL) 17." not in version:
            raise RuntimeError(f"PostgreSQL 17 is required, found {version}")

        temp = tempfile.TemporaryDirectory(prefix="chat-db-", dir="/tmp")
        cls.addClassCleanup(temp.cleanup)
        cls.socket = Path(temp.name)
        cls.data = cls.socket / "data"
        require_success(run(cls.pg_bin / "initdb", "-D", cls.data, "-U", "postgres",
                            "--auth=trust", "--no-locale", "--encoding=UTF8"))

        pg_ctl = cls.pg_bin / "pg_ctl"
        startup = run(pg_ctl, "-D", cls.data, "-l", cls.socket / "postgres.log", "-w",
                      "-o", f"-k {cls.socket} -p 5432 -c listen_addresses='' "
                            "-c fsync=off -c max_connections=30", "start")
        if startup.returncode:
            raise RuntimeError(startup.stderr + (cls.socket / "postgres.log").read_text())
        cls.addClassCleanup(lambda: require_success(run(pg_ctl, "-D", cls.data, "-m", "fast", "-w", "stop")))

        require_success(cls.psql("-f", ROOT / "tests/db/bootstrap.sql"))
        for migration in sorted((ROOT / "supabase/migrations").glob("*.sql")):
            require_success(cls.psql("-f", migration))

    @classmethod
    def psql(cls, *args):
        return run(cls.pg_bin / "psql", "-XqAtw", "-h", cls.socket, "-p", "5432",
                   "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1",
                   "-v", "VERBOSITY=verbose", *args)

    def query(self, sql, role="service_role"):
        return require_success(self.psql("-c", f"set role {role}", "-c", sql))

    def assert_sql_error(self, sql, error, role="service_role"):
        result = self.psql("-c", f"set role {role}", "-c", sql)
        self.assertNotEqual(result.returncode, 0, sql)
        self.assertIn(error, result.stderr)

    def setUp(self):
        self.query("truncate auth.users cascade; truncate public.worker_status, public.login_attempts, "
                   "storage.objects", role="postgres")
        self.user = self.create_profile()
        self.query(f"insert into worker_status values ('{WORKER}', clock_timestamp())")

    def create_profile(self):
        user = uuid4()
        self.query(f"insert into auth.users values ('{user}')", role="postgres")
        self.query(f"insert into profiles values ('{user}', '{user}@example.invalid', 'fixture')")
        return user

    def start_sql(self, *, user=None, session=None, request=None, agent="law",
                  content="'fixture'", attachment="null"):
        session_param = f"'{session}'" if session else "null"
        return (
            "select * from start_chat_turn("
            f"'{user or self.user}', {session_param}, '{agent}', {content}, {attachment}, '{request or uuid4()}')"
        )

    def start(self, **kwargs):
        session, run_id, count = self.query(self.start_sql(**kwargs)).split("|")
        return session, run_id, int(count)

    def cancel(self, run_id, user=None):
        return self.query(f"select cancel_run('{run_id}', '{user or self.user}')")

    def claim(self):
        return self.query(f"select id from claim_next_run('{WORKER}')")

    def submit_concurrently(self, statements):
        gate = Barrier(len(statements))

        def submit(statement):
            gate.wait(timeout=10)
            return self.psql("-c", "set role service_role", "-c", statement)

        with ThreadPoolExecutor(max_workers=len(statements)) as pool:
            return list(pool.map(submit, statements))

    def test_session_limit_across_agents_and_session_deletion(self):
        for index in range(9):
            _, run_id, count = self.start(agent="law" if index % 2 else "proposal")
            self.assertEqual(count, 1)
            self.assertEqual(self.cancel(run_id), "t")

        attempts = self.submit_concurrently([self.start_sql(agent="proposal") for _ in range(20)])
        successful = [result for result in attempts if result.returncode == 0]
        self.assertEqual(len(successful), 1)
        self.assertTrue(all("RUN_IN_PROGRESS" in result.stderr for result in attempts if result.returncode))
        session, run_id, _ = successful[0].stdout.strip().split("|")
        self.assertEqual(self.query("select count(*) from chat_sessions"), "10")
        self.cancel(run_id)
        self.assert_sql_error(self.start_sql(), "SESSION_LIMIT")

        self.query(f"delete from chat_sessions where id = '{session}'")
        self.assertEqual(self.query(f"select count(*) from agent_runs where id = '{run_id}'"), "0")
        self.assertEqual(self.query(f"select count(*) from chat_messages where session_id = '{session}'"), "0")
        self.start()

    def test_turn_limit_with_concurrent_requests(self):
        session, run_id, _ = self.start()
        self.cancel(run_id)
        for expected_count in range(2, 10):
            _, run_id, count = self.start(session=session)
            self.assertEqual(count, expected_count)
            self.cancel(run_id)

        attempts = self.submit_concurrently([self.start_sql(session=session) for _ in range(20)])
        successful = [result for result in attempts if result.returncode == 0]
        self.assertEqual(len(successful), 1)
        self.assertTrue(all("RUN_IN_PROGRESS" in result.stderr for result in attempts if result.returncode))
        _, run_id, count = successful[0].stdout.strip().split("|")
        self.assertEqual(count, "10")
        self.cancel(run_id)
        self.assert_sql_error(self.start_sql(session=session), "TURN_LIMIT")
        self.assertEqual(self.query("select count(*) from chat_messages"), "10")

    def test_replayed_request_returns_original_run_and_stores_one_question(self):
        statement = self.start_sql(request=uuid4())
        results = self.submit_concurrently([statement] * 20)
        first_response = require_success(results[0])
        self.assertTrue(first_response)
        for result in results:
            self.assertEqual(require_success(result), first_response)

        self.query("delete from worker_status")
        self.assertEqual(self.query(statement), first_response)
        self.assertEqual(self.query("select count(*) from chat_sessions"), "1")
        self.assertEqual(self.query("select count(*) from agent_runs"), "1")
        self.assertEqual(self.query("select count(*) from chat_messages where role = 'user'"), "1")

    def test_active_index_blocks_direct_insert_and_other_sessions(self):
        empty_session, old_run, _ = self.start()
        self.cancel(old_run)
        _, run_id, _ = self.start()
        self.assert_sql_error(self.start_sql(session=empty_session), "RUN_IN_PROGRESS")
        self.assert_sql_error(
            "insert into agent_runs (session_id, user_id, user_message_id, client_request_id) "
            f"select '{empty_session}', user_id, user_message_id, gen_random_uuid() "
            f"from agent_runs where id = '{run_id}'",
            "23505: duplicate key value violates unique constraint \"agent_runs_one_active_per_user\"",
        )

    def test_fail_refunds_once_and_cancel_keeps_charge(self):
        session, run_id, _ = self.start()
        self.assertEqual(self.claim(), run_id)
        fail = f"select fail_run('{run_id}', '{WORKER}', 'TEST_FAILURE')"
        self.assertEqual(self.query(fail), "t")
        self.assertEqual(self.query(fail), "f")
        self.assertEqual(self.query("select turn_count from chat_sessions"), "0")
        self.assertEqual(self.query("select status || ':' || error_code from agent_runs"),
                         "failed:TEST_FAILURE")

        _, run_id, count = self.start(session=session)
        self.assertEqual(count, 1)
        self.assertEqual(self.claim(), run_id)
        self.assertEqual(self.query(f"select heartbeat_run('{run_id}', '{WORKER}', 'writing')"), "f")
        self.assertEqual(self.query(f"select heartbeat_run('{run_id}', '{WORKER}', null)"), "f")
        self.assertEqual(self.query(f"select stage from agent_runs where id = '{run_id}'"), "writing")
        self.assertEqual(self.cancel(run_id), "t")
        self.assertEqual(self.cancel(run_id), "f")
        self.assertEqual(self.query(f"select heartbeat_run('{run_id}', '{WORKER}', null)"), "t")
        self.assertEqual(self.query(f"select fail_run('{run_id}', '{WORKER}', 'TEST_FAILURE')"), "f")
        self.assertEqual(self.query("select turn_count from chat_sessions"), "1")

    def test_offline_rejects_atomically_and_missing_or_inactive_accounts(self):
        self.query("update worker_status set last_seen_at = clock_timestamp() - interval '61 seconds'")
        self.assert_sql_error(self.start_sql(), "AGENT_OFFLINE")
        for table in ("chat_sessions", "chat_messages", "agent_runs"):
            self.assertEqual(self.query(f"select count(*) from {table}"), "0")

        self.assert_sql_error(self.start_sql(user=uuid4()), "UNAUTHENTICATED")
        self.query(f"update profiles set is_active = false where user_id = '{self.user}'")
        self.assert_sql_error(self.start_sql(), "UNAUTHENTICATED")

    def test_claim_oldest_available_and_complete_once(self):
        session, first, _ = self.start()
        self.query(f"update agent_runs set created_at = clock_timestamp() - interval '1 minute' where id = '{first}'")
        other_user = self.create_profile()
        _, second, _ = self.start(user=other_user)

        self.assertEqual(self.claim(), first)
        self.assertEqual(self.claim(), second)
        self.assertEqual(self.claim(), "")

        self.assert_sql_error(f"select cancel_run('{first}', '{other_user}')", "RUN_NOT_FOUND")
        self.assert_sql_error(self.start_sql(user=other_user, session=session), "SESSION_NOT_FOUND")
        complete = f"select complete_run('{first}', '{WORKER}', 'fixture')"
        self.assertEqual(self.query(f"select complete_run('{first}', 'other-worker', 'fixture')"), "f")
        self.assertEqual(self.query(complete), "t")
        self.assertEqual(self.query(complete), "f")
        self.assertEqual(self.query(f"select status from agent_runs where id = '{first}'"), "succeeded")
        self.assertEqual(self.query("select count(*) from chat_messages where role = 'assistant'"), "1")

    def test_expiration_refunds_all_three_timeouts_and_claim_sweeps(self):
        _, no_heartbeat, _ = self.start()
        self.assertEqual(self.claim(), no_heartbeat)
        _, too_long, _ = self.start(user=self.create_profile())
        self.assertEqual(self.claim(), too_long)
        _, queued, _ = self.start(user=self.create_profile())
        self.query(
            f"update agent_runs set heartbeat_at = clock_timestamp() - interval '121 seconds' where id = '{no_heartbeat}';"
            f"update agent_runs set started_at = clock_timestamp() - interval '11 minutes' where id = '{too_long}';"
            f"update agent_runs set created_at = clock_timestamp() - interval '6 minutes' where id = '{queued}';"
        )
        self.assertEqual(self.query("select expire_stale_runs()"), "3")
        self.assertEqual(self.query("select expire_stale_runs()"), "0")
        self.assertEqual(self.query("select sum(turn_count) from chat_sessions"), "0")
        self.assertEqual(self.query("select count(*) from agent_runs where status = 'failed' "
                                    "and error_code = 'RUN_TIMEOUT' and finished_at is not null"), "3")

        _, queued_again, _ = self.start()
        self.query(f"update agent_runs set created_at = clock_timestamp() - interval '6 minutes' where id = '{queued_again}'")
        self.assertEqual(self.claim(), "")
        self.assertEqual(self.query(f"select status from agent_runs where id = '{queued_again}'"), "failed")
        self.assertEqual(self.query("select sum(turn_count) from chat_sessions"), "0")

    def test_login_pair_limits_concurrent_requests_and_can_be_cleared(self):
        email, ip, pair = (f"{number:064x}" for number in (1, 2, 3))
        command = f"select record_login_attempt('{email}', '{ip}', '{pair}')"
        results = self.submit_concurrently([command] * 20)
        self.assertEqual(sum(result.returncode == 0 for result in results), 5)
        self.assertTrue(all("TOO_MANY_ATTEMPTS" in result.stderr for result in results if result.returncode))
        self.assertEqual(self.query("select attempts from login_attempts order by scope"), "5\n5\n5")
        self.query(f"select record_login_attempt('{email}', '{4:064x}', '{5:064x}')")
        self.query(f"select clear_login_pair('{pair}')")
        self.query(command)
        self.assertEqual(self.query(f"select attempts from login_attempts where key_hash = '{pair}'"), "1")
        self.assertEqual(self.query(f"select attempts from login_attempts where key_hash = '{ip}'"), "6")
        self.assertEqual(self.query(f"select attempts from login_attempts where key_hash = '{email}'"), "7")

    def test_login_ip_and_email_caps_rollback_other_counters(self):
        ip = f"{1:064x}"
        self.query(
            "select record_login_attempt(lpad(to_hex(i), 64, '0'), "
            f"'{ip}', lpad(to_hex(i + 30), 64, '0')) from generate_series(2, 26) as i"
        )
        command = f"select record_login_attempt('{90:064x}', '{ip}', '{91:064x}')"
        self.assert_sql_error(command, "TOO_MANY_ATTEMPTS")
        self.assertEqual(self.query("select count(*) from login_attempts where scope = 1"), "25")
        self.assertEqual(self.query("select attempts from login_attempts where scope = 2"), "25")
        email = f"{92:064x}"
        self.query(f"select record_login_attempt('{email}', null, null) from generate_series(1, 50)")
        self.assert_sql_error(f"select record_login_attempt('{email}', null, null)", "TOO_MANY_ATTEMPTS")
        self.assertEqual(self.query(f"select attempts from login_attempts where key_hash = '{email}'"), "50")

    def test_login_window_reset_and_bounded_expiration(self):
        key = f"{200:064x}"
        self.query("insert into login_attempts select 1, lpad(to_hex(i), 64, '0'), 50, "
                   "clock_timestamp() - interval '1 second' from generate_series(1, 103) as i")
        self.query(f"insert into login_attempts values (1, '{key}', 50, now() - interval '1 second')")
        self.query(f"select record_login_attempt('{key}', null, null)")
        self.assertEqual(self.query(f"select attempts from login_attempts where key_hash = '{key}'"), "1")
        self.assertEqual(self.query("select count(*) from login_attempts where expires_at < now()"), "3")
        self.query(f"select record_login_attempt('{key}', null, null)")
        self.assertEqual(self.query("select count(*) from login_attempts"), "1")

    def test_question_length_is_capped_in_unicode_characters_even_on_replay(self):
        request = uuid4()
        self.assert_sql_error(self.start_sql(content="repeat('🙂', 20001)"), "INVALID_INPUT")
        self.start(content="repeat('🙂', 20000)", request=request)
        self.assert_sql_error(self.start_sql(content="repeat('🙂', 20001)", request=request), "INVALID_INPUT")
        self.assertEqual(self.query("select char_length(content) from chat_messages"), "20000")

    def test_stale_storage_selection_protects_linked_fresh_and_other_account_files(self):
        stale, linked, fresh = (f"{self.user}/{uuid4()}.txt" for _ in range(3))
        other = f"{self.create_profile()}/{uuid4()}.txt"
        self.query(
            "insert into storage.objects (bucket_id, name, created_at) values "
            f"('chat-attachments', '{stale}', now() - interval '2 hours'),"
            f"('chat-attachments', '{other}', now() - interval '2 hours'),"
            f"('chat-attachments', '{linked}', now()),"
            f"('chat-attachments', '{fresh}', now())",
            role="postgres",
        )
        session, run_id, _ = self.start(attachment=f"jsonb_build_object('path', '{linked}')")
        self.cancel(run_id)
        self.query(
            f"update storage.objects set created_at = now() - interval '2 hours' where name = '{linked}'",
            role="postgres",
        )
        self.assertEqual(self.query(f"select unnest(stale_chat_attachments('{self.user}'))"), stale)
        self.assert_sql_error(
            self.start_sql(session=session, attachment=f"jsonb_build_object('path', '{stale}')"),
            "INVALID_FILE",
        )
        self.start(session=session, attachment=f"jsonb_build_object('path', '{linked}')")
        self.assertEqual(self.query("select file_size_limit, allowed_mime_types from storage.buckets "
                                    "where id = 'chat-attachments'", role="postgres"),
                         "20971520|{application/pdf,text/markdown,text/plain}")

    def test_chat_tables_and_functions_are_inaccessible_to_browser_roles(self):
        tables = ("profiles", "chat_sessions", "chat_messages", "agent_runs", "worker_status", "login_attempts")
        calls = (
            self.start_sql(), "select claim_next_run(null)", "select heartbeat_run(null, null, null)",
            "select complete_run(null, null, null)", "select fail_run(null, null, null)",
            "select cancel_run(null, null)", "select expire_stale_runs()",
            "select record_login_attempt(null, null, null)", "select clear_login_pair(null)",
            "select stale_chat_attachments(null)",
        )
        for role in ("anon", "authenticated"):
            for table in tables:
                with self.subTest(role=role, table=table):
                    self.assert_sql_error(f"select * from public.{table}", "42501: permission denied", role=role)
                    self.assertEqual(self.query(
                        f"select has_table_privilege('{role}', 'public.{table}', "
                        "'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')",
                    ), "f")
            for call in calls:
                with self.subTest(role=role, call=call):
                    self.assert_sql_error(call, "42501: permission denied", role=role)

        names = ", ".join(f"'{table}'" for table in tables)
        self.assertEqual(self.query(f"select count(*) from pg_policies where schemaname = 'public' "
                                    f"and tablename in ({names})"), "0")
        self.assertEqual(self.query(f"select count(*) from pg_class where relnamespace = 'public'::regnamespace "
                                    f"and relname in ({names}) and relrowsecurity"), str(len(tables)))
        self.assertEqual(self.query("select public from storage.buckets where id = 'chat-attachments'",
                                    role="postgres"), "f")


if __name__ == "__main__":
    unittest.main(verbosity=2)
