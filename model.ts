export const tones = ['purple', 'blue', 'green', 'orange', 'rose', 'slate'] as const
export type Tone = typeof tones[number]
export type ListRole = 'viewer' | 'editor'
export type List = { id: number; name: string; tone: Tone; inbox: number; userId: number; emoji: string | null; access?: ListRole | null }
export type ListMember = { userId: number; name: string; email: string; role: ListRole; accepted: number }
export type ListInvitation = { listId: number; listName: string; ownerName: string; role: ListRole }
export type OrderMove = { id: number; targetId: number; placement: 'before' | 'after' }
export type Step = { id: number; title: string; done: number }
export type Task = { id: number; title: string; due: string | null; listId: number; done: number; jiraKey: string | null; jiraUrl: string | null; notes: string; notesHtml: string | null; steps: Step[]; position?: number | null }
export type User = { id: number; name: string; email: string; admin: number }
export type Mapping = {
  titlePath: string; duePath: string; idPath: string; keyPath: string; urlPath: string;
  projectPath: string; assigneePath: string; prefix: boolean; ownerId: number;
  listId: number | null; routes: { project: string; listId: number }[];
}
export const workspaceThemes = [
  ['lavender', 'Lavender'], ['ocean', 'Ocean'], ['mint', 'Mint'], ['rose', 'Rose'], ['pink', 'Pink'], ['slate', 'Slate']
] as const
export type WorkspaceTheme = typeof workspaceThemes[number][0]
export const defaultWorkspaceTheme: WorkspaceTheme = 'lavender'
export const completionSounds = [
  ['chime', 'Chime'], ['bell', 'Bell'], ['pop', 'Pop'],
  ['benjamins-finest', 'Benjamins finest'], ['space-march', 'Space March']
] as const
export type CompletionSound = typeof completionSounds[number][0]
export type CompletionSoundSettings = { enabled: boolean; sound: CompletionSound }
export const defaultCompletionSound: CompletionSoundSettings = { enabled: true, sound: 'chime' }
export type Board = { user: User; lists: List[]; tasks: Task[]; invitations: ListInvitation[]; demo: boolean; theme: WorkspaceTheme; completionSound: CompletionSoundSettings }
export const webhookPath = '/api/integrations/jira/tasks'
export const initialMapping = {
  titlePath: 'issue.fields.summary', duePath: 'issue.fields.duedate', idPath: 'issue.id',
  keyPath: 'issue.key', urlPath: 'issue.url', projectPath: 'issue.fields.project.key',
  assigneePath: '', prefix: false, ownerId: 0, listId: null, routes: []
} satisfies Mapping
export function localDate(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export const personalWebhookPath = '/api/integrations/jira/personal'
export type PersonalJiraMapping = Pick<Mapping, 'titlePath' | 'duePath' | 'keyPath' | 'urlPath' | 'listId' | 'prefix'> & {
  notesPath: string
  allowDuplicates: boolean
}
export const noteColorPattern = /^(?:#[0-9a-f]{3}(?:[0-9a-f]{3})?|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/i
export const personalJiraFields = [
  ['titlePath', 'Task title'], ['duePath', 'Due date'], ['keyPath', 'Issue key'],
  ['urlPath', 'Issue link'], ['notesPath', 'Notes']
] as const
export const defaultPersonalJiraMapping: PersonalJiraMapping = {
  titlePath: 'issue.fields.summary', duePath: 'issue.fields.duedate', keyPath: 'issue.key',
  urlPath: 'issue.url', notesPath: 'issue.fields.description', listId: null, prefix: false, allowDuplicates: false
}

export type PersonalWebhook = {
  id: number; name: string; mapping: PersonalJiraMapping; path: string | null;
  lastDelivery: { time: string; result: string } | null;
}

export const passwordRequirements = [
  { label: '12 to 128 characters', met: (value: string) => value.length >= 12 && value.length <= 128 },
  { label: 'An uppercase letter', met: (value: string) => /\p{Lu}/u.test(value) },
  { label: 'A lowercase letter', met: (value: string) => /\p{Ll}/u.test(value) },
  { label: 'A number', met: (value: string) => /\p{Nd}/u.test(value) },
  { label: 'A symbol or punctuation mark', met: (value: string) => /[\p{P}\p{S}]/u.test(value) }
]
