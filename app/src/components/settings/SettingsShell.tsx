'use client';

// EZD-103a Step 6 (vault/plans/EZD-103a.md section 3 markup; S15 Layout; B15): the Settings frame, header,
// left nav of the allowed sections, status bar, the page body wrapper and the load-error view. Nothing is
// imported from components/shell/ (editor code; the office entry forbids it).
// EZD-103b Step 8 (vault/plans/EZD-103b.md): the unsaved-edits provider wraps the frame's header, body and
// status bar; the Projects link and the nav items are GuardedLinks.
// EZD-112 Step 14 (vault/plans/EZD-112.md Decided "Shell additions"): `SettingsMain` takes `subtitle` and
// `flush`; a page adds status bar items after the Company item with `useSettingsStatus`.
// EZD-108 Step 16 (vault/plans/EZD-108.md Decided "Settings header markup", "Unsaved edits in Settings"):
// the initials are the avatar menu; Company settings and Sign out ask "Save your changes?" first.
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AvatarMenu } from '../account/AvatarMenu';
import { Disclaimer } from '../disclaimer/Disclaimer';
import { Icon } from '../icon/Icon';
import { InlineError } from '../states/InlineError';
import { useT } from '../../lib/messages';
import { SETTINGS_SECTIONS, sectionForPath, settingsHref } from '../../lib/settings/sections';
import type { SettingsSectionId } from '../../lib/settings/sections';
import type { MessageKey } from '../../server/messages/catalog';
import styles from './SettingsShell.module.css';
import { GuardedLink, UnsavedChangesProvider, useLeave, useLeaveCheck } from './unsaved-changes';

export type SettingsStatusEntry = { id: string; label: MessageKey; value: string };

type SetStatus = (items: readonly SettingsStatusEntry[]) => void;

// Outside the shell (no provider) a page's status items have nowhere to show, so the setter does nothing.
const SettingsStatusContext = createContext<SetStatus>(() => {});

export function useSettingsStatus(items: readonly SettingsStatusEntry[]): void {
  const setStatus = useContext(SettingsStatusContext);
  useEffect(() => {
    setStatus(items);
    return () => setStatus([]);
  }, [setStatus, items]);
}

export type SettingsShellProps = {
  companyName: string;
  initials: string;
  allowed: readonly SettingsSectionId[];
  activeMembers: number | null;
  // EZD-1609: the Catalog nav badge (the company's item count); null shows none.
  catalogItems?: number | null;
  draftScope: string;
  account: { name: string | null; email: string; showCompanySettings: boolean };
  children: ReactNode;
};

// Inside UnsavedChangesProvider, so the menu's leave and sign-out checks see the page's unsaved edits.
function SettingsAvatar({
  initials,
  account,
}: {
  initials: string;
  account: SettingsShellProps['account'];
}) {
  const leave = useLeave();
  const beforeSignOut = useLeaveCheck();
  return (
    <AvatarMenu
      initials={initials}
      name={account.name}
      email={account.email}
      showCompanySettings={account.showCompanySettings}
      onNavigate={(href) => void leave(href)}
      beforeSignOut={beforeSignOut}
    />
  );
}

