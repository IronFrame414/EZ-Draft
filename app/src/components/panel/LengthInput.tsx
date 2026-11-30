'use client';
// EZD-1920 (editor plan 2026-11-23 R6 and C1): the one length or size box of the editor panels. It holds the typing,
// commits on Enter and on leaving the box, puts the value back on Escape, and shows the refusal line under the box.
// Parsing stays with each caller (its `onText`), and the caller passes its own class and input attributes. A controlled
// form (`draft` and `onDraft`) serves the typed entry box, whose typing lives in its own reducer.
// EZD-1922 (Q-0796): every box draws the S03d wall inspector look (the kit's `length` class); the caller's class only
// places it. A box whose board draws its own look (S04b overhang boxes) passes `look="board"`. A plain form (neither
// `onText` nor `onDraft`) keeps the caller's own handlers and typing unchanged and only takes the look.
import {
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type Ref,
} from 'react';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import kit from './panel.module.css';

type InputAttrs = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'onKeyDown' | 'children'
>;

/** What a typed entry did: taken (null), refused with a message line, or refused quietly (the value comes back). */
export type LengthOutcome = MessageKey | 'revert' | null;

/** The kit look (S03d, Q-0796), or the look a board draws for this box (the caller's class). */
export type LengthLook = 'kit' | 'board';

export type LengthInputProps = InputAttrs & {
  look?: LengthLook;
  inputRef?: Ref<HTMLInputElement>;
  /** The value as text. A new value replaces the typing and clears the line, unless `resync` is false. */
  value: string;
  /** Parse and apply the typing. */
  onText: (text: string) => LengthOutcome;
  /** Leaving the box commits (default) or drops the typing (a box floating over the plan). */
  blur?: 'commit' | 'cancel';
  /** Typing equal to the value is not sent: on Enter and blur (default), on blur only, or never. */
  skipUnchanged?: 'always' | 'blur' | 'never';
  /** After a taken entry the box shows the value again (default) or keeps the typing until the value changes. */
  afterTaken?: 'value' | 'keep';
  /** A new value replaces the typing (default true). */
  resync?: boolean;
  /** Escape is kept from the editor's own keys too. */
  stopEscape?: boolean;
  /** Told when Escape (or a cancelling blur) drops the typing. */
  onCancel?: () => void;
  /** `aria-invalid` is written always (default) or only while the line shows. */
  invalidAttr?: 'always' | 'when-invalid';
  errorAs?: 'p' | 'span';
  errorClassName?: string;
  errorTestId?: string;
};

/** The typed entry box: the owner holds the typing and its keys; the kit draws the box. */
export type ControlledLengthInputProps = Omit<InputAttrs, 'onKeyDown'> & {
  look?: LengthLook;
  inputRef?: Ref<HTMLInputElement>;
  draft: string;
  onDraft: (text: string) => void;
  onKeyDown?: (e: ReactKeyboardEvent<HTMLInputElement>) => void;
};

/** A box that keeps its own handlers (`onChange`, `onBlur`, `defaultValue`): the kit only draws it. */
export type PlainLengthInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'children'> & {
  look?: LengthLook;
  inputRef?: Ref<HTMLInputElement>;
  onText?: never;
  onDraft?: never;
};

/** The box's class: the kit look then the caller's placement, or the caller's class alone (`look="board"`). */
export function lengthClass(look: LengthLook, className: string | undefined): string | undefined {
  if (look === 'board') return className;
  return className ? `${kit.length} ${className}` : kit.length;
}

/** The caller's attributes with the box's class in the caller's own place (the markup order stays as it was). */
function withLook<T extends { className?: string }>(look: LengthLook, attrs: T): T {
  const className = lengthClass(look, attrs.className);
  return className === undefined ? attrs : { ...attrs, className };
}

export type LengthDraft = { draft: string; error: MessageKey | null };

/**
 * Enter or leaving the box: what the box shows next. `onText` is called unless the typing equals the value and
 * `skipUnchanged` covers this key. Taken: the value again, or the typing (`afterTaken` keep). Refused quietly: the
 * value. Refused with a message: the typing and the message.
 */
export function lengthCommit(a: {
  draft: string;
  value: string;
  on: 'enter' | 'blur';
  skipUnchanged: 'always' | 'blur' | 'never';
  afterTaken: 'value' | 'keep';
  onText: (text: string) => LengthOutcome;
}): LengthDraft {
  const skip = a.skipUnchanged === 'always' || (a.skipUnchanged === 'blur' && a.on === 'blur');
  if (skip && a.draft === a.value) return { draft: a.draft, error: null };
  const r = a.onText(a.draft);
  if (r === null) return { draft: a.afterTaken === 'value' ? a.value : a.draft, error: null };
  if (r === 'revert') return { draft: a.value, error: null };
  return { draft: a.draft, error: r };
}

/** One length box: its own typing (`value` and `onText`), or the owner's (`draft` and `onDraft`). */
export function LengthInput(
  props: LengthInputProps | ControlledLengthInputProps | PlainLengthInputProps,
): ReactElement {
  if ('onDraft' in props && props.onDraft !== undefined)
    return <Controlled {...(props as ControlledLengthInputProps)} />;
  if ('onText' in props && props.onText !== undefined)
    return <Owned {...(props as LengthInputProps)} />;
  return <Plain {...(props as PlainLengthInputProps)} />;
}

function Owned(props: LengthInputProps): ReactElement {
  const {
    look = 'kit',
    inputRef,
    value,
    onText,
    blur = 'commit',
    skipUnchanged = 'always',
    afterTaken = 'value',
    resync = true,
    stopEscape = false,
    onCancel,
    invalidAttr = 'always',
    errorAs = 'p',
    errorClassName,
    errorTestId,
    ...rest
  } = props;
  const t = useT();
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<MessageKey | null>(null);
  // A new value resets the draft and the error while rendering (react-hooks/set-state-in-effect).
  const [shown, setShown] = useState(value);
  if (resync && shown !== value) {
    setShown(value);
    setDraft(value);
    setError(null);
  }

  const commit = (on: 'enter' | 'blur') => {
    const next = lengthCommit({ draft, value, on, skipUnchanged, afterTaken, onText });
    setDraft(next.draft);
    setError(next.error);
  };
  const cancel = () => {
    setDraft(value);
    setError(null);
    onCancel?.();
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit('enter');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (stopEscape) e.stopPropagation();
      cancel();
    }
  };
  const invalid = error !== null;
  const Line = errorAs;
  return (
    <>
      <input
        ref={inputRef}
        {...withLook(look, rest)}
        value={draft}
        aria-invalid={invalidAttr === 'always' ? invalid : invalid ? 'true' : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => (blur === 'commit' ? commit('blur') : cancel())}
      />
      {error === null ? null : (
        <Line className={errorClassName} role="alert" data-testid={errorTestId}>
          {t(error)}
        </Line>
      )}
    </>
  );
}

function Controlled({
  look = 'kit',
  inputRef,
  draft,
  onDraft,
  ...rest
}: ControlledLengthInputProps): ReactElement {
  return (
    <input
      ref={inputRef}
      {...withLook(look, rest)}
      value={draft}
      onChange={(e) => onDraft(e.target.value)}
    />
  );
}

function Plain({
  look = 'kit',
  inputRef,
  onText,
  onDraft,
  ...rest
}: PlainLengthInputProps): ReactElement {
  // A plain box has neither (the dispatcher checked); they are taken out so they never reach the element.
  void onText;
  void onDraft;
  return <input ref={inputRef} {...withLook(look, rest)} />;
}
