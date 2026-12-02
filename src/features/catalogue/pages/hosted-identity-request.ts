// A POST may have committed even if its response fails. Never replay it at a
// second endpoint: that can turn a successful registration into a duplicate error.
export const postHostedIdentity = async (baseUrl: string, path: string, body: Record<string, unknown>) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data.message || data.detail || data.error || `Request failed: ${response.status}`)
  }
  return data
}
