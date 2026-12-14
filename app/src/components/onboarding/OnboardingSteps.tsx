'use client';
// EZD-1713 (AC-EZD-1713-1; Q-0790: no board, built in the Settings style; vault/build/assumptions/EZD-1713.md
// Settled "Onboarding steps"): the two steps a new company's owner sees after the first sign-in.
// 1. Your company: EZD-112's identity fields (name prefilled from sign-up, logo, license, contact), saved through
//    EZD-112's own routes (PATCH /api/settings/company, POST /api/settings/company/logo). Continue saves and
//    finishes the step.
// 2. Invite your team: EZD-105's Invite user dialog. The step can be skipped ("Skip for now"); after an invite the
//    button reads Continue.
// POST /api/onboarding finishes a step; after the second the owner lands on Projects. The page opens at the first
// unfinished step, so an owner who leaves part way resumes there.
import { appNavigate } from '../../lib/nav/app-navigate';
import { useId, useRef, useState, type ChangeEvent } from 'react';
import {
  LOGO_CONTENT_TYPES,
  checkLogoFile,
  logoKindFromName,
  type CompanyData,
  type CompanyLogo,
  type LogoChange,
} from '../../lib/company/company';
import { useT } from '../../lib/messages';
import type { UserRole } from '../../lib/users/users';
import type { MessageKey } from '../../server/messages/catalog';
import type { OnboardingStep } from '../../server/onboarding/onboarding';
import { Icon } from '../icon/Icon';
import form from '../settings/company/CompanyForm.module.css';
import { InviteDialog, type InviteSentResult } from '../settings/users/InviteDialog';
import { InlineError } from '../states/InlineError';
import { StateButton } from '../states/StateButton';
import styles from './Onboarding.module.css';

type Fields = {
  name: string;
  licenseNo: string;
  phone: string;
  email: string;
  website: string;
  address: string;
};
type Staged = CompanyLogo & { fileName: string; size: number };
type FieldErrors = { name?: MessageKey; email?: MessageKey };

const KEEP: LogoChange = { action: 'keep' };
const UPLOAD_FAILED: MessageKey = 'office.company.logo_upload_failed';

function fieldsOf(company: CompanyData): Fields {
  return {
    name: company.name,
    licenseNo: company.licenseNo ?? '',
    phone: company.contact.phone ?? '',
    email: company.contact.email ?? '',
    website: company.contact.website ?? '',
    address: company.contact.address ?? '',
  };
}

async function messageKeyOf(res: Response): Promise<string | null> {
  const body: unknown = await res.json().catch(() => null);
  const key = (body as { error?: { message_key?: unknown } } | null)?.error?.message_key;
  return typeof key === 'string' ? key : null;
}

