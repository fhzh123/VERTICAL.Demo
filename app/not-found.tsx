import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page">
      <h1 className="page-title">찾는 페이지가 없습니다</h1>
      <p className="page-lead">주소가 바뀌었거나 지워진 페이지입니다.</p>
      <Link href="/" className="btn">
        첫 화면으로 가기
      </Link>
    </div>
  );
}
