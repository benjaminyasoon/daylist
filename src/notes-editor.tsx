import { useState } from 'react'
import { Bold, ExternalLink, Italic, Link2, List, ListOrdered, Underline } from 'lucide-react'
import { EditorContent, Mark, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { noteColorPattern } from '../model.ts'

const NotesTextColor = Mark.create({
  name: 'notesTextColor',
  addAttributes() { return { color: { default: null, rendered: false } } },
  parseHTML() {
    return [{
      tag: 'span[style]',
      getAttrs: node => noteColorPattern.test(node.style.color) ? { color: node.style.color } : false
    }]
  },
  renderHTML({ mark }) {
    const color = mark.attrs.color
    return ['span', noteColorPattern.test(color) ? { style: 'color:' + color } : {}, 0]
  }
})

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
function httpLink(value: string) {
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}
function plainContent(text: string) {
  return text.split(/\r?\n/).map(line => {
    let html = ''
    let end = 0
    for (const match of line.matchAll(/\bhttps?:\/\/[^\s<>"'\x60]+/gi)) {
      const raw = match[0]
      let label = raw.replace(/[.,;!]+$/, '')
      while (label.endsWith(')') && (label.match(/\)/g)?.length ?? 0) > (label.match(/\(/g)?.length ?? 0)) label = label.slice(0, -1)
      const href = httpLink(label)
      if (!href) continue
      html += escape(line.slice(end, match.index)) + '<a href="' + escape(href) + '">' + escape(label) + '</a>'
      end = match.index + label.length
    }
    return '<p>' + html + escape(line.slice(end)) + '</p>'
  }).join('')
}

export function NotesEditor({ text, html, change, readOnly = false }: { text: string; html: string | null; change: (html: string) => void; readOnly?: boolean }) {
  const [content] = useState(() => html ?? plainContent(text))
  const [currentHtml, setCurrentHtml] = useState(content)
  const [link, setLink] = useState<string>()
  const editor = useEditor({
    content,
    editable: !readOnly,
    extensions: [StarterKit.configure({
      heading: false, horizontalRule: false,
      link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: 'https' }
    }), NotesTextColor],
    editorProps: { attributes: { role: 'textbox', 'aria-label': 'Notes', 'aria-multiline': 'true', 'data-placeholder': 'Write a note or paste an issue link…' } },
    onUpdate: ({ editor }) => {
      const html = editor.isEmpty ? '' : editor.getHTML()
      setCurrentHtml(html)
      change(html)
    }
  })
  const format = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor?.isActive('bold'), italic: editor?.isActive('italic'), underline: editor?.isActive('underline'),
      bulletList: editor?.isActive('bulletList'), orderedList: editor?.isActive('orderedList'), link: editor?.isActive('link')
    })
  })
  if (!editor) return null
  const links = Array.from(new Set(Array.from(new DOMParser().parseFromString(currentHtml, 'text/html').querySelectorAll('a[href]'),
    anchor => httpLink(anchor.getAttribute('href') ?? '')).filter((href): href is string => !!href)))
  const applyLink = () => {
    if (link === undefined) return
    const href = httpLink(link.trim())
    if (href) {
      const chain = editor.chain().focus()
      if (editor.state.selection.empty && !editor.isActive('link')) chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
      else chain.extendMarkRange('link').setLink({ href }).run()
    } else if (link.trim() === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
    } else return
    setLink(undefined)
  }
  return <section className="task-notes" aria-label="Task notes">
    <h3>Notes</h3>
    <div className="rich-notes">
      {!readOnly && <div className="notes-toolbar" role="group" aria-label="Notes formatting">
        <button type="button" className="icon-button" title="Bold" aria-label="Bold" aria-pressed={!!format?.bold} onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={16}/></button>
        <button type="button" className="icon-button" title="Italic" aria-label="Italic" aria-pressed={!!format?.italic} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic size={16}/></button>
        <button type="button" className="icon-button" title="Underline" aria-label="Underline" aria-pressed={!!format?.underline} onClick={() => editor.chain().focus().toggleUnderline().run()}><Underline size={16}/></button>
        <button type="button" className="icon-button" title="Bulleted list" aria-label="Bulleted list" aria-pressed={!!format?.bulletList} onClick={() => editor.chain().focus().toggleBulletList().run()}><List size={17}/></button>
        <button type="button" className="icon-button" title="Numbered list" aria-label="Numbered list" aria-pressed={!!format?.orderedList} onClick={() => editor.chain().focus().toggleOrderedList().run()}><ListOrdered size={17}/></button>
        <button type="button" className="icon-button" title="Insert or edit link" aria-label="Insert or edit link" aria-pressed={!!format?.link}
          onClick={() => setLink(link === undefined ? String(editor.getAttributes('link').href ?? '') : undefined)}><Link2 size={17}/></button>
      </div>}
      {link !== undefined && <div className="notes-link-edit">
        <input aria-label="Link URL" placeholder="https://…" value={link} autoFocus onChange={event => setLink(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') { event.preventDefault(); applyLink() }
            if (event.key === 'Escape') { event.preventDefault(); setLink(undefined); editor.commands.focus() }
          }}/>
        <button type="button" className="secondary" disabled={!!link.trim() && !httpLink(link.trim())} onClick={applyLink}>{link.trim() ? 'Apply' : 'Remove'}</button>
      </div>}
      <EditorContent editor={editor}/>
    </div>
    {links.length > 0 && <ul className="note-links" aria-label="Links in notes">{links.map(url =>
      <li key={url}><a href={url} target="_blank" rel="noreferrer"><ExternalLink size={14}/><span>{url}</span></a></li>)}</ul>}
  </section>
}
