import { StatusBadge, Timestamp } from '../../components/index.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { Fact } from './ResearchParts.jsx';
import { DOCUMENT_STATUS_TONES, VERSION_STATUS_TONES, accessWord, docStatusWord, typeWord, versionStatusWord } from './staffResearchModel.js';

/** One document of the list (FigCraft s72): the title (a link), the type and the access class in words, the status of the DOCUMENT and the newest version's state, the stocks and the creation time. No text of the PDF. */
export function DocumentRow({ document }) {
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-card bg-panel p-5 shadow-card">
      <StaffLink to={`/staff/riset/${document.documentId}`} className="mo-ulink focus-ring inline-flex min-h-11 min-w-0 items-center rounded-sm px-1 text-label font-bold text-ink underline break-words">{document.title}</StaffLink>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={DOCUMENT_STATUS_TONES[document.status] ?? 'netral'}>Dokumen: {docStatusWord(document.status)}</StatusBadge>
        {document.latestVersion ? <StatusBadge tone={VERSION_STATUS_TONES[document.latestVersion.status] ?? 'netral'}>Versi: {versionStatusWord(document.latestVersion.status)}</StatusBadge> : <span className="text-caption text-ink-2">Belum ada versi.</span>}
      </div>
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        <Fact label="Nomor dokumen">#{document.documentId}</Fact>
        <Fact label="Jenis">{typeWord(document.documentType)}</Fact>
        <Fact label="Siapa yang boleh membaca">{accessWord(document.accessClass)}</Fact>
        <Fact label="Versi terbaru">{document.latestVersion ? `Versi ${document.latestVersion.versionNo} · ${versionStatusWord(document.latestVersion.status)}` : 'Belum ada versi'}</Fact>
        <Fact label="Penerbit">{document.publisher}</Fact>
        <Fact label="Dibuat"><Timestamp value={document.createdAt} /></Fact>
        {document.symbols.length > 0 ? <Fact label="Saham">{document.symbols.join(', ')}</Fact> : null}
      </dl>
    </li>
  );
}
