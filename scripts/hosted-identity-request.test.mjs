import test from 'node:test'
import assert from 'node:assert/strict'

import { hostedPost } from '../src/features/catalogue/pages/hosted-identity-request.mjs'
const urls = ['http://gateway', 'http://onboarding']
const path = '/api/v1/onboarding/identity/register'
const body = { clientId: 'app_test' }

test('a server error is reported without posting the registration a second time', async () => {
  const calls = []
  const fetcher = async url => { calls.push(url); return new Response(JSON.stringify({ message: 'Database unavailable' }), { status: 500 }) }
  await assert.rejects(hostedPost(urls, path, body, urls[0], fetcher), /Database unavailable/)
  assert.equal(calls.length, 1)
})

test('a lost registration response is not retried and the result is reported as unknown', async () => {
  const calls = []
  const fetcher = async url => { calls.push(url); throw new TypeError('Network error') }
  await assert.rejects(hostedPost(urls, path, body, urls[0], fetcher), /account may have been created/)
  assert.equal(calls.length, 1)
})

test('a successful registration returns the successful result', async () => {
  const fetcher = async () => new Response(JSON.stringify({ success: true }), { status: 200 })
  const result = await hostedPost(urls, path, body, urls[0], fetcher)
  assert.equal(result.success, true)
  assert.equal(result.requestBaseUrl, urls[0])
})

test('an actual duplicate response is preserved', async () => {
  const fetcher = async () => new Response(JSON.stringify({ message: 'Username is already registered.' }), { status: 409 })
  await assert.rejects(hostedPost(urls, path, body, urls[0], fetcher), /Username is already registered/)

})
