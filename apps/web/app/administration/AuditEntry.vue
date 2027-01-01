<script setup lang="ts">
import {
  actionOf,
  laterSettingNameSchema,
  type AuditEvent,
  type AuditValue,
} from '@zukumi/model/service';
import { usePersonName } from '~/people/use-person-name';
import TeamMark from '~/teams/TeamMark.vue';
import { useAuditValue } from './use-audit-value';
import { useMoment } from './use-moment';

/** One line of the audit log. Ids are shown only where there is no name, or none for the reader. */
const { event } = defineProps<{ event: AuditEvent }>();

const text = useText();
const personName = usePersonName();
const moment = useMoment();
const valueText = useAuditValue();

const actor = computed(() => {
  if (event.actor === null) return text('administration.audit.nobody');
  const { person } = event.actor;
  const name = person === null ? text('administration.audit.former') : personName(person);
  return text('administration.audit.by', { name });
});

type Shown = AuditEvent['target'] | NonNullable<AuditEvent['from']>;

function kindOf({ type, named }: Shown): string {
  if (named !== undefined && type === 'link') {
    return text(`administration.audit.${named.isPersonalBoard ? 'personalLink' : 'boardLink'}`);
  }
  if (named?.isPersonalBoard === true) return text('administration.audit.personalBoard');
  return text(`administration.audit.targets.${type}`);
}

function described(shown: Shown): string | null {
  const { type, id, person, named } = shown;
  const unnamed =
    type === 'account' ? text(`administration.audit.${id === null ? 'unknown' : 'former'}`) : id;
  const name = person === null ? (named?.name ?? unnamed) : personName(person);
  if (name === null) return null;
  return text('administration.audit.target', { type: kindOf(shown), name });
}

/** The log and the organisation exist only once, so the action says enough. */
const target = computed(() => {
  const { type, id } = event.target;
  if (type === 'organization' || type === 'audit_log') return null;
  if (type === 'account' && id === event.actor?.id) return null;
  return described(event.target);
});

/** Whose role or right was changed. */
const about = computed(() => {
  if (event.about === null) return null;
  const { person } = event.about;
  const name = person === null ? text('administration.audit.former') : personName(person);
  return text('administration.audit.about', { name });
});

/** One line for each board and project. */
const ended = computed(() =>
  (event.ended ?? []).map(({ right, ...shown }) =>
    text('administration.audit.ended', {
      target: described({ ...shown, person: null }) ?? shown.id,
      right: valueText(right),
    }),
  ),
);

const change = computed(() => {
  const { before, after, from, to } = event;
  const show = (value: AuditValue | null, reference: Shown | undefined) => {
    if (reference !== undefined) return described(reference);
    return value === null ? null : valueText(value);
  };
  const [old, now] = [show(before, from), show(after, to)];
  if (old === null || now === null) return old ?? now;
  return text('administration.audit.change', { before: old, after: now });
});

/** Null also if this tab does not know the setting yet. */
const laterSetting = computed(() => {
  if (event.laterSetting === undefined) return null;
  const { setting, before, after } = event.laterSetting;
  const known = laterSettingNameSchema.safeParse(setting);
  if (!known.success) return null;
  const show = (value: boolean) => valueText({ setting: known.data, value });
  return text('administration.audit.change', { before: show(before), after: show(after) });
});

type LinkEnds = NonNullable<AuditEvent['linkEnds']>['before'];

function validity({ expiresAt, viewOnlyFrom }: LinkEnds): string {
  const end = moment(expiresAt);
  return viewOnlyFrom === null
    ? text('links.until', { date: end })
    : text('links.untilThenView', { date: moment(viewOnlyFrom), end });
}

const linkEnds = computed(() => {
  if (event.linkEnds === undefined) return null;
  const { before, after } = event.linkEnds;
  return text('administration.audit.change', { before: validity(before), after: validity(after) });
});
</script>

<template>
  <li class="flex flex-col gap-x-6 py-3 sm:flex-row">
    <time :datetime="event.at" class="text-small text-ink-soft sm:w-52 sm:shrink-0">
      {{ moment(event.at) }}
    </time>
    <div class="min-w-0 flex-1">
      <p class="text-label">
        {{ text(`administration.audit.action.${actionOf(event)}`) }}
      </p>
      <p class="break-words">{{ actor }}</p>
      <p v-if="target" class="flex items-center gap-1.5 text-small text-ink-soft">
        <TeamMark v-if="event.target.named?.team" :team="event.target.named.team" class="size-5!" />
        <span class="min-w-0 break-words">{{ target }}</span>
      </p>
      <p v-if="about" class="text-small break-words text-ink-soft">{{ about }}</p>
      <p v-if="change" class="text-small break-words text-ink-soft">{{ change }}</p>
      <p v-if="laterSetting" class="text-small break-words text-ink-soft">{{ laterSetting }}</p>
      <p v-if="linkEnds" class="text-small break-words text-ink-soft">{{ linkEnds }}</p>
      <p v-for="right in ended" :key="right" class="text-small break-words text-ink-soft">
        {{ right }}
      </p>
    </div>
  </li>
</template>
