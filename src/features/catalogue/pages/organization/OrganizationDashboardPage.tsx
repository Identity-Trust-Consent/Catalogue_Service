'use client'

import { Fragment, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronDown, Info } from 'lucide-react'
import keycloak from '../../../../lib/keycloak'
import { AdminIcon } from '../../../../components/ui'
import { readStorage } from '../../../../utils/storage'
import OrgSidebar from '../../components/OrgSidebar'
import OrgTopbar from '../../components/OrgTopbar'
import { useCatalogue } from '../../context/CatalogueContext'
import TrustBreakdown from '../../../trust/TrustBreakdown'
import { trustRequest, type TrustScore } from '../../../trust/api'
import { consentRequest } from '../../../consent/api'

interface IdentityUserRow { id: string; applicationId: string; applicationName?: string; subjectId?: string; username: string; email?: string; mobileNumber?: string; firstName?: string; lastName?: string }
interface AuditLogRecord { id: string; organization_id?: string; actor_user_id?: string; action?: string; endpoint?: string; status?: string; occurred_at?: string; created_at?: string }

const displayUserName = (user: IdentityUserRow) => [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.username || user.email || user.id
const scoreKey = (user: IdentityUserRow) => `${user.applicationId}:${user.subjectId || user.id}`
const trustClass = (level?: string) => ({ high: 'high', medium: 'medium', low: 'low', critical: 'critical' }[String(level).toLowerCase()] || 'pending')
const decisionLabel = (decision?: string) => ({ ALLOW: 'Access allowed', DENY: 'Access denied', INCOMPLETE: 'Evidence pending', STEP_UP_AUTHENTICATION: 'Verification required' }[decision || ''] || decision?.replaceAll('_', ' ') || 'Not evaluated')
const countByStatus = (items: Array<{ status: string }>) => ({ pending: items.filter(item => item.status === 'pending').length, approved: items.filter(item => item.status === 'approved').length, rejected: items.filter(item => item.status === 'rejected').length, draft: items.filter(item => item.status === 'draft').length })
const percent = (value: number, total: number) => total ? Math.max(8, Math.round((value / total) * 100)) : 8
const formatAuditLabel = (value?: string) => value ? value.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase()) : 'Unknown'
const auditStatus = (value?: string) => ['success'].includes((value || '').toLowerCase()) ? 'success' : ['failed', 'failure', 'error'].includes((value || '').toLowerCase()) ? 'failed' : 'neutral'
const formatAuditTime = (record: AuditLogRecord) => {
  const value = record.created_at || record.occurred_at
  if (!value) return 'No timestamp'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(date)
}

const hasHostedAdminSession = () => {
  try {
    const token = new URLSearchParams(window.location.search).get('hosted_admin_token') || readStorage('identity_os_hosted_admin_token')
    return token ? JSON.parse(window.atob((token.split('.')[1] || '').replace(/-/g, '+').replace(/_/g, '/')))?.realm_access?.roles?.includes('APPLICATION_SUPER_ADMIN') || false : false
  } catch { return false }
}

