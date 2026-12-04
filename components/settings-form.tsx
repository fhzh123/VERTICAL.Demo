"use client";

import { useEffect, useState } from "react";
import { MODELS, type ModelId } from "@/lib/agents";
import { updateSettings, useSettings, type Theme } from "@/lib/store";

const THEMES: { id: Theme; name: string; sub: string }[] = [
  { id: "light", name: "라이트", sub: "밝은 화면" },
  { id: "dark", name: "다크", sub: "어두운 화면" },
  { id: "system", name: "시스템", sub: "기기 설정을 따름" },
];

type Status = { tone: "ok" | "bad" | "info"; text: string } | null;

export default function SettingsForm() {
  const settings = useSettings();
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<Status>(null);
  const [checking, setChecking] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => setReady(true), []);

  const saved = ready && settings.apiKey;
  const masked = saved ? `${settings.apiKey.slice(0, 10)}…${settings.apiKey.slice(-4)}` : "";

  const save = async () => {
    const key = draft.trim();
    if (!key) return;
    setChecking(true);
    setStatus({ tone: "info", text: "키를 확인하는 중입니다." });
    try {
      const res = await fetch("/api/check-key", { method: "POST", headers: { "x-claude-key": key } });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (data.ok) {
        updateSettings({ apiKey: key });
        setDraft("");
        setStatus({ tone: "ok", text: "저장했습니다. 이제 에이전트와 대화할 수 있습니다." });
      } else {
        setStatus({ tone: "bad", text: data.error ?? "키를 확인하지 못했습니다." });
      }
    } catch {
      setStatus({ tone: "bad", text: "서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요." });
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      <section className="field" aria-labelledby="f-key">
        <h2 id="f-key">Claude API 키</h2>
        <p className="hint">
          키는 이 브라우저에만 저장되고, 대화를 보낼 때만 서버를 거쳐 Claude API로 전달됩니다. 키는{" "}
          <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">
            Claude Console
          </a>
          에서 만들 수 있습니다.
        </p>
        {saved ? (
          <div className="key-row">
            <input className="input" value={masked} readOnly aria-label="저장된 API 키" />
            <button
              className="btn quiet"
              onClick={() => {
                updateSettings({ apiKey: "" });
                setStatus({ tone: "info", text: "키를 지웠습니다." });
              }}
            >
              키 지우기
            </button>
          </div>
        ) : (
          <form
            className="key-row"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label htmlFor="api-key" className="sr-only">
              Claude API 키
            </label>
            <input
              id="api-key"
              className="input"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="sk-ant-로 시작하는 키"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button className="btn" type="submit" disabled={!draft.trim() || checking}>
              {checking ? "확인 중" : "키 저장"}
            </button>
          </form>
        )}
        <p className="status" data-tone={status?.tone} role="status">
          {status?.text}
        </p>
      </section>

      <section className="field" aria-labelledby="f-model">
        <h2 id="f-model">기본 모델</h2>
        <p className="hint">대화 화면 입력창 오른쪽에서도 바꿀 수 있습니다.</p>
        <div className="seg" role="group" aria-labelledby="f-model">
          {MODELS.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={ready && settings.model === m.id}
              onClick={() => updateSettings({ model: m.id as ModelId })}
            >
              {m.label}
            </button>
          ))}
        </div>
      </section>

      <section className="field" aria-labelledby="f-theme">
        <h2 id="f-theme">화면 모드</h2>
        <p className="hint">시스템을 고르면 기기의 라이트, 다크 설정이 바뀔 때 함께 바뀝니다.</p>
        <div className="choice" role="radiogroup" aria-labelledby="f-theme">
          {THEMES.map((t) => (
            <label key={t.id}>
              <input
                type="radio"
                name="theme"
                value={t.id}
                checked={ready && settings.theme === t.id}
                onChange={() => updateSettings({ theme: t.id })}
              />
              <ThemePreview kind={t.id} />
              <span className="name">{t.name}</span>
              <span className="sub">{t.sub}</span>
            </label>
          ))}
        </div>
      </section>
    </>
  );
}

function Mini({ kind }: { kind: "light" | "dark" }) {
  return (
    <div className={`preview ${kind}`}>
      <div className="p-side">
        <b style={{ width: "80%" }} />
        <b style={{ width: "60%" }} />
        <b style={{ width: "70%" }} />
      </div>
      <div className="p-main">
        <b style={{ width: "55%" }} />
        <div className="p-box" />
      </div>
    </div>
  );
}

function ThemePreview({ kind }: { kind: Theme }) {
  if (kind !== "system") return <Mini kind={kind} />;
  return (
    <div className="preview system">
      <Mini kind="light" />
      <Mini kind="dark" />
    </div>
  );
}
