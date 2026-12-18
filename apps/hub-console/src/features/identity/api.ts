import {
  MembersResponseSchema, RosterImportReportSchema, RosterPreviewResponseSchema, SessionResponseSchema,
  SetMemberRoleResponseSchema, SetProjectManagerResponseSchema,
  type MemberPublic, type RosterImportReport, type RosterImportRow, type RosterPreviewResponse,
  type SessionResponse, type SetMemberRoleRequest, type SetMemberRoleResponse,
  type SetProjectManagerRequest, type SetProjectManagerResponse,
} from '@teamhub/hub-contracts';
import type { HttpContext } from '../../api/http';
import { fetchJson, postFormData, postJson, sendJson } from '../../api/http';

export interface IdentitySegment {
  getMembers(): Promise<{ members: MemberPublic[] }>;
  getSession(): Promise<SessionResponse>;
  logout(): Promise<SessionResponse>;
  setMemberRole(id: string, req: SetMemberRoleRequest): Promise<SetMemberRoleResponse>;
  setMemberProjectManager(id: string, req: SetProjectManagerRequest): Promise<SetProjectManagerResponse>;
  rosterTemplateUrl(): string;
  importRoster(file: File): Promise<RosterImportReport>;
  previewRoster(file: File): Promise<RosterPreviewResponse>;
  importRosterRows(rows: RosterImportRow[]): Promise<RosterImportReport>;
}

export function createIdentitySegment(ctx: HttpContext): IdentitySegment {
  const { baseUrl, fetcher, writeToken } = ctx;
  return {
    async getMembers() { return fetchJson(`${baseUrl}/api/members`, MembersResponseSchema, fetcher); },
    async getSession() { return fetchJson(`${baseUrl}/api/session`, SessionResponseSchema, fetcher); },
    async logout() { return sendJson('DELETE', `${baseUrl}/api/session`, undefined, SessionResponseSchema, fetcher, writeToken); },
    async setMemberRole(id, req) {
      return sendJson('PUT', `${baseUrl}/api/members/${encodeURIComponent(id)}/role`, req, SetMemberRoleResponseSchema, fetcher, writeToken);
    },
    async setMemberProjectManager(id, req) {
      return sendJson('PUT', `${baseUrl}/api/members/${encodeURIComponent(id)}/project-manager`, req, SetProjectManagerResponseSchema, fetcher, writeToken);
    },
    rosterTemplateUrl() { return `${baseUrl}/api/roster/template`; },
    async importRoster(file) { return postFormData(`${baseUrl}/api/roster/import`, file, RosterImportReportSchema, fetcher, writeToken); },
    async previewRoster(file) { return postFormData(`${baseUrl}/api/roster/preview`, file, RosterPreviewResponseSchema, fetcher, writeToken); },
    async importRosterRows(rows) { return postJson(`${baseUrl}/api/roster/import`, { rows }, RosterImportReportSchema, fetcher, writeToken); },
  };
}
