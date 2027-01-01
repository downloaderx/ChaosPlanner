import { useEffect, useId, useRef, useState } from "react";
import { Check } from "lucide-react";
import "./project-tag-picker.css";

export default function ProjectTagPicker({ value, onChange, options, disabled, label = "Project tag", placeholder = "project tag", autoFocus = false, onKeyDown, resetToken, emptyLabel = "No project" }) {
  const [mobile, setMobile] = useState(() => window.matchMedia("(max-width: 640px)").matches);
  const [creating, setCreating] = useState(false);
  const id = useId(), input = useRef(null), select = useRef(null);
  const tags = [...new Set([...options, value].filter(tag => typeof tag === "string" && tag.length > 0))];
  useEffect(() => {
    const media = window.matchMedia("(max-width: 640px)");
    const change = () => setMobile(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  useEffect(() => { setCreating(false); }, [resetToken]);
  useEffect(() => { if (creating && mobile) { input.current?.focus(); input.current?.select(); } }, [creating, mobile]);
  function finish() { setCreating(false); select.current?.focus(); }
  return <span className="project-tag-picker">
    {mobile ? <>
      <select ref={select} className="project-tag-select" aria-label={label} disabled={disabled}
        value={creating ? "new" : value ? `tag:${value}` : ""}
        onChange={event => {
          if (event.target.value === "new") setCreating(true);
          else { setCreating(false); onChange(event.target.value ? event.target.value.slice(4) : ""); }
        }}>
        <option value="">{emptyLabel}</option>
        {tags.map(tag => <option key={tag} value={`tag:${tag}`}>#{tag.replace(/^#+/, "")}</option>)}
        <option value="new">＋ New project…</option>
      </select>
      {creating && <span className="project-tag-new-row">
        <input ref={input} value={value} onChange={event => onChange(event.target.value)} maxLength={40}
          aria-label={`New ${label.toLowerCase()}`} placeholder="New project name" disabled={disabled}
          autoCapitalize="none" autoCorrect="off" onKeyDown={event => {
            if (event.key === "Enter" || event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(); }
          }} />
        <button type="button" className="project-tag-confirm" onClick={finish} disabled={disabled} aria-label={`Use new ${label.toLowerCase()}`}><Check size={17} aria-hidden="true" /></button>
      </span>}
    </> : <>
      <input value={value} onChange={event => onChange(event.target.value)} list={`${id}-tags`} aria-label={label}
        maxLength={40} placeholder={placeholder} disabled={disabled} autoFocus={autoFocus} onKeyDown={onKeyDown} />
      <datalist id={`${id}-tags`}>{tags.map(tag => <option key={tag} value={tag} />)}</datalist>
    </>}
  </span>;
}
