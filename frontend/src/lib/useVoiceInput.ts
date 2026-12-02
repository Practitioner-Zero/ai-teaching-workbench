import { useCallback, useEffect, useRef, useState } from 'react'

const TARGET_SAMPLE_RATE = 16000
const MAX_RECORD_SECONDS = 45

function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || input.length <= 1) return input
  const ratio = fromRate / toRate
  const nextLen = Math.max(1, Math.round(input.length / ratio))
  const output = new Float32Array(nextLen)
  for (let i = 0; i < nextLen; i += 1) {
    const srcIdx = i * ratio
    const low = Math.floor(srcIdx)
    const high = Math.min(input.length - 1, low + 1)
    const frac = srcIdx - low
    output[i] = input[low] * (1 - frac) + input[high] * frac
  }
  return output
}

function encodeMonoWavBase64(chunks: Float32Array[], sampleRate: number): string {
  const totalLen = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const merged = new Float32Array(totalLen)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.length
  }
  const pcm = resampleLinear(merged, sampleRate, TARGET_SAMPLE_RATE)
  const dataBytes = pcm.length * 2
  const buffer = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buffer)

  const writeStr = (pos: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(pos + i, text.charCodeAt(i))
  }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true)  // PCM format
  view.setUint16(22, 1, true)  // Mono
  view.setUint32(24, TARGET_SAMPLE_RATE, true)
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeStr(36, 'data')
  view.setUint32(40, dataBytes, true)

  let bytePos = 44
  for (let i = 0; i < pcm.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, pcm[i]))
    view.setInt16(bytePos, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true)
    bytePos += 2
  }

  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

export function useVoiceInput({
  transcribe,
  getCurrentText,
  onTranscript,
}: {
  transcribe: (audioBase64: string) => Promise<string>
  getCurrentText: () => string
  onTranscript: (nextText: string) => void
}) {
  const supported = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)
  const [listening, setListening] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [voiceError, setVoiceError] = useState('')

  const streamRef = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const processorRef = useRef<ScriptProcessorNode | null>(null)
  const chunksRef = useRef<Float32Array[]>([])
  const sampleRateRef = useRef(TARGET_SAMPLE_RATE)
  const timerRef = useRef<number | null>(null)

  const transcribeRef = useRef(transcribe)
  transcribeRef.current = transcribe
  const getCurrentTextRef = useRef(getCurrentText)
  getCurrentTextRef.current = getCurrentText
  const onTranscriptRef = useRef(onTranscript)
  onTranscriptRef.current = onTranscript

  const releaseAudio = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (processorRef.current) {
      try { processorRef.current.disconnect() } catch { /* ignore */ }
      processorRef.current.onaudioprocess = null
      processorRef.current = null
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined)
      audioCtxRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
  }, [])

  const stop = useCallback(async () => {
    if (!streamRef.current && !audioCtxRef.current) {
      setListening(false)
      return
    }
    const captured = chunksRef.current
    const rate = sampleRateRef.current
    chunksRef.current = []
    releaseAudio()
    setListening(false)
    setElapsedSec(0)

    const totalSamples = captured.reduce((sum, item) => sum + item.length, 0)
    if (totalSamples < rate * 0.25) {
      setVoiceError('说话时间太短，请按住或点击麦克风说完后再结束。')
      return
    }

    setTranscribing(true)
    setVoiceError('')
    try {
      const audioBase64 = encodeMonoWavBase64(captured, rate)
      const recognized = (await transcribeRef.current(audioBase64)).trim()
      if (!recognized) {
        setVoiceError('没有识别到清晰的语音内容，可以靠近麦克风再试一次。')
        return
      }
      const base = getCurrentTextRef.current().trimEnd()
      const combined = base ? `${base} ${recognized}` : recognized
      onTranscriptRef.current(combined.slice(0, 1000))
    } catch (error) {
      setVoiceError(error instanceof Error && error.message ? error.message : '本地语音转文字失败，请稍后重试。')
    } finally {
      setTranscribing(false)
    }
  }, [releaseAudio])

  const start = useCallback(async () => {
    if (!supported) {
      setVoiceError('当前浏览器不支持麦克风录音，请使用 Chrome / Edge / Safari。')
      return
    }
    if (transcribing) return
    setVoiceError('')
    releaseAudio()
    chunksRef.current = []
    setElapsedSec(0)

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      })
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const ctx = new AudioCtx()
      const source = ctx.createMediaStreamSource(stream)
      const processor = ctx.createScriptProcessor(4096, 1, 1)
      sampleRateRef.current = ctx.sampleRate

      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0)
        chunksRef.current.push(new Float32Array(input))
      }

      source.connect(processor)
      processor.connect(ctx.destination)

      streamRef.current = stream
      audioCtxRef.current = ctx
      processorRef.current = processor
      setListening(true)

      const startedAt = Date.now()
      timerRef.current = window.setInterval(() => {
        const sec = Math.floor((Date.now() - startedAt) / 1000)
        setElapsedSec(sec)
        if (sec >= MAX_RECORD_SECONDS) {
          void stop()
        }
      }, 250)
    } catch (error) {
      releaseAudio()
      setListening(false)
      const name = error instanceof DOMException ? error.name : ''
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setVoiceError('麦克风权限未开启，请在浏览器地址栏允许访问麦克风。')
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setVoiceError('未检测到可用的麦克风设备。')
      } else {
        setVoiceError('未能开启麦克风录音，请检查设备权限后重试。')
      }
    }
  }, [releaseAudio, stop, supported, transcribing])

  const toggle = useCallback(() => {
    if (transcribing) return
    if (listening) {
      void stop()
    } else {
      void start()
    }
  }, [listening, start, stop, transcribing])

  const clearVoiceError = useCallback(() => setVoiceError(''), [])

  useEffect(() => {
    return () => {
      releaseAudio()
    }
  }, [releaseAudio])

  return {
    supported,
    listening,
    transcribing,
    elapsedSec,
    voiceError,
    start,
    stop,
    toggle,
    clearVoiceError,
  }
}
