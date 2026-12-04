import { NextRequest, NextResponse } from 'next/server'
import { privacyDetails } from '../../../../src/features/consent/notice-privacy'

// The application session stays in its HttpOnly cookie; no access token is exposed to the browser.
const appBase = (process.env.GUARDIAN_APP_INTERNAL_URL || 'http://localhost:9091').replace(/\/$/, '')
const root = '/identity/guardian-consents/api'
type Context = { params: Promise<{ path: string[] }> }

async function relay(request: NextRequest, context: Context) {
  const { path } = await context.params
  const suffix = path.join('/')
  const isList = request.method === 'GET' && suffix === 'requests'
  const isAction = request.method === 'POST' && /^[1-9][0-9]*\/(code|notice|accept|decline)$/.test(suffix)
  if (!isList && !isAction) return NextResponse.json({ message: 'Not found.' }, { status: 404 })
  if (isAction && request.headers.get('origin') !== request.nextUrl.origin) {
    return NextResponse.json({ message: 'Invalid request origin.' }, { status: 403 })
  }
  const session = request.cookies.get('JSESSIONID')?.value
  if (!session || !/^[A-Za-z0-9._-]{1,256}$/.test(session)) {
    return NextResponse.json({ message: 'Sign in to the application to view guardian requests.' }, { status: 401 })
  }
  const cookie = `JSESSIONID=${session}`
  try {
    const headers: Record<string, string> = { Cookie: cookie, Accept: 'application/json' }
    let body: string | undefined
    if (isAction) {
      const csrfResponse = await fetch(`${appBase}${root}/csrf`, { headers, cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(10000) })
      if (!csrfResponse.ok) return NextResponse.json({ message: 'Your application session has expired. Sign in again.' }, { status: 401 })
      const csrf = await csrfResponse.json()
      if (typeof csrf.headerName !== 'string' || typeof csrf.token !== 'string' || !/^X-[A-Za-z0-9-]+$/i.test(csrf.headerName)) {
        return NextResponse.json({ message: 'Unable to validate your session.' }, { status: 502 })
      }
      headers[csrf.headerName] = csrf.token
      headers['Content-Type'] = 'application/json'
      const input = await request.json().catch(() => null)
      if (!input || typeof input !== 'object' || Array.isArray(input)) return NextResponse.json({ message: 'Invalid request.' }, { status: 400 })
      body = JSON.stringify(input)
    }
    const upstream = await fetch(`${appBase}${root}/${suffix}`, { method: request.method, headers, body, cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(20000) })
    if (upstream.status >= 300 && upstream.status < 400) return NextResponse.json({ message: 'Sign in to the application again.' }, { status: 401 })
    const result = await upstream.json().catch(() => null)
    if (!result) return NextResponse.json({ message: 'Unable to load the guardian request.' }, { status: upstream.ok ? 502 : upstream.status })
    const withPrivacy = upstream.ok && suffix.endsWith('/notice') ? { ...result, privacy: privacyDetails() } : result
    return NextResponse.json(withPrivacy, { status: upstream.status, headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ message: 'Unable to reach the application. Please try again.' }, { status: 503 })
  }
}
export const GET = relay
export const POST = relay
