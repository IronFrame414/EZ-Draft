// EZD-2240: skeleton rows while the Render worker page loads.
import { SettingsMain } from '../../../../components/settings/SettingsShell';
import { Skeleton, SkeletonGroup } from '../../../../components/states/Skeleton';

export default function Loading() {
  return (
    <SettingsMain section="render_worker" title="office.settings.section.render_worker">
      <div data-testid="render-worker-loading">
        <SkeletonGroup count={4}>
          <Skeleton height="56px" />
        </SkeletonGroup>
      </div>
    </SettingsMain>
  );
}
