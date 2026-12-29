import { PermissionGlyph } from './ConnectIcons';
import { READ_ONLY_NOTE } from './_utils/constants';
import { PERMISSIONS } from './_utils/permissions';

export default function ConnectPermissions() {
  return (
    <section aria-labelledby="connect-access" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 id="connect-access" className="text-sm font-medium text-default-600">
          It will be able to view
        </h2>
        <span className="rounded-full bg-success/15 px-2.5 py-0.5 text-xs font-medium text-success-600 dark:text-success">
          Read-only
        </span>
      </div>
      <ul className="flex flex-col divide-y divide-divider rounded-medium border border-divider">
        {PERMISSIONS.map(({ icon, title, description }) => (
          <li key={title} className="flex items-center gap-3 p-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-medium bg-default-100 text-default-600">
              <PermissionGlyph icon={icon} className="size-5" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-sm font-medium">{title}</span>
              <span className="text-xs text-default-500">{description}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-default-500">{READ_ONLY_NOTE}</p>
    </section>
  );
}
