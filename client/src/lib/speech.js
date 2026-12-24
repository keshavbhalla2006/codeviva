// Thin wrappers around the browser's built-in speech features (the Web Speech API).
// Dictation works in Chrome and Edge. Our own server never receives any audio.

export const SPEECH_LANG = 'en-IN'; // Indian English; change to 'en-US' or 'en-GB' if you prefer

export function getRecognitionClass() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function canSpeak() {
  return (
    typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function'
  );
}

export function speak(text) {
  if (!canSpeak()) return;
  window.speechSynthesis.cancel(); // never queue up several questions
  const utterance = new window.SpeechSynthesisUtterance(text);
  utterance.lang = SPEECH_LANG;
  window.speechSynthesis.speak(utterance);
}

export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel();
}

export function speechErrorMessage(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone access is blocked. Allow the microphone for this site in your browser, or type your answer.';
    case 'no-speech':
      return 'No speech was heard. Press Dictate and try again.';
    case 'audio-capture':
      return 'No microphone was found. Check your device, or type your answer.';
    case 'network':
      return "The browser's speech service could not be reached. Check your connection, or type your answer.";
    default:
      return 'Dictation stopped unexpectedly. You can try again or type your answer.';
  }
}