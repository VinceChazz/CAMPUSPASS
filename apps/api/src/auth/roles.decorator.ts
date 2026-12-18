import { SetMetadata } from '@nestjs/common';
export const ROLES_KEY = 'campuspass:roles';
export type AppRole = 'ADMIN' | 'STUDENT' | 'STAFF' | 'ORGANIZER';
export const Roles = (...roles: AppRole[]) => SetMetadata(ROLES_KEY, roles);
