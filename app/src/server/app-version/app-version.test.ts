// EZD-237 T8 (vault/plans/EZD-237.md section 4; AC-EZD-237-1), moved here with appVersion by EZD-2167. Expected
// values: Decided D-Version (EZD_APP_COMMIT matching 40 lowercase hex is the version; anything else is `dev-` and
// the build number); Q-0664.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appVersion } from './app-version';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('EZD-237 app version (server)', () => {
  const HEX = '0123456789abcdef0123456789abcdef01234567';

  it('EZD-237 T8 appVersion is the commit, else dev and the build number', () => {
    vi.stubEnv('EZD_APP_BUILD', '1730000000');
    vi.stubEnv('EZD_APP_COMMIT', HEX);
    expect(appVersion()).toBe(HEX);
    vi.stubEnv('EZD_APP_COMMIT', '');
    expect(appVersion()).toBe('dev-1730000000');
    vi.stubEnv('EZD_APP_COMMIT', 'abc1234');
    expect(appVersion()).toBe('dev-1730000000');
    vi.stubEnv('EZD_APP_COMMIT', HEX.toUpperCase());
    expect(appVersion()).toBe('dev-1730000000');
  });
});
