// EZD-620: the words of the code data fields, used only by the Code sections (CodeFields.tsx in the wizard and Project
// settings, CodeSection.tsx in the inspector and the Rooms tab), which load with lazy screens that carry these
// messages (server/messages/screen-prefixes.ts): office.code.* for both. The field and option words are in each
// component (office.code_project.* in CodeFields, office.code_object.* in CodeSection), so each screen carries only
// its own. Kept out of code-fields.ts, which first-load pages import.
import type { CodeFieldUnit } from '@ezdraft/geometry/code-check';
import type { MessageKey } from '../../server/messages/catalog';
import type { CodeProblem } from './code-fields';

export const codeUnitLabel = (unit: CodeFieldUnit): MessageKey => `office.code.unit.${unit}` as MessageKey;

const PROBLEMS: Record<CodeProblem, MessageKey> = {
  invalid: 'office.code.invalid',
  number_invalid: 'office.code.number_invalid',
  whole_number: 'office.code.whole_number',
};

export const codeProblemMessage = (p: CodeProblem): MessageKey => PROBLEMS[p];
