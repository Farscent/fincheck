export const copilotDisclosureVersion = "fincheck-assistant-v1";
export type CopilotClarification =
  | { kind: "amount"; amount: number }
  | { kind: "range"; start: string; end: string };
export type CopilotRequest = {
  question: string;
  locale: "id-ID" | "en-US";
  consent: {
    personalContext: boolean;
    provider?: boolean;
    disclosureVersion: typeof copilotDisclosureVersion;
  };
  period?: string;
  clarify?: CopilotClarification;
};
export type CopilotIntent =
  | "summary"
  | "accountBalance"
  | "savings"
  | "cashflow"
  | "spending"
  | "transactions"
  | "emergency"
  | "purchase"
  | "income"
  | "goals"
  | "bills"
  | "irregular"
  | "education"
  | "help"
  | "next"
  | "draft"
  | "unsupported";
export type CopilotMetric = {
  label: string;
  value: number;
  unit?: "months" | "days" | "count";
};
export type CopilotSource = {
  id: string;
  institution: string;
  title: string;
  url: string;
  published?: string;
  section: string;
  page?: string;
};
export type CopilotAnswer = {
  mode: "local" | "grounded";
  intent: CopilotIntent;
  locale: CopilotRequest["locale"];
  asOf: string;
  corpusVersion: string;
  financeRevision?: number;
  period?: string;
  fragments: {
    kind: "fact" | "calculation" | "principle" | "suggestion" | "limitation";
    text: string;
    evidenceIds?: string[];
  }[];
  clarification?: "amount" | "period";
  suggestedQuestions?: string[];
  result?: { metrics: CopilotMetric[] };
  sources: CopilotSource[];
  unknowns: string[];
  links: { href: string; label: string }[];
};
