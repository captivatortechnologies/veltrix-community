import React from 'react';
import { useSearchParams } from 'react-router-dom';
import Tabs from '../../components/ui/Tabs';
import UserManagement from '../../features/access-control/UserManagement';
import RoleManagement from '../../features/access-control/RoleManagement';
import IdentityProvider from './IdentityProviderPage';

/**
 * Access Control hub: user management, role management (RBAC), and identity
 * provider (SSO) configuration. In the hosted commercial product, Role
 * Management and Identity Provider were gated behind a paid subscription
 * tier; the Community Edition ships every pipeline/RBAC/SSO feature free, so
 * all three tabs are always available here. Authorization is still enforced
 * the normal way server-side (`hasPermission('role', 'read')`, etc.) — there
 * is no separate subscription-tier check to mirror on the client.
 */
const AccessControlPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const sections = ['users', 'roles', 'identity'];
  const activeIndex = Math.max(0, sections.indexOf(params.get('tab') ?? ''));
  const selectSection = (index: number) => {
    const next = new URLSearchParams(params);
    if (index === 0) next.delete('tab');
    else next.set('tab', sections[index]);
    setParams(next);
  };
  const tabs = [
    {
      label: 'User Management',
      content: <UserManagement />,
    },
    {
      label: 'Role Management',
      content: <RoleManagement />,
    },
    {
      label: 'Identity Provider',
      content: <IdentityProvider />,
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-content-primary sm:text-3xl">Access Control</h1>
        <p className="mt-1 text-sm text-content-secondary">Manage users, assign roles and configure sign-in methods.</p>
      </header>
      <Tabs tabs={tabs} activeIndex={activeIndex} onTabChange={selectSection}
        className="rounded-xl border border-border bg-surface-raised shadow-sm [&_[role=tablist]]:flex-wrap [&_[role=tab]]:min-h-12 [&_[role=tab]]:flex-1 [&_[role=tab]]:px-1 [&_[role=tab]]:text-xs sm:[&_[role=tab]]:flex-none sm:[&_[role=tab]]:px-5 sm:[&_[role=tab]]:text-sm" />
    </div>
  );
};

export default AccessControlPage;
