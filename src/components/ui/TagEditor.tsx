'use client';

import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { GripVertical, X } from 'lucide-react';
import './tag-editor.css';

interface TagEditorProps {
  tags: string[];
  onChange: (tags: string[]) => void;
}

function composing(event: KeyboardEvent<HTMLInputElement>) {
  return event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
}

export function TagEditor({ tags, onChange }: TagEditorProps) {
  const id = useId();
  const [input, setInput] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [replacement, setReplacement] = useState('');
  const dragged = useRef<number | null>(null);

  function append() {
    const added = input.split(/[,，]/).map((text) => text.trim()).filter(Boolean);
    if (added.length) onChange([...new Set([...tags, ...added])]);
    setInput('');
  }

  function rename(index: number) {
    const name = replacement.trim();
    if (name && name !== tags[index] && !tags.includes(name)) {
      onChange(tags.map((tag, i) => i === index ? name : tag));
    }
    setEditing(null);
  }

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= tags.length) return;
    const ordered = tags.slice();
    ordered.splice(to, 0, ...ordered.splice(from, 1));
    onChange(ordered);
  }

  return (
    <div className="place-tags span-2">
      <label htmlFor={id}>태그</label>
      <input id={id} value={input} placeholder="태그 입력 후 Enter" onBlur={append}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !composing(event)) { event.preventDefault(); append(); }
        }} />
      {tags.length > 0 && <ul>{tags.map((tag, index) => (
        <li key={JSON.stringify([tag, index])}
          onDragOver={(event) => { if (dragged.current !== null) event.preventDefault(); }}
          onDrop={(event) => {
            if (dragged.current === null) return;
            event.preventDefault(); move(dragged.current, index); dragged.current = null;
          }}>
          <button type="button" className="tag-grip" draggable
            aria-label={`${tag} 순서 변경`} title="드래그 또는 Alt + 위·아래 방향키"
            onDragStart={(event) => {
              dragged.current = index;
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', tag);
            }}
            onDragEnd={() => { dragged.current = null; }}
            onKeyDown={(event) => {
              if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                event.preventDefault(); move(index, index + (event.key === 'ArrowUp' ? -1 : 1));
              }
            }}><GripVertical size={14} /></button>
          {editing === index ? (
            <input className="tag-rename" aria-label="태그 이름 수정" autoFocus value={replacement}
              onFocus={(event) => event.target.select()} onChange={(event) => setReplacement(event.target.value)}
              onBlur={() => rename(index)}
              onKeyDown={(event) => {
                if (composing(event)) return;
                if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
                if (event.key === 'Escape') { event.preventDefault(); setEditing(null); }
              }} />
          ) : (
            <span className="tag-chip">
              <button type="button" title="태그 수정" onClick={() => { setEditing(index); setReplacement(tag); }}>{tag}</button>
              <button type="button" aria-label={`${tag} 태그 삭제`} onClick={() => onChange(tags.filter((_, i) => i !== index))}><X size={12} /></button>
            </span>
          )}
        </li>
      ))}</ul>}
    </div>
  );
}
