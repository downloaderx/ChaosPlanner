import { memo, useEffect, useRef, useState } from "react";
import { Check, Pencil, Trash2, X } from "lucide-react";

const clean = value => value.trim().replace(/\s+/g, " ");

function QuoteNotesList({ id, hidden, resetToken = 0, notes, currentId, loading, disabled, onUpdate, onRemove }) {
  const [editing, setEditing] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const rootRef = useRef(null), previousEditor = useRef(null);
  const preservedDraft = useRef(null);
  const missingEditor = editing && !notes.some(note => note.id === editing.id);
  const visibleNotes = missingEditor ? [...notes, { id: editing.id, text: editing.original }] : notes;

  useEffect(() => {
    if (editing) preservedDraft.current = editing;
    setEditing(null);
    setPendingDelete(null);
  }, [resetToken]);

  useEffect(() => {
    if (!editing && previousEditor.current && !hidden) {
      const row = rootRef.current?.querySelector(`[data-quote-id="${CSS.escape(previousEditor.current)}"]`);
      (row?.querySelector("[data-quote-edit]") || rootRef.current?.querySelector("h3"))?.focus();
    }
    previousEditor.current = editing?.id || null;
  }, [editing?.id, hidden]);

  async function save(event) {
    event.preventDefault();
    if (editing && await onUpdate(editing.id, editing.draft, editing.original)) {
      preservedDraft.current = null;
      setEditing(null);
    }
  }
  async function confirmDelete() {
    if (pendingDelete && await onRemove(pendingDelete.id, pendingDelete.text)) setPendingDelete(null);
  }

  return (
    <section ref={rootRef} id={id} className="quote-library" aria-label="All saved quotes" hidden={hidden}>
      <h3 tabIndex={-1}>All saved quotes <span>({notes.length})</span></h3>
      {loading ? <p role="status">Loading quotes…</p> : visibleNotes.length === 0 ? <p>No saved quotes yet. Add your first quote above.</p> : (
        <ul className="quote-library-list">
          {visibleNotes.map(note => {
            const isEditing = editing?.id === note.id;
            const isDeleting = pendingDelete?.id === note.id;
            const removed = isEditing && missingEditor;
            const changed = isEditing && note.text !== editing.original;
            return (
              <li key={note.id} className="quote-library-item" data-quote-id={note.id}>
                {isEditing ? (
                  <form className="quote-library-editor" onSubmit={save}>
                    <label>
                      <span>Edit quote</span>
                      <textarea autoFocus aria-label="Edit saved quote" value={editing.draft} maxLength={220}
                        onChange={event => setEditing(previous => ({ ...previous, draft: event.target.value }))} disabled={disabled} />
                    </label>
                    {(removed || changed) && <p className="quote-library-notice">{removed ? "This quote was deleted on another device. Your draft is still here." : "This quote changed on another device. Your draft is still here."}</p>}
                    <div className="quote-library-actions">
                      <button type="submit" disabled={disabled || removed || !clean(editing.draft) || clean(editing.draft) === editing.original} aria-label="Save quote changes"><Check size={14} />Save</button>
                      <button type="button" onClick={() => { preservedDraft.current = null; setEditing(null); }} disabled={disabled} aria-label="Cancel quote edit"><X size={14} />Cancel</button>
                    </div>
                  </form>
                ) : <>
                  <div className="quote-library-copy"><p>{note.text}</p>{currentId === note.id && <span className="quote-library-current">Showing now</span>}</div>
                  <div className="quote-library-actions">
                    <button type="button" data-quote-edit onClick={() => { setEditing(preservedDraft.current?.id === note.id ? preservedDraft.current : { id: note.id, original: note.text, draft: note.text }); setPendingDelete(null); }} disabled={disabled || Boolean(editing)} aria-label="Edit quote"><Pencil size={14} />Edit</button>
                    <button type="button" onClick={() => setPendingDelete({ id: note.id, text: note.text })} disabled={disabled || Boolean(editing) || isDeleting} aria-label="Delete quote"><Trash2 size={14} />Delete</button>
                  </div>
                </>}
                {isDeleting && (
                  <div className="quote-library-confirm">
                    <p>Delete this quote?</p>
                    <div className="quote-library-actions">
                      <button type="button" className="quote-library-delete" onClick={confirmDelete} disabled={disabled} aria-label="Confirm quote deletion"><Trash2 size={14} />Delete</button>
                      <button type="button" onClick={() => setPendingDelete(null)} disabled={disabled} aria-label="Cancel quote deletion">Cancel</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default memo(QuoteNotesList);
