// Public MOD-14 contract types; no server-only imports.
export const correctionFields = [
  "representative_name",
  "return_representative_name",
  "return_inspections.note",
] as const;
export type CorrectionField = (typeof correctionFields)[number];
export interface CorrectionPayload {
  reason: string;
  correction: { field: CorrectionField; expected_value: string | null; new_value: string | null };
}
export interface CorrectionContext {
  transaction_id: string;
  entity_type: "LOAN";
  booking_id: string;
  loan_status: "ACTIVE" | "RETURNED";
  fields: Array<{
    field: CorrectionField;
    value: string | null;
    eligible: boolean;
    restriction: string | null;
    value_type: "string";
    nullable: boolean;
    max_length: number;
  }>;
}
export interface CorrectionResult {
  transaction_id: string;
  entity_type: "LOAN";
  field: CorrectionField;
  before: string | null;
  after: string | null;
  audit_log_id: string;
}