/** Finishes one step on the server; false when it could not be saved. */
async function finishStep(step: OnboardingStep): Promise<boolean> {
  try {
    const res = await fetch('/api/onboarding', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ step }),
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

function CompanyStep({ initial, onDone }: { initial: CompanyData; onDone: () => void }) {
  const t = useT();
  const ids = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fields, setFields] = useState<Fields>(() => fieldsOf(initial));
  const [logoChange, setLogoChange] = useState<LogoChange>(KEEP);
  const [staged, setStaged] = useState<Staged | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [working, setWorking] = useState(false);

  const set = (key: keyof Fields) => (e: ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setFields((f) => ({ ...f, [key]: value }));
  };
  const errorText = (key: string) => (t.has(key) ? t(key) : t(UPLOAD_FAILED));

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0] ?? null;
    input.value = '';
    if (!file) return;
    setLogoError(null);
    const problem = checkLogoFile(file);
    const kind = logoKindFromName(file.name);
    if (problem || kind === null) {
      setLogoError(`error.${problem ?? 'logo_wrong_type'}`);
      return;
    }
    setWorking(true);
    try {
      const res = await fetch('/api/settings/company/logo', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'content-type': LOGO_CONTENT_TYPES[kind] },
        body: file,
      });
      if (res.status !== 200) {
        setLogoError((res.status === 400 ? await messageKeyOf(res) : null) ?? UPLOAD_FAILED);
        return;
      }
      const { logo } = (await res.json()) as { logo: CompanyLogo };
      setStaged({ ...logo, fileName: file.name, size: file.size });
      setLogoChange({ action: 'set', path: logo.path });
    } catch {
      setLogoError(UPLOAD_FAILED);
    } finally {
      setWorking(false);
    }
  };

  const save = async () => {
    if (fields.name.trim() === '') {
      setFieldErrors({ name: 'error.company_name_required' });
      return;
    }
    setSaving(true);
    setFailed(false);
    setFieldErrors({});
    try {
      const res = await fetch('/api/settings/company', {
        method: 'PATCH',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: fields.name,
          licenseNo: fields.licenseNo,
          contact: {
            phone: fields.phone,
            email: fields.email,
            website: fields.website,
            address: fields.address,
          },
          logo: logoChange,
        }),
      });
      if (res.status === 400) {
        const key = await messageKeyOf(res);
        if (key === 'error.company_name_required') {
          setFieldErrors({ name: 'error.company_name_required' });
          return;
        }
        if (key === 'error.invalid_email') {
          setFieldErrors({ email: 'error.invalid_email' });
          return;
        }
      }
      if (res.status !== 200 || !(await finishStep('company'))) {
        setFailed(true);
        return;
      }
      onDone();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const shownLogo: CompanyLogo | null =
    staged ?? (logoChange.action === 'remove' ? null : initial.logo);
  const fieldError = (field: 'name' | 'email' | 'logo', key: string) => (
    <div data-testid="onboarding-field-error" data-field={field} role="alert" className={form.fieldError}>
      {errorText(key)}
    </div>
  );
  const input = (key: keyof Fields, label: MessageKey, wide = false, mono = false) => (
    <div className={wide ? `${form.field} ${styles.wide}` : form.field}>
      <label htmlFor={`${ids}-${key}`}>{t(label)}</label>
      <input
        id={`${ids}-${key}`}
        data-testid={`onboarding-company-${key}`}
        className={mono ? `${form.input} ${form.mono}` : form.input}
        aria-required={key === 'name' ? 'true' : undefined}
        value={fields[key]}
        onChange={set(key)}
      />
      {key === 'name' && fieldErrors.name ? fieldError('name', fieldErrors.name) : null}
      {key === 'email' && fieldErrors.email ? fieldError('email', fieldErrors.email) : null}
    </div>
  );

  return (
    <>
      {failed ? (
        <div data-testid="onboarding-save-error">
          <InlineError message="office.onboarding.save_failed" onRetry={() => void save()} />
        </div>
      ) : null}
      <div className={styles.fields}>
        {input('name', 'office.company.name', true)}
        <div className={`${form.field} ${styles.wide}`}>
          <span>{t('office.company.logo')}</span>
          <div className={form.logoRow}>
            <div className={form.logoBox}>
              {shownLogo ? (
                // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed Storage link (Q-0232)
                <img
                  data-testid="onboarding-logo-preview"
                  src={shownLogo.url}
                  alt={t('office.company.logo_alt')}
                />
              ) : null}
            </div>
            <div className={form.logoMeta}>
              {staged ? <span data-testid="onboarding-logo-meta">{staged.fileName}</span> : null}
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  hidden
                  data-testid="onboarding-logo-input"
                  accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
                  onChange={(e) => void onPick(e)}
                />
                <StateButton
                  compact
                  data-testid="onboarding-logo-pick"
                  disabled={working || saving}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Icon name="upload" size={16} />
                  {working
                    ? t('office.company.logo_uploading')
                    : shownLogo
                      ? t('office.company.logo_replace')
                      : t('office.company.logo_upload')}
                </StateButton>
                {shownLogo ? (
                  <StateButton
                    compact
                    data-testid="onboarding-logo-remove"
                    disabled={working || saving}
                    onClick={() => {
                      setLogoChange({ action: 'remove' });
                      setStaged(null);
                      setLogoError(null);
                    }}
                  >
                    {t('office.company.logo_remove')}
                  </StateButton>
                ) : null}
              </div>
              <span className={form.hint}>{t('office.company.logo_hint')}</span>
            </div>
          </div>
          {logoError ? fieldError('logo', logoError) : null}
        </div>
        {input('licenseNo', 'office.company.license', false, true)}
        {input('phone', 'office.company.phone')}
        {input('email', 'office.company.email')}
        {input('website', 'office.company.website')}
        {input('address', 'office.company.address', true)}
      </div>
      <div className={styles.actions}>
        <StateButton
          variant="primary"
          data-testid="onboarding-continue"
          disabled={saving || working}
          onClick={() => void save()}
        >
          {t('office.onboarding.continue')}
        </StateButton>
      </div>
    </>
  );
}

