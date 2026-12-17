import { z } from 'zod';
import { MemberPublicSchema, MemberRoleSchema } from './model.js';

export const CreateGroupRequestSchema = z.object({ name: z.string().trim().min(1) });
export const RenameGroupRequestSchema = CreateGroupRequestSchema;
export const SetMemberRoleRequestSchema = z.object({ role: MemberRoleSchema });
export const SetMemberRoleResponseSchema = z.object({ member: MemberPublicSchema });
export const SetProjectManagerRequestSchema = z.object({ projectManager: z.boolean() });
export const SetProjectManagerResponseSchema = SetMemberRoleResponseSchema;

export type CreateGroupRequest = z.infer<typeof CreateGroupRequestSchema>;
export type RenameGroupRequest = z.infer<typeof RenameGroupRequestSchema>;
export type SetMemberRoleRequest = z.infer<typeof SetMemberRoleRequestSchema>;
export type SetMemberRoleResponse = z.infer<typeof SetMemberRoleResponseSchema>;
export type SetProjectManagerRequest = z.infer<typeof SetProjectManagerRequestSchema>;
export type SetProjectManagerResponse = z.infer<typeof SetProjectManagerResponseSchema>;
