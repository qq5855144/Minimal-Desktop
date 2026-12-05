interface VoiceInputEnvironment {
  userAgent: string;
  clientPlatform?: string;
  coarsePointer: boolean;
}

export function shouldUseKeyboardForVoice({ userAgent, clientPlatform, coarsePointer }: VoiceInputEnvironment): boolean {
  // Android hosts can expose the speech API even when invoking it terminates the WebView.
  // The pointer check also covers mobile browsers that advertise a desktop user agent.
  return coarsePointer || /\b(?:Android|Viabrowser|Via|wv)\b/i.test(userAgent) || clientPlatform === 'Android';
}
