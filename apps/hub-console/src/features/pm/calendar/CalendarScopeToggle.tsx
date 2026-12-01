import { SegToggle } from '../../../components/SegToggle';
import { useI18n } from '../../../i18n';
import type { TeamCalendarScope } from './model';

export type { TeamCalendarScope } from './model';

export function CalendarScopeToggle({ value, onChange }: {
  value: TeamCalendarScope;
  onChange: (value: TeamCalendarScope) => void;
}): JSX.Element {
  const { t } = useI18n();
  return <SegToggle
    value={value}
    options={[
      { value: 'group', label: t('calendar.scope.group') },
      { value: 'team', label: t('calendar.scope.team') },
    ]}
    onChange={onChange}
    ariaLabel={t('calendar.scope.aria')}
  />;
}
