export function LogoMark({ size = 26 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M8 23V9h14M8 15h8m1 5 3.5 3.5L27 16"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
export function Logo() {
  return (
    <div className="brand" aria-label="FinCheck — Financial Check">
      <span className="fincheck-mark">
        <LogoMark />
      </span>
      FinCheck
    </div>
  );
}
