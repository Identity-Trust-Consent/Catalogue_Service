'use client'

import { useCallback, useEffect, useState } from 'react'
import { Fingerprint, ShieldCheck } from 'lucide-react'
import RegistrationNotice, { type RegistrationNoticeData } from './RegistrationNotice'

type RequestItem = { id: number; minor_name: string }
type GuardianNotice = RegistrationNoticeData & { guardian: { name: string; email: string; mobile?: string; dateOfBirth: string; relationship: string } }

async function request(path: string, body?: object) {
  const response = await fetch(`/api/guardian-consents/${path}`, {
    method: body ? 'POST' : 'GET', cache: 'no-store',
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || result.detail || result.error || 'Unable to process your request.')
  return result
}

export default function GuardianConsentPage() {
  const [requests, setRequests] = useState<RequestItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [activeId, setActiveId] = useState<number | null>(null)
  const [code, setCode] = useState('')
  const [notice, setNotice] = useState<GuardianNotice | null>(null)
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { const result = await request('requests'); setRequests(Array.isArray(result) ? result : []) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to load requests.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])
  const sendCode = async (id: number) => {
    if (busy) return
    setBusy(true); setError(''); setMessage('')
    try { await request(`${id}/code`, {}); setActiveId(id); setCode(''); setMessage('A verification code was sent to the guardian email address.') }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to send the verification code.') }
    finally { setBusy(false) }
  }
  const openNotice = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!activeId || busy) return
    setBusy(true); setError(''); setMessage('')
    try {
      const result = await request(`${activeId}/notice`, { code })
      if (!result.forMinor || !result.guardian || !result.template || !Array.isArray(result.activities)) throw new Error('The consent service returned an invalid child notice.')
      setNotice(result)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to open the notice.') }
    finally { setBusy(false) }
  }
  if (notice && activeId) return <RegistrationNotice notice={notice} guardianApproval={{
    details: notice.guardian,
    onAccept: async selectedRuleIds => { await request(`${activeId}/accept`, { selectedRuleIds, declaration: true }) },
    onDecline: async () => { await request(`${activeId}/decline`, {}) },
  }} onClose={() => { setNotice(null); setActiveId(null); setCode(''); load() }} onAccepted={() => {
    setNotice(null); setActiveId(null); setCode(''); setMessage('Consent saved. The minor account is active.'); load()
  }} />
  return <div className="hosted-identity-shell hosted-auth-shell hosted-split-shell">
    <aside className="hosted-auth-art" aria-hidden="true"><div className="hosted-art-content"><span className="hosted-art-eyebrow">IDENTITY OS</span><div className="hosted-art-symbol"><Fingerprint size={88} strokeWidth={1} /></div><h2>Parent / guardian consent</h2><p>Review and manage consent requests for a child.</p></div></aside>
    <section className="hosted-card hosted-auth-card"><div className="hosted-auth-surface">
      <span className="hosted-brand"><ShieldCheck size={20} />Identity OS</span><h1>Parent / guardian consent</h1>
      <p>Confirm access to your email before reviewing a child?s notice.</p>
      {error && <div className="hosted-error" role="alert">{error}</div>}
      {message && <div className="hosted-success" role="status">{message}</div>}
      {loading ? <p>Loading requests?</p> : !activeId ? <>
        {!requests.length && !error && <p>There are no pending requests for your account email.</p>}
        {requests.map(item => <div className="hosted-field" key={item.id}><p>Consent requested for <strong>{item.minor_name}</strong></p><button type="button" className="primary-button" disabled={busy} onClick={() => sendCode(item.id)}>{busy ? 'Sending?' : 'Send verification code'}</button> <button type="button" className="secondary-button" disabled={busy} onClick={() => { setActiveId(item.id); setCode(''); setError(''); setMessage('') }}>I already have a code</button></div>)}
      </> : <form className="hosted-form" onSubmit={openNotice}><div className="hosted-field"><label htmlFor="guardian-code">Email verification code</label><input id="guardian-code" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} /></div><button className="primary-button" disabled={busy}>{busy ? 'Opening?' : 'Review consent notice'}</button><button type="button" className="secondary-button" disabled={busy} onClick={() => { setActiveId(null); setMessage(''); setError('') }}>Back to requests</button></form>}
      <p><a href={`${(process.env.NEXT_PUBLIC_GUARDIAN_APP_URL || 'http://localhost:9091').replace(/\/$/, '')}/dashboard`}>Return to application</a></p>
    </div></section>
  </div>
}
