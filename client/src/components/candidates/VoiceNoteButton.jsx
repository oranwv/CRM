// 🎙 record → Hebrew transcript, for the candidate notes / calls / meetings text boxes (Phase 157,
// Oran 30.11.2026). Uses the shared useVoiceToText hook (POST /api/ai/transcribe); the audio itself
// is not kept — only the text, which is added to the end of what is already written.
import { useEffect } from 'react';
import useVoiceToText from '../../hooks/useVoiceToText';

export default function VoiceNoteButton({ onText, onBusyChange }) {
  const voice = useVoiceToText(text => onText(text));
  const recording = voice.state === 'recording', transcribing = voice.state === 'transcribing';
  const busy = recording || transcribing;
  useEffect(() => { onBusyChange?.(busy); }, [busy]); // the form blocks שמור while recording / transcribing
  return (
    <div>
      <button type="button" onClick={voice.toggle} disabled={transcribing}
        className={`text-xs px-3 py-1.5 rounded-xl font-bold border transition disabled:opacity-50 ${
          recording ? 'bg-rose-600 border-rose-600 text-white' : 'border-violet-300 text-violet-700 bg-white hover:bg-violet-100'}`}>
        {recording ? `מקליט… ${voice.mmss} · לחץ לסיום` : transcribing ? 'מתמלל את ההקלטה…' : '🎙 הקלט ותמלל'}
      </button>
      {voice.error && <p className="text-xs text-rose-600 mt-1">{voice.error}</p>}
    </div>
  );
}

// Adds a transcript after the existing text, on its own line.
export function appendTranscript(current, text) {
  const cur = (current || '').trimEnd();
  return cur ? `${cur}\n${text}` : text;
}
