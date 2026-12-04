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
      continue
    }
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.message || data.error || `Request failed: ${response.status}`)
    return { ...data, requestBaseUrl: baseUrl }
  }
  if (preferredBaseUrl && path.endsWith('/identity/register')) {
    throw new Error('The registration response was not received. The account may have been created; check its status before trying again.')
  }
  throw lastError instanceof Error ? lastError : new Error('Identity OS request failed.')
}
