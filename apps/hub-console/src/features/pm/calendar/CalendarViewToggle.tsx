import { SegToggle } from '../../../components/SegToggle';
import { useI18n } from '../../../i18n';
import type { CalendarView } from './scope-model';

export function CalendarViewToggle({ value, onChange }: {
  value: CalendarView;
  onChange: (value: CalendarView) => void;
}): JSX.Element {
  const { t } = useI18n();
  return <SegToggle value={value} options={[
    { value: 'a', label: t('calendar.view.a') },
    { value: 'b', label: t('calendar.view.b') },
    { value: 'c', label: t('calendar.view.c') },
  ]} onChange={onChange} ariaLabel={t('calendar.view.aria')} />;
}