export function SettingsShell({
  companyName,
  initials,
  allowed,
  activeMembers,
  catalogItems = null,
  draftScope,
  account,
  children,
}: SettingsShellProps) {
  const t = useT();
  const active = sectionForPath(usePathname());
  const sections = SETTINGS_SECTIONS.filter((s) => allowed.includes(s.id));
  const [statusItems, setStatusItems] = useState<readonly SettingsStatusEntry[]>([]);
  return (
    <div data-settings-region="frame" className={styles.frame}>
      <SettingsStatusContext.Provider value={setStatusItems}>
        <UnsavedChangesProvider draftScope={draftScope}>
          <header data-settings-region="header" className={`${styles.card} ${styles.header}`}>
            <span data-settings-wordmark="" className={styles.wordmark}>
              <span>{t('office.header.wordmark_ez')}</span>
              <span className={styles.accent}>{t('office.header.wordmark_draft')}</span>
            </span>
            <span aria-hidden="true" className={styles.divider} />
            <span data-settings-title="" className={styles.title}>
              {t('office.settings.title')}
            </span>
            <GuardedLink href="/" data-settings-back="" className={styles.back}>
              <Icon name="arrow_back" size={16} />
              {t('office.settings.back')}
            </GuardedLink>
            <span className={styles.spacer} />
            <span data-settings-company="" className={styles.company}>
              {companyName}
            </span>
            <SettingsAvatar initials={initials} account={account} />
          </header>
          <div data-settings-region="body" className={styles.body}>
            <nav
              data-settings-region="nav"
              aria-label={t('office.settings.nav_aria')}
              className={`${styles.card} ${styles.nav}`}
            >
              <span data-settings-nav-label="" className={styles.navLabel}>
                {t('office.settings.nav_label')}
              </span>
              <div className={styles.navList}>
                {sections.map((s) => {
                  const badge =
                    s.badge === 'users'
                      ? activeMembers === null
                        ? null
                        : String(activeMembers)
                      : s.badge === 'units'
                        ? t('office.settings.badge_units')
                        : // EZD-1609: no badge for an empty catalog (EZD-103a B6).
                          s.badge === 'items' && catalogItems !== null && catalogItems > 0
                          ? String(catalogItems)
                          : null;
                  return (
                    <GuardedLink
                      key={s.id}
                      href={settingsHref(s)}
                      data-settings-nav={s.id}
                      aria-current={active?.id === s.id ? 'page' : undefined}
                      className={styles.item}
                    >
                      <Icon name={s.icon} size={19} />
                      <span>{t(s.label)}</span>
                      {badge === null ? null : (
                        <span data-settings-badge={s.id} className={styles.badge}>
                          {badge}
                        </span>
                      )}
                    </GuardedLink>
                  );
                })}
              </div>
            </nav>
            <div data-settings-region="content" className={styles.content}>
              {children}
            </div>
          </div>
          <footer data-settings-region="status-bar" className={styles.status}>
            <div className={styles.statusItem}>
              <span className={styles.statusLabel}>{t('office.settings.status_company')}</span>
              <span
                data-settings-status="company"
                className={styles.statusValue}
                title={companyName}
              >
                {companyName}
              </span>
            </div>
            {statusItems.map((item) => (
              <div key={item.id} className={styles.statusItem}>
                <span className={styles.statusLabel}>{t(item.label)}</span>
                <span
                  data-settings-status={item.id}
                  className={styles.statusValue}
                  title={item.value}
                >
                  {item.value}
                </span>
              </div>
            ))}
            <span data-settings-status="location" className={styles.location}>
              {active ? t(active.location) : ''}
            </span>
            <Disclaimer placement="bar" />
          </footer>
        </UnsavedChangesProvider>
      </SettingsStatusContext.Provider>
    </div>
  );
}

export function SettingsMain({
  section,
  title,
  subtitle,
  flush,
  actions,
  children,
}: {
  section?: SettingsSectionId;
  title?: MessageKey;
  subtitle?: MessageKey;
  flush?: boolean;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  const heading =
    title === undefined ? null : (
      <>
        <h1 className={styles.mainTitle}>{t(title)}</h1>
        {subtitle === undefined ? null : <p className={styles.mainSubtitle}>{t(subtitle)}</p>}
      </>
    );
  return (
    <main data-settings-page={section} className={`${styles.card} ${styles.main}`}>
      {title === undefined ? null : actions === undefined ? (
        <div className={styles.mainHead}>{heading}</div>
      ) : (
        // EZD-104 (vault/plans/EZD-104.md Decided "Main head with actions"): text left, actions right.
        <div className={`${styles.mainHead} ${styles.mainHeadRow}`}>
          <div className={styles.mainHeadText}>{heading}</div>
          <div className={styles.mainActions}>{actions}</div>
        </div>
      )}
      {flush ? (
        <div className={styles.mainFlush}>{children}</div>
      ) : (
        <div className={styles.mainBody}>{children}</div>
      )}
    </main>
  );
}

export function SettingsLoadError() {
  const router = useRouter();
  return (
    <div data-settings-region="frame" className={styles.frame}>
      <main data-settings-load-error="">
        <div className={styles.mainBody}>
          <InlineError message="error.db_unavailable" onRetry={() => router.refresh()} />
        </div>
      </main>
    </div>
  );
}
