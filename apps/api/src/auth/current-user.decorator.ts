import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/** Extracts the verified JWT payload (`{ sub, email, roles }`) set by AuthGuard. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): { sub: string; email: string; roles: string[] } =>
    ctx.switchToHttp().getRequest().user,
);
