import { Link } from 'wouter';
import { Page } from '../components/Shell';
import { Empty, Panel } from '../components/ui';
import { useI18n, type Key } from '../i18n';

/** Pages whose data source is not connected yet: say what is missing and where to fix it. */
export default function Placeholder({ title, empty, body, settings = true }: { title: Key; empty: Key; body: Key; settings?: boolean }) {
  const { t } = useI18n();
  return (
    <Page title={t(title)}>
      <Panel>
        <Empty
          title={t(empty)}
          body={t(body)}
          actions={settings ? <Link href="/settings" className="btn">{t('c.go_settings')}</Link> : undefined}
        />
      </Panel>
    </Page>
  );
}
