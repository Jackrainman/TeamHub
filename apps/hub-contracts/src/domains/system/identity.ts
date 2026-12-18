import { z } from 'zod';
import { MemberRoleSchema } from '../tasks/model.js';

export const SessionIdentitySchema = z.object({
  memberId: z.string().min(1),
  displayName: z.string().min(1),
  groupId: z.string().min(1),
  role: MemberRoleSchema,
  projectManager: z.boolean().optional(),
  readOnly: z.boolean().default(false),
});
export const SessionResponseSchema = z.object({
  mode: z.enum(['anonymous', 'identity']),
  session: SessionIdentitySchema.nullable(),
});
export type SessionIdentity = z.infer<typeof SessionIdentitySchema>;
export type SessionResponse = z.infer<typeof SessionResponseSchema>;
