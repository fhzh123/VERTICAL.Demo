export type AgentId = "law" | "proposal" | "finance";

/** 에이전트가 받는 첨부 규칙. 서버에서도 확장자, 크기, 내용을 다시 확인한다. */
export type AgentAttachment = {
  /** 소문자 확장자(점 포함) */
  extensions: string[];
  /** 화면에 보여줄 규칙 설명 */
  label: string;
  maxBytes: number;
  /** 다른 파일을 골랐을 때 보여줄 안내 */
  rejectHint: string;
};

export type Agent = {
  id: AgentId;
  name: string;
  role: string;
  greeting: string;
  placeholder: string;
  examples: string[];
  /** 입력창 아래에 보여줄 안내 문구. 없으면 보여주지 않는다. */
  notice?: string;
  /** 첨부를 받지 않는 에이전트는 비워 둔다. */
  attachment?: AgentAttachment;
  /** "soon"이면 아직 대화할 수 없는 준비 중 에이전트 */
  status?: "soon";
};

export const AGENTS: Agent[] = [
  {
    id: "law",
    name: "법률 에이전트",
    role: "사건 시나리오로 법률의견서, 소장, 내용증명 초안 작성",
    greeting: "어떤 사건을 정리할까요?",
    placeholder: "사건 내용과 요청을 적어 주세요. 시나리오 파일은 함께 첨부할 수 있어요",
    examples: [
      "의뢰인에게 줄 법률의견서 써줘",
      "원고 입장에서 소장 써줘",
      "남은 대여금 지급을 요구하는 내용증명 써줘",
    ],
    notice: "사건마다 새 대화로 시작해 주세요. 앞 질문은 이어지지 않습니다. 실제 사건 정보나 개인정보는 넣지 마세요.",
    attachment: {
      extensions: [".md", ".txt"],
      label: "사건 시나리오 md 또는 txt 파일 1개 (5MB 이하)",
      maxBytes: 5 * 1024 * 1024,
      rejectHint: "법률 에이전트는 .md 또는 .txt 파일 1개만 받습니다. 사건 내용을 텍스트 파일로 저장해 올려 주세요.",
    },
  },
  {
    id: "proposal",
    name: "제안서 에이전트",
    role: "사내 문서 질의응답, RFP로 win theme과 목차 초안 작성",
    greeting: "어떤 제안을 준비하나요?",
    placeholder: "질문을 적어 주세요. RFP PDF는 함께 첨부할 수 있어요",
    examples: [
      "자동 레드티밍 파이프라인은 어떤 구조야?",
      "우리 회사 논문은 어떤 거 썼어?",
      "첨부한 RFP로 win theme과 세부 목차 초안을 작성해줘",
    ],
    notice: "RFP와 질문 내용은 외부 AI 모델로 전달됩니다. 제출 전에 요구사항과 수치를 확인해 주세요.",
    attachment: {
      extensions: [".pdf"],
      label: "텍스트 PDF 1개 (20MB 이하)",
      maxBytes: 20 * 1024 * 1024,
      rejectHint: "제안서 에이전트는 텍스트 PDF 1개만 받습니다. 이미지, DOCX, PPTX, HWP, 스캔본은 올릴 수 없어요.",
    },
  },
  {
    id: "finance",
    name: "금융 에이전트",
    role: "공시와 재무제표 읽기, 지표 계산, 금융 규제 요약",
    status: "soon",
    greeting: "어떤 숫자를 살펴볼까요?",
    placeholder: "재무 데이터나 금융 관련 질문을 적어 주세요",
    examples: [
      "영업이익률과 EBITDA 마진의 차이를 예시로 설명해줘",
      "이 손익계산서에서 눈에 띄는 변화를 짚어줘",
      "금융권 AI 도입 시 확인해야 할 규제 항목을 정리해줘",
    ],
  },
];

export function getAgent(id: string): Agent | undefined {
  return AGENTS.find((a) => a.id === id);
}
