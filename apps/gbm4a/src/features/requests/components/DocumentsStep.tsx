import { useEffect, useRef, useState } from 'react';
import { Button } from '@gbm/starman/button';
import type { RpcProfile, TicketSummary } from '@onboarding/contracts';
import { documentUploadTypes, classifyRpcDocumentType } from '@onboarding/contracts';
import { documentFileUrl } from '../api/tickets';
import { useDeleteDocument, useDocuments, useImportRpcDocument, useRpc, useUploadManualDocument } from '../hooks/useTickets';

const requiredClasses = ['acta_constitutiva', 'acta_asamblea', 'poderes', 'csf', 'estado_cuenta', 'domicilio'] as const;
type RequirementClass = (typeof requiredClasses)[number];
type SelectedFile = File | null;
function rpcDocuments(profile: RpcProfile | null | undefined, kind: RequirementClass) {
  return (profile?.documents ?? []).flatMap((document) => {
    const rawType = document.document_type;
    if (classifyRpcDocumentType(rawType) !== kind) return [];
    return [{ id: typeof document.id === 'string' ? document.id : null,
      name: typeof rawType === 'string' ? rawType : 'Trámite RPC',
      deed: typeof document.deed_number === 'string' ? document.deed_number : null }];
  });
}
function personName(person: Record<string, unknown>): string | null {
  const direct = typeof person.name === 'string' ? person.name.trim() : '';
  if (direct) return direct;
  const parts = [person.first_name, person.last_name].filter((part): part is string => typeof part === 'string' && Boolean(part.trim()));
  return parts.length ? parts.join(' ') : null;
}
async function encode(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return { name: file.name, type: file.type || 'application/octet-stream', contents: btoa(binary) };
}
function errorText(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const value = error as Record<string, unknown>;
    const message = [value.display_message, value.message, value.description].find((item) => typeof item === 'string' && item.trim());
    if (typeof message === 'string') {
      const field = typeof value.field === 'string' ? `${value.field}: ` : '';
      return `${field}${message}`;
    }
    try { return JSON.stringify(error); } catch { return 'Error de validación'; }
  }
  return String(error);
}
function ValidationErrors({ errors }: { errors: unknown[] | undefined }) {
  if (!errors?.length) return null;
  return <details className="document-validation-errors">
    <summary>Ver errores de validación ({errors.length})</summary>
    <ul>{errors.map((error, index) => <li key={index}>{errorText(error)}</li>)}</ul>
  </details>;
}

