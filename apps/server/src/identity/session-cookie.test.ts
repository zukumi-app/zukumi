import { expect, it } from 'vitest';
import { SessionCookie } from './session-cookie.ts';

const token = 'a'.repeat(43);
const local = new SessionCookie(new URL('http://127.0.0.1:7440'));
const secure = new SessionCookie(new URL('https://localhost'));

it('with HTTPS should write a cookie that only this host can set and read', () => {
  expect(secure.write(token, 60)).toBe(
    `__Host-zukumi_session=${token}; Max-Age=60; Path=/; HttpOnly; SameSite=Lax; Secure`,
  );
});

it('with HTTP on the own machine should leave out what browsers refuse there', () => {
  expect(local.write(token, 60)).toBe(
    `zukumi_session=${token}; Max-Age=60; Path=/; HttpOnly; SameSite=Lax`,
  );
});

it('with a removal should end the lifetime at once', () => {
  expect(local.remove()).toBe('zukumi_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax');
});

it('with other cookies around should find the session', () => {
  const cookie = `theme=dark; zukumi_session=${token};other=1`;

  expect(local.read({ cookie })).toBe(token);
});

it.each([
  ['no header', undefined],
  ['only other cookies', 'theme=dark'],
  ['a similar name', `xzukumi_session=${token}`],
  ['a token that is too short', 'zukumi_session=abc'],
  ['a token with foreign characters', `zukumi_session=${'a'.repeat(42)}"`],
  ['two cookies of the same name', `zukumi_session=${token}; zukumi_session=${token}`],
])('with %s should find no session', (_case, cookie) => {
  expect(local.read({ ...(cookie !== undefined && { cookie }) })).toBeNull();
});
