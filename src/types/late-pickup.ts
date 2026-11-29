export interface LatePickupPayload {
  reason: string;
  confirmed: true;
  qr_payload: string;
  received_by: "KOMTING" | "REPRESENTATIVE";
  representative_name?: string | null;
  note?: string | null;
}
export interface LatePickupPreview {
  eligible: boolean;
  reasons: string[];
  booking_id: string;
  server_time: string;
  deadline_at?: string;
  requires_confirmation: true;
}
export interface LatePickupResult {
  booking: { id: string; status: "FULFILLED" };
  loan: { id: string; status: "ACTIVE"; picked_up_at: string };
  projector: { id: string; physical_status: "BORROWED" };
  authorization: {
    id: string;
    mode: "IMMEDIATE_SINGLE_USE";
    authorized_at: string;
    consumed_at: string;
  };
  audit_log_ids: string[];
}
