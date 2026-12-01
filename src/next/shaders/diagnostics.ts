export interface CompilationMessage {
  readonly type: 'error' | 'warning' | 'info';
  readonly message: string;
  readonly lineNum: number;
  readonly linePos: number;
}

/** Only explicitly listed warning messages can be accepted; errors never can. */
export function compilationIssues(
  messages: readonly CompilationMessage[],
  warningAllowlist: readonly string[] = [],
) {
  return messages.filter(
    (message) =>
      message.type === 'error' || (message.type === 'warning' && !warningAllowlist.includes(message.message)),
  );
}
