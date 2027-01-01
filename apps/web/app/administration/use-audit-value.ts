import { languages } from '@zukumi/model';
import type {
  AuditValue,
  LaterSettingName,
  PluginName,
  PluginSettingName,
  SettingName,
} from '@zukumi/model/service';
import { describeLanguage } from '../../i18n/languages';
import { usePluginTexts } from './use-plugin-texts';

const rights = ['view', 'comment', 'edit', 'full'] as const;
const roles = ['owner', 'admin', 'member', 'guest'] as const;
const reasons = ['owner_absent', 'support_request', 'security', 'legal'] as const;

const pluginOfSetting: Readonly<Record<PluginSettingName, PluginName>> = {
  'plugins.markdown': 'markdown',
  'plugins.code': 'code',
};

function isPluginSetting(setting: string): setting is PluginSettingName {
  return Object.hasOwn(pluginOfSetting, setting);
}

type Single = string | number | boolean;

/** Also a setting that is recorded apart from the others. */
type Recorded = AuditValue | { setting: LaterSettingName; value: boolean };

/** Says a recorded code or number in the language of the person. */
export function useAuditValue(): (value: Recorded) => string {
  const text = useText();
  const formats = useFormats();
  const pluginTexts = usePluginTexts();

  function single(value: Single): string {
    if (typeof value === 'number') return new Intl.NumberFormat(formats.value).format(value);
    if (typeof value === 'boolean') {
      return text(value ? 'administration.audit.on' : 'administration.audit.off');
    }
    return named(value);
  }

  function named(value: string): string {
    if (value === 'none') return text('administration.audit.noAccess');
    const right = rights.find((each) => each === value);
    if (right !== undefined) return text(`share.rights.${right}`);
    const role = roles.find((each) => each === value);
    if (role !== undefined) return text(`role.${role}`);
    const reason = reasons.find((each) => each === value);
    if (reason !== undefined) return text(`access.reason.${reason}`);
    const language = languages.find((code) => code === value);
    return language === undefined ? value : describeLanguage(language).name;
  }

  function settingNamed(setting: SettingName | LaterSettingName): string {
    if (!isPluginSetting(setting)) return text(`administration.settings.${setting}.label`);
    const { name } = pluginTexts(pluginOfSetting[setting]);
    return text('administration.plugins.recorded', { name });
  }

  return (value) => {
    if (typeof value !== 'object') return single(value);
    if ('person' in value) {
      return value.value === null ? text('administration.audit.nothing') : single(value.value);
    }
    return text('administration.audit.setting', {
      setting: settingNamed(value.setting),
      value: value.value === null ? text('administration.audit.notRecorded') : single(value.value),
    });
  };
}
