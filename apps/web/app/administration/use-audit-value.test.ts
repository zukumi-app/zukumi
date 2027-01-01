import type { AuditValue } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { useAuditValue } from './use-audit-value';

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ locale: { value: 'de' } }));
  vi.stubGlobal('useFormats', () => ({ value: 'de-DE' }));
  vi.stubGlobal(
    'useText',
    () =>
      (key: string, values: Record<string, string> = {}) =>
        [key, ...Object.values(values)].join(' | '),
  );
  return () => {
    vi.unstubAllGlobals();
  };
});

it.each([
  ['a right', 'edit', 'share.rights.edit'],
  ['no right', 'none', 'administration.audit.noAccess'],
  ['a role', 'admin', 'role.admin'],
  ['a switch that is on', true, 'administration.audit.on'],
  ['a switch that is off', false, 'administration.audit.off'],
  ['a large number', 1000, '1.000'],
  ['full access', 'full', 'share.rights.full'],
  ['the right to view', 'view', 'share.rights.view'],
  ['the right to comment', 'comment', 'share.rights.comment'],
  ['the role of an owner', 'owner', 'role.owner'],
  ['the role of a member', 'member', 'role.member'],
  ['the role of a guest', 'guest', 'role.guest'],
  ['the owner being away as a reason', 'owner_absent', 'access.reason.owner_absent'],
  ['a request for support as a reason', 'support_request', 'access.reason.support_request'],
  ['security as a reason', 'security', 'access.reason.security'],
  ['a legal reason', 'legal', 'access.reason.legal'],
  ['what somebody can do now', { person: 'jonas', value: 'edit' }, 'share.rights.edit'],
  ['a right taken away', { person: 'jonas', value: null }, 'administration.audit.nothing'],
] satisfies [string, AuditValue, string][])(
  'VWC-01, SPR-05 AK1: with %s should say it in the words of the interface',
  (_case, value, expected) => {
    expect(useAuditValue()(value)).toBe(expected);
  },
);

it('VWC-01: with a setting changed should name both the setting and its value', () => {
  const shown = useAuditValue()({ setting: 'defaultLanguage', value: 'de' });

  expect(shown).toBe(
    'administration.audit.setting | administration.settings.defaultLanguage.label | Deutsch',
  );
});

it('VWC-01: with a setting that is recorded apart should name it as the others', () => {
  const shown = useAuditValue()({ setting: 'allowsHidingPointer', value: false });

  expect(shown).toBe(
    'administration.audit.setting | administration.settings.allowsHidingPointer.label | administration.audit.off',
  );
});

it('VWC-01: with a plugin switched on should call it by its name', () => {
  const shown = useAuditValue()({ setting: 'plugins.markdown', value: true });

  expect(shown).toBe(
    'administration.audit.setting | administration.plugins.recorded | Markdown | administration.audit.on',
  );
});

it('VWC-01: with a free text changed should say that its value is not recorded', () => {
  const shown = useAuditValue()({ setting: 'name', value: null });

  expect(shown).toContain('administration.audit.notRecorded');
});
