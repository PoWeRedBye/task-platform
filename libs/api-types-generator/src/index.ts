import identityDocument from '../openapi/identity-api.json' with { type: 'json' };
import openApiDocument from '../openapi/task-platform-api.json' with { type: 'json' };
import type { components as IdentityComponents } from './identity-open-api-schema.js';
import type { components } from './task-platform-open-api-schema.js';

export type { paths } from './task-platform-open-api-schema.js';
export type { paths as IdentityPaths } from './identity-open-api-schema.js';
export { HealthStatus } from './task-platform-open-api-schema.js';

type Schemas = components['schemas'];

export type TaskDto = Schemas['TaskResponseDto'];
export type CreateTaskRequest = Schemas['CreateTaskRequestDto'];
export type HealthResponse = Schemas['HealthResponseDto'];
export type ApiErrorResponse = Schemas['ApiErrorResponseDto'];

type IdentitySchemas = IdentityComponents['schemas'];

export type ProfileDto = IdentitySchemas['ProfileResponseDto'];
export type GroupDto = IdentitySchemas['GroupResponseDto'];
export type MemberDto = IdentitySchemas['MemberResponseDto'];
export type InvitationDto = IdentitySchemas['InvitationResponseDto'];
export type ReceivedInvitationDto = IdentitySchemas['ReceivedInvitationResponseDto'];

/**
 * Contract limits read from the generated OpenAPI documents (source: the services' DTO
 * decorators), so client-side checks cannot drift from server-side validation.
 */
export const TASK_TITLE_MAX_LENGTH: number =
  openApiDocument.components.schemas.CreateTaskRequestDto.properties.title.maxLength;
export const GROUP_NAME_MAX_LENGTH: number =
  identityDocument.components.schemas.CreateGroupRequestDto.properties.name.maxLength;
