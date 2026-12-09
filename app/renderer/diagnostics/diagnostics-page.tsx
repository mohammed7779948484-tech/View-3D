/**
 * Diagnostics: the owner's one-click layout speed test (the automatic layout in its Web Worker). The legacy 3D
 * speed test went with the legacy 3D view (plan step 4); Pascal's own speed is measured in decisions/0008.
 */
import { useTranslation } from 'react-i18next';
import { LayoutSpeedTest } from './layout-speed-test';

export function DiagnosticsPage({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  return (
    <section className="diagnostics">
      <h2>{t('diagnostics.title')}</h2>
      <div className="actions">
        <button type="button" onClick={onBack}>
          {t('diagnostics.back')}
        </button>
      </div>
      <LayoutSpeedTest />
    </section>
  );
}
