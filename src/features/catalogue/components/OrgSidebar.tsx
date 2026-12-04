'use client'

import { ChevronDown } from 'lucide-react'
import { AdminIcon } from '../../../components/ui'
import { useCatalogue } from '../context/CatalogueContext'
import RepositorySidebar from '../../consent/RepositorySidebar'

interface OrgSidebarProps {
  activeItem: string
}

export default function OrgSidebar({ activeItem }: OrgSidebarProps) {
  const { setView } = useCatalogue()

  const handleClick = (item: string) => {
    if (item === 'Dashboard') setView('organization-dashboard')
    if (item === 'Dynamic Registration Configuration') setView('org-registration-builder')
    if (item === 'Dynamic Login Configuration') setView('org-login-builder')
    if (item === 'User Intelligence') setView('org-users')
    if (item === 'Trust Configuration') setView('org-trust')
    if (item === 'Audit Logs') setView('org-audit-logs')
  }

  const iconFor = (item: string) => {
    if (item === 'Dynamic Registration Configuration') return 'schema'
    if (item === 'Dynamic Login Configuration') return 'auth'
    if (item === 'User Intelligence') return 'identity'
    if (item === 'Trust Configuration') return 'shield'
    if (item === 'Audit Logs') return 'audit'
    if (item === 'Setting') return 'security'
    return 'dashboard'
  }

  const identityConfigItems = ['Dynamic Registration Configuration', 'Dynamic Login Configuration']
  const menuItems = ['Dashboard', 'Consent Management', 'User Intelligence', 'Trust Configuration', 'Audit Logs', 'Setting']
  const isIdentityConfigActive = identityConfigItems.includes(activeItem)

  return (
    <aside className="org-sidebar org-admin-sidebar">
      <div className="org-sidebar-brand">
        <span className="platform-brand-icon"><AdminIcon name="shield" /></span>
        <span><strong>ASTITVA</strong><small>Admin Console</small></span>
      </div>
      <nav aria-label="Organization navigation">
        <button type="button" aria-current={activeItem === 'Dashboard' ? 'page' : undefined} className={`menu-item ${activeItem === 'Dashboard' ? 'active' : ''}`} onClick={() => handleClick('Dashboard')}>
          <span className="nav-item-label"><AdminIcon name="dashboard" />Dashboard</span>
        </button>
        <details className="identity-configuration-sidebar" open={isIdentityConfigActive}>
          <summary><span className="nav-item-label"><AdminIcon name="schema" />Identity Configuration</span><ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="identity-configuration-links">
            {identityConfigItems.map((item) => <button type="button" key={item} aria-current={item === activeItem ? 'page' : undefined} className={`menu-item ${item === activeItem ? 'active' : ''}`} onClick={() => handleClick(item)}>
              <span className="nav-item-label"><AdminIcon name={iconFor(item)} />{item}</span>
            </button>)}
          </div>
        </details>
        {menuItems.slice(1).map((item) => item === 'Consent Management' ? (
          <RepositorySidebar key={item} />
        ) : (
          <button type="button" key={item} aria-current={item === activeItem ? 'page' : undefined} className={`menu-item ${item === activeItem ? 'active' : ''}`} onClick={() => handleClick(item)}>
            <span className="nav-item-label"><AdminIcon name={iconFor(item)} />{item}</span>
          </button>
        ))}
      </nav>
    </aside>
  )
}
