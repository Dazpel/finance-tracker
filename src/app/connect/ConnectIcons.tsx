import type { ReactNode } from 'react';
import type { PermissionIcon } from './_utils/permissions';

interface IconProps {
  className?: string;
}

const Icon = ({ className, children }: IconProps & { children: ReactNode }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    {children}
  </svg>
);

// A generic mark: the page cannot know which assistant is asking.
export const AssistantIcon = ({ className }: IconProps) => (
  <Icon className={className}>
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
    <path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7L19 15z" />
  </Icon>
);

const PERMISSION_PATHS: Record<PermissionIcon, ReactNode> = {
  transactions: <path d="M4 7h16M4 12h16M4 17h10" />,
  reports: <path d="M5 20V10M12 20V4M19 20v-7" />,
  budgets: (
    <>
      <path d="M4 16a8 8 0 1116 0" />
      <path d="M12 16l4-5" />
    </>
  ),
};

export const PermissionGlyph = ({ icon, className }: IconProps & { icon: PermissionIcon }) => (
  <Icon className={className}>{PERMISSION_PATHS[icon]}</Icon>
);
