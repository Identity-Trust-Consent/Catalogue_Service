'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { SchemaRecord } from '../../../../types/catalogue'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, ChevronDown, Info, Users, Activity, Layers } from 'lucide-react'
import keycloak from '../../../../lib/keycloak'
import { AdminIcon } from '../../../../components/ui'
import { readStorage } from '../../../../utils/storage'
import OrgSidebar from '../../components/OrgSidebar'
import OrgTopbar from '../../components/OrgTopbar'
import { useCatalogue } from '../../context/CatalogueContext'
import TrustBreakdown from '../../../trust/TrustBreakdown'
import { trustRequest, trustToken, TrustRequestError, type TrustScore } from '../../../trust/api'
import { consentRequest } from '../../../consent/api'

interface IdentityUserRow { id: string; applicationId: string; applicationName?: string; subjectId?: string; username: string; email?: string; mobileNumber?: string; firstName?: string; lastName?: string }
interface AuditLogRecord { id: string; organization_id?: string; actor_user_id?: string; action?: string; endpoint?: string; status?: string; occurred_at?: string; created_at?: string }

const LoadingValue = () => <span className="dashboard-skeleton dashboard-skeleton-value" role="status" aria-label="Loading" />
const LoadingRows = () => <div className="dashboard-loading-rows" role="status" aria-label="Loading data">{[0, 1, 2].map(row => <div className="dashboard-loading-row" key={row}><span className="dashboard-skeleton dashboard-skeleton-avatar" /><span className="dashboard-loading-lines"><span className="dashboard-skeleton" /><span className="dashboard-skeleton" /></span><span className="dashboard-skeleton dashboard-skeleton-short" /></div>)}</div>
const LoadingChart = () => <div className="dashboard-loading-chart" role="status" aria-label="Loading trust evaluations"><span className="dashboard-skeleton dashboard-skeleton-donut" /><span className="dashboard-loading-lines"><span className="dashboard-skeleton" /><span className="dashboard-skeleton" /><span className="dashboard-skeleton" /></span></div>

