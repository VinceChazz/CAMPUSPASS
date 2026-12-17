import { HttpStatus } from '@nestjs/common';
import { LoginLockout } from './login-lockout';

describe('LoginLockout', () => {
  let now = 1_000_000;
  let lockout: LoginLockout;

  beforeEach(() => {
    now = 1_000_000;
    lockout = new LoginLockout(3, 60_000, () => now);
  });

  it('locks an account after the failure budget is spent, and only that account', () => {
    lockout.recordFailure('a@example.edu');
    lockout.recordFailure('a@example.edu');
    lockout.recordFailure('a@example.edu');
    expect(() => lockout.assertNotLocked('a@example.edu')).toThrow(
      expect.objectContaining({ status: HttpStatus.TOO_MANY_REQUESTS }),
    );
    expect(() => lockout.assertNotLocked('b@example.edu')).not.toThrow();
  });

  it('unlocks when the window expires', () => {
    for (let i = 0; i < 3; i += 1) lockout.recordFailure('a@example.edu');
    now += 60_000;
    expect(() => lockout.assertNotLocked('a@example.edu')).not.toThrow();
  });

  it('a success clears the failure record', () => {
    lockout.recordFailure('a@example.edu');
    lockout.recordFailure('a@example.edu');
    lockout.reset('a@example.edu');
    lockout.recordFailure('a@example.edu');
    expect(() => lockout.assertNotLocked('a@example.edu')).not.toThrow();
  });

  it('starts a fresh window after expiry instead of accumulating forever', () => {
    lockout.recordFailure('a@example.edu');
    now += 60_000;
    lockout.recordFailure('a@example.edu');
    lockout.recordFailure('a@example.edu');
    expect(() => lockout.assertNotLocked('a@example.edu')).not.toThrow();
  });
});
