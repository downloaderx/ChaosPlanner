import { useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CircleDot, Clock, Play, Search, X } from "lucide-react";

const fold = value => String(value || "").normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
const GROUPS = [["thoughts", "Live", CircleDot], ["setaside", "Later", Clock]];

export default function TaskSearch({ items, loaded, busy, focus, onFocus, onLater, onBringBack, onComplete }) {
  const [query, setQuery] = useState("");
  const inputRef = useRef(null);
  const scopeId = useId();
  const words = fold(query).trim().split(/\s+/).filter(Boolean);
  const matches = words.length ? items.filter(item => {
    if (item.column !== "thoughts" && item.column !== "setaside") return false;
    const text = fold(`${item.text || ""} ${item.imageAlt || ""} ${item.projectTag ? `#${item.projectTag}` : ""}`);
    return words.every(word => text.includes(word));
  }) : [];

  function clear() {
    setQuery("");
    inputRef.current?.focus();
  }

  return (
    <section className="task-search" aria-label="Task search">
      <form className="task-search-form" role="search" onSubmit={event => event.preventDefault()}>
        <label className="task-search-field">
          <Search size={18} aria-hidden="true" />
          <input ref={inputRef} type="search" value={query} maxLength={200} autoComplete="off"
            onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); clear(); } }}
            aria-label="Search all Live and Later tasks" aria-describedby={scopeId} placeholder="Search all Live + Later tasks" />
        </label>
        {query && <button type="button" className="task-search-clear" onClick={clear} aria-label="Clear task search"><X size={17} /></button>}
      </form>
      <p id={scopeId} className="task-search-scope">All projects · task text or #project · Live + Later</p>
      {words.length > 0 && (
        <section className="task-search-results" aria-label="Search results">
          <p className="task-search-summary" role="status">{!loaded ? "Loading tasks…" : matches.length ? `${matches.length} matching ${matches.length === 1 ? "task" : "tasks"}` : "No matching tasks in Live or Later."}</p>
          {loaded && GROUPS.map(([column, label, StatusIcon]) => {
            const tasks = matches.filter(item => item.column === column);
            if (!tasks.length) return null;
            return (
              <section key={column} className="project-task-section" aria-label={`${label} search results`}>
                <h3><StatusIcon size={18} aria-hidden="true" /><span>{label}</span><small>{tasks.length}</small></h3>
                <ul>{tasks.map(item => {
                  const name = item.text || "image note";
                  return (
                    <li key={item.id} className="project-task-row task-search-result">
                      {item.imageUrl && <img className="task-search-image" src={item.imageUrl} alt={item.imageAlt || "Task image"} loading="lazy" />}
                      <div className="project-task-copy">
                        <p className="task-search-text">{item.text || "Image task"}</p>
                        <span className="task-search-project">{item.projectTag ? `#${item.projectTag}` : "No project"}</span>
                      </div>
                      <div className="project-task-actions">
                        <button type="button" disabled={busy || Boolean(focus)} onClick={() => onFocus(item)} title="Focus on task" aria-label={`Focus on ${name}`}><Play size={16} /></button>
                        <button type="button" disabled={busy} onClick={() => onComplete(item)} title="Mark as done" aria-label={`Complete ${name}`}><Check size={16} /></button>
                        <button type="button" disabled={busy} onClick={() => column === "thoughts" ? onLater(item) : onBringBack(item)} title={column === "thoughts" ? "Move to Later" : "Move to Live"} aria-label={`Move ${name} to ${column === "thoughts" ? "Later" : "Live"}`}>
                          {column === "thoughts" ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}
                        </button>
                      </div>
                    </li>
                  );
                })}</ul>
              </section>
            );
          })}
        </section>
      )}
    </section>
  );
}
