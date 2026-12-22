import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// The CLI runs in Node, where the default server-only entry point always throws.
if (typeof window !== "undefined") {
  await import("server-only");
  throw new Error("계정 명령은 Node.js에서만 실행할 수 있습니다.");
}

const usage = `npm run account -- create --email <이메일> --name <이름>
npm run account -- set-password --email <이메일>
npm run account -- set-slack --email <이메일> (--slack-user-id <ID> | --clear)
npm run account -- disable --email <이메일>
npm run account -- list

비밀번호는 ACCOUNT_PASSWORD 환경변수나 숨김 입력으로 받습니다.`;

class AccountError extends Error {}

async function readPassword(): Promise<string> {
  if (process.env.ACCOUNT_PASSWORD) {
    return process.env.ACCOUNT_PASSWORD;
  }
  if (!process.stdin.isTTY) {
    throw new AccountError("ACCOUNT_PASSWORD를 설정하거나 터미널에서 실행해 주세요.");
  }

  const silentOutput = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const input = createInterface({ input: process.stdin, output: silentOutput, terminal: true });
  const abort = new AbortController();
  input.once("SIGINT", () => abort.abort());
  input.once("close", () => abort.abort());
  process.stderr.write("비밀번호 입력 (화면에 표시되지 않음) ");
  try {
    const password = await input.question("", { signal: abort.signal });
    if (!password) {
      throw new AccountError("비밀번호를 입력해 주세요.");
    }
    return password;
  } catch (error) {
    if (abort.signal.aborted) {
      throw new AccountError("비밀번호 입력을 취소했습니다.");
    }
    throw error;
  } finally {
    input.close();
    process.stderr.write("\n");
  }
}

async function createAccount(client: SupabaseClient, email: string, name: string) {
  const password = await readPassword();
  const { data, error } = await client.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) {
    throw new AccountError("인증 계정을 만들 수 없습니다.");
  }

  const userId = data.user.id;
  try {
    const { error: profileError } = await client.from("profiles").insert({
      user_id: userId,
      email,
      display_name: name,
    });
    if (!profileError) {
      return;
    }
  } catch {
    // The request may have committed before the connection failed.
  }

  const cleanedUp = await client.auth.admin.deleteUser(userId)
    .then(({ error: cleanupError }) => !cleanupError, () => false);
  throw new AccountError(cleanedUp
    ? "프로필을 만들 수 없어 새 인증 계정을 정리했습니다."
    : "프로필 생성과 인증 계정 정리에 실패했습니다. 관리자 화면에서 확인해 주세요.");
}

async function listAccounts(client: SupabaseClient) {
  const pageSize = 100;
  const accounts = [];
  let cursor: string | undefined;
  for (;;) {
    let query = client.from("profiles")
      .select("user_id,email,display_name,slack_user_id,is_active")
      .order("user_id")
      .limit(pageSize);
    if (cursor) {
      query = query.gt("user_id", cursor);
    }
    const { data, error } = await query;
    if (error) {
      throw new AccountError("계정 목록을 가져올 수 없습니다.");
    }
    accounts.push(...data);
    if (data.length < pageSize) {
      break;
    }
    cursor = data[data.length - 1].user_id;
  }

  console.table(accounts.map(({ email, display_name, slack_user_id, is_active }) => ({
    email, display_name, slack_user_id, is_active,
  })));
}

async function main() {
  let args;
  try {
    args = parseArgs({
      allowPositionals: true,
      options: {
        email: { type: "string" },
        name: { type: "string" },
        "slack-user-id": { type: "string" },
        clear: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch {
    // Invalid arguments can include secrets. Do not print their values.
    throw new AccountError(usage);
  }

  const { values, positionals } = args;
  if (values.help) {
    console.log(usage);
    return;
  }

  const [command] = positionals;
  const email = values.email?.trim().toLowerCase() ?? "";
  const name = values.name?.trim() ?? "";
  const slackUserId = values["slack-user-id"]?.trim();
  const supplied = Object.keys(values);
  const only = (...keys: string[]) => supplied.every((key) => keys.includes(key));

  const valid = positionals.length === 1 && (
    (command === "list" && only()) ||
    (email && (
      (command === "create" && name && only("email", "name")) ||
      ((command === "set-password" || command === "disable") && only("email")) ||
      (command === "set-slack" && (
        (values.clear && only("email", "clear")) ||
        (slackUserId && only("email", "slack-user-id"))
      ))
    ))
  );
  if (!valid) {
    throw new AccountError(usage);
  }
  if (command === "create" && !/^[^@\s]+@selectstar\.ai$/u.test(email)) {
    throw new AccountError("회사 이메일 주소만 사용할 수 있습니다.");
  }

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new AccountError("SUPABASE_URL 또는 NEXT_PUBLIC_SUPABASE_URL과 SUPABASE_SECRET_KEY를 설정해 주세요.");
  }

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  if (command === "create") {
    await createAccount(client, email, name);
    console.log("계정을 만들었습니다.");
    return;
  }
  if (command === "list") {
    await listAccounts(client);
    return;
  }

  const { data: profile, error: lookupError } = await client.from("profiles")
    .select("user_id")
    .eq("email", email)
    .maybeSingle();
  if (lookupError || !profile) {
    throw new AccountError("계정 프로필을 찾을 수 없습니다.");
  }

  const userId = profile.user_id;
  if (command === "set-password") {
    const password = await readPassword();
    const { error } = await client.auth.admin.updateUserById(userId, { password });
    if (error) {
      throw new AccountError("비밀번호를 바꿀 수 없습니다.");
    }
    console.log("비밀번호를 바꿨습니다.");
  } else if (command === "set-slack") {
    // Agent API가 다른 형식을 거절하므로, 잘못 넣으면 그 계정의 모든 질문이 실패합니다.
    if (!values.clear && !/^[UW][A-Z0-9]+$/.test(slackUserId ?? "")) {
      throw new AccountError("Slack 사용자 ID는 U 또는 W로 시작하는 대문자와 숫자입니다.");
    }
    const { error } = await client.from("profiles")
      .update({ slack_user_id: values.clear ? null : slackUserId })
      .eq("user_id", userId)
      .select("user_id")
      .single();
    if (error) {
      throw new AccountError("Slack 연결 정보를 바꿀 수 없습니다.");
    }
    console.log("Slack 연결 정보를 바꿨습니다.");
  } else {
    const { error: profileError } = await client.from("profiles")
      .update({ is_active: false })
      .eq("user_id", userId)
      .select("user_id")
      .single();
    if (profileError) {
      throw new AccountError("프로필을 중지할 수 없습니다.");
    }
    // The profile check also blocks existing sessions that still have a valid token.
    const { error: authError } = await client.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
    if (authError) {
      throw new AccountError("프로필은 중지했습니다. 인증 계정도 중지하려면 disable을 다시 실행해 주세요.");
    }
    console.log("계정을 중지했습니다.");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof AccountError ? error.message : "계정 작업에 실패했습니다.");
  process.exitCode = 1;
});
