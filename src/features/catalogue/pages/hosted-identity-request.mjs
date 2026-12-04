// An HTTP response is authoritative. Retrying a completed POST can create an account
// and then mask the original error with a duplicate-username response.
export async function hostedPost(
  baseUrls, path, body, preferredBaseUrl,
  fetcher = fetch,
) {
  let lastError
  const candidates = preferredBaseUrl ? [preferredBaseUrl] : baseUrls
  for (const baseUrl of candidates) {
    let response
    try {
      response = await fetcher(`${baseUrl}${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
    } catch (error) {
      lastError = error
      // A lost response can still mean an OTP was sent. Retrying through another
      // endpoint can replace the challenge or trigger throttling.
      if (path.endsWith('/identity/login/email-otp/request')) {
        throw new Error('The OTP response was not received. Wait briefly, then request a new code.')
      }
      continue
    }
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      if (response.status === 404 && path.startsWith('/api/v1/onboarding/identity/login/email-otp/')) {
        throw new Error('The email OTP login endpoint is unavailable. Restart onboarding-and-identity-service with the latest code, then try again.')
      }
      throw new Error(data.message || data.error || `Request failed: ${response.status}`)
    }
    return { ...data, requestBaseUrl: baseUrl }
  }
  if (preferredBaseUrl && path.endsWith('/identity/register')) {
    throw new Error('The registration response was not received. The account may have been created; check its status before trying again.')
  }
  throw lastError instanceof Error ? lastError : new Error('Identity OS request failed.')
}
