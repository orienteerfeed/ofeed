import { useTranslation } from 'react-i18next';
import { ErrorStateView } from './ErrorStateView';

export const NotFoundPage = () => {
  const { t } = useTranslation();
  return (
    <ErrorStateView
      code="404"
      art="flag"
      seed="ofeed-404"
      title={t('Pages.ErrorPages.NotFound.Title')}
      description={t('Pages.ErrorPages.NotFound.Description')}
    />
  );
};
