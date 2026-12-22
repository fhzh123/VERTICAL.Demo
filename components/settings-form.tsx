"use client";

import { useEffect, useState } from "react";
import { updateSettings, useSettings, type Theme } from "@/lib/store";

const THEMES: { id: Theme; name: string; sub: string }[] = [
  { id: "light", name: "라이트", sub: "밝은 화면" },
  { id: "dark", name: "다크", sub: "어두운 화면" },
  { id: "system", name: "시스템", sub: "기기 설정을 따름" },
];

export default function SettingsForm() {
  const settings = useSettings();
  const [ready, setReady] = useState(false);

  useEffect(() => setReady(true), []);

  return (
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
