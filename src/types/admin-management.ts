import type { AdminStaffListItem } from "./domain";
export interface StaffAccountResult {
  staff: AdminStaffListItem;
  login_required: boolean;
  audit_log_id: string;
}
export interface ClassItem {
  id: string;
  name: string;
  status: "ACTIVE" | "INACTIVE";
  created_at: string;
  updated_at: string;
}
export interface AcademicPeriodItem {
  id: string;
  code: string;
  label: string;
  starts_on: string;
  ends_on: string;
  status: "ACTIVE" | "INACTIVE";
  created_at: string;
  updated_at: string;
}
export interface ClassPayload {
  name: string;
  status: "ACTIVE" | "INACTIVE";
  expected_updated_at?: string;
}
export interface AcademicPeriodPayload {
  code: string;
  label: string;
  starts_on: string;
  ends_on: string;
  status: "ACTIVE" | "INACTIVE";
  expected_updated_at?: string;
}
export interface CatalogListQuery {
  search?: string;
  status?: "ACTIVE" | "INACTIVE";
  page?: number;
  page_size?: number;
  sort_by?: string;
  sort_order?: "asc" | "desc";
}
