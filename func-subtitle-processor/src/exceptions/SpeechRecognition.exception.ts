export class SpeechRecognitionError extends Error {
  constructor(message: string, public originalError?: any) {
    super(message);
    this.name = "SpeechRecognitionError";
  }
}
