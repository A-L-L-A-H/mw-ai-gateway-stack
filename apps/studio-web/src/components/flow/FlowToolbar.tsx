import { useI18n } from '../../i18n/index.ts';

export function FlowToolbar({ name, onName, onSave, onValidate, onTest, onReset }: {
  name: string;
  onName: (name: string) => void;
  onSave: () => void;
  onValidate: () => void;
  onTest: () => void;
  onReset: () => void;
}): React.JSX.Element {
  const { t } = useI18n();
  return (
    <section aria-label={t('studio.toolbar')} className="panel stack">
      <div className="field"><label htmlFor="flow-name">{t('studio.name')}</label>
        <input id="flow-name" value={name} onChange={(e) => onName(e.target.value)} /></div>
      <div className="row">
        <button type="button" className="btn btn-primary" onClick={onSave}>{t('studio.save')}</button>
        <button type="button" className="btn" onClick={onValidate}>{t('studio.validate')}</button>
        <button type="button" className="btn" onClick={onTest}>{t('studio.test')}</button>
        <button type="button" className="btn" onClick={onReset}>{t('studio.reset')}</button>
      </div>
    </section>
  );
}