export function DocumentsStep({ ticket, submissionId, onBack, onContinue }: {
  ticket: TicketSummary; submissionId: string | null; onBack: () => void; onContinue: () => void;
}) {
  const rpc = useRpc(ticket.id);
  const documents = useDocuments(ticket.id);
  const importDocument = useImportRpcDocument(ticket.id);
  const uploadDocument = useUploadManualDocument(ticket.id);
  const removeDocument = useDeleteDocument(ticket.id);
  const uploadInputs = useRef<Partial<Record<RequirementClass, HTMLInputElement | null>>>({});
  const attemptedImports = useRef(new Set<string>());
  const [importStates, setImportStates] = useState<Record<string, 'loading' | 'error'>>({});
  const [ineCards, setIneCards] = useState<Array<{ id: number; mode: 'single' | 'separate'; personName: string; otherName: string; both: SelectedFile; front: SelectedFile; back: SelectedFile }>>([{ id: 1, mode: 'single', personName: '', otherName: '', both: null, front: null, back: null }]);
  const [nextIneId, setNextIneId] = useState(2);
  const [uploading, setUploading] = useState<Record<string, boolean>>({});
  const [uploadErrors, setUploadErrors] = useState<Record<string, string>>({});
  const [removeErrors, setRemoveErrors] = useState<Record<string, string>>({});
  const profile = rpc.data?.profile;
  const inePeople = [...new Set([
    ...(profile?.owners ?? []).map(personName),
    ...(profile?.legal_representatives ?? []).map(personName),
  ].filter((name): name is string => Boolean(name?.trim())).map((name) => name.trim()))];

  useEffect(() => {
    if (!submissionId || !profile?.documents || !documents.data) return;
    const knownIds = new Set(documents.data.map((document) => document.rpcDocumentId).filter(Boolean));
    const available = profile.documents.filter((document): document is Record<string, unknown> & { id: string } =>
      typeof document.id === 'string' && document.id.startsWith('mxd_') &&
      classifyRpcDocumentType(document.document_type) !== null && !knownIds.has(document.id) && !attemptedImports.current.has(document.id));
    if (!available.length) return;
    for (const document of available) attemptedImports.current.add(document.id);
    void (async () => { for (const document of available) {
      const id = document.id; setImportStates((current) => ({ ...current, [id]: 'loading' }));
      try { await importDocument.mutateAsync({ documentId: id }); setImportStates((current) => { const next = { ...current }; delete next[id]; return next; }); }
      catch { setImportStates((current) => ({ ...current, [id]: 'error' })); }
    } })();
  }, [documents.data, importDocument, profile, submissionId]);

  async function upload(key: string, documentClass: string, files: File[], ineMode?: 'single' | 'separate', validationName?: string) {
    if (!submissionId || uploading[key]) return;
    setUploading((state) => ({ ...state, [key]: true })); setUploadErrors((state) => ({ ...state, [key]: '' }));
    try { await uploadDocument.mutateAsync({ documentClass, ineMode, validationName, files: await Promise.all(files.map(encode)) }); }
    catch (error) { setUploadErrors((state) => ({ ...state, [key]: error instanceof Error ? error.message : 'No se pudo cargar el documento.' })); }
    finally { setUploading((state) => ({ ...state, [key]: false })); }
  }
  async function remove(documentId: string, key: string) {
    setRemoveErrors((state) => ({ ...state, [key]: '' }));
    try { await removeDocument.mutateAsync(documentId); }
    catch (error) { setRemoveErrors((state) => ({ ...state, [key]: error instanceof Error ? error.message : 'No se pudo quitar el archivo.' })); }
  }

  return <div className="documents-step">
    {rpc.isPending && <p className="company-state" role="status">Cargando matriz documental…</p>}
    {rpc.isError && <p className="error" role="alert">No se pudo consultar el perfil RPC guardado.</p>}
    <div className="document-requirements">
      {requiredClasses.map((kind) => {
        const metadata = documentUploadTypes[kind]; const found = rpcDocuments(profile, kind);
        const saved = documents.data?.filter((document) => document.class === kind) ?? [];
        const covered = saved.some((document) => document.status === 'valido' && document.validationStatus === 'valid');
        const hasDocument = saved.length > 0;
        const uploadKey = `manual-${kind}`;
        return <section className="document-requirement" key={kind}>
          <div className="document-requirement-heading"><div><h4>{metadata.label}</h4><p>{metadata.nivaType} / {metadata.nivaSubtype}</p></div>
            {hasDocument ? <span className={`document-status${covered ? ' document-status-covered' : ' document-status-invalid'}`}>{covered ? 'Cargado' : 'Requiere atención'}</span> : <div className="document-heading-upload">
              <input ref={(element) => { uploadInputs.current[kind] = element; }} className="document-file-input" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                aria-label={`Seleccionar archivo para ${metadata.label}`} onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void upload(`manual-${kind}`, kind, [file]);
                  event.target.value = '';
                }} />
              <Button type="button" variant="secondary" disabled={!submissionId || uploading[uploadKey]} onClick={() => uploadInputs.current[kind]?.click()}>{uploading[uploadKey] ? 'Cargando…' : 'Cargar documento'}</Button>
            </div>}
          </div>
          {found.map((item, index) => { const loaded = saved.find((document) => document.rpcDocumentId === item.id); return <div className="rpc-document-list" key={`${item.id ?? item.name}-${index}`}>
            <div className="rpc-document-entry"><div className="rpc-document-info"><span>{item.name}{item.deed ? ` · Escritura ${item.deed}` : ''}</span><small>{item.id ? `ID RPC ${item.id}` : 'Archivo aún no disponible en RPC'}</small></div>
              {item.id && !loaded && importStates[item.id] === 'loading' && <span className="rpc-document-loading" role="status"><span className="rpc-document-spinner" aria-hidden="true" />Descargando y cargando…</span>}
              {loaded?.id && <a className="rpc-document-action" href={documentFileUrl(ticket.id, loaded.id)}>Descargar</a>}
              {item.id && importStates[item.id] === 'error' && <button type="button" className="text-action rpc-document-action" onClick={() => { setImportStates((s) => ({ ...s, [item.id!]: 'loading' })); void importDocument.mutateAsync({ documentId: item.id! }).then(() => setImportStates((s) => { const next = { ...s }; delete next[item.id!]; return next; })).catch(() => setImportStates((s) => ({ ...s, [item.id!]: 'error' }))); }}>Reintentar RPC</button>}
            </div></div>; })}
          {uploadErrors[uploadKey] && <p className="error document-upload-error" role="alert">{uploadErrors[uploadKey]}</p>}
          {saved.filter((document) => document.source === 'upload').map((document) => <div className="document-upload-result" key={document.id}>
            <div className="uploaded-file-row"><p><strong>{document.fileName ?? metadata.label}</strong>: {document.status}{document.id && <> · <a href={documentFileUrl(ticket.id, document.id)}>Descargar</a></>}</p>
              <button type="button" className="document-remove-button" aria-label={`Quitar ${document.fileName ?? metadata.label}`} title="Quitar archivo" disabled={removeDocument.isPending} onClick={() => void remove(document.id, document.id)}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2m3 0-.8 14H5.8L5 6m4 4v6m6-6v6" /></svg>
              </button></div>
            {removeErrors[document.id] && <p className="error" role="alert">{removeErrors[document.id]}</p>}
            <ValidationErrors errors={document.validationErrors} />
          </div>)}
        </section>;
      })}
      <section className="document-requirement ine-requirement"><div className="document-requirement-heading"><div><h4>INE de propietarios reales o apoderados</h4><p>photo_identification / ine</p></div></div>
        <p className="document-requirement-note">Agrega un bloque por cada propietario real, apoderado o representante. Puedes subir un archivo que incluya ambos lados o elegir el frente y el reverso por separado.</p>
        <div className="ine-card-list">{ineCards.map((card, index) => <div className="ine-card" key={card.id}><div className="ine-card-heading"><strong>INE {index + 1}</strong>{ineCards.length > 1 && <button type="button" className="ine-remove" aria-label={`Eliminar INE ${index + 1}`} onClick={() => setIneCards((cards) => cards.filter((item) => item.id !== card.id))}>×</button>}</div>
          <label className="ine-person-field"><span>Titular de esta INE</span><select value={card.personName} onChange={(event) => setIneCards((cards) => cards.map((item) => item.id === card.id ? { ...item, personName: event.target.value, otherName: '' } : item))}><option value="">Seleccionar persona…</option>{inePeople.map((name) => <option key={name} value={name}>{name}</option>)}<option value="__other__">Otro</option></select></label>
          {card.personName === '__other__' && <label className="ine-person-field"><span>Nombre completo</span><input type="text" maxLength={200} value={card.otherName} onChange={(event) => setIneCards((cards) => cards.map((item) => item.id === card.id ? { ...item, otherName: event.target.value } : item))} placeholder="Escribe el nombre del titular" /></label>}
          <fieldset className="ine-upload-mode"><legend>¿Cómo están los lados de la INE?</legend><label><input type="radio" name={`ine-mode-${card.id}`} checked={card.mode === 'single'} onChange={() => setIneCards((cards) => cards.map((item) => item.id === card.id ? { ...item, mode: 'single' } : item))} /> Un archivo con ambos lados</label><label><input type="radio" name={`ine-mode-${card.id}`} checked={card.mode === 'separate'} onChange={() => setIneCards((cards) => cards.map((item) => item.id === card.id ? { ...item, mode: 'separate' } : item))} /> Frente y reverso por separado</label></fieldset>
          <div className="ine-file-grid">{card.mode === 'single' ? <label className="ine-file-picker"><span>INE completa</span><span className="ine-picker-button">{card.both?.name ?? 'Elegir archivo con ambos lados'}</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => setIneCards((cards) => cards.map((item) => item.id === card.id ? { ...item, both: event.target.files?.[0] ?? null } : item))} /></label> : (['front', 'back'] as const).map((side) => <label className="ine-file-picker" key={side}><span>{side === 'front' ? 'Frente' : 'Reverso'}</span><span className="ine-picker-button">{card[side]?.name ?? `Elegir ${side === 'front' ? 'frente' : 'reverso'}`}</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => setIneCards((cards) => cards.map((item) => item.id === card.id ? { ...item, [side]: event.target.files?.[0] ?? null } : item))} /></label>)}
            <Button className="ine-upload-button" type="button" variant="secondary" disabled={!(card.mode === 'single' ? card.both : card.front && card.back) || !submissionId || !card.personName || (card.personName === '__other__' && !card.otherName.trim()) || uploading[`ine-${card.id}`]} onClick={() => { const files = card.mode === 'single' ? (card.both ? [card.both] : []) : (card.front && card.back ? [card.front, card.back] : []); const validationName = card.personName === '__other__' ? card.otherName.trim() : card.personName; if (files.length && validationName) void upload(`ine-${card.id}`, 'ine', files, card.mode, validationName); }}>{uploading[`ine-${card.id}`] ? 'Cargando…' : 'Cargar INE'}</Button>
          </div>
          {uploadErrors[`ine-${card.id}`] && <p className="error" role="alert">{uploadErrors[`ine-${card.id}`]}</p>}
        </div>)}</div>
        <div className="ine-add-row"><Button type="button" variant="secondary" onClick={() => { setIneCards((cards) => [...cards, { id: nextIneId, mode: 'single', personName: '', otherName: '', both: null, front: null, back: null }]); setNextIneId((id) => id + 1); }}>Agregar INE</Button></div>
        {documents.data?.filter((document) => document.class === 'ine' && document.source === 'upload').map((document) => <div className="document-upload-result" key={document.id}>
          <div className="uploaded-file-row"><p><strong>{document.fileName ?? 'INE'}</strong>: {document.status}{document.id && <> · <a href={documentFileUrl(ticket.id, document.id)}>Descargar</a></>}</p>
            <button type="button" className="document-remove-button" aria-label={`Quitar ${document.fileName ?? 'INE'}`} title="Quitar archivo" disabled={removeDocument.isPending} onClick={() => void remove(document.id, document.id)}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2m3 0-.8 14H5.8L5 6m4 4v6m6-6v6" /></svg>
            </button></div>
          {removeErrors[document.id] && <p className="error" role="alert">{removeErrors[document.id]}</p>}
          <ValidationErrors errors={document.validationErrors} />
        </div>)}
      </section>
    </div>
    {documents.isError && <p className="error" role="alert">No se pudieron cargar los documentos guardados.</p>}
    <div className="company-actions"><Button type="button" variant="secondary" onClick={onBack}>← Atrás</Button><Button type="button" variant="primary" onClick={onContinue}>Continuar →</Button></div>
  </div>;
}
