import { useState } from "react";
import { ArrowLeft, ArrowRight, Check, CircleDot, Clock, FolderOpen, Play, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import ProjectProfile from "./ProjectProfile.jsx";
import { useProjectProfiles } from "./useProjectProfiles";

const STATUSES = [
  ["focus", "Right now", Play], ["thoughts", "Live", CircleDot], ["setaside", "Later", Clock], ["log", "Done", Check],
];

export default function ProjectView({ user, items, loaded, busy, focus, renderCopy, renderTag, renderEdit, onAdd, onFocus, onLater, onBringBack, onFinish, onComplete, onRemove, onPrepareImage }) {
  const { profiles, status, saving, saveProfile } = useProjectProfiles(user);
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [draftProject, setDraftProject] = useState("");
  const tags = [...new Set([...items.map(item => item.projectTag || ""), ...Object.keys(profiles)])].sort((a, b) => a.localeCompare(b));
  if (!tags.includes("")) tags.push("");
  const activeTag = selected !== null && tags.includes(selected) ? selected : tags.find(Boolean) || "";
  const projectItems = items.filter(item => (item.projectTag || "") === activeTag);
  const visible = projectItems.filter(item => item.text.toLowerCase().includes(query.trim().toLowerCase()));
  const done = projectItems.filter(item => item.column === "log").length;

  function choose(tag) {
    setSelected(tag);
    setDraftProject(tag);
    setQuery("");
  }

  return (
    <main className="projects-workspace" aria-label="Projects">
      <nav className="projects-navigation" aria-label="Projects list">
        <h2>Projects</h2>
        {tags.map(tag => {
          const count = items.filter(item => (item.projectTag || "") === tag).length;
          return (
            <button type="button" key={tag} aria-current={activeTag === tag ? "page" : undefined} onClick={() => choose(tag)}>
              <FolderOpen size={15} aria-hidden="true" /><span>{tag ? `#${tag}` : "No project"}</span><small>{count}</small>
            </button>
          );
        })}
      </nav>
      <section className="project-workspace-detail" aria-label={activeTag ? `Project ${activeTag}` : "Tasks without a project"}>
        <header className="project-workspace-heading">
          <div><h2>{activeTag ? `#${activeTag}` : "No project"}</h2><p>{done} / {projectItems.length} done</p></div>
          <label className="project-search"><Search size={16} aria-hidden="true" /><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search this project" aria-label="Search project tasks" /></label>
        </header>
        {activeTag && <ProjectProfile key={activeTag} tag={activeTag} profile={profiles[activeTag]} status={status} saving={saving} onSave={saveProfile} onPrepareImage={onPrepareImage} />}
        <form className="project-add-task" onSubmit={event => {
          event.preventDefault();
          const text = draft.trim();
          if (!text || busy) return;
          const tag = (draftProject || (selected === null ? activeTag : "")).trim().replace(/^#+/, "").replace(/\s+/g, " ").slice(0, 40);
          onAdd(text, tag, "", () => { setDraft(""); setSelected(tag); });
        }}>
          <input required maxLength={220} value={draft} onChange={event => setDraft(event.target.value)} placeholder="New task" aria-label="New project task" disabled={busy} />
          <input maxLength={40} value={draftProject || (selected === null ? activeTag : "")} onChange={event => { if (selected === null) setSelected(activeTag); setDraftProject(event.target.value); }} list="project-view-tags" placeholder="Project tag" aria-label="Project tag for new task" disabled={busy} />
          <datalist id="project-view-tags">{tags.filter(Boolean).map(tag => <option key={tag} value={tag} />)}</datalist>
          <button type="submit" disabled={busy || !draft.trim()} title="Add task" aria-label="Add task"><Plus size={18} /></button>
        </form>
        {!loaded ? <p role="status">Loading projects...</p> : visible.length === 0 ? <p className="project-view-empty">{query ? "No matching tasks." : "No tasks yet."}</p> : STATUSES.map(([status, label, StatusIcon]) => {
          const tasks = visible.filter(item => item.column === status);
          if (!tasks.length) return null;
          return (
            <section key={status} className="project-task-section" aria-label={label}>
              <h3><StatusIcon size={18} aria-hidden="true" /><span>{label}</span><small>{tasks.length}</small></h3>
              <ul>{tasks.map(item => (
                <li key={item.id} className={status === "focus" ? "project-task-row is-focus" : "project-task-row"}>
                  <div className="project-task-copy">{renderCopy(item)}{renderTag(item)}</div>
                  <div className="project-task-actions">
                    {renderEdit(item)}
                    {status === "focus" ? <button type="button" onClick={onFinish} disabled={busy} title="Complete task" aria-label={`Complete ${item.text}`}><Check size={16} /></button> : status !== "log" && <button type="button" onClick={() => onFocus(item)} disabled={busy || Boolean(focus)} title="Focus on task" aria-label={`Focus on ${item.text}`}><Play size={16} /></button>}
                    {(status === "thoughts" || status === "setaside") && <button type="button" onClick={() => onComplete(item)} disabled={busy} title="Mark as done" aria-label={`Complete ${item.text || "image note"}`}><Check size={16} /></button>}
                    {(status === "setaside" || status === "log") ? <button type="button" onClick={() => onBringBack(item)} disabled={busy} title={status === "log" ? "Mark as not done (move to Live)" : "Move to Live"} aria-label={`Move ${item.text} to Live`}>{status === "log" ? <RotateCcw size={16} /> : <ArrowLeft size={16} />}</button> : <button type="button" onClick={() => onLater(item)} disabled={busy} title="Move to Later" aria-label={`Move ${item.text} to Later`}><ArrowRight size={16} /></button>}
                    <button type="button" onClick={() => onRemove(item.id)} disabled={busy} title="Move to trash" aria-label={`Move ${item.text} to trash`}><Trash2 size={15} /></button>
                  </div>
                </li>
              ))}</ul>
            </section>
          );
        })}
      </section>
    </main>
  );
}
