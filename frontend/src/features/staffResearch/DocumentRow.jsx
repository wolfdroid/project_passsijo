import { StatusBadge } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { ListCard } from '../staff/StaffParts.jsx';
import { RESEARCH_MESSAGES } from './messages.js';
import { accessWord, DOCUMENT_STATUS_TONES, docStatusWord, typeWord, versionStatusWord } from './staffResearchModel.js';

/** One document of the list (FigCraft s72): the title (a link), the status of the DOCUMENT, its number, the type, who can read it, the newest version's state and the stocks. No text of the PDF. */
export function DocumentRow({ document }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  const latest = document.latestVersion;
  return (
    <ListCard
      icon="description"
      tone={document.status === 'WITHDRAWN' ? 'quiet' : 'calm'}
      title={<StaffLink to={`/staff/riset/${document.documentId}`}>{document.title}</StaffLink>}
      badge={<StatusBadge tone={DOCUMENT_STATUS_TONES[document.status] ?? 'netral'}>{docStatusWord(document.status, language)}</StatusBadge>}
      meta={[
        { icon: 'receipt-long', label: t('number'), value: `#${document.documentId}` },
        { icon: 'category', label: t('type'), value: typeWord(document.documentType, language) },
        { icon: 'lock', label: t('who'), value: accessWord(document.accessClass, language) },
        { icon: 'history', label: t('latest'), value: latest ? t('versionState', { version: latest.versionNo, status: versionStatusWord(latest.status, language) }) : t('noVersion') },
        document.symbols.length > 0 ? { icon: 'trending-up', label: t('stocks'), value: document.symbols.join(', ') } : null,
      ]}
    />
  );
}
