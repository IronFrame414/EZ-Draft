'use client';

// EZD-1710 (Settled "Printable table"): the print page's only client code, its Print button (the browser's print,
// Letter) and its load error with Retry.
import { useRouter } from 'next/navigation';
import { useT } from '../../../lib/messages';
import { Icon } from '../../icon/Icon';
import { InlineError } from '../../states/InlineError';
import { StateButton } from '../../states/StateButton';
import { SettingsMain } from '../SettingsShell';

export function PrintRulesButton() {
  const t = useT();
  return (
    <StateButton variant="primary" data-testid="code-rules-print-button" onClick={() => window.print()}>
      <Icon name="description" size={16} />
      {t('office.code_rules.print')}
    </StateButton>
  );
}

export function CodeRulesPrintError() {
  const router = useRouter();
  return (
    <SettingsMain section="code_edition" title="office.code_rules.print_rules">
      <div data-testid="code-rules-print-load-error">
        <InlineError message="office.code_rules.rules_load_failed" onRetry={() => router.refresh()} />
      </div>
    </SettingsMain>
  );
}
