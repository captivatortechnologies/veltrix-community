import { Sparkles } from 'lucide-react'
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Shield, Building, Key, FileText, Network, Cloud, Radio, Mail, Ticket, Activity, ChevronRight, type LucideIcon } from 'lucide-react';
import { DirectorySearch } from '../../components/ui/DirectorySearch';
import { useBrand, type BrandConfig } from '../../brand';

interface SettingsLink {
  to: string;
  icon: LucideIcon;
  iconClassName: string;
  title: string;
  description: string;
}

function getSettingsLinks(brand: BrandConfig): SettingsLink[] {
  return [
    {
      to: '/access-control',
      icon: Shield,
      iconClassName: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
      title: 'Access Control',
      description: 'Manage users, roles, permissions, and identity providers.',
    },
    {
      to: '/settings/organization',
      icon: Building,
      iconClassName: 'bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400',
      title: 'Organization',
      description: "Update your organization's profile and contact details.",
    },
    {
      to: '/settings/keys-token',
      icon: Key,
      iconClassName: 'bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400',
      title: 'Keys & Tokens',
      description: 'Generate and manage API keys and CLI access tokens.',
    },
    {
      to: '/settings/email',
      icon: Mail,
      iconClassName: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400',
      title: 'Email (SMTP / SES)',
      description: 'Configure outbound email for password resets — via SMTP or Amazon SES.',
    },
    {
      to: '/settings/connectivity',
      icon: Network,
      iconClassName: 'bg-cyan-100 text-cyan-600 dark:bg-cyan-900/30 dark:text-cyan-400',
      title: 'Connectivity (ZTNA)',
      description: 'Set up secure connections to deployment targets.',
    },
    {
      to: '/settings/ai',
      icon: Sparkles,
      iconClassName: 'bg-info-subtle text-info',
      title: 'AI',
      description: 'Configure Copilot models and review API access for AI agents.',
    },
    {
      to: '/settings/ticketing',
      icon: Ticket,
      iconClassName: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
      title: 'Ticketing',
      description: 'Link configurations to tickets in ServiceNow, Zendesk or another provider.',
    },
    {
      to: '/settings/cloud-accounts',
      icon: Cloud,
      iconClassName: 'bg-sky-100 text-sky-600 dark:bg-sky-900/30 dark:text-sky-400',
      title: 'Cloud Accounts',
      description: `Connect your AWS, Azure, GCP, or Hetzner accounts so ${brand.name} can provision infrastructure.`,
    },
    {
      to: '/settings/remote-access',
      icon: Radio,
      iconClassName: 'bg-teal-100 text-teal-600 dark:bg-teal-900/30 dark:text-teal-400',
      title: 'Remote Access',
      description: `Link your servers to the ${brand.name} secure network with one command — isolated to your organization.`,
    },
    {
      to: '/settings/drift-detection',
      icon: Activity,
      iconClassName: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400',
      title: 'Drift Detection',
      description: 'Schedule checks for changes made outside the pipeline.',
    },
    {
      to: '/settings/logs',
      icon: FileText,
      iconClassName: 'bg-rose-100 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400',
      title: 'Logs',
      description: 'Review system logs and configure log forwarding.',
    },
  ];
}

const sections = [
  { title: 'Organization & access', paths: ['/settings/organization', '/access-control', '/settings/keys-token', '/settings/email'] },
  { title: 'Infrastructure', paths: ['/settings/connectivity', '/settings/cloud-accounts', '/settings/remote-access'] },
  { title: 'Operations', paths: ['/settings/drift-detection', '/settings/ticketing', '/settings/ai', '/settings/logs'] },
];

const SettingsPage: React.FC = () => {
  const [search, setSearch] = useState('');
  const links = getSettingsLinks(useBrand());
  const query = search.trim().toLowerCase();
  const groups = sections.map(section => ({
    title: section.title,
    items: links.filter(item => section.paths.includes(item.to) &&
      [item.title, item.description, section.title].join(' ').toLowerCase().includes(query)),
  }));
  const count = groups.reduce((sum, group) => sum + group.items.length, 0);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <h1 className="text-2xl font-bold text-content-primary sm:text-3xl">Settings</h1>
      <DirectorySearch label="Search settings" placeholder="Find settings by name or task" value={search} onChange={setSearch}
        result={query ? count + ' of ' + links.length + ' settings' : links.length + ' settings'} />
      {count === 0 && <div className="rounded-xl border border-border bg-surface-raised p-6 text-center">
        <h2 className="font-semibold">No matching settings</h2>
        <p className="mt-1 text-sm text-content-secondary">Try a different term or clear the search.</p>
      </div>}
      <div className="grid items-start gap-6 xl:grid-cols-3">
        {groups.filter(group => group.items.length > 0).map(group => (
          <section key={group.title} className="min-w-0 space-y-3">
            <h2 className="text-lg font-semibold text-content-primary">{group.title}</h2>
            <div className="divide-y divide-border rounded-xl border border-border bg-surface-raised shadow-sm">
              {group.items.map(({ to, icon: Icon, iconClassName, title, description }) => (
                <Link key={to} to={to} className="group flex items-start gap-3 p-4 first:rounded-t-xl last:rounded-b-xl hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-primary">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${iconClassName}`}>
                    <Icon size={18} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <h3 className="font-semibold text-content-primary">{title}</h3>
                    <p className="mt-1 text-sm text-content-secondary">{description}</p>
                  </div>
                  <ChevronRight size={16} className="mt-1 shrink-0 text-content-secondary group-hover:text-primary" aria-hidden />
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};

export default SettingsPage;