const displayUserName = (user: IdentityUserRow) => [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.username || user.email || user.id
const scoreKey = (user: IdentityUserRow) => `${user.applicationId}:${user.subjectId || user.id}`
const trustClass = (level?: string) => ({ high: 'high', medium: 'medium', low: 'low', critical: 'critical' }[String(level).toLowerCase()] || 'pending')
const decisionLabel = (decision?: string) => ({ ALLOW: 'Access allowed', DENY: 'Access denied', INCOMPLETE: 'Evidence pending', STEP_UP_AUTHENTICATION: 'Verification required' }[decision || ''] || decision?.replaceAll('_', ' ') || 'Not evaluated')
const countByStatus = (items: Array<{ status: string }>) => ({ pending: items.filter(item => item.status === 'pending').length, approved: items.filter(item => item.status === 'approved').length, rejected: items.filter(item => item.status === 'rejected').length, draft: items.filter(item => item.status === 'draft').length })
const percent = (value: number, total: number) => total ? Math.round((value / total) * 100) : 0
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
  const { applications, currentOrg, orgLoginId, refreshCatalogueData, loadIdentitySchemaVersions } = useCatalogue()
  const router = useRouter()
  const [users, setUsers] = useState<IdentityUserRow[]>([])
  const [scores, setScores] = useState<Record<string, TrustScore>>({})
  const [scoreErrors, setScoreErrors] = useState<Record<string, boolean>>({})
  const [decisionView, setDecisionView] = useState('all')
  const [expandedUserId, setExpandedUserId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [consentTotals, setConsentTotals] = useState<{ total: number; accepted: number } | null>(null)
  const [consentError, setConsentError] = useState(false)
  const [trustSummary, setTrustSummary] = useState({ totalUsers: 0, average: 0, attention: 0, evaluated: 0 })
  const [recentAuditLogs, setRecentAuditLogs] = useState<AuditLogRecord[]>([])
  const [auditLoading, setAuditLoading] = useState(true)
  const [auditError, setAuditError] = useState(false)
  const [configurationVersions, setConfigurationVersions] = useState<SchemaRecord[]>([])
  const [configurationState, setConfigurationState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [configurationRetry, setConfigurationRetry] = useState(0)
  const versionLoader = useRef(loadIdentitySchemaVersions)
  versionLoader.current = loadIdentitySchemaVersions
  const orgId = currentOrg?.id || orgLoginId
  const appNameById = useMemo(() => Object.fromEntries(applications.map((app: any) => [app.id, app.name])), [applications])
  const hostedAdminClientId = readStorage('identity_os_hosted_admin_client_id')
  const hostedApp = useMemo(() => hostedAdminClientId ? applications.find(app => app.id === hostedAdminClientId || app.clientId === hostedAdminClientId) : null, [applications, hostedAdminClientId])
  const scopedSchemas = useMemo(() => configurationVersions.filter(schema => {
    if (hostedAdminClientId && schema.appId !== hostedAdminClientId && schema.appId !== hostedApp?.id && schema.appId !== hostedApp?.clientId) return false
    const configuration = schema.configurationJson as { copiedFromVersionId?: string } | undefined
    if (schema.type === 'login' && configuration?.copiedFromVersionId) return false
    const methods = schema.payload?.authenticationMethods || []
    if (schema.type === 'login' && schema.appId === 'app_b713e8eeab81' && methods.length === 1 && methods[0] === 'EMAIL_OTP') return false
    return true
  }), [configurationVersions, hostedAdminClientId, hostedApp])
  const registrationSchemas = scopedSchemas.filter(schema => schema.type === 'registration')
  const loginSchemas = scopedSchemas.filter(schema => schema.type === 'login')
  const schemaCounts = countByStatus(scopedSchemas)
  const publishedRegistration = registrationSchemas.filter(schema => schema.status === 'approved').length
  const publishedLogin = loginSchemas.filter(schema => schema.status === 'approved').length
  const configurationCount = (value: number) => configurationState === 'ready' ? value : '—'
  const decisionGroups = useMemo(() => {
    const values = Object.values(scores)
    return [
      { key: 'ALLOW', label: 'Access allowed', color: '#4677ef', count: values.filter(score => score.decision === 'ALLOW').length },
      { key: 'DENY', label: 'Access denied', color: '#e36c73', count: values.filter(score => score.decision === 'DENY').length },
      { key: 'REVIEW', label: 'Needs review', color: '#e5a643', count: values.filter(score => ['STEP_UP_AUTHENTICATION', 'MANUAL_REVIEW'].includes(score.decision)).length },
      { key: 'OTHER', label: 'Other decisions', color: '#8e9db9', count: values.filter(score => !['ALLOW', 'DENY', 'STEP_UP_AUTHENTICATION', 'MANUAL_REVIEW'].includes(score.decision)).length },
    ]
  }, [scores])
  const selectedDecision = decisionGroups.find(group => group.key === decisionView)

  useEffect(() => {
    const isAdmin = keycloak.hasRealmRole('ORGANISATION_ADMIN') || keycloak.hasRealmRole('APPLICATION_SUPER_ADMIN')
    if ((!keycloak.authenticated || !isAdmin) && !hasHostedAdminSession()) router.replace('/organization')
  }, [router])
  useEffect(() => { refreshCatalogueData?.() }, [])
  useEffect(() => {
    if (!orgId) return
    let cancelled = false
    setConfigurationState('loading')
    versionLoader.current(orgId).then((versions: SchemaRecord[]) => {
      if (!cancelled) { setConfigurationVersions(versions); setConfigurationState('ready') }
    }).catch(() => {
      if (!cancelled) { setConfigurationVersions([]); setConfigurationState('error') }
    })
    return () => { cancelled = true }
  }, [orgId, configurationRetry])
  useEffect(() => {
    let cancelled = false
    setAuditLoading(true)
    setAuditError(false)
    fetch('/api/catalogue/audits/records?limit=250', { cache: 'no-store' }).then(async response => {
      if (!response.ok) throw new Error('Unable to load audit logs.')
      return response.json() as Promise<AuditLogRecord[]>
    }).then(records => {
      if (!cancelled) setRecentAuditLogs((orgId ? records.filter(record => !record.organization_id || record.organization_id === orgId) : records).slice(0, 5))
    }).catch(() => { if (!cancelled) { setRecentAuditLogs([]); setAuditError(true) } }).finally(() => { if (!cancelled) setAuditLoading(false) })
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
    }).catch(() => { if (!cancelled) setConsentError(true) })
    return () => { cancelled = true }
  }, [])
  useEffect(() => {
    if (!orgId) return
    let cancelled = false
    const load = async () => {
      setLoading(true); setError('')
      try {
        const response = await fetch(`/api/catalogue/api/v1/onboarding/organizations/${encodeURIComponent(orgId)}/identity-users`, { cache: 'no-store', headers: { Authorization: `Bearer ${trustToken()}` } })
        if (!response.ok) throw new Error(await response.text() || 'Unable to load registered users.')
        const allUsers = await response.json() as IdentityUserRow[]
        const topUsers = allUsers.slice(0, 5)
        const results = await Promise.all(allUsers.map(async user => {
          if (!user.subjectId || !user.applicationId) return [scoreKey(user), null, false] as const
          const query = new URLSearchParams({ organizationId: orgId, applicationId: user.applicationId })
          try { return [scoreKey(user), await trustRequest<TrustScore>(`/api/v1/trust/users/${encodeURIComponent(user.subjectId)}?${query}`), false] as const } catch (failure) { return [scoreKey(user), null, !(failure instanceof TrustRequestError && failure.status === 404)] as const }
        }))
        if (!cancelled) {
          const evaluatedScores = results.map(([, score]) => score).filter((score): score is TrustScore => Boolean(score))
          setUsers(topUsers)
          setScores(Object.fromEntries(results.filter(([, score]) => score).map(([key, score]) => [key, score])))
          setScoreErrors(Object.fromEntries(results.filter(([, , failed]) => failed).map(([key]) => [key, true])))
          setTrustSummary({
            totalUsers: allUsers.length,
            evaluated: evaluatedScores.length,
            average: evaluatedScores.length ? Math.round(evaluatedScores.reduce((total, score) => total + score.finalScore, 0) / evaluatedScores.length) : 0,
            attention: evaluatedScores.filter(score => ['STEP_UP_AUTHENTICATION', 'MANUAL_REVIEW', 'DENY', 'INCOMPLETE'].includes(score.decision)).length,
          })
        }
      } catch (exception) {
        if (!cancelled) { setError(exception instanceof Error ? exception.message : 'Unable to load registered users.'); setUsers([]); setScores({}); setScoreErrors({}); setTrustSummary({ totalUsers: 0, average: 0, attention: 0, evaluated: 0 }) }
      } finally { if (!cancelled) setLoading(false) }
    }
    void load(); return () => { cancelled = true }
  }, [orgId])

  return <div className="org-dashboard-shell org-console-shell astitva-dashboard">
    <OrgSidebar activeItem="Dashboard" />
    <main className="org-main org-console-main"><OrgTopbar heading="Enterprise Digital Platform" subtitle="Application overview · Powered by ASTITVA" />
      <section className="org-console-content">
        <section className="dashboard-hero" aria-labelledby="dashboard-welcome">
          <div className="dashboard-hero-copy"><div className="dashboard-hero-eyebrow"><span /> ENTERPRISE DIGITAL PLATFORM</div><h1 id="dashboard-welcome">Your platform, <span>all in view.</span></h1><p>Manage your application’s users and activity with identity, trust and consent powered by ASTITVA.</p><div className="dashboard-hero-actions"><Link href="/organization/users">Explore users <ArrowRight size={16} /></Link><Link href="/organization/trust-configuration">Trust configuration <ArrowRight size={16} /></Link></div></div>
          <div className="dashboard-hero-visual" aria-hidden="true"><div className="dashboard-orbit orbit-one" /><div className="dashboard-orbit orbit-two" /><div className="dashboard-orbit-core"><Layers size={30} /><strong>EDP</strong><span>POWERED BY ASTITVA</span></div><span className="dashboard-orbit-dot dot-one" /><span className="dashboard-orbit-dot dot-two" /></div>
        </section>
        <section className="edp-analytics" aria-label="Application analytics">
          <article className="edp-chart-card edp-decision-card">
            <div className="edp-chart-heading"><div><div className="dashboard-section-kicker">TRUST INTELLIGENCE</div><h2>Trust decisions</h2><p>Latest saved evaluations across registered users</p></div><span className="edp-chart-chip">{loading ? 'Loading' : `${trustSummary.evaluated} evaluated`}</span></div>
            {loading ? <LoadingChart /> : error ? <div className="edp-chart-empty">Trust data is unavailable.</div> : !trustSummary.evaluated ? <div className="edp-chart-empty">No saved trust evaluations yet.</div> : <div className="edp-chart-content">
              <div className="edp-donut" style={{background: `conic-gradient(${decisionGroups.map((group, i) => { const before = decisionGroups.slice(0, i).reduce((sum, item) => sum + item.count, 0); return `${group.color} ${percent(before, trustSummary.evaluated)}% ${percent(before + group.count, trustSummary.evaluated)}%` }).join(', ')})`}} role="img" aria-label={`Trust decisions for ${trustSummary.evaluated} evaluated users`}><div><strong>{selectedDecision ? selectedDecision.count : trustSummary.evaluated}</strong><span>{selectedDecision ? selectedDecision.label : 'evaluated users'}</span></div></div>
              <div className="edp-chart-legend"><button type="button" aria-pressed={decisionView === 'all'} onClick={() => setDecisionView('all')}><span className="edp-legend-dot edp-dot-all"/>All evaluations <strong>{trustSummary.evaluated}</strong></button>{decisionGroups.map(group => <button key={group.key} type="button" aria-pressed={decisionView === group.key} onClick={() => setDecisionView(group.key)}><span className="edp-legend-dot" style={{background: group.color}}/>{group.label}<strong>{group.count}</strong></button>)}</div>
            </div>}
            {Object.keys(scoreErrors).length > 0 && <small className="edp-chart-note">Some evaluations could not be loaded; the chart includes available results only.</small>}
          </article>
          <article className="edp-chart-card edp-configuration-chart"><div className="edp-chart-heading"><div><div className="dashboard-section-kicker">IDENTITY CONFIGURATION</div><h2>Configuration</h2><p>Login and registration versions in this view</p></div><span className="edp-chart-chip">{configurationState === 'ready' ? `${loginSchemas.length + registrationSchemas.length} total` : configurationState === 'loading' ? 'Loading' : 'Unavailable'}</span></div>{configurationState === 'error' && <div role="alert" className="edp-chart-empty">Unable to load configurations. <button type="button" onClick={() => setConfigurationRetry(value => value + 1)}>Retry</button></div>}<div className={`edp-mix-chart ${configurationState === 'loading' ? 'dashboard-mix-loading' : ''}`}>{[{label:'Login configurations',count:loginSchemas.length,color:'#4d78ee'}, {label:'Registration configurations',count:registrationSchemas.length,color:'#8573e9'}].map(item => <div className="edp-mix-row" key={item.label}><div><span><i style={{background:item.color}}/>{item.label}</span><strong>{configurationCount(item.count)}</strong></div><div className="edp-mix-track"><i style={{width:`${percent(item.count, loginSchemas.length + registrationSchemas.length)}%`,background:item.color}}/></div></div>)}</div></article>
        </section>
        <section className="dashboard-overview-grid" aria-label="Organisation overview">
          <article className="dashboard-overview-card"><div className="overview-icon blue"><Users size={19}/></div><div><span>Registered users</span><strong>{loading ? '—' : error ? 'Unavailable' : trustSummary.totalUsers}</strong><small>{loading ? 'Loading users' : error ? 'Unable to load users' : `${trustSummary.evaluated} with saved evaluations`}</small></div></article>
          <article className="dashboard-overview-card"><div className="overview-icon violet"><Layers size={19}/></div><div><span>Configurations</span><strong>{configurationCount(scopedSchemas.length)}</strong><small>{configurationState === 'ready' ? `${schemaCounts.approved} published versions` : configurationState === 'loading' ? 'Loading configurations' : 'Configurations unavailable'}</small></div></article>
          <article className="dashboard-overview-card"><div className="overview-icon cyan"><Activity size={19}/></div><div><span>Average trust score</span><strong>{loading || error || !trustSummary.evaluated ? '—' : `${trustSummary.average} / 100`}</strong><small>Based on evaluated users</small></div></article>
        </section>
        <section className="dashboard-insight-strip" aria-label="Trust evaluation coverage">
          <div><div className="dashboard-section-kicker">TRUST COVERAGE</div><h2>Know where you stand</h2><p>Saved evaluations help you see which users need attention.</p></div>
          <div className="dashboard-coverage"><div className="dashboard-coverage-heading"><strong>Evaluated users</strong><span>{loading || error ? '—' : `${trustSummary.evaluated} / ${trustSummary.totalUsers}`}</span></div><div className="dashboard-coverage-track"><i style={{width: `${percent(trustSummary.evaluated, trustSummary.totalUsers)}%`}} /></div><small>{error ? 'User information unavailable' : loading ? 'Loading user information' : `${percent(trustSummary.evaluated, trustSummary.totalUsers)}% of registered users have a saved evaluation`}</small></div>
          <Link className="dashboard-coverage-link" href="/organization/users">Review users <ArrowRight size={16}/></Link>
        </section>
        <section className="dashboard-section identity-dashboard-section"><div className="dashboard-section-heading"><h2>Identity</h2></div><section className="org-widget-grid dashboard-primary-widgets"><article className="org-widget-card purple"><span><AdminIcon name="schema" /></span><strong>{configurationCount(registrationSchemas.length)}</strong><label>Registration configurations</label><small>{configurationState === 'ready' ? `${publishedRegistration} published` : configurationState === 'loading' ? 'Loading' : 'Unavailable'}</small></article><article className="org-widget-card orange"><span><AdminIcon name="auth" /></span><strong>{configurationCount(loginSchemas.length)}</strong><label>Login configurations</label><small>{configurationState === 'ready' ? `${publishedLogin} published` : configurationState === 'loading' ? 'Loading' : 'Unavailable'}</small></article><article className="org-widget-card blue"><span><AdminIcon name="identity" /></span><strong>{configurationCount(schemaCounts.approved)}</strong><label>Published Versions</label><small>{configurationState === 'ready' ? `${schemaCounts.draft} draft, ${schemaCounts.rejected} rejected` : configurationState === 'loading' ? 'Loading' : 'Unavailable'}</small></article></section><article className="org-chart-panel configuration-status-card"><div className="panel-heading"><h3>Configuration Status</h3><span>{configurationState === 'ready' ? `${scopedSchemas.length} total` : configurationState === 'loading' ? 'Loading' : 'Unavailable'}</span></div><div className="status-bar-chart">{[['Published', schemaCounts.approved, 'approved'], ['Draft', schemaCounts.draft, 'pending'], ['Pending', schemaCounts.pending, 'pending'], ['Rejected', schemaCounts.rejected, 'rejected']].map(([label, value, status]) => <div key={label} className="status-bar-row"><span>{label}</span><div><i className={`bar-${status}`} style={{ width: `${percent(Number(value), scopedSchemas.length)}%` }} /></div><strong>{configurationCount(Number(value))}</strong></div>)}</div></article>
        </section>
        <section className="dashboard-section trust-dashboard-section"><div className="dashboard-section-heading"><h2>Trust Intelligence</h2></div><div className="trust-dashboard-kpis"><article className="dashboard-kpi-card blue"><span className="dashboard-kpi-icon"><AdminIcon name="identity" /></span><span>Total Registered Users</span><strong>{loading ? <LoadingValue /> : error ? '?' : trustSummary.totalUsers}</strong><small>{loading ? 'Loading users' : error ? 'Unable to load users' : `${trustSummary.evaluated} evaluated users`}</small></article><article className="dashboard-kpi-card green"><span className="dashboard-kpi-icon"><AdminIcon name="check" /></span><span>Average Trust</span><strong>{loading ? <LoadingValue /> : trustSummary.evaluated ? trustSummary.average : '?'}</strong><small>evaluated organization users</small></article><article className="dashboard-kpi-card orange"><span className="dashboard-kpi-icon"><AdminIcon name="auth" /></span><span>Attention Required</span><strong>{loading ? <LoadingValue /> : error ? '?' : trustSummary.attention}</strong><small>review or pending evidence</small></article></div><section className="dashboard-trust-panel" aria-labelledby="registered-users-trust-title">
        <div className="panel-heading"><div><div className="eyebrow">Trust intelligence</div><h2 id="registered-users-trust-title">Registered Users – Trust Score</h2></div><span>{loading ? 'Loading users...' : `Showing ${users.length} registered users`}</span></div>
        {error && <div className="empty-state">{error}</div>}
        {loading && <LoadingRows />}
        {!error && Object.keys(scoreErrors).length > 0 && <div className="trust-user-message is-info" role="status"><Info size={17} aria-hidden="true" /><p>Some trust scores could not be loaded. The summary includes only available evaluations.</p></div>}
        {!error && !loading && !users.length && <div className="empty-state">No registered users found.</div>}
        {!error && !!users.length && <div className="dashboard-trust-table-wrap"><table className="dashboard-trust-table"><thead><tr><th>User</th><th>Application</th><th>Trust score</th><th>Decision</th><th aria-label="Expand details" /></tr></thead><tbody>{users.map(user => {
          const score = scores[scoreKey(user)], scoreUnavailable = scoreErrors[scoreKey(user)], expanded = expandedUserId === user.id
          const toggle = () => setExpandedUserId(expanded ? '' : user.id)
          return <Fragment key={user.id}><tr className={`dashboard-trust-row ${expanded ? 'is-expanded' : ''}`} onClick={toggle} tabIndex={0} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle() } }}>
            <td><span className="org-user-avatar">{displayUserName(user).slice(0, 1).toUpperCase()}</span><span className="dashboard-trust-user"><strong>{displayUserName(user)}</strong><small>{user.email || user.mobileNumber || user.username}</small></span></td><td>{user.applicationName || appNameById[user.applicationId] || user.applicationId}</td><td><strong className={`dashboard-trust-score ${trustClass(score?.trustLevel)}`}>{score ? Math.round(score.finalScore) : '-'}</strong><small> / 100</small></td><td><span className={`trust-decision-badge ${score?.decision === 'ALLOW' ? 'is-allowed' : score ? 'is-restricted' : ''}`}>{scoreUnavailable ? 'Score unavailable' : decisionLabel(score?.decision)}</span></td><td><ChevronDown size={18} className="dashboard-trust-chevron" aria-hidden="true" /></td>
          </tr>{expanded && <tr className="dashboard-trust-details"><td colSpan={5}>{!score ? <div className="trust-user-message is-info"><Info size={17} aria-hidden="true" /><p>{scoreUnavailable ? 'Unable to load the trust evaluation. Please try again.' : 'No saved trust evaluation exists for this user yet.'}</p></div> : <div className="dashboard-trust-detail-content"><div className="dashboard-trust-detail-head"><div><h3>{displayUserName(user)} — trust score details</h3><p>{score.complete ? 'Evaluation complete' : 'Partial evidence is available'} · {decisionLabel(score.decision)}</p></div><strong className={`trust-total ${trustClass(score.trustLevel)}`}>{Math.round(score.finalScore)}<small> / 100</small></strong></div><TrustBreakdown score={score} /></div>}</td></tr>}</Fragment>
        })}</tbody></table></div>}
        <Link className="dashboard-see-more" href="/organization/users">See more</Link></section></section>
        <section className="dashboard-section consent-dashboard-section"><div className="dashboard-section-heading"><div><div className="dashboard-section-kicker">CONSENT MANAGEMENT</div><h2>Consent details</h2></div><span>Notice activity</span></div><div className="consent-dashboard-metrics"><article className="dashboard-kpi-card blue"><span className="dashboard-kpi-icon"><AdminIcon name="audit" /></span><span>Total Notices</span><strong>{consentTotals?.total ?? '—'}</strong><small>{consentError ? 'Unable to load notices' : 'all notices'}</small></article><article className="dashboard-kpi-card green"><span className="dashboard-kpi-icon"><AdminIcon name="check" /></span><span>Accepted Notices</span><strong>{consentTotals?.accepted ?? '—'}</strong><small>{consentError ? 'Unable to load notices' : 'completed and accepted'}</small></article>{consentTotals && <article className="dashboard-consent-visual"><div><strong>{consentTotals.total ? `${percent(consentTotals.accepted, consentTotals.total)}%` : '—'}</strong><span>of notices accepted</span></div><div className="dashboard-consent-progress"><i style={{width: `${percent(consentTotals.accepted, consentTotals.total)}%`}} /></div><small>Accepted notices out of total notices</small></article>}</div></section>
        <section className="dashboard-section recent-dashboard-section"><div className="dashboard-section-heading"><h2>Recent Activity</h2><span>Latest 5 audit logs</span></div><article className="org-chart-panel"><div className="audit-event-list dashboard-audit-list">{auditLoading ? <LoadingRows /> : auditError ? <div className="empty-state">Unable to load recent activity.</div> : recentAuditLogs.length ? recentAuditLogs.map(record => { const status = auditStatus(record.status); return <div key={record.id} className="audit-event-row"><span className={`audit-status-dot ${status}`} /><span className="audit-event-copy"><strong>{formatAuditLabel(record.action)}</strong><small>{record.actor_user_id || '-'} - {record.endpoint || '-'}</small></span><span className={`audit-status-pill ${status}`}>{formatAuditLabel(record.status)}</span><time>{formatAuditTime(record)}</time></div> }) : <div className="empty-state">No audit logs yet.</div>}</div></article></section>
      </section>
    </main>
  </div>
}
