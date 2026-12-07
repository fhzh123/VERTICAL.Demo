type P = { size?: number };
const base = (size = 20) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

export const IconPanel = ({ size }: P) => (
  <svg {...base(size)}>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M9 4v16" />
  </svg>
);
export const IconPlus = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconChats = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" />
  </svg>
);
export const IconLog = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M7 3h7l4 4v14H7z" />
    <path d="M14 3v4h4M10 12h5M10 16h5" />
  </svg>
);
export const IconSettings = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </svg>
);
export const IconArrowUp = ({ size }: P) => (
  <svg {...base(size)} strokeWidth={2}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
);
export const IconArrowRight = ({ size }: P) => (
  <svg {...base(size)} strokeWidth={1.9}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
export const IconStop = ({ size }: P) => (
  <svg width={size ?? 14} height={size ?? 14} viewBox="0 0 14 14" aria-hidden>
    <rect x="2" y="2" width="10" height="10" rx="2" fill="currentColor" />
  </svg>
);
export const IconChevron = ({ size }: P) => (
  <svg {...base(size ?? 14)} strokeWidth={2}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);
export const IconTrash = ({ size }: P) => (
  <svg {...base(size ?? 16)}>
    <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />
  </svg>
);
export const IconCorner = ({ size }: P) => (
  <svg {...base(size ?? 16)}>
    <path d="M5 5v7a3 3 0 0 0 3 3h11M15 11l4 4-4 4" />
  </svg>
);

export const IconPaperclip = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="M7 13.5 13.7 6.8a2.5 2.5 0 0 1 3.5 3.5l-8 8a4 4 0 0 1-5.7-5.7l8.6-8.5" />
    <path d="m7 13.5-.7.7a1 1 0 0 0 1.4 1.4l7.1-7.1" />
  </svg>
);

export const IconX = ({ size }: P) => (
  <svg {...base(size)}>
    <path d="m6 6 12 12M18 6 6 18" />
  </svg>
);
