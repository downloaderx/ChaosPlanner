import { useRef, useState } from "react";
import { Check, ImagePlus, Pencil, Trash2, X } from "lucide-react";
import { normalizeProjectProfile } from "./useProjectProfiles";

export default function ProjectProfile({ tag, profile, status, saving, onSave, onPrepareImage }) {
  const value = normalizeProjectProfile(profile);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [keywordText, setKeywordText] = useState(value.keywords.join(", "));
  const [imageBusy, setImageBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);
  const hasContent = Boolean(value.description || value.motivation || value.quote || value.image_url || value.keywords.length);
  function edit() { setDraft(value); setKeywordText(value.keywords.join(", ")); setError(""); setEditing(true); }
  function field(name, next) { setDraft(previous => ({ ...previous, [name]: next })); }
  async function upload(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setError("Choose a JPEG, PNG or WebP image."); return; }
    if (file.size > 10 * 1024 * 1024) { setError("Choose an image smaller than 10 MB."); return; }
    setImageBusy(true);
    try {
      const image = await onPrepareImage(file);
      if (image.length > 600000) throw new Error("This image is too large to save. Choose a simpler image.");
      field("image_url", image);
    } catch (err) { setError(err.message || "Could not prepare this image."); }
    finally { setImageBusy(false); }
  }
  return (
    <section className="project-profile" aria-label="Project profile">
      <div className="project-profile-topline">
        <h3>About this project</h3>
        {!editing && <button type="button" className="profile-edit" onClick={edit} disabled={saving || status === "loading"} title="Edit project details" aria-label={`Edit details for ${tag}`}><Pencil size={14} />{!hasContent && <span>Add details</span>}</button>}
      </div>
      {editing ? (
        <form className="project-profile-form" onSubmit={async event => {
          event.preventDefault();
          if (saving || imageBusy) return;
          setError("");
          try { await onSave(tag, { ...draft, keywords: keywordText.split(",") }); setEditing(false); }
          catch (err) { setError(err.message || "Could not save project details."); }
        }}>
          <label>Description<textarea aria-label="Description" value={draft.description} maxLength={320} rows={2} onChange={event => field("description", event.target.value)} disabled={saving} /></label>
          <label>Keywords (up to 12)<input aria-label="Keywords (up to 12)" value={keywordText} maxLength={400} placeholder="Focus, creativity, independence" onChange={event => setKeywordText(event.target.value)} disabled={saving} /></label>
          <label>Why this matters to me<textarea aria-label="Why this matters to me" value={draft.motivation} maxLength={500} rows={3} onChange={event => field("motivation", event.target.value)} disabled={saving} /></label>
          <label>Motivational quote<textarea aria-label="Motivational quote" value={draft.quote} maxLength={300} rows={2} onChange={event => field("quote", event.target.value)} disabled={saving} /></label>
          <div className="project-profile-image-edit">
            {draft.image_url && <img src={draft.image_url} alt={`Motivation for ${tag}`} />}
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Project motivation image" onChange={upload} disabled={saving || imageBusy} />
            <div className="project-profile-actions">
              <button type="button" onClick={() => fileRef.current?.click()} disabled={saving || imageBusy}><ImagePlus size={15} />{imageBusy ? "Preparing image..." : draft.image_url ? "Replace image" : "Upload image"}</button>
              {draft.image_url && <button type="button" onClick={() => field("image_url", "")} disabled={saving || imageBusy} title="Remove image" aria-label="Remove project image"><Trash2 size={15} /></button>}
            </div>
          </div>
          {error && <p className="project-profile-error" role="alert">{error}</p>}
          <div className="project-profile-actions">
            <button type="submit" disabled={saving || imageBusy || status === "loading"}><Check size={15} />{saving ? "Saving..." : "Save details"}</button>
            <button type="button" onClick={() => setEditing(false)} disabled={saving || imageBusy}><X size={15} />Cancel</button>
          </div>
        </form>
      ) : hasContent && (
        <div className={`project-profile-content${value.image_url ? " has-image" : ""}`}>
          <div>
            {value.description && <p className="project-description">{value.description}</p>}
            {value.keywords.length > 0 && <ul className="project-keywords" aria-label="Project keywords">{value.keywords.map(word => <li key={word}>{word}</li>)}</ul>}
            {value.motivation && <div className="project-motivation"><h4>Why it matters</h4><p>{value.motivation}</p></div>}
            {value.quote && <blockquote>{value.quote}</blockquote>}
          </div>
          {value.image_url && <img className="project-motivation-image" src={value.image_url} alt={`Motivation for ${tag}`} />}
        </div>
      )}
      {(editing || hasContent) && <p className="project-profile-storage" role="status">{status === "synced" ? "Synced to your account" : status === "loading" ? "Loading cloud details..." : status === "local" ? "Stored in this browser" : status === "setup" ? "Stored on this device. Cloud sync needs database setup." : "Stored on this device. Cloud sync is currently unavailable."}</p>}
    </section>
  );
}
