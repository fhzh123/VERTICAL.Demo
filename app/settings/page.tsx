import type { Metadata } from "next";
import SettingsForm from "@/components/settings-form";

export const metadata: Metadata = { title: "설정" };

export default function SettingsPage() {
  return (
    <div className="page">
      <h1 className="page-title">설정</h1>
      <p className="page-lead">여기서 바꾼 값은 이 브라우저에만 저장됩니다.</p>
      <SettingsForm />
    </div>
  );
}
