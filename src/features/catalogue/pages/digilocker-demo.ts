import { hostedFieldError, isMinorBirthDate } from './hosted-field-validation'

export function extractDigiLockerBirthDate(xml: string) {
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  if (document.querySelector('parsererror')) throw new Error('The demo DigiLocker response contains invalid XML.')
  const raw = document.querySelector('EaadharXamlSchema > KycRes > UidData > Poi > dob')?.textContent?.trim()
  if (!raw) throw new Error('The demo DigiLocker document does not contain a date of birth.')
  const match = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(raw)
  const birth = match ? `${match[3]}-${match[2]}-${match[1]}` : raw
  if (hostedFieldError({ name: 'dob', type: 'date', required: true }, birth) || birth < '1900-01-01') {
    throw new Error('The demo DigiLocker document contains an invalid date of birth.')
  }
  return birth
}

export function requireAdultDigiLockerBirthDate(birth: string) {
  if (isMinorBirthDate(birth)) throw new Error('The parent or lawful guardian must be an adult (18 years or older) to give consent for a child.')
}