export default function OrganizationDashboardPage() {
  const { applications, schemas, currentOrg, orgLoginId, refreshCatalogueData } = useCatalogue()
  const router = useRouter()
  const [users, setUsers] = useState<IdentityUserRow[]>([])
  const [scores, setScores] = useState<Record<string, TrustScore>>({})
  const [expandedUserId, setExpandedUserId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [consentTotals, setConsentTotals] = useState({ total: 0, accepted: 0 })
  const [trustSummary, setTrustSummary] = useState({ totalUsers: 0, average: 0, attention: 0, evaluated: 0 })
  const [recentAuditLogs, setRecentAuditLogs] = useState<AuditLogRecord[]>([])
  const orgId = currentOrg?.id || orgLoginId
  const appNameById = useMemo(() => Object.fromEntries(applications.map((app: any) => [app.id, app.name])), [applications])
  const hostedAdminClientId = readStorage('identity_os_hosted_admin_client_id')
  const hostedApp = useMemo(() => hostedAdminClientId ? applications.find(app => app.id === hostedAdminClientId || app.clientId === hostedAdminClientId) : null, [applications, hostedAdminClientId])
  const scopedSchemas = useMemo(() => hostedApp ? schemas.filter(schema => schema.appId === hostedApp.id || schema.appId === hostedApp.clientId) : schemas, [hostedApp, schemas])
  const registrationSchemas = scopedSchemas.filter(schema => schema.type === 'registration')
  const loginSchemas = scopedSchemas.filter(schema => schema.type === 'login')
  const schemaCounts = countByStatus(scopedSchemas)
  const publishedRegistration = registrationSchemas.filter(schema => schema.status === 'approved').length
  const publishedLogin = loginSchemas.filter(schema => schema.status === 'approved').length

  useEffect(() => {
    const isAdmin = keycloak.hasRealmRole('ORGANISATION_ADMIN') || keycloak.hasRealmRole('APPLICATION_SUPER_ADMIN')
    if ((!keycloak.authenticated || !isAdmin) && !hasHostedAdminSession()) router.replace('/organization')
  }, [router])
  useEffect(() => { refreshCatalogueData?.() }, [])
  useEffect(() => {
    let cancelled = false
    fetch('/api/catalogue/audits/records?limit=250', { cache: 'no-store' }).then(async response => {
      if (!response.ok) throw new Error('Unable to load audit logs.')
      return response.json() as Promise<AuditLogRecord[]>
    }).then(records => {
      if (!cancelled) setRecentAuditLogs((orgId ? records.filter(record => !record.organization_id || record.organization_id === orgId) : records).slice(0, 5))
    }).catch(() => { if (!cancelled) setRecentAuditLogs([]) })
    return () => { cancelled = true }
  }, [orgId])
  useEffect(() => {
    let cancelled = false
    const request = (acceptedOnly = false) => {
      const query = new URLSearchParams({ offset: '0', limit: '1' })
      if (acceptedOnly) { query.append('noticeStatus', 'completed'); query.append('consentStatus', 'accepted') }
      return consentRequest<{ total: number }>(`notices?${query}`)
    }
    Promise.all([request(), request(true)]).then(([total, accepted]) => {
      if (!cancelled) setConsentTotals({ total: total.total || 0, accepted: accepted.total || 0 })
    }).catch(() => { if (!cancelled) setConsentTotals({ total: 0, accepted: 0 }) })
    return () => { cancelled = true }
  }, [])
  useEffect(() => {
    if (!orgId) return
    let cancelled = false
    const load = async () => {
      setLoading(true); setError('')
      try {
        const response = await fetch(`/api/catalogue/api/v1/onboarding/organizations/${encodeURIComponent(orgId)}/identity-users`, { cache: 'no-store' })
        if (!response.ok) throw new Error(await response.text() || 'Unable to load registered users.')
        const allUsers = await response.json() as IdentityUserRow[]
        const topUsers = allUsers.slice(0, 5)
        const results = await Promise.all(allUsers.map(async user => {
          if (!user.subjectId || !user.applicationId) return [scoreKey(user), null] as const
          const query = new URLSearchParams({ organizationId: orgId, applicationId: user.applicationId })
          try { return [scoreKey(user), await trustRequest<TrustScore>(`/api/v1/trust/users/${encodeURIComponent(user.subjectId)}?${query}`)] as const } catch { return [scoreKey(user), null] as const }
        }))
        if (!cancelled) {
          const evaluatedScores = results.map(([, score]) => score).filter((score): score is TrustScore => Boolean(score))
          setUsers(topUsers)
          setScores(Object.fromEntries(results.filter(([, score]) => score)))
          setTrustSummary({
            totalUsers: allUsers.length,
            evaluated: evaluatedScores.length,
            average: evaluatedScores.length ? Math.round(evaluatedScores.reduce((total, score) => total + score.finalScore, 0) / evaluatedScores.length) : 0,
            attention: evaluatedScores.filter(score => ['STEP_UP_AUTHENTICATION', 'MANUAL_REVIEW', 'DENY', 'INCOMPLETE'].includes(score.decision)).length,
          })
        }
      } catch (exception) {
        if (!cancelled) { setError(exception instanceof Error ? exception.message : 'Unable to load registered users.'); setUsers([]); setScores({}); setTrustSummary({ totalUsers: 0, average: 0, attention: 0, evaluated: 0 }) }
      } finally { if (!cancelled) setLoading(false) }
    }
    void load(); return () => { cancelled = true }
  }, [orgId])

  return <div className="org-dashboard-shell org-console-shell">
    <OrgSidebar activeItem="Dashboard" />
    <main className="org-main org-console-main"><OrgTopbar heading="ASTITVA Admin" subtitle="Organization trust overview" />
      <section className="org-console-content">
        <section className="dashboard-section identity-dashboard-section"><div className="dashboard-section-heading"><h2>Identity</h2></div><section className="org-widget-grid dashboard-primary-widgets"><article className="org-widget-card purple"><span><AdminIcon name="schema" /></span><strong>{registrationSchemas.length}</strong><label>Registration Pages</label><small>{publishedRegistration} published</small></article><article className="org-widget-card orange"><span><AdminIcon name="auth" /></span><strong>{loginSchemas.length}</strong><label>Login Pages</label><small>{publishedLogin} published</small></article><article className="org-widget-card blue"><span><AdminIcon name="identity" /></span><strong>{schemaCounts.approved}</strong><label>Published Versions</label><small>{schemaCounts.draft} draft, {schemaCounts.rejected} rejected</small></article></section><article className="org-chart-panel configuration-status-card"><div className="panel-heading"><h3>Configuration Status</h3><span>{scopedSchemas.length} total</span></div><div className="status-bar-chart">{[['Published', schemaCounts.approved, 'approved'], ['Draft', schemaCounts.draft, 'pending'], ['Pending', schemaCounts.pending, 'pending'], ['Rejected', schemaCounts.rejected, 'rejected']].map(([label, value, status]) => <div key={label} className="status-bar-row"><span>{label}</span><div><i className={`bar-${status}`} style={{ width: `${percent(Number(value), scopedSchemas.length)}%` }} /></div><strong>{value}</strong></div>)}</div></article>
        </section>
        <section className="dashboard-section trust-dashboard-section"><div className="dashboard-section-heading"><h2>Trust Intelligence</h2></div><div className="trust-dashboard-kpis"><article className="dashboard-kpi-card blue"><span className="dashboard-kpi-icon"><AdminIcon name="identity" /></span><span>Total Registered Users</span><strong>{trustSummary.totalUsers}</strong><small>{trustSummary.evaluated} evaluated users</small></article><article className="dashboard-kpi-card green"><span className="dashboard-kpi-icon"><AdminIcon name="check" /></span><span>Average Trust</span><strong>{trustSummary.evaluated ? trustSummary.average : '-'}</strong><small>evaluated organization users</small></article><article className="dashboard-kpi-card orange"><span className="dashboard-kpi-icon"><AdminIcon name="auth" /></span><span>Attention Required</span><strong>{trustSummary.attention}</strong><small>review or pending evidence</small></article></div><section className="dashboard-trust-panel" aria-labelledby="registered-users-trust-title">
        <div className="panel-heading"><div><div className="eyebrow">Trust intelligence</div><h2 id="registered-users-trust-title">Registered Users – Trust Score</h2></div><span>{loading ? 'Loading users...' : `Top ${users.length} registered users`}</span></div>
        {error && <div className="empty-state">{error}</div>}
        {!error && !loading && !users.length && <div className="empty-state">No registered users found.</div>}
        {!error && !!users.length && <div className="dashboard-trust-table-wrap"><table className="dashboard-trust-table"><thead><tr><th>User</th><th>Application</th><th>Trust score</th><th>Decision</th><th aria-label="Expand details" /></tr></thead><tbody>{users.map(user => {
          const score = scores[scoreKey(user)], expanded = expandedUserId === user.id
          const toggle = () => setExpandedUserId(expanded ? '' : user.id)
          return <Fragment key={user.id}><tr className={`dashboard-trust-row ${expanded ? 'is-expanded' : ''}`} onClick={toggle} tabIndex={0} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle() } }}>
            <td><span className="org-user-avatar">{displayUserName(user).slice(0, 1).toUpperCase()}</span><span className="dashboard-trust-user"><strong>{displayUserName(user)}</strong><small>{user.email || user.mobileNumber || user.username}</small></span></td><td>{user.applicationName || appNameById[user.applicationId] || user.applicationId}</td><td><strong className={`dashboard-trust-score ${trustClass(score?.trustLevel)}`}>{score ? Math.round(score.finalScore) : '-'}</strong><small> / 100</small></td><td><span className={`trust-decision-badge ${score?.decision === 'ALLOW' ? 'is-allowed' : score ? 'is-restricted' : ''}`}>{decisionLabel(score?.decision)}</span></td><td><ChevronDown size={18} className="dashboard-trust-chevron" aria-hidden="true" /></td>
          </tr>{expanded && <tr className="dashboard-trust-details"><td colSpan={5}>{!score ? <div className="trust-user-message is-info"><Info size={17} aria-hidden="true" /><p>No saved trust evaluation exists for this user yet.</p></div> : <div className="dashboard-trust-detail-content"><div className="dashboard-trust-detail-head"><div><h3>{displayUserName(user)} — trust score details</h3><p>{score.complete ? 'Evaluation complete' : 'Partial evidence is available'} · {decisionLabel(score.decision)}</p></div><strong className={`trust-total ${trustClass(score.trustLevel)}`}>{Math.round(score.finalScore)}<small> / 100</small></strong></div><TrustBreakdown score={score} /></div>}</td></tr>}</Fragment>
        })}</tbody></table></div>}
        <Link className="dashboard-see-more" href="/organization/users">See more</Link></section></section>
        <section className="dashboard-section consent-dashboard-section"><div className="dashboard-section-heading"><h2>Consent Details</h2></div><div className="consent-dashboard-metrics"><article className="dashboard-kpi-card blue"><span className="dashboard-kpi-icon"><AdminIcon name="audit" /></span><span>Total Notices</span><strong>{consentTotals.total}</strong><small>all notices</small></article><article className="dashboard-kpi-card green"><span className="dashboard-kpi-icon"><AdminIcon name="check" /></span><span>Accepted Notices</span><strong>{consentTotals.accepted}</strong><small>completed and accepted</small></article></div></section>
        <section className="dashboard-section recent-dashboard-section"><div className="dashboard-section-heading"><h2>Recent Activity</h2><span>Latest 5 audit logs</span></div><article className="org-chart-panel"><div className="audit-event-list dashboard-audit-list">{recentAuditLogs.length ? recentAuditLogs.map(record => { const status = auditStatus(record.status); return <div key={record.id} className="audit-event-row"><span className={`audit-status-dot ${status}`} /><span className="audit-event-copy"><strong>{formatAuditLabel(record.action)}</strong><small>{record.actor_user_id || '-'} - {record.endpoint || '-'}</small></span><span className={`audit-status-pill ${status}`}>{formatAuditLabel(record.status)}</span><time>{formatAuditTime(record)}</time></div> }) : <div className="empty-state">No audit logs yet.</div>}</div></article></section>
      </section>
    </main>
  </div>
}
