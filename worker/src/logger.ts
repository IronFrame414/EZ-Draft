// EZD-1104b (C8): the worker's only console use. One line per message with the time; never a key or a token
// (callers pass none). info goes to stdout, warn and error to stderr.
export type Logger = {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
};

const stamp = (message: string) => `${new Date().toISOString()} ${message}`;

export const consoleLogger: Logger = {
  info: (message) => console.log(stamp(message)),
  warn: (message) => console.warn(stamp(message)),
  error: (message) => console.error(stamp(message)),
};

/** Plain lines for the command's own answers (connect, usage), without the time. */
export function say(message: string): void {
  console.log(message);
}

export function sayError(message: string): void {
  console.error(message);
}
