export type FinancialInsight = {
  kind:
    | "cardDue"
    | "negative"
    | "essentials"
    | "emergency"
    | "spending"
    | "goal"
    | "irregular"
    | "positive";
  amount?: number;
  action:
    | "/accounts"
    | "/transactions"
    | "/settings"
    | "/plan"
    | "/analytics"
    | "/goals";
};
