import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto'

import { randomHex } from './util'

/** The key the app checks lists with (pontra-core/src/blocklist.rs PUBLIC_KEY). */
export const APP_PUBLIC_KEY = Buffer.from('8f9c85c2d43c790a9e30603168f792dc66e5b5aa6d3b27baead290fb84b63d4c', 'hex')

let signingKey: KeyObject | null = null

/** PONTRA_SIGNING_KEY: the Ed25519 block list key as PKCS#8 PEM text. */
export function getSigningKey(): KeyObject {
  if (signingKey) return signingKey
  const pem = process.env.PONTRA_SIGNING_KEY?.replace(/\\n/g, '\n')
  if (!pem) throw new Error('PONTRA_SIGNING_KEY is not set')
  const key = createPrivateKey(pem)
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('PONTRA_SIGNING_KEY must be an Ed25519 key')
  if (!publicKeyBytes(key).equals(APP_PUBLIC_KEY)) {
    console.warn("PONTRA_SIGNING_KEY doesn't match the key built into the app; apps will ignore this list")
  }
  signingKey = key
  return key
}

/** For tests: sign with another key. */
export function setSigningKey(key: KeyObject | null) {
  signingKey = key
}

export function publicKeyBytes(key: KeyObject): Buffer {
  const der = createPublicKey(key).export({ format: 'der', type: 'spki' })
  return der.subarray(der.length - 32)
}

/** PONTRA_ADMIN_TOKEN turns on /admin. At least 24 characters. */
export function adminToken(): string | null {
  const token = process.env.PONTRA_ADMIN_TOKEN
  return token && token.length >= 24 ? token : null
}

/** Mixed into hashed sender addresses. Set it so counts survive restarts. */
let salt: string | null = null
export function senderSalt() {
  salt ??= process.env.PONTRA_SALT || randomHex(16)
  return salt
}

export function siteUrl() {
  return (process.env.PONTRA_SITE_URL || 'https://pontra.dev').replace(/\/+$/, '')
}
