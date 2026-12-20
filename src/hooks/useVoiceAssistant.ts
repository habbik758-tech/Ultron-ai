import { useCallback, useEffect, useRef, useState } from 'react';
import type { Language, UltronVoiceName, VoiceEngine } from '../types';
import { extractWakeWordCommand } from '../utils/ultronLogic';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function getLangCode(language: Language): string {
  if (language === 'Hindi') return 'hi-IN';
  if (language === 'Hinglish') return 'en-IN';
  return 'en-US';
}

interface UseVoiceAssistantOptions {
  language: Language;
  wakeWord: string;
  voiceEngine?: VoiceEngine;
  ultronVoice?: UltronVoiceName;
  ultronFx?: number;
  rate?: number;
  onFinalTranscript: (text: string) => void;
}

export function useVoiceAssistant({
  language,
  wakeWord,
  voiceEngine = 'ultron',
  ultronVoice = 'Charon',
  ultronFx = 1,
  rate = 1.03,
  onFinalTranscript,
}: UseVoiceAssistantOptions) {
  const [supported] = useState(() => Boolean(getSpeechCtor()));
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isSynthLoading, setIsSynthLoading] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);

  const onFinalRef = useRef(onFinalTranscript);
  const wakeWordRef = useRef(wakeWord);
  const wakeModeRef = useRef(false);

  onFinalRef.current = onFinalTranscript;
  wakeWordRef.current = wakeWord;

  const stopMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startMeter = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        setAudioLevel(Math.min(1, avg / 90));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // SpeechRecognition can still run without visual meter
    }
  }, []);

  const stopListening = useCallback(() => {
    wakeModeRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    stopMeter();
    setIsListening(false);
    setInterimText('');
  }, [stopMeter]);

  const startListening = useCallback(
    (wakeMode = false) => {
      const Ctor = getSpeechCtor();
      if (!Ctor) {
        setVoiceError(
          'Voice recognition is not supported in this browser. You can type commands below.'
        );
        return;
      }
      setVoiceError(null);
      if (recognitionRef.current) {
        stopListening();
      }
      wakeModeRef.current = wakeMode;

      const rec = new Ctor();
      rec.continuous = wakeMode;
      rec.interimResults = true;
      rec.lang = getLangCode(language);

      rec.onresult = (event) => {
        let interim = '';
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const text = event.results[i][0]?.transcript ?? '';
          if (event.results[i].isFinal) {
            finalChunk += text + ' ';
          } else {
            interim += text;
          }
        }
        if (interim.trim()) setInterimText(interim.trim());

        const finalized = finalChunk.trim();
        if (finalized) {
          setInterimText('');
          if (wakeModeRef.current) {
            const parsed = extractWakeWordCommand(finalized, wakeWordRef.current);
            if (parsed.matched && parsed.command) {
              onFinalRef.current(parsed.command);
            }
          } else {
            onFinalRef.current(finalized);
            stopListening();
          }
        }
      };

      rec.onerror = (ev) => {
        const code = ev.error ?? 'unknown';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setVoiceError('Microphone permission was denied. Allow mic access in browser settings.');
        } else if (code === 'no-speech' && !wakeModeRef.current) {
          setVoiceError('No speech detected. Tap the core and try again.');
        } else if (code !== 'aborted') {
          setVoiceError('Voice input paused. Tap the core to retry.');
        }
        if (!wakeModeRef.current) {
          stopMeter();
          setIsListening(false);
        }
      };

      rec.onend = () => {
        if (wakeModeRef.current && recognitionRef.current === rec) {
          try {
            rec.start();
            return;
          } catch {
            // fall through to clean stop
          }
        }
        stopMeter();
        setIsListening(false);
        setInterimText('');
      };

      try {
        recognitionRef.current = rec;
        rec.start();
        setIsListening(true);
        startMeter();
      } catch {
        setVoiceError('Could not start microphone listening.');
        stopListening();
      }
    },
    [language, startMeter, stopListening, stopMeter]
  );

  const stopSpeaking = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = '';
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSynthLoading(false);
    setIsSpeaking(false);
  }, []);

  const speakBrowserFallback = useCallback(
    (clean: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = getLangCode(language);
      utter.rate = Math.max(0.7, Math.min(1.5, rate));
      utter.pitch = 0.85;
      utter.onstart = () => setIsSpeaking(true);
      utter.onend = () => setIsSpeaking(false);
      utter.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utter);
    },
    [language, rate]
  );

  const speak = useCallback(
    (text: string, override?: { engine?: VoiceEngine; voice?: UltronVoiceName; fx?: number }) => {
      const clean = text.replace(/[*_`#]+/g, '').trim();
      if (!clean) return;
      stopSpeaking();

      const useEngine = override?.engine ?? voiceEngine;
      if (useEngine === 'browser') {
        speakBrowserFallback(clean);
        return;
      }

      const ac = new AbortController();
      ttsAbortRef.current = ac;
      setIsSynthLoading(true);
      setVoiceError(null);

      void (async () => {
        try {
          const res = await fetch('/api/ultron/speak', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ac.signal,
            body: JSON.stringify({
              text: clean.slice(0, 600),
              voice: override?.voice ?? ultronVoice,
              fxAmount: override?.fx ?? ultronFx,
            }),
          });

          if (!res.ok) {
            throw new Error(`TTS HTTP ${res.status}`);
          }

          const blob = await res.blob();
          if (ac.signal.aborted) return;

          const url = URL.createObjectURL(blob);
          audioUrlRef.current = url;
          const audio = new Audio(url);
          audio.playbackRate = Math.max(0.75, Math.min(1.4, rate));
          audioElRef.current = audio;

          audio.onplay = () => {
            setIsSynthLoading(false);
            setIsSpeaking(true);
          };
          audio.onended = () => {
            setIsSpeaking(false);
            if (audioUrlRef.current === url) {
              URL.revokeObjectURL(url);
              audioUrlRef.current = null;
            }
            audioElRef.current = null;
          };
          audio.onerror = () => {
            setIsSynthLoading(false);
            setIsSpeaking(false);
          };

          await audio.play();
        } catch (err) {
          if (ac.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
            return;
          }
          setIsSynthLoading(false);
          // Graceful fallback to browser speech if offline or TTS quota exhausted
          speakBrowserFallback(clean);
        }
      })();
    },
    [rate, speakBrowserFallback, stopSpeaking, ultronFx, ultronVoice, voiceEngine]
  );

  useEffect(() => {
    return () => {
      stopListening();
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  return {
    supported,
    isListening,
    isSpeaking,
    isSynthLoading,
    interimText,
    voiceError,
    audioLevel,
    setVoiceError,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
