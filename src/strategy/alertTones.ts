import { useCallback, useEffect, useRef, useState } from 'react'
import type { AlertSound } from './script.ts'

const tones = {
  Bell: [660, 990],
  Ring: [880, 660, 880],
  Ding: [1046.5],
  Chimes: [659.25, 783.99, 987.77],
}

function play(audio: AudioContext, sound: Exclude<AlertSound, 'NoSound'>) {
  // Short locally synthesized notes. Formula text can never set URLs, pitches,
  // amplitudes or duration, and there is no audio output while the page is hidden.
  if (document.hidden || audio.state !== 'running') return
  const now = audio.currentTime
  tones[sound].forEach((pitch, index) => {
    const at = now + index * 0.12
    const note = audio.createOscillator()
    const gain = audio.createGain()
    note.type = 'sine'
    note.frequency.value = pitch
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(0.035, at + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.00001, at + 0.29)
    note.connect(gain)
    gain.connect(audio.destination)
    note.start(at)
    note.stop(at + 0.3)
  })
}

export function useAlertTones() {
  const context = useRef<AudioContext | null>(null)
  const [state, change] = useState<'Off' | 'Starting' | 'On' | 'Unavailable'>('Off')
  const close = useCallback(() => {
    const audio = context.current
    context.current = null
    if (audio && audio.state !== 'closed') void audio.close().catch(() => {})
  }, [])
  const disable = useCallback(() => {
    close()
    change('Off')
  }, [close])
  function fail() {
    close()
    change('Unavailable')
  }
  function sound(name?: AlertSound) {
    if (!name || name === 'NoSound' || !context.current || state !== 'On') return
    try {
      if (context.current.state !== 'running') return fail()
      play(context.current, name)
    } catch {
      fail()
    }
  }

  // Construct the audio context in direct response to a deliberate local click.
  async function enable(sample: AlertSound) {
    if (context.current || document.hidden) return
    change('Starting')
    let audio: AudioContext | undefined
    try {
      context.current = audio = new AudioContext()
      await audio.resume()
      if (context.current !== audio) return
      if (audio.state !== 'running') return fail()
      change('On')
      play(audio, sample === 'NoSound' ? 'Ding' : sample)
    } catch {
      if (!audio || context.current === audio) fail()
    }
  }
  useEffect(() => {
    window.addEventListener('aries:disconnect', disable)
    window.addEventListener('pagehide', disable)
    return () => {
      window.removeEventListener('aries:disconnect', disable)
      window.removeEventListener('pagehide', disable)
      close()
    }
  }, [disable, close])

  return { state, sound, enable, disable }
}
