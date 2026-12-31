import { useEffect, useId, useState } from "react";
import { List, Plus, Quote, Shuffle, Trash2 } from "lucide-react";
import { useQuoteNotes, QUOTE_ROTATION_MINUTES } from "./useQuoteNotes.js";
import QuoteNotesList from "./QuoteNotesList.jsx";

const formatTimer = seconds => String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");

export default function QuoteNotesStrip({ user, busy = false, resetToken = 0 }) {
  const quotes = useQuoteNotes(user.id, Boolean(user.isGuest));
  const quoteNotes = quotes.notes, quoteRotationMinutes = quotes.rotationMinutes, currentQuoteNote = quotes.current;
  const [quoteDraft, setQuoteDraft] = useState("");
  const [quotePanelOpen, setQuotePanelOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  useEffect(() => { setQuotePanelOpen(false); setListOpen(false); }, [resetToken]);
  const listId = useId();
  const showNextQuoteNote = () => quotes.next();
  async function addQuoteNote(event) { event.preventDefault(); if (await quotes.add(quoteDraft)) setQuoteDraft(""); }
  const deleteCurrentQuoteNote = () => { if (currentQuoteNote) quotes.remove(currentQuoteNote.id); };
  return (
    <section className="quote-notes-strip" aria-label="Quotes and reminders">
        <div className="quote-note-main">
          <Quote size={16} aria-hidden="true" />
          <div>
            <p className="quote-note-kicker">quotes / rady / moje hlasky</p>
            {currentQuoteNote ? (
              <blockquote>{currentQuoteNote.text}</blockquote>
            ) : (
              <blockquote>Add reminders that are not tasks. Tiny advice, your own lines, things worth hearing again.</blockquote>
            )}
          </div>
        </div>
        <div className="quote-note-controls">
          <label>
            <span>every</span>
            <select
              value={quoteRotationMinutes}
              onChange={(event) => quotes.setMinutes(Number(event.target.value))}
              disabled={quotes.loading || quotes.saving}
              aria-label="Quote rotation interval"
            >
              {QUOTE_ROTATION_MINUTES.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes}m
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={showNextQuoteNote} disabled={quotes.loading || quotes.saving || quoteNotes.length < 2} aria-label="Show another quote">
            <Shuffle size={14} />
          </button>
          <button type="button" onClick={() => setQuotePanelOpen((open) => !open)} aria-expanded={quotePanelOpen}>
            <Plus size={14} />
            add
          </button>
          <button type="button" onClick={() => setListOpen(open => !open)} aria-expanded={listOpen} aria-controls={listId} aria-label="All saved quotes">
            <List size={14} />all quotes ({quoteNotes.length})
          </button>
        </div>
        <div className="quote-note-status">
          <span>{quotes.loading ? "Loading quotes…" : quoteNotes.length < 2 ? "Add at least two quotes to start automatic rotation." : <>Next quote in <span role="timer" aria-live="off" aria-label="Time until next quote">{formatTimer(quotes.remainingSeconds)}</span></>}</span>
          <span role="status">{quotes.status === "loading" ? "Loading saved quotes…" : quotes.status === "storage-error" ? "Browser storage unavailable. Free some storage and retry." : quotes.status === "offline" ? "Sync unavailable — showing quotes saved on this device." : user.isGuest ? "Saved on this device." : "Synced to your account."}</span>
          {quotes.status === "offline" && <button type="button" className="quote-note-retry" onClick={quotes.refresh} disabled={quotes.saving}>Retry sync</button>}
        </div>
        {quotes.error && <p className="quote-note-error" role="alert">{quotes.error}</p>}
        {quotePanelOpen && (
          <div className="quote-note-panel">
            <form onSubmit={addQuoteNote}>
              <textarea
                value={quoteDraft}
                onChange={(event) => setQuoteDraft(event.target.value)}
                maxLength={220}
                placeholder="quote, rada, vlastna myslienka..."
                disabled={busy || quotes.loading || quotes.saving}
              />
              <button type="submit" disabled={busy || quotes.loading || quotes.saving || !quoteDraft.trim()}>
                <Plus size={14} />
                save
              </button>
            </form>
            {currentQuoteNote && (
              <button type="button" className="quote-note-delete" onClick={deleteCurrentQuoteNote} disabled={busy || quotes.loading || quotes.saving}>
                <Trash2 size={13} />
                delete shown
              </button>
            )}
          </div>
        )}
        <QuoteNotesList id={listId} hidden={!listOpen} resetToken={resetToken} notes={quoteNotes} currentId={currentQuoteNote?.id}
          loading={quotes.loading} disabled={busy || quotes.loading || quotes.saving} onUpdate={quotes.update} onRemove={quotes.remove} />
      </section>
  );
}
