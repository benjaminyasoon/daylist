import { type CompletionSound } from '../model.ts'

const sources: Record<CompletionSound, string> = {
  chime: '/task-complete.wav',
  bell: '/task-bell.wav',
  pop: '/task-pop.wav',
  'benjamins-finest': '/task-benjamins-finest.wav',
  'space-march': '/task-space-march.wav'
}
const clips = new Map<CompletionSound, HTMLAudioElement>()
let playing: HTMLAudioElement | undefined

function getClip(sound: CompletionSound) {
  const existing = clips.get(sound)
  if (existing) return existing
  const clip = new Audio(sources[sound])
  clip.preload = 'auto'
  clips.set(sound, clip)
  return clip
}

export function prepareCompletionSound(sound: CompletionSound) {
  getClip(sound)
}

export function playCompletionSound(sound: CompletionSound) {
  const clip = getClip(sound)
  if (playing && playing !== clip) playing.pause()
  playing = clip
  clip.currentTime = 0
  void clip.play().catch(() => {})
}

export function stopCompletionSound() {
  playing?.pause()
  playing = undefined
}
