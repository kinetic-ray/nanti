import { useLocale } from './locale.js';

export function CreatorDraftStatus({ status, dirty, recovered, retry }: {
  status: ReturnType<typeof import('./use-creator-draft.js').useCreatorDraft>['status'];
  dirty: boolean;
  recovered?: boolean;
  retry?: () => void;
}) {
  const { language } = useLocale();
  const id = language === 'id';
  if (status === 'conflict') return <p className="aw-error" role="alert">{id
    ? 'Draf berubah di tab lain. Salin perubahanmu sebelum memuat ulang untuk membuka draf terbaru.'
    : 'The draft changed in another tab. Copy your changes before reloading to open the latest draft.'}</p>;
  if (status === 'error') return <div className="aw-error" role="alert">
    <p>{id ? 'Cadangan di perangkat ini tidak tersedia.' : 'Draft backup is unavailable on this device.'}
      {dirty && (id ? ' Simpan ke akun sebelum keluar.' : ' Save to your account before leaving.')}</p>
    {retry && <button type="button" onClick={retry}>{id ? 'Coba simpan cadangan lagi' : 'Retry draft backup'}</button>}
  </div>;
  const message = dirty && status === 'writing' ? (id ? 'Menyimpan cadangan di perangkat ini…' : 'Backing up on this device…')
    : dirty && (status === 'stored' || recovered) ? (id ? 'Draf tersedia di perangkat ini.' : 'Draft backed up on this device.')
      : '';
  return <p className="aw-draft-feedback" role="status">{message}</p>;
}
