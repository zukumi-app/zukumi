import { languages, type AuditValue } from '@zukumi/model';
import { describeLanguage } from '../../i18n/languages';

type Single = Exclude<AuditValue, object> | string;

/** Says a recorded code or number in the language of the person. */
export function useAuditValue(): (value: AuditValue) => string {
  const text = useText();
  const formats = useFormats();

  function single(value: Single): string {
    if (typeof value === 'number') return new Intl.NumberFormat(formats.value).format(value);
    if (typeof value === 'boolean') {
      return text(value ? 'administration.audit.on' : 'administration.audit.off');
    }
    switch (value) {
      case 'none':
        return text('administration.audit.noAccess');
      case 'view':
      case 'comment':
      case 'edit':
      case 'full':
        return text(`share.rights.${value}`);
      case 'owner':
      case 'admin':
      case 'member':
      case 'guest':
        return text(`role.${value}`);
      case 'owner_absent':
      case 'support_request':
      case 'security':
      case 'legal':
        return text(`access.reason.${value}`);
      default: {
        const language = languages.find((code) => code === value);
        return language === undefined ? value : describeLanguage(language).name;
      }
    }
  }

  return (value) => {
    if (typeof value !== 'object') return single(value);
    if ('person' in value) {
      return value.value === null ? text('administration.audit.nothing') : single(value.value);
    }
    return text('administration.audit.setting', {
      setting: text(`administration.settings.${value.setting}.label`),
      value: value.value === null ? text('administration.audit.notRecorded') : single(value.value),
    });
  };
}
