import { useId } from 'react';
import { Button, FormField } from '../../components/index.js';
import { ACCESS_CLASSES, DOCUMENT_TYPES } from '../../utils/staffResearchContract.js';
import { AREA, Choice, FIELD } from './ResearchParts.jsx';
import { ACCESS_WORDS, typeWord } from './staffResearchModel.js';

/**
 * The form of a research document, for a new one and for changing one. NOTHING IS CHOSEN FOR THE PERSON: the type and the access class are explicit choices, every field says what the server takes (limits in characters and bytes), the stocks are typed
 * as codes (there is no stock search in the contract) and the address must be https. Changing the ACCESS CLASS says what that does (it applies to every version at once). The form sends nothing itself: it calls `onSubmit`, and the screen reads the
 * result. Text is drawn and kept as plain text.
 * @param {{ draft: object, onDraft: (patch: object) => void, problems: Record<string, string>, disabled: boolean, submitting: boolean, submitLabel: string, onSubmit: () => void, accessChanged?: boolean, extraAction?: import('react').ReactNode }} props
 */
export function DocumentForm({ draft, onDraft, problems, disabled, submitting, submitLabel, onSubmit, accessChanged = false, extraAction = null }) {
  const group = useId();
  return (
    <form noValidate className="flex min-w-0 flex-col gap-4" aria-label="Formulir dokumen riset" onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
      {problems.form ? <p role="alert" className="text-label text-loss">{problems.form}</p> : null}
      <FormField label="Judul" required error={problems.title} hint="Paling banyak 200 karakter dan 200 byte.">
        {({ invalid, ...control }) => <input {...control} value={draft.title} onChange={(event) => onDraft({ title: event.target.value })} disabled={disabled} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
      </FormField>
      <FormField label="Nama penerbit" required error={problems.publisher} hint="Nama penerbit yang tampil di dokumen, contoh BIONS Riset. Bukan peran staf Penerbit riset. Paling banyak 200 karakter.">
        {({ invalid, ...control }) => <input {...control} value={draft.publisher} onChange={(event) => onDraft({ publisher: event.target.value })} disabled={disabled} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
      </FormField>
      <FormField label="Jenis dokumen" required error={problems.documentType} hint="Ide trading, Ringkasan pasar, Emiten, Sektor, Keterbukaan informasi, atau Edukasi.">
        {({ invalid, ...control }) => (
          <select {...control} value={draft.documentType ?? ''} onChange={(event) => onDraft({ documentType: event.target.value === '' ? null : event.target.value })} disabled={disabled} aria-invalid={invalid ? 'true' : undefined} className={FIELD}>
            <option value="">Pilih jenis dokumen</option>
            {DOCUMENT_TYPES.map((type) => <option key={type} value={type}>{typeWord(type)}</option>)}
          </select>
        )}
      </FormField>
      <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={problems.accessClass ? `${group}-problem` : undefined}>
        <legend className="mb-1 text-label font-bold text-ink">Siapa yang boleh membaca (wajib dipilih)</legend>
        {ACCESS_CLASSES.map((access) => <Choice key={access} name={group} value={access} checked={draft.accessClass === access} disabled={disabled} onChange={() => onDraft({ accessClass: access })} title={ACCESS_WORDS[access].label}>{ACCESS_WORDS[access].about}</Choice>)}
        {problems.accessClass ? <p id={`${group}-problem`} role="alert" className="text-label text-loss">{problems.accessClass}</p> : null}
        {accessChanged ? <p role="status" className="rounded-md border-2 border-dashed border-warning bg-warning-soft px-3 py-2 text-label font-bold text-warning">Pengaturan siapa yang boleh membaca berubah: berlaku untuk SEMUA versi dokumen sekaligus, termasuk yang sudah terbit. Nasabah yang tidak lagi berhak langsung tidak dapat membacanya.</p> : null}
      </fieldset>
      <FormField label="Referensi lisensi" required error={problems.licenseReference} hint="Paling banyak 500 karakter.">
        {({ invalid, ...control }) => <input {...control} value={draft.licenseReference} onChange={(event) => onDraft({ licenseReference: event.target.value })} disabled={disabled} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
      </FormField>
      <FormField label="Alamat sumber (opsional)" error={problems.canonicalUrl} hint="Harus diawali https://. Tidak dijadikan tautan di halaman nasabah.">
        {({ invalid, ...control }) => <input {...control} inputMode="url" value={draft.canonicalUrl} onChange={(event) => onDraft({ canonicalUrl: event.target.value })} disabled={disabled} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
      </FormField>
      <FormField label="Kode saham (opsional)" error={problems.symbols} hint="Pisahkan dengan koma atau spasi, paling banyak 10, masing-masing sekali. Hanya huruf besar dan angka, 1 sampai 12 karakter. Server memeriksa apakah kodenya dikenal.">
        {({ invalid, ...control }) => <textarea {...control} rows={2} value={draft.symbols} onChange={(event) => onDraft({ symbols: event.target.value })} disabled={disabled} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA.replace('min-h-28', 'min-h-16')} />}
      </FormField>
      <div className="flex flex-wrap items-center gap-3"><Button type="submit" loading={submitting} loadingLabel="Menyimpan…" disabled={disabled}>{submitLabel}</Button>{extraAction}</div>
    </form>
  );
}
