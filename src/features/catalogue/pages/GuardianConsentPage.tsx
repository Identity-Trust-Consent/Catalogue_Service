'use client'

import { useEffect, useRef, useState } from 'react'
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

const dashboardUrl = `${(process.env.NEXT_PUBLIC_GUARDIAN_APP_URL || 'http://localhost:9091').replace(/\/$/, '')}/dashboard`

async function loadPendingNotice(): Promise<{ id: number; childName: string; notice: GuardianNotice } | null> {
  const result = await request('requests')
  const pending: RequestItem[] = Array.isArray(result) ? result : []
  if (!pending.length) return null
  const notice = await request(`${pending[0].id}/notice`, {})
  if (!notice.forMinor || !notice.guardian || !notice.template || !Array.isArray(notice.activities)) {
    throw new Error('The consent service returned an invalid child notice.')
  }
  return { id: pending[0].id, childName: pending[0].minor_name, notice }
}

export default function GuardianConsentPage() {
  const [active, setActive] = useState<{ id: number; childName: string; notice: GuardianNotice } | null>(null)
  const [error, setError] = useState('')
  const pendingNotice = useRef<ReturnType<typeof loadPendingNotice> | null>(null)
  useEffect(() => {
    let cancelled = false
    // Reuse the request when React replays this effect in development.
    pendingNotice.current ??= loadPendingNotice()
    void pendingNotice.current.then(result => {
      if (cancelled) return
      if (result) setActive(result)
      else window.location.replace(dashboardUrl)
    }).catch(failure => {
      if (!cancelled) setError(failure instanceof Error ? failure.message : 'Unable to open the notice.')
    })
    return () => { cancelled = true }
  }, [])

  const returnToDashboard = () => window.location.assign(dashboardUrl)
  if (active) return <RegistrationNotice notice={active.notice} guardianApproval={{
    details: active.notice.guardian,
    onAccept: async selectedRuleIds => { await request(`${active.id}/accept`, { selectedRuleIds, declaration: true }) },
    onDecline: async () => { await request(`${active.id}/decline`, {}) },
  }} onClose={returnToDashboard} onAccepted={() => {
    const destination = new URL(dashboardUrl)
    destination.hash = new URLSearchParams({ guardianActivated: active.childName }).toString()
    window.location.assign(destination.toString())
  }} />

  if (error) return <main style={{ padding: '24px' }}>
    <p role="alert">Unable to open the consent notice: {error}</p>
    <a href={dashboardUrl}>Return to application</a>
  </main>
  return <main aria-busy="true" style={{ padding: '24px' }}><p role="status">Opening consent notice...</p></main>
}
