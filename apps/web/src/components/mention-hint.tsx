import { useTranslations } from 'next-intl';

/** Under a message box: how to bring somebody in. */
export function MentionHint() {
  const t = useTranslations('mentions');
  return <p className="text-sm text-muted-foreground">{t('hint')}</p>;
}