type RolesState = { kind: 'idle' | 'loading' | 'error' } | { kind: 'ready'; roles: UserRole[] };

function TeamStep({ canInvite }: { canInvite: boolean }) {
  const t = useT();
  const [roles, setRoles] = useState<RolesState>({ kind: 'idle' });
  const [inviting, setInviting] = useState(false);
  const [invited, setInvited] = useState<InviteSentResult[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  // The roles the dialog offers come from EZD-104's users read, loaded on the first press of Invite user.
  const openInvite = async () => {
    if (roles.kind === 'ready') {
      setInviting(true);
      return;
    }
    setRoles({ kind: 'loading' });
    try {
      const res = await fetch('/api/settings/users?q=&page=1', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (res.status !== 200) throw new Error('roles_load_failed');
      const data = (await res.json()) as { roles: UserRole[] };
      setRoles({ kind: 'ready', roles: data.roles });
      setInviting(true);
    } catch {
      setRoles({ kind: 'error' });
    }
  };

  const finish = async () => {
    setBusy(true);
    setFailed(false);
    if (await finishStep('team')) {
      // EZD-2159: no full load; the refresh makes Projects and its layout read the finished onboarding.
      appNavigate('/', { refresh: true });
      return;
    }
    setFailed(true);
    setBusy(false);
  };

  return (
    <>
      <p className={styles.intro}>{t('office.onboarding.team_intro')}</p>
      {failed ? (
        <div data-testid="onboarding-save-error">
          <InlineError message="office.onboarding.save_failed" onRetry={() => void finish()} />
        </div>
      ) : null}
      {roles.kind === 'error' ? (
        <div data-testid="onboarding-roles-error">
          <InlineError message="office.onboarding.load_failed" onRetry={() => void openInvite()} />
        </div>
      ) : null}
      {invited.length > 0 ? (
        <ul className={styles.invited} data-testid="onboarding-invited">
          {invited.map((sent) => (
            <li key={sent.membershipId}>{t('office.onboarding.invited', { email: sent.email })}</li>
          ))}
        </ul>
      ) : null}
      <div className={styles.actions}>
        {canInvite ? (
          <StateButton
            data-testid="onboarding-invite"
            disabled={busy || roles.kind === 'loading'}
            onClick={() => void openInvite()}
          >
            <Icon name="add" size={18} />
            {t('office.users.invite.button')}
          </StateButton>
        ) : null}
        <StateButton
          variant={invited.length > 0 ? 'primary' : 'secondary'}
          data-testid={invited.length > 0 ? 'onboarding-continue' : 'onboarding-skip'}
          disabled={busy}
          onClick={() => void finish()}
        >
          {t(invited.length > 0 ? 'office.onboarding.continue' : 'office.onboarding.skip')}
        </StateButton>
      </div>
      {inviting && roles.kind === 'ready' ? (
        <InviteDialog
          roles={roles.roles}
          onClose={() => setInviting(false)}
          onSent={(sent) => setInvited((list) => [...list, sent])}
        />
      ) : null}
    </>
  );
}

export function OnboardingSteps({
  step: initialStep,
  company,
  canInvite,
}: {
  step: OnboardingStep;
  company: CompanyData;
  canInvite: boolean;
}) {
  const t = useT();
  const [step, setStep] = useState<OnboardingStep>(initialStep);
  return (
    <section className={styles.card} data-testid="onboarding" data-step={step}>
      <p className={styles.count} data-testid="onboarding-count">
        {t('office.onboarding.step_count', { n: step === 'company' ? 1 : 2 })}
      </p>
      <h1 className={styles.title} data-testid="onboarding-title">
        {t(step === 'company' ? 'office.onboarding.step_company' : 'office.onboarding.step_team')}
      </h1>
      {step === 'company' ? (
        <CompanyStep initial={company} onDone={() => setStep('team')} />
      ) : (
        <TeamStep canInvite={canInvite} />
      )}
    </section>
  );
}
