// EZD-1710 (phase-17 EZD-1710 row "a printable table of every rule for Josh to check against the code text"; 13c
// "EZD-1710 prints the list"; vault/build/assumptions/EZD-1710.md Settled "Printable table", "Screens with no board"):
// every registered rule in one table for the browser's print (Letter): ID, code, 8th and 9th Edition sections, title,
// check, type, source, status, verified by and date. Server-rendered; its only client code is the Print button.
// Without settings_code_edition the no-access line in place; a failed load shows the inline error with Retry.
import { connection } from 'next/server';
import { SettingsMain } from '../../../../../components/settings/SettingsShell';
import {
  CodeRulesPrintError,
  PrintRulesButton,
} from '../../../../../components/settings/code-edition/PrintRules';
import { NoAccess } from '../../../../../components/states/NoAccess';
import { EDITION_TIME_ZONE } from '../../../../../lib/code-edition/editions';
import { numericDate, type RuleListRow } from '../../../../../lib/code-check/rule-list';
import { requireSession } from '../../../../../server/auth/session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { loadCodeRuleList } from '../../../../../server/code-check/code-rules';
import { reportError } from '../../../../../server/errors/report';
import { getT } from '../../../../../server/messages/get-t';
import { can } from '../../../../../server/permissions';
import { settingsPermissionContext } from '../../../../../server/settings/shell-data';
import styles from '../../../../../components/settings/code-edition/PrintRules.module.css';

const w = getT('office', 'en');

function status(r: RuleListRow): string {
  return r.verifiedAt === null
    ? w('office.code_rules.status_draft')
    : w('office.code_rules.status_verified', { date: numericDate(r.verifiedAt, EDITION_TIME_ZONE) });
}

export default async function Page() {
  await connection();
  await requireSession();
  const ctx = await settingsPermissionContext();
  if (ctx === 'failed') return null;
  if (!can(ctx, 'settings_code_edition')) {
    return (
      <SettingsMain>
        <NoAccess />
      </SettingsMain>
    );
  }
  const client = createSessionClient();
  let rules: RuleListRow[] | null = null;
  let company = '';
  try {
    const [list, tenant] = await Promise.all([
      loadCodeRuleList(client),
      client.from('tenant').select('name').maybeSingle(),
    ]);
    if (tenant.error) throw tenant.error;
    rules = list;
    company = tenant.data?.name ?? '';
  } catch {
    rules = null;
  }
  if (rules === null) {
    await reportError(new Error('code_rules_print_load_failed'), {
      source: 'function',
      location: 'settings.code_edition.print',
    });
    return <CodeRulesPrintError />;
  }
  const title = w('office.code_rules.print_title', {
    company,
    date: numericDate(new Date().toISOString(), EDITION_TIME_ZONE),
  });
  return (
    <SettingsMain section="code_edition" title="office.code_rules.print_rules" actions={<PrintRulesButton />} flush>
      <div className={styles.sheet} data-testid="code-rules-print-sheet">
        <h2 className={styles.title} data-testid="code-rules-print-title">
          {title}
        </h2>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>{w('office.code_rules.print_col_id')}</th>
              <th>{w('office.code_rules.print_col_code')}</th>
              <th>{w('office.code_rules.print_col_section_8')}</th>
              <th>{w('office.code_rules.print_col_section_9')}</th>
              <th>{w('office.code_rules.print_col_title')}</th>
              <th>{w('office.code_rules.col_check')}</th>
              <th>{w('office.code_rules.print_col_type')}</th>
              <th>{w('office.code_rules.col_source')}</th>
              <th>{w('office.code_rules.col_status')}</th>
              <th>{w('office.code_rules.print_col_verified_by')}</th>
              <th>{w('office.code_rules.print_col_date')}</th>
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id} data-testid="code-rules-print-row" data-rule-id={r.id}>
                <td className={styles.mono}>{r.id}</td>
                <td>{r.code === 'company' ? w('office.code_rules.source_company') : r.code}</td>
                <td className={styles.mono}>{r.sectionNow ?? ''}</td>
                <td className={styles.mono}>{r.sectionNext ?? ''}</td>
                <td>{r.title}</td>
                <td>{r.check}</td>
                <td>{w(`office.code_rules.type.${r.type}`)}</td>
                <td>{w(`office.code_rules.source.${r.source}`)}</td>
                <td>{status(r)}</td>
                <td>{r.verifiedByName ?? ''}</td>
                <td>{r.verifiedAt === null ? '' : numericDate(r.verifiedAt, EDITION_TIME_ZONE)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SettingsMain>
  );
}
